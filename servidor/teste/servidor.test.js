// Testes do servidor do Radar: conector (OAuth + MCP), regras da compra, avisos e disparo do agente.
// Banco em memória, login simulado, push simulado. Nada sai para a internet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { criarApp } from '../app.js';
import { criarRadar, calcularAvisos, pedidosAbrindo } from '../radar.js';
import { rodarAvisos } from '../agendador.js';
import { criarAgente } from '../agente.js';

const { criarBanco } = createRequire(import.meta.url)('./bancoFalso.cjs');
const DONO = 'dono@exemplo.com';
const tokensGoogle = { 'tok-dono': { uid: 'u-dono', email: DONO, email_verified: true }, 'tok-outro': { uid: 'u-outro', email: 'outro@exemplo.com', email_verified: true },
  'tok-amigo': { uid: 'u-amigo-novo', email: 'Amigo@Exemplo.com', email_verified: true }, 'tok-intruso': { uid: 'u-intruso', email: 'intruso@exemplo.com', email_verified: true },
  'tok-naoverif': { uid: 'u-nv', email: 'amigo@exemplo.com', email_verified: false } };
const verificarIdToken = async (t) => { if (!tokensGoogle[t]) throw new Error('inválido'); return tokensGoogle[t]; };

const SHOWS = {
  ticketeiras: { Eventim: 'https://www.eventim.com.br/' },
  shows: [
    { id: 'alanis-sp', artista: 'Alanis Morissette', cidade: 'São Paulo', uf: 'SP', data: '2027-11-19', local: 'Nubank Parque', ticketeira: 'Eventim',
      url_compra: 'http://eventim.com.br/AlanisMorissette', url_compra_tipo: 'evento', generos: ['Rock'],
      vendas: [
        { tipo: 'pre-venda', parceiro: 'Itaú', inicio: '2026-12-18T10:00:00-03:00', fim: '2026-12-20T09:59:00-03:00', desconto_regra: '15% no Itaú' },
        { tipo: 'pre-venda', parceiro: 'Fã-clube', inicio: '2026-12-17T10:00:00-03:00' },
        { tipo: 'geral', inicio: '2026-12-21T10:00:00-03:00' }],
      setores: [{ nome: 'Pista', tipo: 'pista', inteira: 595, meia: 297.5 }, { nome: 'Pista Premium', tipo: 'pista_vip', inteira: 995, meia: 497.5 }] },
    { id: 'rush-bsb', artista: 'Rush', cidade: 'Brasília', uf: 'DF', data: '2027-02-04', ticketeira: 'Eventim', situacao: 'cancelado', vendas: [],
      alertas: [{ tipo: 'cancelado', texto: 'O show em Brasília foi cancelado.', em: '2026-12-16T12:00:00Z', url: 'https://noticia.example/rush' }] }
  ]
};
const carregarShows = async () => SHOWS;
const perfil = { idolos: ['Alanis Morissette', 'Placebo'], parceiros: ['Itaú'], quantidade: 2, prioridades: { preco: 3, visao: 4, conforto: 2, experiencia: 3 }, tiposPreferidos: ['pista_vip', 'pista'] };

async function banco({ escolhas = {} } = {}) {
  const db = criarBanco();
  await db.collection('usuarios').doc('u-dono').set({ email: DONO, perfil, escolhas });
  return db;
}

test('pedidos: setor dentro do teto, site oficial e vendas que o usuário pode usar', async () => {
  const db = await banco({ escolhas: { 'alanis-sp': { preparar: true, comprar: true, qtd: 2, teto: 1300 } } });
  const radar = criarRadar({ db, dono: DONO, carregarShows, agora: () => new Date('2026-12-18T09:00:00-03:00') });
  const { pedidos, regras } = await radar.pedidos();
  assert.equal(pedidos.length, 1);
  const p = pedidos[0];
  assert.equal(p.site_oficial.url, 'http://eventim.com.br/AlanisMorissette');
  assert.equal(p.setor.setor, 'Pista', '2 × Pista Premium passaria do teto de 1300');
  assert.ok(p.setor.total <= 1300);
  assert.equal(p.vendas.find((v) => v.parceiro === 'Fã-clube').usuario_tem, false);
  assert.match(p.autorizacao, /aprovação no Cofre/);
  assert.ok(regras.some((r) => /teto/.test(r)));
});

