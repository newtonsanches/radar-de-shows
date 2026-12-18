// Sugestões de grafia para ídolos: evita "Gilbeto Gil", "Iron Maden" etc.
// 1º os artistas que já estão no Radar (têm show); 2º o catálogo de música da Apple (iTunes Search, grátis, sem chave);
// se ele falhar, o MusicBrainz (base aberta de música). Nada é inventado: só nomes que vieram dessas fontes.
import { normalizar } from './recomendar.js';

const ITUNES = 'https://itunes.apple.com/search';
const MUSICBRAINZ = 'https://musicbrainz.org/ws/2/artist/';

export function doRadar(termo, shows = [], limite = 4) {
  const t = normalizar(termo);
  if (t.length < 2) return [];
  const nomes = new Map();
  for (const s of shows) for (const n of [s.artista, ...(s.artistas_extras || [])]) if (n && normalizar(n).includes(t)) nomes.set(normalizar(n), n);
  return [...nomes.values()].sort((a, b) => normalizar(a).indexOf(t) - normalizar(b).indexOf(t) || a.length - b.length)
    .slice(0, limite).map((nome) => ({ nome, origem: 'tem show no Radar' }));
}

export async function doCatalogo(termo, { f = fetch, limite = 6 } = {}) {
  const t = String(termo || '').trim();
  if (t.length < 3) return [];
  try {
    const r = await f(`${ITUNES}?term=${encodeURIComponent(t)}&entity=musicArtist&limit=${limite}&country=BR`);
    if (!r.ok) throw new Error('itunes ' + r.status);
    const j = await r.json();
    return unicos((j.results || []).map((a) => ({ nome: a.artistName, origem: a.primaryGenreName || 'catálogo de música' })));
  } catch {
    try {
      const r = await f(`${MUSICBRAINZ}?query=${encodeURIComponent('artist:' + t)}&fmt=json&limit=${limite}`);
      if (!r.ok) return [];
      const j = await r.json();
      return unicos((j.artists || []).filter((a) => (a.score || 0) >= 60).map((a) => ({ nome: a.name, origem: [a.country, a.disambiguation].filter(Boolean).join(' · ') || 'MusicBrainz' })));
    } catch { return []; }
  }
}

function unicos(lista) {
  const vistos = new Set();
  return lista.filter((a) => a.nome && !vistos.has(normalizar(a.nome)) && vistos.add(normalizar(a.nome)));
}

// Junta as duas listas sem repetir; o que tem show no Radar vem primeiro.
export function juntar(radar, catalogo, limite = 7) {
  return unicos([...radar, ...catalogo]).slice(0, limite);
}

// Nome a gravar: se o digitado bate (sem acento/maiúscula) com uma sugestão, usa a grafia da sugestão.
export function grafiaCerta(digitado, sugestoes) {
  const n = normalizar(digitado);
  return sugestoes.find((s) => normalizar(s.nome) === n)?.nome || String(digitado).trim();
}
