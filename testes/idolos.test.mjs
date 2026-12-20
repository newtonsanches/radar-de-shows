import test from 'node:test';
import assert from 'node:assert/strict';
import { lerIdolos, urlBusca, artigoDoIdolo, registrarNoticia, arrumarNoticias, juntarItens, idNoticia } from '../coletor/idolos.mjs';

const AGORA = new Date('2026-12-18T12:00:00Z');
const item = (titulo, texto = '', publicado = '2026-12-04T16:00:00Z', link = 'https://x/' + titulo.length) => ({ titulo, texto, publicado, link, categorias: [], links: [] });

test('lista de ídolos: separa, limpa e não repete (acento e maiúscula não importam)', () => {
  assert.deepEqual(lerIdolos('Gilberto Gil, gilberto gil;  Iron   Maiden\nCaetano Veloso\n,x'), ['Gilberto Gil', 'Iron Maiden', 'Caetano Veloso']);
  assert.deepEqual(lerIdolos(''), []);
});

test('busca no WordPress pelo nome', () => {
  assert.equal(urlBusca({ url: 'https://billboard.com.br/feed/' }, 'Gilberto Gil'), 'https://billboard.com.br/?s=Gilberto%20Gil&feed=rss2');
});

test('artigo do ídolo: nome no título e assunto de show; antigo demais fica de fora', () => {
  // título sem a palavra "show", mas o texto fala de venda de ingresso com data: conta
  assert.ok(artigoDoIdolo(item('Gilberto Gil é anunciado como headliner do Planeta Brasil 2027',
    'O festival abre a venda geral de passaportes no dia 10 de dezembro, pelo site da Ticketmaster.'), 'Gilberto Gil', AGORA));
  assert.ok(artigoDoIdolo(item('ARVO Festival 2027 anuncia Gilberto Gil'), 'gilberto gil', AGORA));
  assert.equal(artigoDoIdolo(item('Gilberto Gil recebe título de Doutor Honoris Causa'), 'Gilberto Gil', AGORA), false); // não é show
  assert.equal(artigoDoIdolo(item('Show de Caetano Veloso em SP'), 'Gilberto Gil', AGORA), false);                       // outro artista
  assert.equal(artigoDoIdolo(item('ARVO Festival anuncia Gilberto Gil', '', '2024-11-01T00:00:00Z'), 'Gilberto Gil', AGORA), false); // velho
});

test('notícias: sem repetir link nem a mesma matéria com outro link; guarda as mais novas', () => {
  const n = { artistas: {} };
  assert.ok(registrarNoticia(n, 'Gilberto Gil', item('ARVO Festival anuncia Gilberto Gil', '', '2026-11-10T00:00:00Z', 'https://a/1'), 'Billboard Brasil'));
  assert.equal(registrarNoticia(n, 'gilberto gil', item('ARVO Festival anuncia Gilberto Gil', '', '2026-11-10T00:00:00Z', 'https://a/2'), 'Billboard Brasil'), false);
  registrarNoticia(n, 'Gilberto Gil', item('Planeta Brasil anuncia Gilberto Gil', '', '2026-12-04T00:00:00Z', 'https://a/3'), 'TMDQA');
  registrarNoticia(n, 'Gilberto Gil', item('Festival antigo com Gilberto Gil', '', '2025-01-01T00:00:00Z', 'https://a/4'), 'TMDQA');
  arrumarNoticias(n, AGORA);
  assert.deepEqual(n.artistas['gilbertogil'].itens.map((x) => x.link), ['https://a/3', 'https://a/1']);
  assert.equal(n.artistas['gilbertogil'].nome, 'Gilberto Gil');
});

test('notícias no banco: id não revela o nome e junta com o que já havia', () => {
  assert.equal(idNoticia('Gilberto Gil'), idNoticia('  gilberto  GIL '));
  assert.match(idNoticia('Gilberto Gil'), /^[0-9a-f]{64}$/);
  const velhos = [{ titulo: 'A', link: 'https://a/1', publicado: '2026-11-01T00:00:00Z' }, { titulo: 'B', link: 'https://a/2', publicado: '2026-10-01T00:00:00Z' }];
  const novos = [{ titulo: 'C', link: 'https://a/3', publicado: '2026-12-01T00:00:00Z' }, { titulo: 'A', link: 'https://a/9', publicado: '2026-11-01T00:00:00Z' }];
  assert.deepEqual(juntarItens(velhos, novos, AGORA).map((x) => x.link), ['https://a/3', 'https://a/9', 'https://a/2']);
});

test('envio ao banco: lê o que havia, junta e grava sem o nome em claro', async () => {
  const { enviarNoticias } = await import('../coletor/enviar-noticias.mjs');
  const banco = new Map([[idNoticia('Gilberto Gil'), { fields: { json: { stringValue: JSON.stringify([{ titulo: 'Velha', link: 'https://a/1', publicado: '2026-11-01T00:00:00Z' }]) } } }]]);
  const chamadas = [];
  const fetch = async (url, o = {}) => {
    const id = url.split('/').pop(); chamadas.push([o.method || 'GET', id, o.headers.authorization]);
    if (o.method === 'PATCH') { banco.set(id, JSON.parse(o.body)); return { ok: true }; }
    return banco.has(id) ? { ok: true, json: async () => banco.get(id) } : { ok: false, status: 404 };
  };
  const artistas = [{ nome: 'Gilberto Gil', itens: [{ titulo: 'Nova', link: 'https://a/2', publicado: '2026-12-10T00:00:00Z' }] }, { nome: 'Caetano', itens: [{ titulo: 'X', link: 'https://b/1' }] }];
  const r = await enviarNoticias({ artistas, token: 'tok', fetch, agora: AGORA });
  assert.deepEqual(r, { enviados: 2, erros: 0 });
  assert.deepEqual(JSON.parse(banco.get(idNoticia('Gilberto Gil')).fields.json.stringValue).map((x) => x.link), ['https://a/2', 'https://a/1']);
  assert.ok(chamadas.every(([, id, aut]) => /^[0-9a-f]{64}$/.test(id) && aut === 'Bearer tok'));
  assert.ok(![...banco.values()].some((d) => JSON.stringify(d).includes('Gilberto')), 'nome não vai para o banco');
});
