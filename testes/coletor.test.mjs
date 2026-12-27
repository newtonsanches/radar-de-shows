import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lerDataPt, dominioNaLista, ufDaCidade } from '../coletor/util.mjs';
import { lerRss, artigoRelevante, fatosHeuristicos, lerTabelaAgregador, descobrirDominios, feedDaPagina } from '../coletor/leitores.mjs';
import { fundir, mesmoArtista, linkOficial } from '../coletor/fundir.mjs';
import { aprenderDominios, atualizarSaudeFonte, confiancaFonte, prioridadeLeitura, marcaLink, soMarcas } from '../coletor/varrer.mjs';
import { extrairFatos, usarClienteDeTeste } from '../coletor/ia.mjs';

const OFICIAIS = ['eventim.com.br', 'ticketmaster.com.br', 'clubedoingresso.com'];
const AGORA = '2026-12-17T19:00:00.000Z';

// RSS no mesmo formato do WordPress (texto escrito para o teste, imitando os casos reais)
const RSS = `<rss><channel>
<item><title>Show do Rush em Brasília é cancelado; Belo Horizonte passa por mudança de local</title>
<link>https://exemplo.com/rush</link><pubDate>Wed, 16 Dec 2026 18:17:48 +0000</pubDate>
<category><![CDATA[Notícias]]></category><category><![CDATA[Rush]]></category>
<content:encoded><![CDATA[<p>O último show da turnê, em Brasília, foi cancelado. A apresentação seria em 4 de fevereiro.</p>
<p>Além disso, a performance em Belo Horizonte sofreu uma mudança de local.</p>
<p>Não houve explicação para o cancelamento em Brasília ou a mudança de local em Belo Horizonte.</p>]]></content:encoded></item>
<item><title>Alanis Morissette confirma show extra em São Paulo</title><link>https://exemplo.com/alanis</link>
<pubDate>Wed, 16 Dec 2026 21:12:22 +0000</pubDate><category><![CDATA[Alanis Morissette]]></category>
<content:encoded><![CDATA[<p>Venda pelo site <a href="https://www.eventim.com.br/">Eventim</a>: <a href="http://eventim.com.br/AlanisMorissette">eventim.com.br/AlanisMorissette</a>. Outro show: <a href="http://eventim.com.br/somos90">somos90</a>.
Fonte: <a href="https://novaticketeira.com.br/evento/abc">ingressos</a>.</p>]]></content:encoded></item>
<item><title>Guitarrista lança disco novo</title><link>https://exemplo.com/disco</link><content:encoded><![CDATA[<p>Sem show.</p>]]></content:encoded></item>
</channel></rss>`;

const TABELA = `<table><tbody>
<tr><td>1 de fevereiro de 2027</td><td><a href="/x">Rush</a></td><td>Belo Horizonte · Mineirão</td><td>Pré-venda Itaú — encerrada</td><td><span>À venda</span></td></tr>
<tr><td>9 de janeiro de 2027</td><td>Dominguinho (João Gomes, Mestrinho &amp; Jota.pê)</td><td>Florianópolis · Arena Opus</td><td>Datas de venda não publicadas</td><td>Venda em breve</td></tr>
<tr><td>19 de março de 2027 (dia a confirmar)</td><td>The Killers (Lollapalooza Brasil 2027)</td><td>São Paulo · Autódromo de Interlagos</td><td>—</td><td>À venda</td></tr>
<tr><td>20 de março de 2027</td><td>Artista Novo (Lollapalooza Brasil 2027)</td><td>São Paulo · Autódromo de Interlagos</td><td>—</td><td>À venda</td></tr>
<tr><td>4 de setembro de 2027</td><td>Slipknot (The Town 2027)</td><td>São Paulo · Autódromo de Interlagos</td><td>—</td><td>Venda em breve</td></tr>
<tr><td>5 de maio de 2027</td><td>Banda Nova</td><td>Cidade Pequena · Ginásio</td><td>—</td><td>À venda</td></tr>
<tr><td>6 de maio de 2027</td><td>Rush</td><td>Curitiba · Arena</td><td>—</td><td>Esgotado</td></tr>
</tbody></table>`;

