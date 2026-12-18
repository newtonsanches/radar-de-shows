import test from 'node:test';
import assert from 'node:assert/strict';
import { lerIdolos, urlBusca, artigoDoIdolo, registrarNoticia, arrumarNoticias } from '../coletor/idolos.mjs';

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
  assert.deepEqual(n.artistas['gilberto gil'].map((x) => x.link), ['https://a/3', 'https://a/1']);
});
