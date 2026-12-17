// Leitores de fonte: transformam páginas e feeds em "fatos" sobre shows.
// Um fato nunca vira link de compra se não vier de um domínio oficial de venda.
import { normalizar, compacto, decodificar, semTags, links, lerDataPt, ufDaCidade, dominio, dominioNaLista } from './util.mjs';

// ---------- RSS (imprensa) ----------
export function lerRss(xml) {
  return [...String(xml).matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].map(([, it]) => {
    const tag = (n) => { const m = it.match(new RegExp(`<${n}\\b[^>]*>([\\s\\S]*?)<\\/${n}>`, 'i')); return m ? decodificar(m[1]).trim() : ''; };
    const conteudo = tag('content:encoded') || tag('description');
    return {
      titulo: semTags(tag('title')),
      link: tag('link'),
      publicado: tag('pubDate') ? new Date(tag('pubDate')).toISOString() : null,
      categorias: [...it.matchAll(/<category\b[^>]*>([\s\S]*?)<\/category>/gi)].map((m) => semTags(decodificar(m[1]))),
      html: conteudo,
      texto: semTags(conteudo),
      links: links(conteudo)
    };
  });
}

// Trecho de até 240 caracteres em volta da palavra-chave (tira lixo como "Clique p/ ..." do começo da frase)
function trecho(frase, chave) {
  const i = Math.max(0, normalizar(frase).indexOf(chave));
  const ini = Math.max(0, i - 60);
  return (ini ? '…' : '') + frase.slice(ini, ini + 240).trim() + (frase.length > ini + 240 ? '…' : '');
}

const RELEVANTE = /\b(shows?|turn[eê]s?|pr[eé]-?vendas?|ingressos?|apresenta[cç](ao|oes|ão|ões)|festival|cancelad[oa]s?|adiad[oa]s?|data extra|show extra|venda geral|no brasil)\b/i;
// Relevante: título fala de show/venda, ou o corpo traz venda de ingresso junto com uma data.
export const artigoRelevante = (item) => RELEVANTE.test(normalizar(item.titulo))
  || (/ingresso|pre-?venda|venda geral|bilheteria/.test(normalizar(item.texto)) && Boolean(lerDataPt(item.texto, 2000)));

// Sem IA: só o que dá para afirmar com segurança.
// - cancelamento: frase com "cancelad" + cidade de um show conhecido do artista
// - mudança de local/data: vira ALERTA para conferir (não altera o show)
// - link oficial: link de ticketeira cujo caminho contém o nome do artista
export function fatosHeuristicos(item, showsConhecidos, ticketeiras, fonteId) {
  const fatos = [];
  const titulo = normalizar(item.titulo);
  const frases = item.texto.split(/(?<=[.!?;])\s+/).map((f) => ({ bruto: f, n: normalizar(f) }));
  const artistas = [...new Set(showsConhecidos.map((s) => s.artista))].filter((a) => {
    const n = normalizar(a);
    return n.length >= 3 && (titulo.includes(n) || item.categorias.some((c) => normalizar(c) === n));
  });

  for (const artista of artistas) {
    const doArtista = showsConhecidos.filter((s) => s.artista === artista);
    const cidades = [...new Set(doArtista.map((s) => s.cidade))];
    for (const f of frases) {
      const presentes = cidades.filter((c) => f.n.includes(normalizar(c)));
      if (!presentes.length) continue;
      const data = lerDataPt(f.bruto, null)?.iso || null;
      // Cada palavra-chave vale para a cidade mais próxima dela na frase
      // Prefere "<palavra-chave> em <cidade>" (cidade logo depois); senão, a cidade mais próxima antes ou depois.
      const maisProxima = (re) => {
        const m = f.n.match(re); if (!m) return null;
        const fim = m.index + m[0].length;
        const depois = presentes.find((c) => { const i = f.n.indexOf(normalizar(c), fim); return i >= 0 && i - fim <= 25; });
        if (depois) return depois;
        return presentes.map((c) => {
          const i = f.n.indexOf(normalizar(c));
          return { c, d: i < m.index ? m.index - (i + normalizar(c).length) : i - fim };
        }).sort((a, b) => a.d - b.d)[0].c;
      };
      const cancelada = maisProxima(/cancelad[oa]s?/);
      const mudouLocal = maisProxima(/mudanca de local|novo local|troca de local|em vez d[oe]|mudou de local/);
      const mudouData = maisProxima(/adiad[oa]|nova data|remarcad[oa]/);
      if (cancelada) fatos.push({ tipo: 'cancelamento', artista, cidade: cancelada, data, trecho: trecho(f.bruto, 'cancelad'), fonte: fonteId, fonte_url: item.link });
      if (mudouLocal && mudouLocal !== cancelada) fatos.push({ tipo: 'alerta', alerta: 'mudanca_local', artista, cidade: mudouLocal, data, trecho: trecho(f.bruto, normalizar(mudouLocal)), fonte: fonteId, fonte_url: item.link });
      if (mudouData && mudouData !== cancelada) fatos.push({ tipo: 'alerta', alerta: 'mudanca_data', artista, cidade: mudouData, data, trecho: trecho(f.bruto, normalizar(mudouData)), fonte: fonteId, fonte_url: item.link });
    }

    const nomeCompacto = compacto(artista);
    for (const l of item.links) {
      const dom = dominio(l.href);
      if (!dominioNaLista(dom, ticketeiras)) continue;
      const caminho = compacto(new URL(l.href).pathname);
      if (nomeCompacto.length >= 4 && caminho.includes(nomeCompacto)) {
        fatos.push({ tipo: 'link_oficial', artista, url_oficial: l.href, fonte: fonteId, fonte_url: item.link });
      }
    }
  }
  return fatos;
}