function baseDeTeste() {
  return {
    shows: [
      { id: 'rush-bsb', artista: 'Rush', generos: ['Rock'], cidade: 'Brasília', uf: 'DF', local: 'Arena BRB Mané Garrincha', data: '2027-02-04', situacao: 'a-venda', ticketeira: 'Eventim', vendas: [], fontes: ['agg'] },
      { id: 'rush-bh', artista: 'Rush', generos: ['Rock'], cidade: 'Belo Horizonte', uf: 'MG', local: 'Mineirão', data: '2027-02-01', situacao: 'a-venda', ticketeira: 'Eventim', vendas: [], fontes: ['agg'] },
      { id: 'dom-floripa', artista: 'Dominguinho (João Gomes, Mestrinho e Jota.pê)', generos: ['MPB'], cidade: 'Florianópolis', uf: 'SC', data: '2027-01-09', situacao: 'em-breve', vendas: [], fontes: ['agg'] },
      { id: 'lolla', artista: 'Lollapalooza Brasil 2027', artistas_extras: ['The Killers'], generos: ['Festival'], cidade: 'São Paulo', uf: 'SP', data: '2027-03-19', data_fim: '2027-03-21', situacao: 'a-venda', vendas: [], fontes: ['agg'] },
      { id: 'slipknot', artista: 'Slipknot', generos: ['Metal'], cidade: 'São Paulo', uf: 'SP', data: '2027-09-04', situacao: 'em-breve', vendas: [], fontes: ['agg'] },
      { id: 'alanis', artista: 'Alanis Morissette', generos: ['Pop'], cidade: 'São Paulo', uf: 'SP', data: '2027-11-19', situacao: 'pre-venda', vendas: [], fontes: ['imp'] }
    ],
    pendentes: []
  };
}

test('datas em português, com e sem ano', () => {
  assert.equal(lerDataPt('1 de fevereiro de 2027').iso, '2027-02-01');
  assert.equal(lerDataPt('1º de fevereiro', 2027).iso, '2027-02-01');
  assert.equal(lerDataPt('19 de março de 2027 (dia a confirmar)').iso, '2027-03-19');
  assert.equal(lerDataPt('dia 4 de fevereiro', null), null, 'sem ano e sem padrão: não inventa');
});

test('domínios, UF e link oficial', () => {
  assert.ok(dominioNaLista('tickets.eventim.com.br', OFICIAIS));
  assert.ok(!dominioNaLista('prevenda2027.com', OFICIAIS));
  assert.equal(ufDaCidade('Florianópolis'), 'SC');
  assert.equal(linkOficial('https://prevenda2027.com/br/turne/rush/', OFICIAIS), null, 'agregador nunca é link oficial');
  assert.equal(linkOficial('https://www.eventim.com.br/', OFICIAIS).tipo, 'pagina_inicial');
  assert.equal(linkOficial('http://eventim.com.br/AlanisMorissette', OFICIAIS).tipo, 'evento');
});

test('RSS: lê itens e filtra só os relevantes', () => {
  const itens = lerRss(RSS);
  assert.equal(itens.length, 3);
  assert.deepEqual(itens.map(artigoRelevante), [true, true, false]);
  assert.ok(itens[0].categorias.includes('Rush'));
});

test('heurística: cancelamento e mudança de local vão para a cidade certa', () => {
  const [rush] = lerRss(RSS);
  const fatos = fatosHeuristicos(rush, baseDeTeste().shows, OFICIAIS, 'imp');
  const canc = fatos.filter((f) => f.tipo === 'cancelamento');
  const mud = fatos.filter((f) => f.alerta === 'mudanca_local');
  assert.deepEqual([...new Set(canc.map((f) => f.cidade))], ['Brasília']);
  assert.deepEqual([...new Set(mud.map((f) => f.cidade))], ['Belo Horizonte'], 'Brasília não recebe alerta de mudança');
});

test('heurística: só o link oficial com o nome do artista é associado', () => {
  const [, alanis] = lerRss(RSS);
  const fatos = fatosHeuristicos(alanis, baseDeTeste().shows, OFICIAIS, 'imp');
  const links = fatos.filter((f) => f.tipo === 'link_oficial').map((f) => f.url_oficial);
  assert.deepEqual(links, ['http://eventim.com.br/AlanisMorissette']);
});

test('tabela do agregador: festival vira atração do festival', () => {
  const fatos = lerTabelaAgregador(TABELA, 'agg', 'https://agg/x');
  assert.equal(fatos.length, 7);
  const k = fatos.find((f) => f.atracao === 'The Killers');
  assert.equal(k.artista, 'Lollapalooza Brasil 2027');
  assert.ok(k.festival && k.dia_a_confirmar);
  assert.equal(fatos.find((f) => f.artista === 'Banda Nova').uf, null, 'cidade desconhecida fica sem UF');
});

