// Busca por ídolo: além de ler o feed do dia, a varredura procura cada ídolo pelo nome nas fontes que têm busca
// (feed de busca do WordPress: /?s=nome&feed=rss2). Assim acha anúncios antigos que já saíram do feed normal,
// e cobre estilos que as fontes de rock não cobrem (ex.: MPB).
// As notícias achadas vão para data/noticias.json (só título, link e fonte; nunca viram link de compra).
import { normalizar } from './util.mjs';
import { artigoRelevante } from './leitores.mjs';

export const LIMITE_IDOLOS = 40;
export const DIAS_NOTICIA = 365;

// Ídolos a procurar: variável RADAR_IDOLOS (separados por vírgula, ponto e vírgula ou linha)
// e o arquivo RADAR_IDOLOS_ARQUIVO (gerado pela varredura a partir do banco da nuvem, nunca gravado no repositório).
export function lerIdolos(texto = '') {
  const vistos = new Map();
  for (const bruto of String(texto).split(/[,;\n]/)) {
    const nome = bruto.trim().replace(/\s+/g, ' ');
    if (nome.length >= 2 && nome.length <= 80 && !vistos.has(normalizar(nome))) vistos.set(normalizar(nome), nome);
  }
  return [...vistos.values()].slice(0, LIMITE_IDOLOS);
}

export function urlBusca(fonte, idolo) {
  const u = new URL(fonte.url);
  return `${u.origin}/?s=${encodeURIComponent(idolo)}&feed=rss2`;
}

// Artigo é do ídolo quando o nome aparece no título (ou na abertura do texto) e o assunto é show/venda.
export function artigoDoIdolo(item, idolo, agora = new Date()) {
  const n = normalizar(idolo);
  if (!n) return false;
  if (item.publicado && (agora - new Date(item.publicado)) / 864e5 > DIAS_NOTICIA) return false;
  const noTitulo = normalizar(item.titulo).includes(n);
  const naAbertura = normalizar(item.texto.slice(0, 600)).includes(n);
  return (noTitulo || naAbertura) && artigoRelevante(item);
}

export function registrarNoticia(noticias, idolo, item, fonteNome) {
  const k = normalizar(idolo);
  const lista = (noticias.artistas[k] ||= []);
  if (lista.some((x) => x.link === item.link || normalizar(x.titulo) === normalizar(item.titulo))) return false; // a mesma matéria às vezes sai com 2 links
  lista.push({ titulo: item.titulo.slice(0, 200), link: item.link, fonte: fonteNome, publicado: item.publicado });
  return true;
}

export function arrumarNoticias(noticias, agora = new Date()) {
  for (const [k, lista] of Object.entries(noticias.artistas)) {
    const boas = lista.filter((x) => !x.publicado || (agora - new Date(x.publicado)) / 864e5 <= DIAS_NOTICIA)
      .sort((a, b) => String(b.publicado).localeCompare(String(a.publicado))).slice(0, 8);
    if (boas.length) noticias.artistas[k] = boas; else delete noticias.artistas[k];
  }
  return noticias;
}
