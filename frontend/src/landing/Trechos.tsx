import { vars } from './sequencia';

/** Palavras, pontuação e espaços, como num realce de sintaxe: cada pedaço aparece na vez do seu primeiro caractere. */
const PEDACOS = /\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]+/gu;

/** Texto que se digita (dentro de um `.lp-seq`). O atraso soma `--lp-seq-start` do bloco com a posição do pedaço. */
export function Typed({ text }: { text: string }) {
  const pedacos = [...text.matchAll(PEDACOS)];
  return (
    <>
      {pedacos.map((m) =>
        m[0].trim() === '' ? (
          m[0]
        ) : (
          <span key={m.index} className="lp-tk" style={vars({ '--at': m.index })}>
            {m[0]}
          </span>
        )
      )}
    </>
  );
}

/** Linhas de um bloco de código que entram em sequência (dentro de um `.lp-seq`). */
export function Lines({ text }: { text: string }) {
  return (
    <>
      {text.split('\n').map((linha, i) => (
        <span key={i} className="lp-line lp-line-block" style={vars({ '--i': i })}>
          {linha || ' '}
        </span>
      ))}
    </>
  );
}