test('mesmo artista com "&" e "e", e ignorando parênteses', () => {
  assert.ok(mesmoArtista('Dominguinho (João Gomes, Mestrinho & Jota.pê)', 'Dominguinho (João Gomes, Mestrinho e Jota.pê)'));
  assert.ok(mesmoArtista('The Killers', 'Killers'));
  assert.ok(!mesmoArtista('Rush', 'Rush Hour'));
});

test('fundir: cancela, alerta, festival, pendente, herança e link oficial', () => {
  const base = baseDeTeste();
  const itens = lerRss(RSS);
  const fatos = [
    ...lerTabelaAgregador(TABELA, 'agg2', 'https://agg2/x'),
    ...itens.flatMap((i) => fatosHeuristicos(i, base.shows, OFICIAIS, 'imp'))
  ];
  const r = fundir(base, fatos, { oficiais: OFICIAIS, tiposFonte: { agg: 'agregador', agg2: 'agregador', imp: 'imprensa' }, agora: AGORA });
  const s = (id) => base.shows.find((x) => x.id === id);

  assert.equal(s('rush-bsb').situacao, 'cancelado');
  assert.ok(s('rush-bsb').historico.some((h) => h.campo === 'situacao' && h.para === 'cancelado' && h.url === 'https://exemplo.com/rush'));
  assert.ok(s('rush-bh').alertas.some((a) => a.tipo === 'mudanca_local'));
  assert.equal(s('rush-bh').local, 'Mineirão', 'sem IA, mudança de local só alerta; não troca o local');

  assert.equal(base.shows.filter((x) => x.artista.startsWith('Dominguinho')).length, 1, 'não duplica');
  assert.ok(r.confirmacoes.agg2 >= 1, 'segunda fonte confirma show já conhecido');

  assert.ok(s('lolla').artistas_extras.includes('Artista Novo'));
  assert.equal(base.shows.filter((x) => /Lollapalooza|Killers/.test(x.artista)).length, 1, 'festival não vira vários shows');

  assert.ok(!base.shows.some((x) => x.artista === 'The Town 2027'), 'atração com show próprio não cria festival');
  assert.ok(r.confirmacoes.agg2 >= 2);
  assert.equal(base.pendentes.length, 1, 'cidade sem UF vai para pendentes');
  assert.equal(base.pendentes[0].artista, 'Banda Nova');

  const novoRush = base.shows.find((x) => x.artista === 'Rush' && x.cidade === 'Curitiba');
  assert.deepEqual(novoRush.generos, ['Rock'], 'herda estilos do mesmo artista');
  assert.equal(novoRush.ticketeira, 'Eventim', 'herda ticketeira da turnê');
  assert.equal(novoRush.situacao, 'esgotado');

  assert.equal(s('alanis').url_compra, 'http://eventim.com.br/AlanisMorissette');
  assert.equal(s('alanis').url_compra_tipo, 'evento');
  assert.equal(s('alanis').confianca, 'oficial');
  assert.ok(!base.shows.some((x) => /prevenda|agg/.test(x.url_compra || '')), 'nenhum link de compra aponta para agregador');
});

test('aprendizado: ticketeira nova só é promovida com 3 menções de 2 fontes', async () => {
  const reg = { ticketeiras: [], fontes: [], candidatas: [] };
  const [, alanis] = lerRss(RSS);
  const achados = descobrirDominios(alanis, OFICIAIS, 'exemplo.com');
  assert.deepEqual(achados.map((a) => [a.dominio, a.tipo]), [['novaticketeira.com.br', 'ticketeira']]);
  await aprenderDominios(reg, [{ ...achados[0], fonte: 'a' }, { ...achados[0], fonte: 'a' }], AGORA, { testarFeed: false });
  assert.equal(reg.ticketeiras.length, 0, '2 menções de 1 fonte: ainda observando');
  await aprenderDominios(reg, [{ ...achados[0], fonte: 'b' }], AGORA, { testarFeed: false });
  assert.equal(reg.ticketeiras[0].dominio, 'novaticketeira.com.br');
  assert.equal(reg.candidatas[0].situacao, 'promovida');
});

