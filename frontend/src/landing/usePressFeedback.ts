import { useEffect, type RefObject } from 'react';

/** Pressão mínima visível: um toque rápido ainda mostra o botão afundando. */
const MIN_PRESS_MS = 90;

/**
 * Resposta ao toque dos controles `.lp-press` da landing (delegação no contêiner): no pointerdown o controle afunda
 * uns 4 px do perímetro, com um brilho a partir do ponto tocado; ao soltar, volta com uma mola curta (landing.css).
 * Espaço e Enter fazem o mesmo pelo teclado. A ação do controle nunca espera a animação.
 */
export function usePressFeedback(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const pressedAt = new WeakMap<HTMLElement, number>();

    const target = (e: Event) => (e.target as HTMLElement | null)?.closest<HTMLElement>('.lp-press');

    const press = (btn: HTMLElement, x?: number, y?: number) => {
      const rect = btn.getBoundingClientRect();
      const scale = Math.min(0.985, Math.max(0.9, 1 - 8 / (rect.width + rect.height)));
      btn.style.setProperty('--lp-press-scale', scale.toFixed(4));
      btn.style.setProperty('--lp-px', `${x === undefined ? rect.width / 2 : x - rect.left}px`);
      btn.style.setProperty('--lp-py', `${y === undefined ? rect.height / 2 : y - rect.top}px`);
      btn.setAttribute('data-pressed', '');
      pressedAt.set(btn, performance.now());
    };

    const release = (btn: HTMLElement) => {
      const wait = Math.max(0, MIN_PRESS_MS - (performance.now() - (pressedAt.get(btn) ?? 0)));
      window.setTimeout(() => btn.removeAttribute('data-pressed'), wait);
      // Depois que o brilho apaga (600 ms), o ponto volta ao centro: o controle fica exatamente como antes.
      window.setTimeout(() => {
        if (btn.hasAttribute('data-pressed')) return;
        btn.style.removeProperty('--lp-px');
        btn.style.removeProperty('--lp-py');
        btn.style.removeProperty('--lp-press-scale');
      }, wait + 650);
    };

    const releaseAll = () => el.querySelectorAll<HTMLElement>('.lp-press[data-pressed]').forEach(release);

    const onDown = (e: PointerEvent) => {
      const btn = target(e);
      if (btn && e.button === 0) press(btn, e.clientX, e.clientY);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const btn = target(e);
      if (btn && !e.repeat && (e.key === ' ' || e.key === 'Enter')) press(btn);
    };

    el.addEventListener('pointerdown', onDown);
    el.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerup', releaseAll);
    window.addEventListener('pointercancel', releaseAll);
    el.addEventListener('keyup', releaseAll);
    el.addEventListener('focusout', releaseAll);
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerup', releaseAll);
      window.removeEventListener('pointercancel', releaseAll);
      el.removeEventListener('keyup', releaseAll);
      el.removeEventListener('focusout', releaseAll);
    };
  }, [root]);
}
