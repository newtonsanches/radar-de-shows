import { test } from 'node:test';
import assert from 'node:assert/strict';
import { migrar, idMigracao } from '../infra/migrar.mjs';

test('migração: perfis pelo e-mail (só cria), notícias sem sobrescrever, sem e-mail no id', async () => {
  const existentes = new Set(['shows_migracao/' + idMigracao('ja@x.com'), 'shows_noticias/n2']);
  const gravados = [];
  const fetch = async (url, op = {}) => {
    if (url.includes('/codex-51797/')) {
      assert.match(op.headers.authorization, /ANTIGO/);
      if (url.includes('/usuarios?') && !url.includes('pageToken')) return { ok: true, json: async () => ({ documents: [
        { name: 'x/usuarios/u1', fields: { email: { stringValue: 'Amigo@X.com ' }, perfil: { mapValue: {} } } },
        { name: 'x/usuarios/u2', fields: {} }], nextPageToken: 'p2' }) };
      if (url.includes('/usuarios?')) return { ok: true, json: async () => ({ documents: [{ name: 'x/usuarios/u3', fields: { email: { stringValue: 'ja@x.com' } } }] }) };
      return { ok: true, json: async () => ({ documents: [{ name: 'x/noticias/n1', fields: {} }, { name: 'x/noticias/n2', fields: {} }] }) };
    }
    assert.match(url, /\/radaresss\//); assert.equal(op.method, 'POST'); assert.match(op.headers.authorization, /NOVO/);
    const u = new URL(url); const chave = u.pathname.split('/').pop() + '/' + u.searchParams.get('documentId');
    if (existentes.has(chave)) return { ok: false, status: 409 };
    gravados.push(chave); return { ok: true, status: 200 };
  };
  const r = await migrar({ tokenAntigo: 'ANTIGO', tokenNovo: 'NOVO', fetch });
  assert.deepEqual(r, { perfis: 1, perfisJaExistiam: 1, perfisSemEmail: 1, noticias: 1, noticiasJaExistiam: 1, erros: 0 });
  assert.deepEqual(gravados, ['shows_migracao/' + idMigracao('amigo@x.com'), 'shows_noticias/n1']);
  assert.ok(!gravados.join().includes('amigo'));
});
