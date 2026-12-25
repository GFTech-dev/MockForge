import { useEffect, useState } from 'react';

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

function wantsLanding(): boolean {
  if (!landingEnabled()) return false;
  // Volta do SSO com erro (/?sso_erro=...) e links dos e-mails (/?confirmar=..., /?redefinir=...): quem trata é o login.
  const params = new URLSearchParams(window.location.search);
  if (['sso_erro', 'confirmar', 'redefinir'].some((key) => params.has(key))) return false;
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
