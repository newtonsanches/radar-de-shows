// Peças comuns aos dois radares (js/comum): a mesma cópia nos dois repositórios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { perguntarComReserva, PROVEDORES } from '../js/comum/ia.js';
import { trechoNoTexto } from '../js/comum/prova.js';

test('js/comum não foi mudado sem atualizar o resumo (e a cópia do outro radar)', () => {
  const pasta = new URL('../js/comum/', import.meta.url);
  const resumo = JSON.parse(readFileSync(new URL('resumo.json', pasta), 'utf8'));
  const atual = Object.fromEntries(readdirSync(pasta).filter((n) => n.endsWith('.js')).sort().map((n) => [n, createHash('sha256').update(readFileSync(new URL(n, pasta))).digest('hex')]));
  assert.deepEqual(atual, resumo, 'Copie js/comum para o outro radar e rode: node ferramentas/conferir-comum.mjs --gravar');
});

const boa = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }] }));
const semCota = () => new Response(JSON.stringify({ error: { message: 'Quota exceeded for metric: generate_content_free_tier_requests, limit: 20. Generate content requests per day limit exceeded on Free Tier.' } }), { status: 429 });
const P = { sistema: 's', usuario: 'u', schema: {} };
const nada = { esperas: [1], dormir: async () => {} };

test('cota do dia esgotada: passa para o próximo modelo grátis e não volta ao esgotado', async () => {
  const [m1, m2] = PROVEDORES.gemini.modelos; const pedidos = [];
  const f = async (url) => { pedidos.push(url); return url.includes(m1) ? semCota() : boa(); };
  const esgotados = new Set();
  for (let i = 0; i < 2; i++) assert.equal((await perguntarComReserva({ provedor: 'gemini', chave: 'x', f }, P, { ...nada, esgotados })).modelo, m2);
  assert.equal(pedidos.filter((u) => u.includes(m1)).length, 1);
});

test('cota esgotada em todos os modelos: avisa com status 429', async () => {
  await assert.rejects(perguntarComReserva({ provedor: 'gemini', chave: 'x', f: async () => semCota() }, P, nada), (e) => e.status === 429 && e.cotaDoDia);
});

test('IA paga nunca troca sozinha para um modelo mais caro', async () => {
  const usados = new Set();
  const f = async (_, op) => { usados.add(JSON.parse(op.body).model); return new Response(JSON.stringify({ error: { message: 'overloaded' } }), { status: 529 }); };
  await assert.rejects(perguntarComReserva({ provedor: 'claude', chave: 'x', f }, P, nada), (e) => e.sobrecarga);
  assert.deepEqual([...usados], [PROVEDORES.claude.modeloPadrao]);
});

test('prova: só vale trecho que está no texto', () => {
  const texto = 'O imóvel está OCUPADO por terceiros, e a desocupação é por conta do comprador.';
  assert.ok(trechoNoTexto('imovel esta ocupado por terceiros', texto));
  assert.ok(!trechoNoTexto('o imóvel está desocupado e livre', texto));
  assert.ok(!trechoNoTexto('ocupado', texto), 'curto demais para provar algo');
  assert.ok(!trechoNoTexto('', texto));
});
