# ATLAS TV

Aplicativo de IPTV e Streaming inspirado no Nuvio, com proxy HLS/stream anti-travamento, integração com addons Nuvio (`Netflix`, `Prime Video`, `Max`, `Disney+`, `Globoplay`, `Apple TV+`, `Paramount+`, `Crunchyroll`, `MUBI`) e suporte a Smart TVs (`?tv=1`).

## Requisitos
- Node.js 20+
- `ffmpeg` (opcional, para remux de streams MPEG-TS/MKV)

## Executar localmente
```bash
npm install
npm run build
node server/index.mjs --lan
```

Acesse `http://127.0.0.1:47831` no navegador (ou `http://<IP_DA_MAQUINA>:47831/?tv=1` em Smart TVs na mesma rede).

## Gerar pacotes para Smart TVs
```bash
python3 scripts/build-tv-packages.py
```
Os pacotes para **LG webOS** (`.ipk`), **Samsung Tizen** (`.wgt`), **Android TV** (projeto Gradle/Kotlin) e **Roku** (`.zip`) serão gerados em `tv-builds/` junto com `tv-builds/INSTALL_TV.md`.
