import { test } from 'node:test';
import assert from 'node:assert/strict';
import { avisar } from '../coletor/avisar.mjs';
import { criarBanco, escreverCampos, lerCampos } from '../coletor/banco.mjs';
import { preparar } from '../infra/preparar-nuvem.mjs';

function falso(inicial = {}) {
  const d = structuredClone(inicial); const n = { gravou: 0 };
  return { d, n,
    listar: async (c) => Object.entries(d[c] || {}).map(([id, dados]) => ({ id, dados: structuredClone(dados) })),
    pegar: async (c, id) => structuredClone(d[c]?.[id] ?? null),
    gravar: async (c, id, x) => { n.gravou++; (d[c] ||= {})[id] = structuredClone(x); },
    criar: async (c, id, x) => { if (d[c]?.[id]) return false; (d[c] ||= {})[id] = structuredClone(x); return true; },
    apagar: async (c, id) => { delete d[c]?.[id]; } };
}
const SHOW = { id: 's1', artista: 'Rush', cidade: 'Brasília', uf: 'DF', data: '2027-03-10', vendas: [{ tipo: 'geral', inicio: '2027-01-10T12:00:00-03:00' }] };
const pessoa = { perfil: { idolos: [] }, escolhas: { s1: { agenda: true } } };
const nuvem = () => falso({ shows_usuarios: { u1: pessoa }, shows_push: { a: { uid: 'u1', endpoint: 'https://p/a' }, b: { uid: 'u1', endpoint: 'https://p/b' }, c: { uid: 'outro', endpoint: 'https://p/c' } } });

test('avisos sem servidor: um lembrete por venda, só na janela, sem repetir e sem gravar à toa', async () => {
  const banco = nuvem(); const saiu = [];
  const rodar = (iso) => avisar({ banco, shows: [SHOW], agora: new Date(iso), enviar: async (s, m) => { saiu.push([s.endpoint, m]); return 'ok'; } });
  await rodar('2027-01-08T12:00:00-03:00'); assert.equal(saiu.length, 0, 'dois dias antes ainda não');
  await rodar('2027-01-09T09:00:00-03:00');
  assert.deepEqual(saiu.map((x) => x[0]), ['https://p/a', 'https://p/b'], 'só os aparelhos da pessoa');
  assert.match(saiu[0][1].titulo, /Rush abre em breve/); assert.match(saiu[0][1].corpo, /10\/01\/2027.*12:00/);
  const n = banco.n.gravou;
  await rodar('2027-01-10T11:50:00-03:00');
  assert.equal(saiu.length, 2); assert.equal(banco.n.gravou, n);
});

test('avisos sem servidor: falha de envio tenta de novo; aparelho expirado sai', async () => {
  const banco = nuvem(); let ordem = ['expirada', 'erro'];
  const enviar = async () => ordem.shift() || 'ok';
  const agora = new Date('2027-01-09T09:00:00-03:00');
  const r1 = await avisar({ banco, shows: [SHOW], agora, enviar });
  assert.deepEqual([r1.avisos, r1.falhas, r1.aparelhos_removidos], [0, 1, 1]); assert.ok(!banco.d.shows_push.a);
  const r2 = await avisar({ banco, shows: [SHOW], agora, enviar });
  assert.deepEqual([r2.avisos, r2.falhas], [1, 0]);
});

test('publicação: cria a chave uma vez, o site só recebe a pública, dono trocado sai', async () => {
  const banco = falso({ shows_donos: { velho: { email: 'velho@x.com' } } }); let n = 0;
  const gerar = () => ({ publicKey: 'PUB' + ++n, privateKey: 'SEGREDO' });
  const a = await preparar({ banco, dono: ' Dono@X.com', gerar }); const b = await preparar({ banco, dono: 'dono@x.com', gerar });
  assert.deepEqual(a, { vapid: 'PUB1' }); assert.deepEqual(b, a); assert.equal(n, 1);
  assert.deepEqual(Object.values(banco.d.shows_donos), [{ email: 'dono@x.com' }]);
});

test('banco: ida e volta dos tipos, e erro de leitura não vira lista vazia', async () => {
  const o = { a: 'x', n: 3, f: 1.5, b: false, z: null, l: [1, { k: 'v' }], m: { 's|0|10': 'coberto' }, vazio: {}, lv: [] };
  assert.deepEqual(lerCampos(JSON.parse(JSON.stringify(escreverCampos(o)))), o);
  await assert.rejects(criarBanco({ token: 't', fetch: async () => ({ ok: false, status: 403 }) }).listar('shows_usuarios'), /403/);
});