test('registrar compra: o servidor barra o que fere as regras', async () => {
  const db = await banco({ escolhas: { 'alanis-sp': { preparar: true, qtd: 2, teto: 1300 }, 'rush-bsb': { interesse: true } } });
  const radar = criarRadar({ db, dono: DONO, carregarShows, agora: () => new Date('2026-12-18T10:01:00-03:00') });
  await assert.rejects(radar.registrarCompra({ show_id: 'rush-bsb', estado: 'iniciada' }), /Não há pedido/);
  await assert.rejects(radar.registrarCompra({ show_id: 'alanis-sp', estado: 'aguardando_aprovacao', valor_total: 1200 }), /só preparar/);
  await assert.rejects(radar.registrarCompra({ show_id: 'alanis-sp', estado: 'iniciada', url: 'https://revenda.example/alanis' }), /fora do site oficial/);
  const ok = await radar.registrarCompra({ show_id: 'alanis-sp', estado: 'carrinho', setor: 'Pista', quantidade: 2, valor_total: 1190, url: 'https://www.eventim.com.br/event/alanis-123' });
  assert.equal(ok.ok, true);
  const doc = db.dados.get('compras/u-dono__alanis-sp');
  assert.deepEqual([doc.estado, doc.precisa_voce, doc.historico.length], ['carrinho', false, 1]);

  const db2 = await banco({ escolhas: { 'alanis-sp': { preparar: true, comprar: true, qtd: 2, teto: 1300 } } });
  const r2 = criarRadar({ db: db2, dono: DONO, carregarShows });
  await assert.rejects(r2.registrarCompra({ show_id: 'alanis-sp', estado: 'aguardando_aprovacao', valor_total: 1450 }), /passa do teto/);
  await assert.rejects(r2.registrarCompra({ show_id: 'alanis-sp', estado: 'comprado' }), /valor_total/);
  const ap = await r2.registrarCompra({ show_id: 'alanis-sp', estado: 'aguardando_aprovacao', valor_total: 1250 });
  assert.match(ap.aviso_ao_usuario, /aviso/);
});

test('avisos: lembretes 1 dia / 1 hora / 10 min sem repetir, só pré-venda que a pessoa pode usar', () => {
  const usuario = { perfil, escolhas: { 'alanis-sp': { agenda: true } } };
  let estado = { conhecidos: ['alanis-sp', 'rush-bsb'] };
  const rodar = (iso) => { const r = calcularAvisos({ shows: SHOWS.shows, usuario, estado, agora: new Date(iso), base: 'https://app' }); estado = r.estado; return r.avisos.map((a) => a.titulo); };
  assert.deepEqual(rodar('2026-12-17T10:01:00-03:00'), ['🎟️ Pré-venda Itaú de Alanis Morissette abre amanhã'], 'fã-clube (que a pessoa não tem) não avisa');
  assert.deepEqual(rodar('2026-12-17T10:30:00-03:00'), []);
  assert.deepEqual(rodar('2026-12-18T09:05:00-03:00'), ['🎟️ Pré-venda Itaú de Alanis Morissette abre em 1 hora']);
  assert.deepEqual(rodar('2026-12-18T09:52:00-03:00'), ['🎟️ Pré-venda Itaú de Alanis Morissette abre em 10 minutos']);
  assert.deepEqual(rodar('2026-12-18T10:02:00-03:00'), ['🟢 Abriu: Pré-venda Itaú de Alanis Morissette']);
  assert.deepEqual(rodar('2026-12-18T10:07:00-03:00'), []);
});

test('avisos: show novo de ídolo só depois da primeira rodada; cancelamento de show marcado', () => {
  const usuario = { perfil, escolhas: { 'rush-bsb': { interesse: true } } };
  const r1 = calcularAvisos({ shows: SHOWS.shows.slice(0, 1), usuario, agora: new Date('2026-12-10T12:00:00Z') });
  assert.equal(r1.avisos.length, 0, 'primeira rodada só conhece a base');
  const novo = { ...SHOWS.shows[0], id: 'alanis-rj', cidade: 'Rio de Janeiro', uf: 'RJ' };
  const r2 = calcularAvisos({ shows: [...SHOWS.shows, novo], usuario, estado: r1.estado, agora: new Date('2026-12-10T12:05:00Z') });
  assert.deepEqual(r2.avisos.map((a) => a.titulo).sort(), ['⭐ Show novo: Alanis Morissette', '❌ Rush em Brasília: cancelado'].sort());
});