test('aprendizado: saúde e confiança das fontes', () => {
  const f = { nome: 'X', situacao: 'ativa', estatisticas: { execucoes: 9, itens_lidos: 90, relevantes: 9, fatos: 8, confirmados: 6, conflitos: 2, erros_seguidos: 5, ultimo_erro: 'HTTP 500' } };
  assert.equal(confiancaFonte(f.estatisticas), 0.7);
  assert.equal(confiancaFonte({ confirmados: 0, conflitos: 0 }), 0.5, 'fonte nova começa neutra');
  assert.match(atualizarSaudeFonte(f, AGORA), /pausada/);
  const t = { nome: 'Y', situacao: 'em_teste', estatisticas: { execucoes: 5, itens_lidos: 50, relevantes: 0, fatos: 0, confirmados: 0, erros_seguidos: 0 } };
  assert.match(atualizarSaudeFonte(t, AGORA), /reprovada/);
  assert.equal(t.situacao, 'pausada');
});

test('feed de um site novo é achado pelo <link rel="alternate">', () => {
  assert.equal(feedDaPagina('<link rel="alternate" type="application/rss+xml" href="/feed/">', 'https://site.com.br/'), 'https://site.com.br/feed/');
});

test('IA: link inventado (fora do artigo) é descartado; recusa não quebra', async () => {
  const [, alanis] = lerRss(RSS);
  usarClienteDeTeste({ beta: { messages: { create: async () => ({
    stop_reason: 'tool_use', usage: {},
    content: [{ type: 'tool_use', name: 'registrar_fatos', input: { fatos: [
      { tipo: 'show', artista: 'Alanis Morissette', cidade: 'São Paulo', uf: 'SP', local: 'Nubank Parque', data: '2027-11-19', data_fim: '', generos: ['Pop', 'Inexistente'], ticketeira: 'Eventim',
        url_oficial: 'http://eventim.com.br/AlanisMorissette', situacao: 'pre-venda', trecho: alanis.texto.slice(0, 60),
        vendas: [{ tipo: 'pre-venda', parceiro: 'Itaú', publico: 'Clientes', inicio: '2026-12-18T10:00:00-03:00', fim: '', desconto_pct: 15, desconto_regra: '15%' }] },
      { tipo: 'show', artista: 'Outro', cidade: 'Recife', uf: 'PE', local: '', data: '2027-01-01', data_fim: '', generos: [], ticketeira: '', url_oficial: 'https://www.eventim.com.br/inventado', situacao: '', trecho: alanis.texto.slice(0, 60), vendas: [] },
      { tipo: 'show', artista: 'Inventado', cidade: 'Natal', uf: 'RN', local: '', data: '2027-02-02', data_fim: '', generos: [], ticketeira: '', url_oficial: '', situacao: '', trecho: 'frase que não existe nessa notícia', vendas: [] }
    ] } }]
  }) } } });
  const { fatos, semProva } = await extrairFatos(alanis, 'imp');
  assert.equal(fatos.length, 2, 'fato com trecho que não está na notícia é descartado'); assert.equal(semProva, 1);
  assert.equal(fatos[0].url_oficial, 'http://eventim.com.br/AlanisMorissette');
  assert.deepEqual(fatos[0].generos, ['Pop'], 'estilo fora da lista é descartado');
  assert.equal(fatos[0].vendas[0].desconto_pct, 15);
  assert.equal(fatos[0].vendas[0].fim, undefined, 'campo vazio não vira dado');
  assert.equal(fatos[1].url_oficial, null, 'link que não está no artigo é descartado');

  usarClienteDeTeste({ beta: { messages: { create: async () => ({ stop_reason: 'refusal', content: [], usage: {} }) } } });
  const r = await extrairFatos(alanis, 'imp');
  assert.deepEqual(r.fatos, []);
  assert.equal(r.aviso, 'recusado');
});

test('fila da IA: ídolo antes de venda, venda antes de notícia recente', () => {
  const agora = '2026-12-27T12:00:00Z';
  const p = (titulo, publicado, doIdolo) => prioridadeLeitura({ titulo, publicado }, { doIdolo, agora });
  const ordem = [p('Fulano fala do disco', '2026-01-01', true), p('Banda abre pré-venda', '2026-01-01'), p('Banda lança clipe', '2026-12-26'), p('Banda lança clipe', '2026-01-01')];
  assert.deepEqual(ordem, [...ordem].sort((a, b) => b - a));
  assert.equal(new Set(ordem).size, 4);
});

test('artigos lidos ficam sem o endereço no arquivo público, e os antigos são convertidos', () => {
  const link = 'https://site.com/idolo-anuncia-show';
  const m = soMarcas({ [link]: '2026-12-26', [marcaLink('https://site.com/b')]: '2026-12-25' });
  assert.deepEqual(m, { [marcaLink(link)]: '2026-12-26', [marcaLink('https://site.com/b')]: '2026-12-25' });
  assert.ok(!JSON.stringify(m).includes('http'));
});
