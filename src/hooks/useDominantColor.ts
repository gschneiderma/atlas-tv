import { useEffect, useState } from 'react';
import { proxiedImageUrl } from '../api';

const CATEGORY_FALLBACK_RGB: Record<string, string> = {
  Notícias: '37, 99, 235',
  Esportes: '22, 163, 74',
  Infantil: '234, 88, 12',
  Animes: '168, 85, 247',
  'Filmes e Séries 24h': '225, 29, 72',
  'Looney Tunes': '245, 158, 11',
  'Espaçonave Terra': '14, 165, 233',
  'Assim que Funciona': '16, 185, 129',
  Variedades: '16, 185, 129',
  'Canais Locais': '20, 184, 166',
  Rádios: '139, 92, 246',
};

export function useDominantColor(imageUrl?: string, category?: string): string {
  const fallback = (category && CATEGORY_FALLBACK_RGB[category]) || '16, 185, 129';
  const [rgb, setRgb] = useState<string>(fallback);

  useEffect(() => {
    setRgb(fallback);
    if (!imageUrl) return;

    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = proxiedImageUrl(imageUrl);

    img.onload = () => {
      if (cancelled) return;
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 24;
        canvas.height = 24;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, 24, 24);
        const { data } = ctx.getImageData(0, 0, 24, 24);

        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let count = 0;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];
          if (a < 140) continue;

          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const sat = max === 0 ? 0 : (max - min) / max;
          // Ignorar brancos, pretos e cinzas neutros para manter o backdrop vibrante
          if (max < 42 || min > 225 || sat < 0.18) continue;

          rSum += r;
          gSum += g;
          bSum += b;
          count++;
        }

        if (count > 3) {
          const mr = Math.round(rSum / count);
          const mg = Math.round(gSum / count);
          const mb = Math.round(bSum / count);
          setRgb(`${mr}, ${mg}, ${mb}`);
        }
      } catch {
        // Fallback silencioso para cor da categoria
      }
    };

    return () => {
      cancelled = true;
    };
  }, [imageUrl, fallback]);

  return rgb;
}
