// Testes da IA plugável com respostas simuladas (nenhuma chamada real, nenhuma chave real).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chamar, lerJSON, perguntarJSON, testarChave, validarAnalise, memoriaRelevante, guardarAprendizados, montarPedidoAnalise, SCHEMA_ANALISE, PROVEDORES } from '../js/ia.js';
import { extrairFatos, usarFetchDeTeste, provedorColetor } from '../coletor/ia.mjs';

function fetchFalso(resposta, { status = 200 } = {}) {
  const chamadas = [];
  const f = async (url, op = {}) => {
    chamadas.push({ url, op, corpo: op.body ? JSON.parse(op.body) : null });
    return { ok: status < 400, status, json: async () => (typeof resposta === 'function' ? resposta(url) : resposta) };
  };
  f.chamadas = chamadas;
  return f;
}

test('Gemini: endpoint, chave no cabeçalho, JSON pedido e texto lido (ignora "pensamento")', async () => {
  const f = fetchFalso({ candidates: [{ content: { parts: [{ text: 'rascunho', thought: true }, { text: '{"ok":true}' }] } }] });
  const r = await chamar({ provedor: 'gemini', chave: 'k', sistema: 'S', usuario: 'U', schema: {}, f });
  const c = f.chamadas[0];
  assert.match(c.url, /\/v1beta\/models\/gemini-3\.8-flash:generateContent$/);
  assert.equal(c.op.headers['x-goog-api-key'], 'k');
  assert.equal(c.corpo.generationConfig.responseMimeType, 'application/json');
  assert.equal(c.corpo.systemInstruction.parts[0].text, 'S');
  assert.equal(r.texto, '{"ok":true}');
});

test('Claude: cabeçalhos do navegador, reserva automática só fora do Haiku, recusa vira erro', async () => {
  const f = fetchFalso({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'oi' }] });
  await chamar({ provedor: 'claude', chave: 'k', sistema: 'S', usuario: 'U', f });
  let c = f.chamadas[0];
  assert.equal(c.op.headers['anthropic-dangerous-direct-browser-access'], 'true');
  assert.equal(c.corpo.model, 'claude-haiku-5-5');
  assert.equal(c.corpo.fallbacks, undefined, 'Haiku não usa fallbacks');
  await chamar({ provedor: 'claude', chave: 'k', modelo: 'claude-opus-5-5', sistema: 'S', usuario: 'U', f });
  c = f.chamadas[1];
  assert.equal(c.corpo.fallbacks, 'default');
  assert.equal(c.op.headers['anthropic-beta'], 'server-side-fallback-2026-07-01');
  const recusa = fetchFalso({ stop_reason: 'refusal', content: [] });
  await assert.rejects(chamar({ provedor: 'claude', chave: 'k', sistema: 'S', usuario: 'U', f: recusa }), (e) => e.recusado);
});

test('OpenAI: Bearer, schema estrito e leitura da resposta', async () => {
  const f = fetchFalso({ choices: [{ message: { content: '{"a":1}' } }] });
  const r = await perguntarJSON({ provedor: 'openai', chave: 'k', f }, { sistema: 'S', usuario: 'U', schema: { type: 'object' } });
  const c = f.chamadas[0];
  assert.equal(c.op.headers.authorization, 'Bearer k');
  assert.equal(c.corpo.response_format.json_schema.strict, true);
  assert.equal(c.corpo.model, 'gpt-6-luna');
  assert.deepEqual(r.json, { a: 1 });
});

test('erros explicam a causa (chave inválida, limite)', async () => {
  await assert.rejects(chamar({ provedor: 'gemini', chave: 'x', sistema: 'S', usuario: 'U', f: fetchFalso({ error: { message: 'API key not valid' } }, { status: 400 }) }), /API key not valid/);
  await assert.rejects(chamar({ provedor: 'openai', chave: 'x', sistema: 'S', usuario: 'U', f: fetchFalso({ error: { message: 'bad key' } }, { status: 401 }) }), /chave inválida/);
  await assert.rejects(chamar({ provedor: 'claude', chave: 'x', sistema: 'S', usuario: 'U', f: fetchFalso({ error: { message: 'rate' } }, { status: 429 }) }), /limite de uso/);
});

test('testarChave lista modelos de cada IA', async () => {
  const g = await testarChave({ provedor: 'gemini', chave: 'k', f: fetchFalso({ models: [{ name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] }, { name: 'models/embed', supportedGenerationMethods: ['embedContent'] }] }) });
  assert.deepEqual(g, ['gemini-3.8-flash']);
  const o = await testarChave({ provedor: 'openai', chave: 'k', f: fetchFalso({ data: [{ id: 'gpt-6-luna' }] }) });
  assert.deepEqual(o, ['gpt-6-luna']);
});

test('lerJSON tolera cercas de código e texto em volta', () => {
  assert.deepEqual(lerJSON('```json\n{"x":1}\n```'), { x: 1 });
  assert.deepEqual(lerJSON('Aqui está: {"x":2} pronto'), { x: 2 });
  assert.equal(lerJSON('sem json'), null);
});

test('análise: setor inventado é descartado e aprendizados são limpos', () => {
  const show = { setores: [{ nome: 'Pista' }, { nome: 'Pista Premium' }] };
  const r = validarAnalise({ resumo: 'ok', setor_recomendado: 'Camarote Ouro', motivo: 'm', sobre_o_local: 'não sei', alertas: ['a', 3], como_economizar: [], incertezas: [], aprendizados: [{ sobre: 'Allianz', texto: 't' }, { sobre: '', texto: 'x' }] }, show);
  assert.equal(r.setor_recomendado, '', 'setor que não existe no show não é aceito');
  assert.deepEqual(r.alertas, ['a']);
  assert.equal(r.aprendizados.length, 1);
  assert.ok(SCHEMA_ANALISE.required.every((k) => k in SCHEMA_ANALISE.properties), 'schema estrito: tudo obrigatório');
});