// ---------- Tabela do agregador (prevenda2027) ----------
const SITUACAO = [[/esgotad/, 'esgotado'], [/em breve/, 'em-breve'], [/cancelad/, 'cancelado'], [/venda geral aberta|a venda|à venda/, 'a-venda']];

export function lerTabelaAgregador(html, fonteId, urlPagina) {
  const fatos = [];
  for (const [, linha] of String(html).matchAll(/<tr>([\s\S]*?)<\/tr>/gi)) {
    const cel = [...linha.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1]);
    if (cel.length < 5) continue;
    const data = lerDataPt(semTags(cel[0]));
    const artista = semTags(cel[1]);
    const [cidade, ...resto] = semTags(cel[2]).split('·').map((x) => x.trim());
    if (!data || !artista || !cidade) continue;
    const sit = normalizar(semTags(cel[4]));
    // "Charli XCX (Lollapalooza Brasil 2027)" -> atração dentro de um festival
    const fest = artista.match(/^(.+?)\s*\(\s*([^)]*(festival|lollapalooza|rock in rio|the town|open air|fest\b)[^)]*)\)\s*$/i);
    fatos.push({
      tipo: 'show', artista: fest ? fest[2].trim() : artista, ...(fest ? { festival: true, atracao: fest[1].trim() } : {}), cidade, uf: ufDaCidade(cidade), local: resto.join(' · ') || null, data: data.iso,
      dia_a_confirmar: /a confirmar/i.test(semTags(cel[0])),
      vendas_texto: semTags(cel[3]) || null,
      situacao: (SITUACAO.find(([re]) => re.test(sit)) || [null, null])[1],
      fonte: fonteId, fonte_url: urlPagina
    });
  }
  return fatos;
}

// ---------- Descoberta de fontes ----------
const IGNORAR = ['instagram.com', 'facebook.com', 'twitter.com', 'x.com', 'youtube.com', 'youtu.be', 'tiktok.com', 'spotify.com', 'open.spotify.com',
  'whatsapp.com', 'wa.me', 'bsky.app', 'threads.net', 'wikipedia.org', 'music.apple.com', 'deezer.com', 'google.com', 'linktr.ee', 'amazon.com.br'];
const PARECE_VENDA = /(ingresso|ticket|bilhete|evento|\/e\/|\/event)/i;
const TEXTO_VENDA = /(ingresso|compre|venda|bilheteria|tickets?)/i;

// Conta domínios externos citados em artigos relevantes. Devolve candidatos a ticketeira e a site de notícias.
export function descobrirDominios(item, conhecidos, dominioDaFonte) {
  const achados = [];
  for (const l of item.links) {
    const dom = dominio(l.href);
    if (!dom || dom === dominioDaFonte || dominioNaLista(dom, conhecidos) || dominioNaLista(dom, IGNORAR)) continue;
    const venda = PARECE_VENDA.test(l.href) || TEXTO_VENDA.test(l.texto);
    achados.push({ dominio: dom, tipo: venda ? 'ticketeira' : 'imprensa', exemplo: l.href });
  }
  return achados;
}

export function feedDaPagina(html, base) {
  const m = String(html).match(/<link\b[^>]*type=["']application\/(?:rss|atom)\+xml["'][^>]*>/i);
  if (!m) return null;
  const href = m[0].match(/href=["']([^"']+)["']/i)?.[1];
  try { return href ? new URL(decodificar(href), base).href : null; } catch { return null; }
}
