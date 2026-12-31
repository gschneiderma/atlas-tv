#!/usr/bin/env python3
"""Gera os pacotes otimizados do ATLAS TV para LG webOS (.ipk), Samsung Tizen (.wgt),
Android TV (projeto Gradle/Kotlin Leanback) e Roku (.zip BrightScript/SceneGraph)."""

import json
import os
import shutil
import socket
import struct
import subprocess
import tarfile
import zipfile
import zlib
from pathlib import Path

ROOT = Path('/home/gustavo/atlas-tv')
DIST_DIR = ROOT / 'dist'
OUT_DIR = ROOT / 'tv-builds'


def detect_lan_ip() -> str:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(('8.8.8.8', 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return '192.168.1.100'


def make_png(path: Path, width: int, height: int, bg=(10, 14, 20), accent=(16, 185, 129)) -> None:
    """Gera um PNG RGBA válido com fundo escuro Nuvio e emblema ATLAS TV central."""
    path.parent.mkdir(parents=True, exist_ok=True)
    raw_rows = bytearray()
    cx, cy = width // 2, height // 2
    radius = max(12, min(width, height) // 3)
    inner_r = int(radius * 0.52)

    for y in range(height):
        raw_rows.append(0)  # filter type 0
        dy = y - cy
        for x in range(width):
            dx = x - cx
            dist2 = dx * dx + dy * dy
            # Borda arredondada sutil + emblema play/estrela central
            if dist2 <= radius * radius and dist2 >= inner_r * inner_r:
                r, g, b, a = accent[0], accent[1], accent[2], 255
            elif (
                abs(dy) <= inner_r * 0.65
                and dx >= -inner_r * 0.35
                and dx <= inner_r * 0.55
                and abs(dy) <= (inner_r * 0.55 - dx) * 0.72 + 2
            ):
                r, g, b, a = 240, 246, 252, 255
            else:
                r, g, b, a = bg[0], bg[1], bg[2], 255
            raw_rows.extend((r, g, b, a))

    def chunk(tag: bytes, data: bytes) -> bytes:
        return (
            struct.pack('!I', len(data))
            + tag
            + data
            + struct.pack('!I', zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    ihdr = struct.pack('!IIBBBBB', width, height, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw_rows), 6)
    png_bytes = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', ihdr) + chunk(b'IDAT', idat) + chunk(b'IEND', b'')
    path.write_bytes(png_bytes)


def tv_bootstrap_script(default_server: str) -> str:
    return f"""<script>
(function() {{
  try {{
    localStorage.setItem('atlas_tv_mode', '1');
    var qs = new URLSearchParams(window.location.search);
    if (qs.get('server')) {{
      localStorage.setItem('atlas_tv_server_url', qs.get('server').replace(/\\/+$/, ''));
    }} else if (!localStorage.getItem('atlas_tv_server_url') && (location.protocol === 'file:' || location.protocol === 'app:')) {{
      localStorage.setItem('atlas_tv_server_url', '{default_server}');
    }}
    window.__ATLAS_TV_SERVER__ = localStorage.getItem('atlas_tv_server_url') || '{default_server}';
  }} catch (e) {{}}
}})();
</script>"""


def copy_web_bundle(target_dir: Path, default_server: str) -> None:
    if target_dir.exists():
        shutil.rmtree(target_dir)
    shutil.copytree(DIST_DIR, target_dir)
    index_html = target_dir / 'index.html'
    html = index_html.read_text(encoding='utf-8')
    snippet = tv_bootstrap_script(default_server)
    if '</head>' in html:
        html = html.replace('</head>', f'  {snippet}\n  </head>', 1)
    else:
        html = snippet + '\n' + html
    index_html.write_text(html, encoding='utf-8')


def build_lg_webos(default_server: str) -> Path:
    lg_dir = OUT_DIR / 'lg-webos'
    copy_web_bundle(lg_dir, default_server)

    appinfo = {
        'id': 'com.atlas.tv',
        'version': '1.0.0',
        'vendor': 'ATLAS',
        'type': 'web',
        'main': 'index.html',
        'title': 'ATLAS TV',
        'icon': 'icon.png',
        'largeIcon': 'largeIcon.png',
        'bgColor': '#0a0e14',
        'iconColor': '#10b981',
        'disableBackHistoryAPI': True,
        'handlesRelaunch': True,
        'resolution': '1920x1080',
        'transparent': False,
    }
    (lg_dir / 'appinfo.json').write_text(json.dumps(appinfo, indent=2), encoding='utf-8')
    make_png(lg_dir / 'icon.png', 80, 80)
    make_png(lg_dir / 'largeIcon.png', 130, 130)

    # Empacotar .ipk válido (formato Debian ar: debian-binary + control.tar.gz + data.tar.gz)
    staging = OUT_DIR / '_lg_ipk_stage'
    if staging.exists():
        shutil.rmtree(staging)
    app_install = staging / 'data' / 'usr' / 'palm' / 'applications' / 'com.atlas.tv'
    shutil.copytree(lg_dir, app_install)

    ctrl_dir = staging / 'control'
    ctrl_dir.mkdir(parents=True, exist_ok=True)
    total_kb = max(1, sum(f.stat().st_size for f in app_install.rglob('*') if f.is_file()) // 1024)
    (ctrl_dir / 'control').write_text(
        f'Package: com.atlas.tv\n'
        f'Version: 1.0.0\n'
        f'Section: misc\n'
        f'Priority: optional\n'
        f'Architecture: all\n'
        f'Installed-Size: {total_kb}\n'
        f'Maintainer: ATLAS <atlas@local>\n'
        f'Description: ATLAS TV IPTV & Streaming App for LG webOS\n'
        f'webOS-Package-Format-Version: 2\n',
        encoding='utf-8',
    )

    debian_bin = staging / 'debian-binary'
    debian_bin.write_text('2.0\n', encoding='utf-8')

    control_tgz = staging / 'control.tar.gz'
    with tarfile.open(control_tgz, 'w:gz') as tf:
        tf.add(ctrl_dir / 'control', arcname='./control')

    data_tgz = staging / 'data.tar.gz'
    with tarfile.open(data_tgz, 'w:gz') as tf:
        tf.add(staging / 'data' / 'usr', arcname='./usr')

    ipk_path = OUT_DIR / 'atlas-tv-lg-webos.ipk'
    if ipk_path.exists():
        ipk_path.unlink()
    subprocess.run(
        ['ar', 'rcs', str(ipk_path), str(debian_bin), str(control_tgz), str(data_tgz)],
        check=True,
    )
    shutil.rmtree(staging)
    return ipk_path


def build_samsung_tizen(default_server: str) -> Path:
    tz_dir = OUT_DIR / 'samsung-tizen'
    copy_web_bundle(tz_dir, default_server)
    make_png(tz_dir / 'icon.png', 117, 117)

    config_xml = """<?xml version="1.0" encoding="UTF-8"?>
<widget xmlns="http://www.w3.org/ns/widgets" xmlns:tizen="http://tizen.org/ns/widgets" id="http://atlas.tv/AtlasTV" version="1.0.0" viewmodes="maximized">
  <tizen:application id="comAtlastv.AtlasTV" package="comAtlastv" required_version="5.0"/>
  <content src="index.html"/>
  <feature name="http://tizen.org/feature/screen.size.normal.1080.1920"/>
  <icon src="icon.png"/>
  <name>ATLAS TV</name>
  <tizen:privilege name="http://tizen.org/privilege/internet"/>
  <tizen:privilege name="http://tizen.org/privilege/tv.inputdevice"/>
  <tizen:profile name="tv-samsung"/>
  <tizen:setting screen-orientation="landscape" context-menu="enable" background-support="disable" encryption="disable" install-location="auto" hwkey-event="enable"/>
</widget>
"""
    (tz_dir / 'config.xml').write_text(config_xml, encoding='utf-8')

    wgt_path = OUT_DIR / 'atlas-tv-tizen.wgt'
    if wgt_path.exists():
        wgt_path.unlink()
    with zipfile.ZipFile(wgt_path, 'w', zipfile.ZIP_DEFLATED) as zf:
        for file in sorted(tz_dir.rglob('*')):
            if file.is_file():
                zf.write(file, file.relative_to(tz_dir).as_posix())
    return wgt_path


def build_android_tv(default_server: str) -> Path:
    atv_dir = OUT_DIR / 'android-tv'
    if atv_dir.exists():
        shutil.rmtree(atv_dir)

    www_dir = atv_dir / 'app' / 'src' / 'main' / 'assets' / 'www'
    copy_web_bundle(www_dir, default_server)

    (atv_dir / 'settings.gradle.kts').write_text(
        'pluginManagement {\n'
        '  repositories { google(); mavenCentral(); gradlePluginPortal() }\n'
        '}\n'
        'dependencyResolutionManagement {\n'
        '  repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)\n'
        '  repositories { google(); mavenCentral() }\n'
        '}\n'
        'rootProject.name = "ATLAS-TV"\n'
        'include(":app")\n',
        encoding='utf-8',
    )
    (atv_dir / 'build.gradle.kts').write_text(
        'plugins {\n'
        '  id("com.android.application") version "8.5.2" apply false\n'
        '  id("org.jetbrains.kotlin.android") version "1.9.24" apply false\n'
        '}\n',
        encoding='utf-8',
    )
    (atv_dir / 'app' / 'build.gradle.kts').write_text(
        'plugins {\n'
        '  id("com.android.application")\n'
        '  id("org.jetbrains.kotlin.android")\n'
        '}\n\n'
        'android {\n'
        '  namespace = "com.atlas.tv"\n'
        '  compileSdk = 34\n'
        '  defaultConfig {\n'
        '    applicationId = "com.atlas.tv"\n'
        '    minSdk = 24\n'
        '    targetSdk = 34\n'
        '    versionCode = 1\n'
        '    versionName = "1.0.0"\n'
        '  }\n'
        '  buildTypes {\n'
        '    release { isMinifyEnabled = false }\n'
        '  }\n'
        '  compileOptions {\n'
        '    sourceCompatibility = JavaVersion.VERSION_17\n'
        '    targetCompatibility = JavaVersion.VERSION_17\n'
        '  }\n'
        '  kotlinOptions { jvmTarget = "17" }\n'
        '}\n\n'
        'dependencies {\n'
        '  implementation("androidx.core:core-ktx:1.13.1")\n'
        '  implementation("androidx.appcompat:appcompat:1.7.0")\n'
        '  implementation("androidx.webkit:webkit:1.11.0")\n'
        '}\n',
        encoding='utf-8',
    )
    (atv_dir / 'app' / 'src' / 'main' / 'AndroidManifest.xml').write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<manifest xmlns:android="http://schemas.android.com/apk/res/android">\n'
        '  <uses-permission android:name="android.permission.INTERNET" />\n'
        '  <uses-feature android:name="android.software.leanback" android:required="false" />\n'
        '  <uses-feature android:name="android.hardware.touchscreen" android:required="false" />\n\n'
        '  <application\n'
        '    android:label="ATLAS TV"\n'
        '    android:icon="@mipmap/ic_launcher"\n'
        '    android:banner="@drawable/banner"\n'
        '    android:usesCleartextTraffic="true"\n'
        '    android:hardwareAccelerated="true"\n'
        '    android:theme="@style/Theme.AppCompat.NoActionBar">\n'
        '    <activity\n'
        '      android:name=".MainActivity"\n'
        '      android:exported="true"\n'
        '      android:screenOrientation="landscape"\n'
        '      android:configChanges="orientation|screenSize|keyboardHidden">\n'
        '      <intent-filter>\n'
        '        <action android:name="android.intent.action.MAIN" />\n'
        '        <category android:name="android.intent.category.LAUNCHER" />\n'
        '        <category android:name="android.intent.category.LEANBACK_LAUNCHER" />\n'
        '      </intent-filter>\n'
        '    </activity>\n'
        '  </application>\n'
        '</manifest>\n',
        encoding='utf-8',
    )

    kt_dir = atv_dir / 'app' / 'src' / 'main' / 'java' / 'com' / 'atlas' / 'tv'
    kt_dir.mkdir(parents=True, exist_ok=True)
    (kt_dir / 'MainActivity.kt').write_text(
        'package com.atlas.tv\n\n'
        'import android.annotation.SuppressLint\n'
        'import android.graphics.Color\n'
        'import android.os.Bundle\n'
        'import android.view.KeyEvent\n'
        'import android.view.View\n'
        'import android.view.WindowManager\n'
        'import android.webkit.WebChromeClient\n'
        'import android.webkit.WebSettings\n'
        'import android.webkit.WebView\n'
        'import android.webkit.WebViewClient\n'
        'import androidx.appcompat.app.AppCompatActivity\n\n'
        'class MainActivity : AppCompatActivity() {\n'
        '  private lateinit var webView: WebView\n\n'
        '  @SuppressLint("SetJavaScriptEnabled")\n'
        '  override fun onCreate(savedInstanceState: Bundle?) {\n'
        '    super.onCreate(savedInstanceState)\n'
        '    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)\n'
        '    window.decorView.systemUiVisibility = (\n'
        '      View.SYSTEM_UI_FLAG_FULLSCREEN\n'
        '      or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION\n'
        '      or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY\n'
        '    )\n'
        '    webView = WebView(this).apply {\n'
        '      setBackgroundColor(Color.parseColor("#0a0e14"))\n'
        '      settings.javaScriptEnabled = true\n'
        '      settings.domStorageEnabled = true\n'
        '      settings.mediaPlaybackRequiresUserGesture = false\n'
        '      settings.allowFileAccess = true\n'
        '      settings.allowUniversalAccessFromFileURLs = true\n'
        '      settings.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW\n'
        '      webChromeClient = WebChromeClient()\n'
        '      webViewClient = WebViewClient()\n'
        '      loadUrl("file:///android_asset/www/index.html?tv=1")\n'
        '    }\n'
        '    setContentView(webView)\n'
        '  }\n\n'
        '  override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {\n'
        '    if (keyCode == KeyEvent.KEYCODE_BACK) {\n'
        '      webView.evaluateJavascript(\n'
        '        "window.dispatchEvent(new KeyboardEvent(\'keydown\', { key: \'GoBack\', keyCode: 461 }))",\n'
        '        null\n'
        '      )\n'
        '      return true\n'
        '    }\n'
        '    return super.onKeyDown(keyCode, event)\n'
        '  }\n'
        '}\n',
        encoding='utf-8',
    )

    make_png(atv_dir / 'app' / 'src' / 'main' / 'res' / 'drawable' / 'banner.png', 320, 180)
    make_png(atv_dir / 'app' / 'src' / 'main' / 'res' / 'mipmap-xxxhdpi' / 'ic_launcher.png', 192, 192)
    return atv_dir


def build_roku(default_server: str) -> Path:
    roku_dir = OUT_DIR / 'roku'
    if roku_dir.exists():
        shutil.rmtree(roku_dir)
    (roku_dir / 'source').mkdir(parents=True, exist_ok=True)
    (roku_dir / 'components').mkdir(parents=True, exist_ok=True)
    (roku_dir / 'images').mkdir(parents=True, exist_ok=True)

    make_png(roku_dir / 'images' / 'channel-poster_hd.png', 540, 405)
    make_png(roku_dir / 'images' / 'channel-poster_sd.png', 290, 218)
    make_png(roku_dir / 'images' / 'splash_hd.png', 1280, 720)

    (roku_dir / 'manifest').write_text(
        'title=ATLAS TV\n'
        'major_version=1\n'
        'minor_version=0\n'
        'build_version=1\n'
        'ui_resolutions=fhd\n'
        'mm_icon_focus_hd=pkg:/images/channel-poster_hd.png\n'
        'mm_icon_focus_sd=pkg:/images/channel-poster_sd.png\n'
        'splash_screen_fhd=pkg:/images/splash_hd.png\n'
        'splash_color=#0a0e14\n'
        'splash_min_time=600\n',
        encoding='utf-8',
    )

    (roku_dir / 'source' / 'Main.brs').write_text(
        'sub Main()\n'
        '  screen = CreateObject("roSGScreen")\n'
        '  m.port = CreateObject("roMessagePort")\n'
        '  screen.setMessagePort(m.port)\n'
        '  scene = screen.CreateScene("MainScene")\n'
        '  screen.show()\n'
        '  while(true)\n'
        '    msg = wait(0, m.port)\n'
        '    if type(msg) = "roSGScreenEvent" and msg.isScreenClosed() then return\n'
        '  end while\n'
        'end sub\n',
        encoding='utf-8',
    )

    (roku_dir / 'components' / 'FetchTask.xml').write_text(
        '<?xml version="1.0" encoding="utf-8" ?>\n'
        '<component name="FetchTask" extends="Task">\n'
        '  <interface>\n'
        '    <field id="url" type="string" />\n'
        '    <field id="result" type="string" />\n'
        '  </interface>\n'
        '  <script type="text/brightscript" uri="pkg:/components/FetchTask.brs" />\n'
        '</component>\n',
        encoding='utf-8',
    )

    (roku_dir / 'components' / 'FetchTask.brs').write_text(
        'sub init()\n'
        '  m.top.functionName = "execute"\n'
        'end sub\n\n'
        'sub execute()\n'
        '  xfer = CreateObject("roUrlTransfer")\n'
        '  xfer.SetCertificatesFile("common:/certs/ca-bundle.crt")\n'
        '  xfer.InitClientCertificates()\n'
        '  xfer.SetUrl(m.top.url)\n'
        '  body = xfer.GetToString()\n'
        '  m.top.result = body\n'
        'end sub\n',
        encoding='utf-8',
    )

    (roku_dir / 'components' / 'MainScene.xml').write_text(
        '<?xml version="1.0" encoding="utf-8" ?>\n'
        '<component name="MainScene" extends="Scene">\n'
        '  <script type="text/brightscript" uri="pkg:/components/MainScene.brs" />\n'
        '  <children>\n'
        '    <Rectangle width="1920" height="1080" color="0x0a0e14FF" />\n'
        '    <Label id="header" text="ATLAS TV  |  Roku Edition   (* para configurar servidor)" translation="[64,38]" width="1792" height="50" color="0x10b981FF" font="font:LargeBoldSystemFont" />\n'
        '    <Label id="status" text="Conectando ao servidor ATLAS TV..." translation="[64,96]" width="1792" height="36" color="0x94a3b8FF" font="font:SmallSystemFont" />\n'
        '    <LabelList id="categoryList" translation="[64,160]" itemSize="[380,64]" numRows="12" color="0xf1f5f9FF" focusedColor="0x10b981FF" />\n'
        '    <LabelList id="channelList" translation="[480,160]" itemSize="[1360,64]" numRows="12" color="0xe2e8f0FF" focusedColor="0x10b981FF" />\n'
        '    <Video id="videoPlayer" translation="[0,0]" width="1920" height="1080" visible="false" />\n'
        '  </children>\n'
        '</component>\n',
        encoding='utf-8',
    )

    (roku_dir / 'components' / 'MainScene.brs').write_text(
        f'sub init()\n'
        f'  m.reg = CreateObject("roRegistrySection", "AtlasTV")\n'
        f'  m.serverUrl = m.reg.Read("serverUrl")\n'
        f'  if m.serverUrl = "" then m.serverUrl = "{default_server}"\n'
        f'  m.status = m.top.findNode("status")\n'
        f'  m.categoryList = m.top.findNode("categoryList")\n'
        f'  m.channelList = m.top.findNode("channelList")\n'
        f'  m.video = m.top.findNode("videoPlayer")\n'
        f'  m.categories = []\n'
        f'  m.channelsByCat = {{}}\n'
        f'  m.currentChannels = []\n'
        f'  m.categoryList.observeField("itemFocused", "onCategoryFocused")\n'
        f'  m.categoryList.observeField("itemSelected", "onCategorySelected")\n'
        f'  m.channelList.observeField("itemSelected", "onChannelSelected")\n'
        f'  m.video.observeField("state", "onVideoState")\n'
        f'  m.categoryList.setFocus(true)\n'
        f'  loadCatalog()\n'
        f'end sub\n\n'
        f'sub loadCatalog()\n'
        f'  m.status.text = "Carregando canais de " + m.serverUrl + " ..."\n'
        f'  m.task = CreateObject("roSGNode", "FetchTask")\n'
        f'  m.task.url = m.serverUrl + "/api/bootstrap"\n'
        f'  m.task.observeField("result", "onCatalogLoaded")\n'
        f'  m.task.control = "RUN"\n'
        f'end sub\n\n'
        f'sub onCatalogLoaded()\n'
        f'  raw = m.task.result\n'
        f'  if raw = "" or raw = invalid then\n'
        f'    m.status.text = "Erro ao conectar em " + m.serverUrl + " (pressione * para alterar)"\n'
        f'    return\n'
        f'  end if\n'
        f'  data = ParseJson(raw)\n'
        f'  if data = invalid or data.catalog = invalid then return\n'
        f'  m.channelsByCat = {{}}\n'
        f'  m.categories = []\n'
        f'  for each ch in data.catalog.channels\n'
        f'    if ch.health <> "offline" and (ch.country = "BR" or ch.country = "") then\n'
        f'      cat = ch.category\n'
        f'      if cat = "" or cat = invalid then cat = "Geral"\n'
        f'      if not m.channelsByCat.DoesExist(cat) then\n'
        f'        m.channelsByCat[cat] = []\n'
        f'        m.categories.Push(cat)\n'
        f'      end if\n'
        f'      m.channelsByCat[cat].Push(ch)\n'
        f'    end if\n'
        f'  end for\n'
        f'  root = CreateObject("roSGNode", "ContentNode")\n'
        f'  for each c in m.categories\n'
        f'    node = root.CreateChild("ContentNode")\n'
        f'    node.title = c + " (" + Str(m.channelsByCat[c].Count()).Trim() + ")"\n'
        f'  end for\n'
        f'  m.categoryList.content = root\n'
        f'  if m.categories.Count() > 0 then populateChannels(0)\n'
        f'  m.status.text = "Pronto • " + Str(m.categories.Count()).Trim() + " categorias carregadas"\n'
        f'end sub\n\n'
        f'sub populateChannels(catIdx as integer)\n'
        f'  if catIdx < 0 or catIdx >= m.categories.Count() then return\n'
        f'  catName = m.categories[catIdx]\n'
        f'  m.currentChannels = m.channelsByCat[catName]\n'
        f'  root = CreateObject("roSGNode", "ContentNode")\n'
        f'  for each ch in m.currentChannels\n'
        f'    node = root.CreateChild("ContentNode")\n'
        f'    node.title = ch.title\n'
        f'  end for\n'
        f'  m.channelList.content = root\n'
        f'end sub\n\n'
        f'sub onCategoryFocused()\n'
        f'  populateChannels(m.categoryList.itemFocused)\n'
        f'end sub\n\n'
        f'sub onCategorySelected()\n'
        f'  m.channelList.setFocus(true)\n'
        f'end sub\n\n'
        f'sub onChannelSelected()\n'
        f'  idx = m.channelList.itemSelected\n'
        f'  if idx < 0 or idx >= m.currentChannels.Count() then return\n'
        f'  ch = m.currentChannels[idx]\n'
        f'  content = CreateObject("roSGNode", "ContentNode")\n'
        f'  content.title = ch.title\n'
        f'  content.live = true\n'
        f'  if ch.format = "hls" or Instr(1, LCase(ch.url), ".m3u8") > 0 then\n'
        f'    content.streamFormat = "hls"\n'
        f'    content.url = m.serverUrl + "/api/proxy/hls?url=" + m.serverUrl.Escape() ' + '\n'
        f'  else\n'
        f'    content.streamFormat = "mp4"\n'
        f'  end if\n'
        f'  xfer = CreateObject("roUrlTransfer")\n'
        f'  encoded = xfer.Escape(ch.url)\n'
        f'  if content.streamFormat = "hls" then\n'
        f'    content.url = m.serverUrl + "/api/proxy/hls?url=" + encoded\n'
        f'  else\n'
        f'    content.url = m.serverUrl + "/api/proxy/stream?url=" + encoded\n'
        f'  end if\n'
        f'  m.video.content = content\n'
        f'  m.video.visible = true\n'
        f'  m.video.control = "play"\n'
        f'  m.video.setFocus(true)\n'
        f'end sub\n\n'
        f'sub onVideoState()\n'
        f'  if m.video.state = "error" then\n'
        f'    m.status.text = "Erro ao reproduzir canal (" + m.video.errorMsg + ")"\n'
        f'    m.video.visible = false\n'
        f'    m.channelList.setFocus(true)\n'
        f'  end if\n'
        f'end sub\n\n'
        f'function onKeyEvent(key as string, press as boolean) as boolean\n'
        f'  if not press then return false\n'
        f'  if key = "back" then\n'
        f'    if m.video.visible then\n'
        f'      m.video.control = "stop"\n'
        f'      m.video.visible = false\n'
        f'      m.channelList.setFocus(true)\n'
        f'      return true\n'
        f'    else if m.channelList.hasFocus() then\n'
        f'      m.categoryList.setFocus(true)\n'
        f'      return true\n'
        f'    end if\n'
        f'  else if key = "left" and m.channelList.hasFocus() then\n'
        f'    m.categoryList.setFocus(true)\n'
        f'    return true\n'
        f'  else if key = "right" and m.categoryList.hasFocus() then\n'
        f'    m.channelList.setFocus(true)\n'
        f'    return true\n'
        f'  else if key = "options" then\n'
        f'    dlg = CreateObject("roSGNode", "KeyboardDialog")\n'
        f'    dlg.title = "Servidor ATLAS TV"\n'
        f'    dlg.text = m.serverUrl\n'
        f'    dlg.buttons = ["Salvar", "Cancelar"]\n'
        f'    dlg.observeField("buttonSelected", "onServerDialogBtn")\n'
        f'    m.top.dialog = dlg\n'
        f'    return true\n'
        f'  end if\n'
        f'  return false\n'
        f'end function\n\n'
        f'sub onServerDialogBtn()\n'
        f'  dlg = m.top.dialog\n'
        f'  if dlg <> invalid and dlg.buttonSelected = 0 then\n'
        f'    m.serverUrl = dlg.text.Trim()\n'
        f'    m.reg.Write("serverUrl", m.serverUrl)\n'
        f'    m.reg.Flush()\n'
        f'    loadCatalog()\n'
        f'  end if\n'
        f'  m.top.dialog = invalid\n'
        f'end sub\n',
        encoding='utf-8',
    )

    roku_zip = OUT_DIR / 'atlas-tv-roku.zip'
    if roku_zip.exists():
        roku_zip.unlink()
    with zipfile.ZipFile(roku_zip, 'w', zipfile.ZIP_DEFLATED) as zf:
        for file in sorted(roku_dir.rglob('*')):
            if file.is_file():
                zf.write(file, file.relative_to(roku_dir).as_posix())
    return roku_zip


def write_install_guide(default_server: str) -> None:
    guide = f"""# ATLAS TV — Guia de Instalação para Smart TVs

Servidor configurado por padrão nos pacotes: `{default_server}`  
*(Você pode iniciar o servidor em modo rede local no computador com `node /home/gustavo/atlas-tv/server/index.mjs --lan`)*

---

## 1. LG webOS (`atlas-tv-lg-webos.ipk` / pasta `lg-webos/`)
- **Instalação via webOS Dev Manager (PC/Mac/Linux) ou CLI:**
  1. Na TV LG, instale o app **Developer Mode** na LG Content Store, entre com uma conta LG Developer e ative **Dev Mode Status** + **Key Server**.
  2. No PC, use o **webOS Dev Manager** (ou `ares-install atlas-tv-lg-webos.ipk`) apontando para o IP da TV.
  3. **Para seu irmão em outra cidade:** exponha o servidor do seu PC com Tailscale (`tailscale ip`) ou Cloudflare Tunnel (`cloudflared tunnel --url http://127.0.0.1:47831`) e passe a URL com `?server=https://SEU-TUNEL` (ou altere `window.__ATLAS_TV_SERVER__` antes de empacotar).

## 2. Samsung Tizen (`atlas-tv-tizen.wgt` / pasta `samsung-tizen/`)
- **Instalação via Tizen Studio / `tizen install`:**
  1. Na TV Samsung, abra **Apps**, digite `12345` no controle para ativar o **Developer Mode** e informe o IP do PC.
  2. Conecte via `sdb connect <IP_DA_TV>` e instale com `tizen install -n atlas-tv-tizen.wgt`.

## 3. Android TV / Google TV (`android-tv/`)
- Projeto Gradle/Kotlin completo com `LEANBACK_LAUNCHER` e `MainActivity.kt` pronto para abrir no **Android Studio** e gerar o `.apk` (`Build > Build APK(s)`) ou instalar direto via `adb install`.

## 4. Roku (`atlas-tv-roku.zip` / pasta `roku/`)
- **Instalação via Roku Developer Mode:**
  1. No controle da Roku, pressione a sequência: `Home (3x), Up (2x), Right, Left, Right, Left, Right` e ative o **Developer Mode**.
  2. Acesse `http://<IP_DA_ROKU>` no navegador, faça login com usuário `rokudev` e envie o arquivo `atlas-tv-roku.zip`.
  3. Dentro do app na Roku, pressione a tecla **`*`** a qualquer momento para alterar o endereço do servidor ATLAS TV.
"""
    (OUT_DIR / 'INSTALL_TV.md').write_text(guide, encoding='utf-8')


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    lan_ip = detect_lan_ip()
    default_server = f'http://{lan_ip}:47831'

    lg_ipk = build_lg_webos(default_server)
    tz_wgt = build_samsung_tizen(default_server)
    atv_dir = build_android_tv(default_server)
    roku_zip = build_roku(default_server)
    write_install_guide(default_server)

    print(json.dumps({
        'defaultServer': default_server,
        'lgWebosIpk': str(lg_ipk),
        'lgSize': lg_ipk.stat().st_size,
        'tizenWgt': str(tz_wgt),
        'tizenSize': tz_wgt.stat().st_size,
        'androidTvDir': str(atv_dir),
        'rokuZip': str(roku_zip),
        'rokuSize': roku_zip.stat().st_size,
    }, indent=2))


if __name__ == '__main__':
    main()
