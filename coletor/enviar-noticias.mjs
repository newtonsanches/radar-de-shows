// Leva as notícias por ídolo da varredura para o banco (Firestore do projeto Radares, coleção shows_noticias).
// Nada disso vai para o repositório: o id do documento é o SHA-256 do nome, sem o nome em claro,
// e as regras só deixam ler um documento por vez (quem não sabe o nome não descobre os ídolos).
// Uso: RADAR_TOKEN_GOOGLE=<token> node coletor/enviar-noticias.mjs [arquivo]
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { idNoticia, juntarItens } from './idolos.mjs';

const BASE = `https://firestore.googleapis.com/v1/projects/${process.env.RADAR_PROJETO || 'radaresss'}/databases/(default)/documents/shows_noticias/`;

export async function enviarNoticias({ artistas, token, fetch = globalThis.fetch, agora = new Date(), base = BASE }) {
  const cab = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
  const r = { enviados: 0, erros: 0 };
  for (const a of artistas || []) {
    const url = base + idNoticia(a.nome);
    try {
      let antigos = [];
      const g = await fetch(url, { headers: cab });
      if (g.ok) { try { antigos = JSON.parse((await g.json()).fields?.json?.stringValue || '[]'); } catch { antigos = []; } }
      else if (g.status !== 404) throw new Error('leitura ' + g.status);
      const itens = juntarItens(antigos, a.itens, agora);
      const corpo = { fields: { json: { stringValue: JSON.stringify(itens) }, atualizadoEm: { stringValue: agora.toISOString() } } };
      const p = await fetch(url, { method: 'PATCH', headers: cab, body: JSON.stringify(corpo) });
      if (!p.ok) throw new Error('gravação ' + p.status);
      r.enviados++;
    } catch { r.erros++; } // não registra o nome no log: o log do GitHub é público
  }
  return r;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const arquivo = process.argv[2] || process.env.RADAR_NOTICIAS_ARQUIVO || join(tmpdir(), 'radar-noticias.json');
  const token = process.env.RADAR_TOKEN_GOOGLE;
  if (!token) { console.log('Sem acesso ao banco: notícias não enviadas.'); process.exit(0); }
  let dados = { artistas: [] };
  try { dados = JSON.parse(await readFile(arquivo, 'utf8')); } catch { console.log('Sem arquivo de notícias.'); process.exit(0); }
  const r = await enviarNoticias({ artistas: dados.artistas, token });
  console.log(`Notícias por ídolo no banco: ${r.enviados} ídolos atualizados, ${r.erros} erros.`);
}
