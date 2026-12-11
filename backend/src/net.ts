import { BlockList, isIPv4, isIPv6 } from 'net';

/** IPv4 dentro de IPv6 (::ffff:1.2.3.4) vira o IPv4; o resto passa igual, sem zona (%eth0). */
function plain(ip: string): string {
  const noZone = ip.split('%')[0];
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(noZone);
  return mapped ? mapped[1] : noZone;
}

/** Os 8 grupos de um IPv6 (expande o "::"; um IPv4 no fim conta como 2 grupos). */
function ipv6Groups(ip: string): string[] {
  const count = (part: string) => (part ? part.split(':').reduce((n, g) => n + (g.includes('.') ? 2 : 1), 0) : 0);
  const [head, tail] = ip.includes('::') ? ip.split('::') : [ip, undefined];
  const headGroups = head ? head.split(':') : [];
  if (tail === undefined) return headGroups;
  const fill = Array(Math.max(0, 8 - count(head) - count(tail))).fill('0');
  return [...headGroups, ...fill, ...(tail ? tail.split(':') : [])];
}

/**
 * Chave de limite por cliente: o IPv4 inteiro, ou o prefixo /64 do IPv6 (um cliente IPv6 troca de endereço à
 * vontade dentro do /64 que recebe; contar endereço por endereço não limitaria nada).
 */
export function clientKey(ip: string): string {
  const addr = plain(ip);
  if (!isIPv6(addr)) return addr;
  const prefix = ipv6Groups(addr).slice(0, 4).map((g) => (parseInt(g, 16) || 0).toString(16));
  return `${prefix.join(':')}::/64`;
}

const SHARED = new BlockList();
SHARED.addSubnet('10.0.0.0', 8, 'ipv4');
SHARED.addSubnet('172.16.0.0', 12, 'ipv4');
SHARED.addSubnet('192.168.0.0', 16, 'ipv4');
SHARED.addSubnet('127.0.0.0', 8, 'ipv4');
SHARED.addSubnet('100.64.0.0', 10, 'ipv4'); // CGNAT
SHARED.addSubnet('169.254.0.0', 16, 'ipv4');
SHARED.addAddress('::1', 'ipv6');
SHARED.addSubnet('fc00::', 7, 'ipv6');
SHARED.addSubnet('fe80::', 10, 'ipv6');

/**
 * IP privado, de loopback ou de link local. Atrás do ingress do cluster sem TRUST_PROXY (ou com o Service do
 * Traefik em externalTrafficPolicy=Cluster) é o IP do proxy/nó, o mesmo para todos os clientes.
 */
export function isSharedIp(ip: string): boolean {
  const addr = plain(ip);
  if (isIPv4(addr)) return SHARED.check(addr, 'ipv4');
  if (isIPv6(addr)) return SHARED.check(addr, 'ipv6');
  return true; // sem IP legível: trata como compartilhado
}
