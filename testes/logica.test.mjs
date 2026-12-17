import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pontuar, recomendar, situacaoVenda, proximaVenda, VIZINHOS, UFS, ESTILOS } from '../js/recomendar.js';
import { gerarICS, eventosDoShow, linkGoogleAgenda } from '../js/agenda.js';
import { analisarIngressos, TIPOS_INGRESSO } from '../js/analise.js';

const dados = JSON.parse(readFileSync(new URL('../data/shows.json', import.meta.url)));
const santanaSP = dados.shows.find((s) => s.id === 'santana-sp-2027-08-31');
const santanaRJ = dados.shows.find((s) => s.id === 'santana-rj-2027-09-01');
const AGORA = new Date('2026-12-17T15:00:00-03:00');

test('dados: ids únicos, campos obrigatórios, fontes conhecidas, estilos e UFs válidos', () => {
  const ids = new Set();
  for (const s of dados.shows) {
    assert.ok(!ids.has(s.id), `id repetido ${s.id}`); ids.add(s.id);
    for (const c of ['artista', 'cidade', 'uf', 'data', 'generos', 'fontes']) assert.ok(s[c], `${s.id} sem ${c}`);
    assert.match(s.data, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(UFS.includes(s.uf), `${s.id} UF inválida`);
    s.generos.forEach((g) => assert.ok(ESTILOS.includes(g), `${s.id} estilo desconhecido ${g}`));
    s.fontes.forEach((f) => assert.ok(dados.fontes[f], `${s.id} fonte desconhecida ${f}`));
    (s.setores || []).forEach((st) => assert.ok(st.tipo === 'adicional' || TIPOS_INGRESSO[st.tipo], `${s.id} tipo ${st.tipo}`));
  }
});

test('vizinhos: relação é simétrica', () => {
  for (const [uf, viz] of Object.entries(VIZINHOS)) for (const v of viz) assert.ok(VIZINHOS[v].includes(uf), `${uf}-${v}`);
});

test('situação da venda ao longo do tempo', () => {
  const [priv, todos, geral] = santanaSP.vendas;
  assert.equal(situacaoVenda(priv, AGORA), 'encerrada');
  assert.equal(situacaoVenda(todos, AGORA), 'aberta');
  assert.equal(situacaoVenda(geral, AGORA), 'futura');
  assert.equal(situacaoVenda(geral, new Date('2026-12-19T10:00:00-03:00')), 'aberta');
});

test('próxima venda: sem Itaú aponta a venda geral; com Itaú, a pré-venda aberta', () => {
  assert.equal(proximaVenda(santanaSP, { parceiros: [] }, AGORA).tipo, 'geral');
  assert.equal(proximaVenda(santanaSP, { parceiros: ['Itaú'] }, AGORA).publico, 'Todos os clientes Itaú');
});

test('pontuação: ídolo vale mais que estilo, cidade mais que estado', () => {
  const idolo = pontuar(santanaSP, { idolos: ['santana'] }, AGORA);
  const estilo = pontuar(santanaSP, { estilos: ['Rock'] }, AGORA);
  assert.ok(idolo.pontos > estilo.pontos);
  assert.ok(idolo.idolo);
  const cidade = pontuar(santanaSP, { cidades: ['sao paulo'] }, AGORA).pontos;
  const estado = pontuar(santanaSP, { estados: ['SP'] }, AGORA).pontos;
  const vizinho = pontuar(santanaSP, { estados: ['MG'] }, AGORA).pontos;
  assert.ok(cidade > estado && estado > vizinho);
});

test('ídolo dentro de festival é reconhecido', () => {
  const lolla = dados.shows.find((s) => s.id === 'lollapalooza-2027');
  assert.ok(pontuar(lolla, { idolos: ['The Killers'] }, AGORA).idolo);
});

test('recomendar tira shows que já passaram e ordena por pontos', () => {
  const lista = recomendar(dados.shows, { idolos: ['Santana'], estados: ['SP'] }, new Date('2027-02-10T12:00:00-03:00'));
  assert.ok(lista.every((r) => r.show.data >= '2027-02-10' || (r.show.data_fim || '') >= '2027-02-10'));
  assert.equal(lista[0].show.artista, 'Santana');
});

test('ICS válido com alarmes e horário em UTC', () => {
  const ev = eventosDoShow(santanaSP, {}, AGORA);
  const geral = ev.find((e) => e.titulo.includes('Venda geral'));
  assert.ok(geral, 'venda geral futura vira lembrete');
  assert.ok(!ev.some((e) => e.titulo.includes('Private')), 'venda encerrada não vira lembrete');
  const ics = gerarICS(ev, AGORA);
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /DTSTART:20261218T170000Z/); // 14h de Brasília = 17h UTC
  assert.match(ics, /TRIGGER:-PT1440M/);
  assert.ok(ics.split('\r\n').every((l) => l.length <= 75));
  assert.match(linkGoogleAgenda(geral), /^https:\/\/calendar\.google\.com\/calendar\/render\?action=TEMPLATE/);
});

test('análise: desconto Itaú aplicado e setor exclusivo bloqueado para quem não é Personnalité', () => {
  const semItau = analisarIngressos(santanaRJ, { parceiros: [] });
  const comItau = analisarIngressos(santanaRJ, { parceiros: ['Itaú'] });
  const pista = (r) => r.linhas.find((l) => l.setor.nome === 'Pista');
  assert.equal(pista(semItau).preco, 545);
  assert.equal(pista(comItau).preco, 463.25); // 545 - 15%
  assert.ok(semItau.linhas.find((l) => l.setor.tipo === 'pista_vip').bloqueado);
  assert.ok(semItau.dicas.some((d) => d.includes('Itaú')), 'avisa do desconto que ele não tem');
});

test('análise: meia-entrada usa o preço de meia', () => {
  const r = analisarIngressos(santanaSP, { meia: true });
  assert.equal(r.maisBarato.preco, 222.5);
});

test('análise: all inclusive x pista VIP considera o gasto com bebida e comida', () => {
  const show = { vendas: [], setores: [
    { nome: 'Pista VIP', tipo: 'pista_vip', inteira: 800 },
    { nome: 'All inclusive', tipo: 'all_inclusive', inteira: 950 }
  ] };
  const gastaPouco = analisarIngressos(show, { gastoBebida: 50, gastoComida: 30 });
  const gastaMuito = analisarIngressos(show, { gastoBebida: 200, gastoComida: 100 });
  const ai = (r) => r.linhas.find((l) => l.setor.nome === 'All inclusive');
  assert.equal(ai(gastaPouco).custoReal, 950);
  assert.equal(gastaPouco.linhas.find((l) => l.setor.nome === 'Pista VIP').custoReal, 880);
  assert.ok(gastaMuito.comparacoes.some((c) => c.includes('sai mais em conta')));
  assert.ok(gastaPouco.comparacoes.some((c) => c.includes('só vale pelo conforto')));
});

test('análise sem preços devolve dica e não quebra', () => {
  const u2 = dados.shows.find((s) => s.id === 'u2-sp-2027-03-10');
  const r = analisarIngressos(u2, {});
  assert.ok(r.semPrecos);
});

test('teto: escolhe o melhor setor que cabe no orçamento', async () => {
  const { melhorDentroDoTeto } = await import('../js/analise.js');
  const a = analisarIngressos(santanaSP, { parceiros: ['Itaú'] });
  const m = melhorDentroDoTeto(a, 2, 1200);
  assert.ok(m.preco * 2 <= 1200);
  assert.equal(melhorDentroDoTeto(a, 2, 100), null);
});
