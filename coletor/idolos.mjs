// Busca por ídolo: além de ler o feed do dia, a varredura procura cada ídolo pelo nome nas fontes que têm busca
// (feed de busca do WordPress: /?s=nome&feed=rss2). Assim acha anúncios antigos que já saíram do feed normal,
// e cobre estilos que as fontes de rock não cobrem (ex.: MPB).
// As notícias achadas NÃO vão para o repositório (revelariam os ídolos de quem usa): vão para um arquivo
// temporário e depois para o banco (noticias/{id}, id = idNoticia(nome)). Só título, link e fonte; nunca viram link de compra.
import { createHash } from 'node:crypto';
import { normalizar, compacto } from './util.mjs';
import { artigoRelevante } from './leitores.mjs';

export const LIMITE_IDOLOS = 80;
export const MAX_NOTICIAS = 8;

// Id do documento no banco: SHA-256 do nome só com letras e números (o app calcula igual em js/nuvem.js).
export const idNoticia = (nome) => createHash('sha256').update(compacto(nome)).digest('hex');
export const DIAS_NOTICIA = 365;

// Ídolos a procurar: os cadastrados no app, no arquivo RADAR_IDOLOS_ARQUIVO (um por linha, vírgula ou ponto e vírgula), (gerado pela varredura a partir do banco da nuvem, nunca gravado no repositório).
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
  const k = compacto(idolo);
  const a = (noticias.artistas[k] ||= { nome: idolo, itens: [] });
  if (a.itens.some((x) => x.link === item.link || normalizar(x.titulo) === normalizar(item.titulo))) return false; // a mesma matéria às vezes sai com 2 links
  a.itens.push({ titulo: item.titulo.slice(0, 200), link: item.link, fonte: fonteNome, publicado: item.publicado });
  return true;
}

// Junta as listas (a do banco com a nova), sem repetir, tira as velhas e fica com as mais novas.
export function juntarItens(antigos, novos, agora = new Date()) {
  const lista = [];
  for (const x of [...(novos || []), ...(antigos || [])]) {
    if (!x || !x.link || lista.some((y) => y.link === x.link || normalizar(y.titulo) === normalizar(x.titulo))) continue;
    if (x.publicado && (agora - new Date(x.publicado)) / 864e5 > DIAS_NOTICIA) continue;
    lista.push(x);
  }
  return lista.sort((a, b) => String(b.publicado).localeCompare(String(a.publicado))).slice(0, MAX_NOTICIAS);
}

export function arrumarNoticias(noticias, agora = new Date()) {
  for (const [k, a] of Object.entries(noticias.artistas)) {
    a.itens = juntarItens([], a.itens, agora);
    if (!a.itens.length) delete noticias.artistas[k];
  }
  return noticias;
}
