// Acesso ao Firestore pela API REST, com o token da conta de publicação (nenhuma chave guardada).
// Usado pela rotina de avisos e pela publicação. Não registra conteúdo no log: o log do GitHub é público.
export const BASE = 'https://firestore.googleapis.com/v1/projects/radaresss/databases/(default)/documents/';

export function ler(v = {}) {
  if ('mapValue' in v) return lerCampos(v.mapValue.fields);
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(ler);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('nullValue' in v) return null;
  return Object.values(v)[0];
}
export const lerCampos = (f = {}) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, ler(v)]));
export function escrever(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(escrever) } };
  if (typeof v === 'object') return { mapValue: { fields: escreverCampos(v) } };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  return { stringValue: String(v) };
}
export const escreverCampos = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, escrever(v)]));

export function criarBanco({ token, fetch = globalThis.fetch, base = BASE }) {
  const pedir = (caminho, op = {}) => fetch(base + caminho, { ...op, headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, signal: AbortSignal.timeout(30000) });
  const falha = (acao, colecao, r) => new Error(`${acao} em ${colecao}: erro ${r.status}`);
  return {
    async listar(colecao) {
      const docs = []; let pagina = '';
      do {
        const r = await pedir(`${colecao}?pageSize=300${pagina ? '&pageToken=' + encodeURIComponent(pagina) : ''}`);
        if (!r.ok) throw falha('leitura', colecao, r);
        const j = await r.json();
        for (const d of j.documents || []) docs.push({ id: d.name.split('/').pop(), dados: lerCampos(d.fields) });
        pagina = j.nextPageToken || '';
      } while (pagina);
      return docs;
    },
    async pegar(colecao, id) {
      const r = await pedir(`${colecao}/${id}`);
      if (r.status === 404) return null;
      if (!r.ok) throw falha('leitura', colecao, r);
      return lerCampos((await r.json()).fields);
    },
    async gravar(colecao, id, dados) {
      const r = await pedir(`${colecao}/${id}`, { method: 'PATCH', body: JSON.stringify({ fields: escreverCampos(dados) }) });
      if (!r.ok) throw falha('gravação', colecao, r);
    },
    // Só cria: devolve false se já existir.
    async criar(colecao, id, dados) {
      const r = await pedir(`${colecao}?documentId=${id}`, { method: 'POST', body: JSON.stringify({ fields: escreverCampos(dados) }) });
      if (r.status === 409) return false;
      if (!r.ok) throw falha('criação', colecao, r);
      return true;
    },
    async apagar(colecao, id) {
      const r = await pedir(`${colecao}/${id}`, { method: 'DELETE' });
      if (!r.ok && r.status !== 404) throw falha('exclusão', colecao, r);
    }
  };
}
