// Login com a Steam (OpenID 2.0 oficial) e, se houver chave, nome e avatar pela Steam Web API.
// A chave fica só no servidor (variável STEAM_API_KEY), nunca no código nem no navegador.

const OPENID = 'https://steamcommunity.com/openid/login';
const NS = 'http://specs.openid.net/auth/2.0';

export function loginUrl(baseUrl: string): string {
  const p = new URLSearchParams({
    'openid.ns': NS,
    'openid.mode': 'checkid_setup',
    'openid.return_to': `${baseUrl}/api/auth/steam/callback`,
    'openid.realm': baseUrl,
    'openid.identity': `${NS}/identifier_select`,
    'openid.claimed_id': `${NS}/identifier_select`,
  });
  return `${OPENID}?${p}`;
}

/** Confere a resposta com a própria Steam (check_authentication). Devolve o SteamID64 ou null. */
export async function verify(query: Record<string, string>, baseUrl: string, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  if (query['openid.mode'] !== 'id_res') return null;
  if (!String(query['openid.return_to'] ?? '').startsWith(`${baseUrl}/api/auth/steam/callback`)) return null;
  if (query['openid.op_endpoint'] !== OPENID) return null;
  const m = /^https:\/\/steamcommunity\.com\/openid\/id\/(7656\d{13})$/.exec(query['openid.claimed_id'] ?? '');
  if (!m) return null;
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (k.startsWith('openid.')) body.set(k, v);
  body.set('openid.mode', 'check_authentication');
  const res = await fetchImpl(OPENID, { method: 'POST', body, headers: { 'content-type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(10_000) });
  const text = await res.text();
  return /^is_valid\s*:\s*true$/m.test(text) ? m[1] ?? null : null;
}

export async function profile(steamid: string): Promise<{ name: string; avatar: string | null } | null> {
  const key = process.env.STEAM_API_KEY;
  if (!key) return null;
  try {
    const url = `https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?key=${encodeURIComponent(key)}&steamids=${steamid}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    const j = (await res.json()) as { response?: { players?: { personaname?: string; avatarfull?: string }[] } };
    const p = j.response?.players?.[0];
    return p?.personaname ? { name: p.personaname, avatar: p.avatarfull ?? null } : null;
  } catch {
    return null;
  }
}
