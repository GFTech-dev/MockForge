import { useEffect, useState } from 'react';
import { errorParam } from './entrada';

/**
 * A página de apresentação só existe quando o backend serve o index.html com
 * `<meta name="mockforge-landing" content="on">` (LANDING_PAGE=true; veja backend/src/landing.ts). Lido do HTML, sem
 * chamada à API. Sem a meta, o painel abre no login como sempre.
 */
export function landingEnabled(): boolean {
  return document.querySelector('meta[name="mockforge-landing"]')?.getAttribute('content') === 'on';
}

/** Âncora do botão "Entrar" da landing: troca a landing pelo login (o Voltar do navegador traz a landing de volta). */
export const LOGIN_HASH = '#entrar';

/** Parâmetros dos links dos e-mails de cadastro e de redefinição de senha. */
export const LINK_PARAMS = ['confirmar', 'redefinir'] as const;

/** O fragmento lido como parâmetros (#confirmar=...). Uma âncora comum (#entrar) vira um nome sem valor. */
export const hashParams = () => new URLSearchParams(window.location.hash.replace(/^#/, ''));

/**
 * Token de um link de e-mail. Os links levam o token no fragmento (/#confirmar=...), que o navegador não manda ao
 * servidor; os e-mails enviados antes disso traziam na query string (/?confirmar=...), e continuam abrindo.
 */
export function linkToken(key: (typeof LINK_PARAMS)[number]): string | null {
  return hashParams().get(key) || new URLSearchParams(window.location.search).get(key) || null;
}

function wantsLanding(): boolean {
  if (!landingEnabled()) return false;
  // Volta do SSO com erro (/?erro=..., ou o antigo /?sso_erro=...) e links dos e-mails (/#confirmar=..., /#redefinir=...):
  // quem trata é o login.
  if (errorParam(window.location.search) || LINK_PARAMS.some((key) => linkToken(key))) return false;
  return window.location.hash !== LOGIN_HASH;
}

/** Mostrar a landing (em vez do login) para quem não tem sessão. */
export function useShowLanding(): boolean {
  const [show, setShow] = useState(wantsLanding);
  useEffect(() => {
    if (!landingEnabled()) return;
    const onHashChange = () => {
      const next = wantsLanding();
      setShow((current) => {
        // Só a troca landing ⇄ login volta ao topo; âncoras dentro da landing rolam normalmente.
        if (current !== next) window.scrollTo(0, 0);
        return next;
      });
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);
  return show;
}
