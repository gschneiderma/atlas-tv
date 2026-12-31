import { useEffect } from 'react';

interface TvRemoteOptions {
  disabled: boolean;
  onBack: () => boolean;
}

/** Habilita navegação D-pad (setas) e tecla Voltar de controles LG webOS / Smart TV. */
export function useTvRemote({ disabled, onBack }: TvRemoteOptions) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Tecla física "Voltar" do controle LG webOS (461), Samsung Tizen (10009) ou Android/Browser Back
      if (e.keyCode === 461 || e.keyCode === 10009 || e.key === 'GoBack' || e.key === 'XF86Back') {
        if (onBack()) {
          e.preventDefault();
          return;
        }
      }

      if (disabled) return;
      const active = document.activeElement as HTMLElement | null;
      if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT')) {
        return;
      }

      if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;

      const focusables = Array.from(
        document.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [role="button"]:not([aria-disabled="true"]), input, select'
        )
      ).filter((el) => el.offsetParent !== null && el.getBoundingClientRect().width > 0);

      if (focusables.length === 0) return;

      if (!active || !focusables.includes(active)) {
        e.preventDefault();
        focusables[0].focus();
        return;
      }

      const cur = active.getBoundingClientRect();
      const cx = cur.left + cur.width / 2;
      const cy = cur.top + cur.height / 2;

      let best: HTMLElement | null = null;
      let bestScore = Infinity;

      for (const el of focusables) {
        if (el === active) continue;
        const r = el.getBoundingClientRect();
        const ex = r.left + r.width / 2;
        const ey = r.top + r.height / 2;
        const dx = ex - cx;
        const dy = ey - cy;

        if (e.key === 'ArrowRight' && dx <= 8) continue;
        if (e.key === 'ArrowLeft' && dx >= -8) continue;
        if (e.key === 'ArrowDown' && dy <= 8) continue;
        if (e.key === 'ArrowUp' && dy >= -8) continue;

        const primary = e.key === 'ArrowLeft' || e.key === 'ArrowRight' ? Math.abs(dx) : Math.abs(dy);
        const cross = e.key === 'ArrowLeft' || e.key === 'ArrowRight' ? Math.abs(dy) : Math.abs(dx);
        const score = primary + cross * 2.2;
        if (score < bestScore) {
          bestScore = score;
          best = el;
        }
      }

      if (best) {
        e.preventDefault();
        best.focus();
        best.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [disabled, onBack]);
}
