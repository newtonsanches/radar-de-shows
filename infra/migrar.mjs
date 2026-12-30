// Mudança de projeto (26/12/2026): traz do codex-51797 para o Radares (radaresss) os dados do Radar de Shows.
// - usuarios/{uid} de lá vira shows_migracao/{SHA-256 do e-mail} aqui (só na 1ª vez): as contas de login são outras no projeto novo
//   (outro uid), então as regras do banco só mostram a cópia a quem entrar com o mesmo e-mail verificado (js/nuvem.js).
// - noticias/{id} vai para shows_noticias/{id}, só se ainda não existir aqui (a varredura nova não é sobrescrita).
// Nada é apagado no projeto anterior. O log não mostra e-mails nem nomes (o log do GitHub é público).
// Uso (publicar.yml): RADAR_TOKEN_ANTIGO=<token codex-51797> RADAR_TOKEN_NOVO=<token radaresss> node infra/migrar.mjs
import crypto from 'node:crypto';

const raiz = (projeto, banco) => `https://firestore.googleapis.com/v1/projects/${projeto}/databases/${banco}/documents/`;
export const idMigracao = (email) => crypto.createHash('sha256').update(String(email || '').trim().toLowerCase()).digest('hex');

async function listar(fetch, base, colecao, token) {
  const docs = [];
  let pagina = '';
  do {
    const r = await fetch(`${base}${colecao}?pageSize=300${pagina ? '&pageToken=' + encodeURIComponent(pagina) : ''}`, { headers: { authorization: 'Bearer ' + token } });
    if (!r.ok) throw new Error(`leitura de ${colecao}: ${r.status}`);
    const j = await r.json();
    docs.push(...(j.documents || []));
    pagina = j.nextPageToken || '';
  } while (pagina);
  return docs;
}

export async function migrar({ tokenAntigo, tokenNovo, fetch = globalThis.fetch, antigo = 'codex-51797', novo = 'radaresss' }) {
  const de = raiz(antigo, 'radar-de-shows'), para = raiz(novo, '(default)');
  const cab = { authorization: 'Bearer ' + tokenNovo, 'content-type': 'application/json' };
  const r = { perfis: 0, perfisJaExistiam: 0, perfisSemEmail: 0, noticias: 0, noticiasJaExistiam: 0, erros: 0 };

  for (const d of await listar(fetch, de, 'usuarios', tokenAntigo)) {
    const email = d.fields?.email?.stringValue;
    if (!email) { r.perfisSemEmail++; continue; }
    // Só cria: se já existe (copiado antes ou já entregue, com a marca "trazido"), não mexe.
    const p = await fetch(para + 'shows_migracao?documentId=' + idMigracao(email), { method: 'POST', headers: cab, body: JSON.stringify({ fields: d.fields }) });
    if (p.ok) r.perfis++; else if (p.status === 409) r.perfisJaExistiam++; else r.erros++;
  }
  for (const d of await listar(fetch, de, 'noticias', tokenAntigo)) {
    const id = d.name.split('/').pop();
    const p = await fetch(para + 'shows_noticias?documentId=' + id, { method: 'POST', headers: cab, body: JSON.stringify({ fields: d.fields }) });
    if (p.ok) r.noticias++; else if (p.status === 409) r.noticiasJaExistiam++; else r.erros++;
  }
  return r;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const tokenAntigo = process.env.RADAR_TOKEN_ANTIGO, tokenNovo = process.env.RADAR_TOKEN_NOVO;
  if (!tokenAntigo || !tokenNovo) { console.error('Faltam RADAR_TOKEN_ANTIGO e RADAR_TOKEN_NOVO.'); process.exit(1); }
  const r = await migrar({ tokenAntigo, tokenNovo });
  console.log(`Perfis copiados agora: ${r.perfis} (já copiados antes: ${r.perfisJaExistiam})` + (r.perfisSemEmail ? ` · sem e-mail, ignorados: ${r.perfisSemEmail}` : '')
    + ` · notícias copiadas: ${r.noticias} (já existiam: ${r.noticiasJaExistiam})` + (r.erros ? ` · erros: ${r.erros}` : ''));
  if (r.erros) process.exit(1);
}
