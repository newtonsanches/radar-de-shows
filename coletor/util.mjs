// Utilidades do coletor (sem dependências).

export const normalizar = (t) => String(t || '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

export const slug = (t) => normalizar(t).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const compacto = (t) => normalizar(t).replace(/[^a-z0-9]/g, '');

export function dominio(url) {
  try { return new URL(url).hostname.replace(/^www\./, '').toLowerCase(); } catch { return null; }
}

// O domínio pertence a algum da lista (aceita subdomínios: tickets.x.com -> x.com)
export const dominioNaLista = (dom, lista) => Boolean(dom) && lista.some((d) => dom === d || dom.endsWith('.' + d));

export const MESES = { janeiro: 1, fevereiro: 2, marco: 3, abril: 4, maio: 5, junho: 6, julho: 7, agosto: 8, setembro: 9, outubro: 10, novembro: 11, dezembro: 12 };

// "1 de fevereiro de 2027", "1º de fevereiro", "19 de março de 2027 (dia a confirmar)"
// anoPadrao: usado quando o texto não traz ano (devolve também anoDeduzido=true)
export function lerDataPt(texto, anoPadrao = null) {
  const m = normalizar(texto).match(/(\d{1,2})(?:o|º|°)?\s+de\s+(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)(?:\s+de\s+(\d{4}))?/);
  if (!m) return null;
  const ano = m[3] ? +m[3] : anoPadrao;
  if (!ano) return null;
  const iso = `${ano}-${String(MESES[m[2]]).padStart(2, '0')}-${String(+m[1]).padStart(2, '0')}`;
  return { iso, anoDeduzido: !m[3] };
}

export const decodificar = (t) => String(t || '')
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'");

export const semTags = (html) => decodificar(String(html || '').replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

export function links(html) {
  const out = [];
  for (const m of String(html || '').matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = decodificar(m[1]).trim();
    if (/^https?:\/\//i.test(href)) out.push({ href, texto: semTags(m[2]) });
  }
  return out;
}

// Cidades -> UF. Capitais e algumas cidades que recebem muitos shows.
export const CIDADE_UF = {
  'rio branco': 'AC', maceio: 'AL', macapa: 'AP', manaus: 'AM', salvador: 'BA', fortaleza: 'CE', brasilia: 'DF',
  vitoria: 'ES', goiania: 'GO', 'sao luis': 'MA', cuiaba: 'MT', 'campo grande': 'MS', 'belo horizonte': 'MG',
  belem: 'PA', 'joao pessoa': 'PB', curitiba: 'PR', recife: 'PE', teresina: 'PI', 'rio de janeiro': 'RJ', natal: 'RN',
  'porto alegre': 'RS', 'porto velho': 'RO', 'boa vista': 'RR', florianopolis: 'SC', 'sao paulo': 'SP', aracaju: 'SE',
  palmas: 'TO', campinas: 'SP', santos: 'SP', 'ribeirao preto': 'SP', 'sao jose dos campos': 'SP', sorocaba: 'SP',
  'santo andre': 'SP', 'sao bernardo do campo': 'SP', barueri: 'SP', jundiai: 'SP', niteroi: 'RJ', 'juiz de fora': 'MG',
  uberlandia: 'MG', joinville: 'SC', blumenau: 'SC', 'balneario camboriu': 'SC', londrina: 'PR', maringa: 'PR',
  'caxias do sul': 'RS', 'feira de santana': 'BA', 'campina grande': 'PB', olinda: 'PE'
};
export const ufDaCidade = (cidade) => CIDADE_UF[normalizar(cidade)] || null;

// seguir=false: lê o corpo da própria resposta 3xx (a Billboard Brasil manda o feed assim).
export async function buscarTexto(url, { timeoutMs = 25000, seguir = true } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: ctrl.signal, redirect: seguir ? 'follow' : 'manual', headers: {
      'User-Agent': 'RadarDeShows/0.2 (+leitor de feeds; uso pessoal)',
      Accept: 'text/html,application/xhtml+xml,application/rss+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'pt-BR,pt;q=0.9'
    } });
    const texto = await r.text();
    const ok = r.ok || (!seguir && r.status >= 300 && r.status < 400 && /<rss\b|<feed\b/i.test(texto.slice(0, 2000)));
    return { ok, status: r.status, texto, bloqueado: r.status === 403 || r.status === 429 || /"response"\s*:\s*"block"/.test(texto.slice(0, 200)) };
  } catch (e) {
    return { ok: false, status: 0, texto: '', erro: e.name === 'AbortError' ? 'tempo esgotado' : e.message, bloqueado: false };
  } finally { clearTimeout(t); }
}
