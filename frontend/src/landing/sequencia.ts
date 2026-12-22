import { useEffect, useRef, useState, type CSSProperties } from 'react';

/**
 * Trechos animados da landing (comando, JSON, transcrição): o texto inteiro está sempre no HTML, na posição final;
 * a animação é só CSS (opacity e transform, em landing.css) e roda uma vez, quando o bloco `.lp-seq` entra na tela
 * e ganha `data-run`. Com prefers-reduced-motion a sequência continua, mas só por opacidade: o texto digitado
 * aparece inteiro de uma vez e as linhas entram sem deslocamento.
 */

/** Variáveis CSS (--at, --i, --lp-seq-start...) no atributo style. */
export function vars(v: Record<`--${string}`, string | number>): CSSProperties {
  return v as CSSProperties;
}

/** Atraso de um trecho: caracteres digitados e linhas que entraram antes dele, mais pausas e respiros (tokens do CSS). */
export function delay({ chars = 0, lines = 0, pauses = 0, gaps = 0 }: { chars?: number; lines?: number; pauses?: number; gaps?: number }): string {
  return `calc(${chars} * var(--lp-type-char) + ${lines} * var(--lp-seq-step) + ${pauses} * var(--lp-seq-pause) + ${gaps} * var(--lp-seq-gap))`;
}

/** Liga a animação do bloco uma vez, quando um quarto dele aparece na tela. Devolve a ref e o valor de `data-run`. */
export function useRunOnView<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [run, setRun] = useState(() => typeof IntersectionObserver === 'undefined');

  useEffect(() => {
    const el = ref.current;
    if (!el || run) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setRun(true);
          io.disconnect();
        }
      },
      { threshold: 0.25 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [run]);

  return [ref, run ? '' : undefined] as const;
}
