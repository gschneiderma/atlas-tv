#!/usr/bin/env python3
"""Extrai a fita ATLAS com fundo transparente e gera o ícone squircle dark do ATLAS TV."""

import math
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

SRC = Path("/home/gustavo/logo atlas/Logo ATLAS em fita verde e azul.png")
OUT_RIBBON = Path("/home/gustavo/atlas-tv/public/atlas-ribbon.png")
OUT_ICON = Path("/home/gustavo/atlas-tv/public/atlas-tv-icon.png")


def extract_ribbon(src_path: Path) -> Image.Image:
    img = Image.open(src_path).convert("RGBA")
    w, h = img.size
    # A fita "A" fica nos 70% superiores antes da palavra ATLAS
    crop_h = int(h * 0.71)
    top_part = img.crop((0, 0, w, crop_h))

    pixels = top_part.load()
    tw, th = top_part.size
    for y in range(th):
        for x in range(tw):
            r, g, b, a = pixels[x, y]
            # Distância ao branco puro para feathering suave nas bordas
            dist = math.sqrt((255 - r) ** 2 + (255 - g) ** 2 + (255 - b) ** 2)
            if dist < 18:
                pixels[x, y] = (r, g, b, 0)
            elif dist < 52:
                alpha = int(((dist - 18) / (52 - 18)) * 255)
                pixels[x, y] = (r, g, b, min(a, alpha))

    bbox = top_part.getbbox()
    if bbox:
        top_part = top_part.crop(bbox)

    # Centralizar em canvas quadrado 256x256 com margem confortável
    canvas = Image.new("RGBA", (256, 256), (0, 0, 0, 0))
    rw, rh = top_part.size
    scale = min(224 / rw, 224 / rh)
    resized = top_part.resize((int(rw * scale), int(rh * scale)), Image.Resampling.LANCZOS)
    ox = (256 - resized.width) // 2
    oy = (256 - resized.height) // 2
    canvas.paste(resized, (ox, oy), resized)
    return canvas


def build_squircle_icon(ribbon: Image.Image) -> Image.Image:
    size = 512
    base = Image.new("RGBA", (size, size), (0, 0, 0, 0))

    # Máscara squircle arredondada (estilo Linux/macOS moderno)
    mask = Image.new("L", (size, size), 0)
    draw_mask = ImageDraw.Draw(mask)
    draw_mask.rounded_rectangle((16, 16, size - 16, size - 16), radius=108, fill=255)

    bg = Image.new("RGBA", (size, size), (11, 17, 24, 255))

    # Brilho radial esmeralda sutil
    glow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(glow)
    gdraw.ellipse((64, 48, size - 64, size - 64), fill=(16, 185, 129, 68))
    glow = glow.filter(ImageFilter.GaussianBlur(radius=70))
    bg = Image.alpha_composite(bg, glow)

    # Borda sutil interna
    border = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    bdraw = ImageDraw.Draw(border)
    bdraw.rounded_rectangle(
        (17, 17, size - 17, size - 17),
        radius=107,
        outline=(255, 255, 255, 26),
        width=2,
    )
    bg = Image.alpha_composite(bg, border)

    # Colar fita centralizada
    rib_resized = ribbon.resize((320, 320), Image.Resampling.LANCZOS)
    ox = (size - rib_resized.width) // 2
    oy = (size - rib_resized.height) // 2
    bg.paste(rib_resized, (ox, oy), rib_resized)

    base.paste(bg, (0, 0), mask)
    return base


def main() -> None:
    OUT_RIBBON.parent.mkdir(parents=True, exist_ok=True)
    ribbon = extract_ribbon(SRC)
    ribbon.save(OUT_RIBBON, "PNG")
    icon = build_squircle_icon(ribbon)
    icon.save(OUT_ICON, "PNG")
    print(f"Assets gerados: {OUT_RIBBON} e {OUT_ICON}")


if __name__ == "__main__":
    main()
