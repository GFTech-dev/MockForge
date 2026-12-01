import { useLayoutEffect, useState, type RefObject } from 'react';

/**
 * Indica se o conteúdo do elemento é mais largo que ele (scroll horizontal real) (#20).
 * Reavalia quando o elemento muda de tamanho ou quando os filhos mudam (ex.: uma aba nova aparece).
 */
export function useHasOverflow(ref: RefObject<HTMLElement | null>) {
  const [hasOverflow, setHasOverflow] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setHasOverflow(el.scrollWidth > el.clientWidth + 1);
    measure();

    const resizeObserver = new ResizeObserver(measure);
    resizeObserver.observe(el);
    Array.from(el.children).forEach((child) => resizeObserver.observe(child));

    const mutationObserver = new MutationObserver(() => {
      Array.from(el.children).forEach((child) => resizeObserver.observe(child));
      measure();
    });
    mutationObserver.observe(el, { childList: true });

    return () => {
      resizeObserver.disconnect();
      mutationObserver.disconnect();
    };
  }, [ref]);

  return hasOverflow;
}
