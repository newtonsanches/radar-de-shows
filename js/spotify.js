// Importar ídolos do Spotify (Fase 2b). Login PKCE direto no navegador, sem servidor e sem segredo.
// Exige um "app" no painel de desenvolvedor do Spotify (Client ID, que não é segredo).
// Desde 2026 o modo de desenvolvimento do Spotify exige que o dono do app tenha Premium e limita a 5 usuários
// cadastrados em "User Management" (guia oficial de migração de fevereiro de 2026).
const ESCOPOS = 'user-top-read user-follow-read';
const CHAVE = 'radar-de-shows.spotify';

export const redirecionamento = () => location.origin + location.pathname;

const aleatorio = (n) => { const a = new Uint8Array(n); crypto.getRandomValues(a); return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
async function desafio(v) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v));
  return btoa(String.fromCharCode(...new Uint8Array(h))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function conectarSpotify(clientId) {
  const verificador = aleatorio(48);
  const state = aleatorio(12);
  sessionStorage.setItem(CHAVE, JSON.stringify({ verificador, state, clientId }));
  const q = new URLSearchParams({ client_id: clientId, response_type: 'code', redirect_uri: redirecionamento(), code_challenge_method: 'S256', code_challenge: await desafio(verificador), scope: ESCOPOS, state });
  location.href = 'https://accounts.spotify.com/authorize?' + q;
}

// Na volta do Spotify: troca o código pelo token e lê os artistas mais ouvidos e seguidos.
export async function voltaDoSpotify() {
  const u = new URL(location.href);
  const code = u.searchParams.get('code'); const state = u.searchParams.get('state'); const erro = u.searchParams.get('error');
  const salvo = JSON.parse(sessionStorage.getItem(CHAVE) || 'null');
  if (!salvo || (!code && !erro) || state !== salvo.state) return null;
  sessionStorage.removeItem(CHAVE);
  history.replaceState(null, '', redirecionamento());
  if (erro) throw new Error(erro === 'access_denied' ? 'Você não autorizou no Spotify.' : 'Spotify: ' + erro);
  const r = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirecionamento(), client_id: salvo.clientId, code_verifier: salvo.verificador })
  });
  const t = await r.json().catch(() => ({}));
  if (!r.ok || !t.access_token) throw new Error('Spotify recusou o login: ' + (t.error_description || t.error || r.status));
  const get = async (url) => {
    const x = await fetch(url, { headers: { authorization: 'Bearer ' + t.access_token } });
    if (x.status === 403) throw new Error('O Spotify recusou (403). No modo de desenvolvimento, a sua conta precisa estar em "User Management" do app e o dono do app precisa ter Premium.');
    if (!x.ok) throw new Error('Spotify respondeu ' + x.status);
    return x.json();
  };
  const top = await get('https://api.spotify.com/v1/me/top/artists?limit=50&time_range=medium_term').catch((e) => ({ erro: e }));
  const seg = await get('https://api.spotify.com/v1/me/following?type=artist&limit=50').catch((e) => ({ erro: e }));
  if (top.erro && seg.erro) throw top.erro;
  const nomes = new Map();
  for (const a of top.items || []) nomes.set(a.name, 'mais ouvido');
  for (const a of seg.artists?.items || []) if (!nomes.has(a.name)) nomes.set(a.name, 'você segue');
  return [...nomes].map(([nome, origem]) => ({ nome, origem }));
}