test('memória compartilhada: sem repetição, usuário primeiro, só o que tem a ver com o show', () => {
  let mem = [];
  mem = guardarAprendizados(mem, [{ sobre: 'Allianz Parque', texto: 'Pista comum fica longe' }], { provedor: 'gemini', showId: 'a' });
  mem = guardarAprendizados(mem, [{ sobre: 'Allianz Parque', texto: 'Pista comum fica longe' }], { provedor: 'claude', showId: 'b' });
  assert.equal(mem.length, 1, 'o mesmo aprendizado vindo de outra IA não duplica');
  mem = guardarAprendizados(mem, [{ sobre: 'Allianz Parque', texto: 'Cadeira superior tem boa visão' }], { provedor: 'voce', showId: null });
  mem = guardarAprendizados(mem, [{ sobre: 'Mineirão', texto: 'Chuva no gramado' }], { provedor: 'openai', showId: 'c' });
  const rel = memoriaRelevante(mem, { local: 'Allianz Parque', cidade: 'São Paulo', artista: 'X' });
  assert.equal(rel.length, 2);
  assert.equal(rel[0].provedor, 'voce', 'anotação do usuário vem antes');
  const pedido = montarPedidoAnalise({ show: { artista: 'X', data: '2027-01-01', local: 'Allianz Parque', cidade: 'São Paulo', uf: 'SP', setores: [] }, analise: { semPrecos: true }, perfil: { prioridades: {} }, escolha: {}, memoria: mem });
  assert.match(pedido, /\[usuário\] Allianz Parque: Cadeira superior/);
  assert.doesNotMatch(pedido, /Mineirão/);
});

test('provedores: o gratuito é o Gemini e todos têm passo a passo com link', () => {
  assert.deepEqual(Object.entries(PROVEDORES).filter(([, p]) => p.gratis).map(([k]) => k), ['gemini']);
  for (const p of Object.values(PROVEDORES)) assert.ok(p.passos.some(([, url]) => /^https:\/\//.test(url || '')));
});

test('coletor com Gemini: escolhe pela chave e aproveita a mesma validação (link inventado é descartado)', async () => {
  const antes = { ...process.env };
  delete process.env.ANTHROPIC_API_KEY; delete process.env.ANTHROPIC_AUTH_TOKEN; delete process.env.RADAR_IA; delete process.env.RADAR_MODELO;
  process.env.GEMINI_API_KEY = 'falsa';
  try {
    assert.equal(provedorColetor(), 'gemini');
    const fato = { tipo: 'show', artista: 'Alanis Morissette', cidade: 'São Paulo', uf: 'SP', local: 'Nubank Parque', data: '2027-11-19', data_fim: '', generos: ['Rock', 'Inexistente'], ticketeira: 'Eventim', url_oficial: 'https://golpe.example/alanis', situacao: 'pre-venda', vendas: [], trecho: 'Alanis Morissette canta no Nubank Parque' };
    usarFetchDeTeste(fetchFalso({ candidates: [{ content: { parts: [{ text: JSON.stringify({ fatos: [fato] }) }] } }] }));
    const r = await extrairFatos({ titulo: 'Alanis', texto: 'Alanis Morissette canta no Nubank Parque em 19 de novembro.', categorias: [], links: [{ href: 'http://eventim.com.br/AlanisMorissette', texto: 'ingressos' }], link: 'https://noticia/x' }, 'imp');
    assert.equal(r.fatos.length, 1);
    assert.equal(r.fatos[0].url_oficial, null, 'link que não está no artigo é descartado');
    assert.deepEqual(r.fatos[0].generos, ['Rock']);
    process.env.RADAR_IA = 'openai';
    assert.equal(provedorColetor(), null, 'pediu OpenAI sem chave: não usa outra às escondidas');
  } finally {
    usarFetchDeTeste(null);
    for (const k of Object.keys(process.env)) if (!(k in antes)) delete process.env[k];
    Object.assign(process.env, antes);
  }
});

// IA que aceita o pedido e nunca responde (foi o que fez o GitHub cancelar as varreduras de 24 e 25/12/2026).
test('IA que não responde estoura o tempo em vez de travar', async () => {
  const muda = (url, { signal }) => new Promise((_, falha) => { signal.addEventListener('abort', () => falha(new Error('abortado'))); });
  await assert.rejects(chamar({ provedor: 'gemini', chave: 'x', sistema: 'S', usuario: 'U', f: muda, tempoMs: 20 }), (e) => e.demorou === true);
  const travaNoMeio = async (url, { signal }) => new Response(new ReadableStream({ start(c) { signal.addEventListener('abort', () => c.error(new Error('abortado'))); } }));
  await assert.rejects(chamar({ provedor: 'gemini', chave: 'x', sistema: 'S', usuario: 'U', f: travaNoMeio, tempoMs: 20 }), (e) => e.demorou === true);
});

test('coletor: falha da IA não conta como artigo lido', async () => {
  const antes = { g: process.env.GEMINI_API_KEY, r: process.env.RADAR_IA };
  process.env.GEMINI_API_KEY = 'x'; process.env.RADAR_IA = 'gemini';
  try {
    usarFetchDeTeste(fetchFalso({ error: { message: 'cota' } }, { status: 429 }));
    await assert.rejects(extrairFatos({ texto: 't', titulo: 't', link: 'https://x/a', links: [], categorias: [] }, 'x'), (e) => e.status === 429);
  } finally {
    usarFetchDeTeste(null);
    for (const [k, v] of [['GEMINI_API_KEY', antes.g], ['RADAR_IA', antes.r]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});
