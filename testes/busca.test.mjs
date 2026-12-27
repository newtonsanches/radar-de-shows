// Busca com tempo limite e aviso na tela (peça comum aos dois radares).
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { buscarJSON, acompanhar, htmlBusca, LENTO_S } from '../js/comum/busca.js';

const nuncaResponde = (_, { signal }) => new Promise((_ok, erro) => signal.addEventListener('abort', () => erro(new DOMException('x', 'AbortError'))));

test('buscarJSON devolve os dados', async () => {
  assert.deepEqual(await buscarJSON('x', { f: async () => new Response('{"a":1}') }), { a: 1 });
});

test('buscarJSON explica cada falha', async () => {
  await assert.rejects(buscarJSON('x', { f: async () => new Response('', { status: 503 }) }), (e) => e.status === 503 && !e.cancelada);
  await assert.rejects(buscarJSON('x', { f: async () => { throw new TypeError('Failed to fetch'); } }), /sem conexão/);
  await assert.rejects(buscarJSON('x', { f: async () => new Response('{"a":') }), /incompletos/);
  await assert.rejects(buscarJSON('x', { f: nuncaResponde, tempo: 20 }), (e) => /demorou demais/.test(e.message) && !e.cancelada);
});

test('o tempo limite vale também quando a resposta começa e para no meio', async () => {
  const f = async (_, { signal }) => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"a"')); signal.addEventListener('abort', () => c.error(new DOMException('x', 'AbortError'))); } }));
  await assert.rejects(buscarJSON('x', { f, tempo: 20 }), /demorou demais/);
});

test('cancelar interrompe o download e é diferente de falha', async () => {
  const b = acompanhar({ texto: 'Buscando', desenhar() {} });
  const p = buscarJSON('x', { f: nuncaResponde, sinal: b.sinal });
  b.cancelar();
  await assert.rejects(p, (e) => e.cancelada);
});

test('acompanhar conta os segundos, avisa da demora e para no fim', () => {
  mock.timers.enable({ apis: ['setInterval', 'Date'] });
  try {
    const telas = [];
    const b = acompanhar({ texto: 'Baixando estados', total: 3, desenhar: (e) => telas.push(e) });
    assert.equal(telas.length, 1);
    b.avancar();
    assert.match(htmlBusca(telas.at(-1)), /1 de 3 · 0 s/);
    mock.timers.tick((LENTO_S - 1) * 1000);
    assert.equal(telas.at(-1).lento, false);
    mock.timers.tick(1000);
    assert.equal(telas.at(-1).lento, true);
    assert.match(htmlBusca(telas.at(-1), '<button>Tentar</button>'), /demorando.*<button>/);
    b.fim();
    const n = telas.length;
    mock.timers.tick(5000); b.avancar();
    assert.equal(telas.length, n);
  } finally { mock.timers.reset(); }
});