test('agente: dispara uma vez na abertura do pedido, e só para o dono', async () => {
  const usuario = { perfil, escolhas: { 'alanis-sp': { preparar: true, teto: 1300 } } };
  assert.equal(pedidosAbrindo({ shows: SHOWS.shows, usuario, agora: new Date('2026-12-18T09:40:00-03:00') }).length, 0);
  const a = pedidosAbrindo({ shows: SHOWS.shows, usuario, agora: new Date('2026-12-18T09:56:00-03:00') });
  assert.deepEqual(a.map((x) => x.chave), ['alanis-sp|0']);

  const db = await banco({ escolhas: usuario.escolhas });
  await db.collection('usuarios').doc('u-outro').set({ email: 'outro@exemplo.com', perfil, escolhas: usuario.escolhas });
  await db.collection('push').doc('p1').set({ uid: 'u-dono', endpoint: 'https://push.example/1', keys: { p256dh: 'x', auth: 'y' } });
  await db.collection('push').doc('p2').set({ uid: 'u-dono', endpoint: 'https://push.example/velha', keys: { p256dh: 'x', auth: 'y' } });
  const enviados = [];
  const enviarPush = async (s, m) => { enviados.push([s.endpoint, m.titulo]); return s.endpoint.endsWith('velha') ? 'expirada' : 'ok'; };
  const chamadas = [];
  const fetchFalso = async (url, op) => { chamadas.push({ url, corpo: JSON.parse(op.body) }); return { ok: true, json: async () => ({ claude_code_session_url: 'https://claude.ai/code/x' }) }; };
  const agente = criarAgente({ db, rotina: { id: 'rot_1', token: 't' }, fetch: fetchFalso });
  const rodar = (iso) => rodarAvisos({ db, carregarShows, enviarPush, agente, dono: DONO, agora: () => new Date(iso), base: 'https://app' });
  await rodar('2026-12-18T09:50:00-03:00'); // primeira rodada: conhece a base
  await rodar('2026-12-18T09:56:00-03:00');
  assert.equal(chamadas.length, 1, 'só o dono dispara o agente');
  assert.match(chamadas[0].url, /routines\/rot_1\/fire$/);
  assert.match(chamadas[0].corpo.text, /alanis-sp/);
  assert.equal(db.dados.has('push/p2'), false, 'assinatura expirada é apagada');
  assert.ok(enviados.some(([e, t]) => e.endsWith('/1') && /em 10 minutos/.test(t)), 'lembrete chegou ao celular');
  await rodar('2026-12-18T10:01:00-03:00');
  assert.equal(chamadas.length, 1, 'não dispara de novo a mesma abertura');
});

test('HTTP: MCP exige token; só o dono autoriza o conector; ferramentas e API respondem', async () => {
  const db = await banco({ escolhas: { 'alanis-sp': { preparar: true, comprar: true, qtd: 2, teto: 1300 } } });
  await db.collection('push').doc('p1').set({ uid: 'u-outro', endpoint: 'https://push.example/1', keys: {} });
  const enviarPush = async () => 'ok';
  const app = criarApp({ db, verificarIdToken, dono: DONO, base: 'http://teste', rotina: {}, carregarShows, enviarPush, vapidPublica: () => 'CHAVE-PUBLICA' });
  const srv = await new Promise((ok) => { const s = app.listen(0, () => ok(s)); });
  const url = `http://127.0.0.1:${srv.address().port}`;
  try {
    let r = await fetch(url + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(r.status, 401);
    assert.match(r.headers.get('www-authenticate'), /radar-de-shows/);

    const redirect = 'https://claude.ai/api/mcp/auth_callback';
    r = await fetch(url + '/oauth/registrar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ redirect_uris: [redirect], client_name: 'Claude' }) });
    const { client_id } = await r.json();
    const verificador = crypto.randomBytes(32).toString('base64url');
    const desafio = crypto.createHash('sha256').update(verificador).digest('base64url');
    const q = new URLSearchParams({ client_id, redirect_uri: redirect, response_type: 'code', code_challenge: desafio, code_challenge_method: 'S256', state: 'abc', scope: 'radar-de-shows' });
    r = await fetch(url + '/oauth/autorizar?' + q, { redirect: 'manual' });
    const reqId = new URL(r.headers.get('location')).searchParams.get('req');
    r = await fetch(url + '/oauth/aprovar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ req: reqId, idToken: 'tok-outro', decisao: 'aprovar' }) });
    assert.equal(r.status, 403, 'outra conta não autoriza o conector');
    r = await fetch(url + '/oauth/aprovar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ req: reqId, idToken: 'tok-dono', decisao: 'aprovar' }) });
    const code = new URL((await r.json()).redirecionar).searchParams.get('code');
    r = await fetch(url + '/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code, client_id, redirect_uri: redirect, code_verifier: verificador }) });
    const { access_token } = await r.json();
    const mcp = async (method, params) => (await fetch(url + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: 'Bearer ' + access_token },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json();
    const lista = await mcp('tools/list', {});
    assert.deepEqual(lista.result.tools.map((t) => t.name).sort(), ['radar_pedidos', 'radar_registrar_compra', 'radar_show']);
    const ped = await mcp('tools/call', { name: 'radar_pedidos', arguments: {} });
    assert.equal(JSON.parse(ped.result.content[0].text).pedidos[0].show_id, 'alanis-sp');
    const acima = await mcp('tools/call', { name: 'radar_registrar_compra', arguments: { show_id: 'alanis-sp', estado: 'comprado', valor_total: 2000 } });
    assert.ok(acima.result.isError && /teto/.test(acima.result.content[0].text));

    r = await fetch(url + '/api/config');
    assert.equal((await r.json()).vapid, 'CHAVE-PUBLICA');
    for (const [tok, esperado] of [['tok-dono', true], ['tok-outro', false]]) {
      const e = await fetch(url + '/api/eu', { method: 'POST', headers: { authorization: 'Bearer ' + tok } });
      assert.equal(e.status, 200); assert.equal((await e.json()).dono, esperado);
    }
    assert.equal((await fetch(url + '/api/eu', { method: 'POST' })).status, 403);
    // perfil trazido do projeto anterior: só para o mesmo e-mail verificado, uma vez, sem sobrescrever
    const sha = (e) => crypto.createHash('sha256').update(e).digest('hex');
    await db.collection('migracao').doc(sha('amigo@exemplo.com')).set({ email: 'amigo@exemplo.com', perfil: { idolos: ['Gilberto Gil'] }, cadastroFeito: true });
    await db.collection('usuarios').doc('u-outro').set({ email: 'outro@exemplo.com', perfil: { idolos: ['Novo'] } });
    await db.collection('migracao').doc(sha('outro@exemplo.com')).set({ email: 'outro@exemplo.com', perfil: { idolos: ['Velho'] }, cadastroFeito: true });
    const trazer = async (tok) => (await fetch(url + '/api/trazer-perfil', { method: 'POST', headers: { authorization: 'Bearer ' + tok } }));
    assert.equal((await trazer('tok-naoverif')).status, 403, 'e-mail não verificado não leva nada');
    assert.equal((await (await trazer('tok-intruso')).json()).trazido, false, 'outro e-mail não acha nada');
    assert.equal((await (await trazer('tok-amigo')).json()).trazido, true);
    assert.deepEqual(db.dados.get('usuarios/u-amigo-novo').perfil.idolos, ['Gilberto Gil']);
    assert.equal(db.dados.get('migracao/' + sha('amigo@exemplo.com')).trazido, true, 'fica a marca, sem os dados');
    assert.equal((await (await trazer('tok-amigo')).json()).trazido, false, 'só uma vez');
    assert.equal((await (await trazer('tok-outro')).json()).trazido, false, 'conta que já tem perfil no projeto novo não é sobrescrita');
    assert.deepEqual(db.dados.get('usuarios/u-outro').perfil.idolos, ['Novo']);
    r = await fetch(url + '/api/agente', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer tok-outro' }, body: '{}' });
    assert.equal(r.status, 403);
    r = await fetch(url + '/api/agente', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer tok-dono' }, body: '{}' });
    assert.equal(r.status, 503, 'sem rotina configurada');
    r = await fetch(url + '/api/push-teste', { method: 'POST', headers: { authorization: 'Bearer tok-outro' } });
    assert.equal((await r.json()).enviados, 1, 'qualquer usuário logado testa o aviso no próprio aparelho');
  } finally { await new Promise((ok) => srv.close(ok)); }
});
