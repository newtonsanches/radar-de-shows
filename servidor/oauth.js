// OAuth 2.1 do conector Radar de Shows (copiado do Painel PF) (especificação de autorização do MCP), no mesmo desenho do Cofre:
// metadados, registro dinâmico de cliente, autorização com PKCE (S256) e tokens.
// Só o dono (login Google verificado) aprova. Tokens são guardados apenas como hash.
// Um único recurso (/mcp) e um único escopo (radar-de-shows): um token do Cofre ou de outro painel não abre o Radar.

import crypto from 'node:crypto';

export const ESCOPO = 'radar-de-shows';
const DESTINOS_PERMITIDOS = ['claude.ai', 'claude.com'];
const H = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const aleatorio = (n = 32) => crypto.randomBytes(n).toString('base64url');
const b64url = (buf) => Buffer.from(buf).toString('base64url');

export function redirecionamentoValido(uri) {
  try {
    const u = new URL(uri);
    return u.protocol === 'https:' && DESTINOS_PERMITIDOS.some((d) => u.hostname === d || u.hostname.endsWith('.' + d));
  } catch { return false; }
}

export function criarOAuth({ db, verificarIdToken, dono, base, agora = () => new Date() }) {
  const DONO = String(dono || '').trim().toLowerCase();
  const col = (c) => db.collection(c);
  const ms = (d) => (d && d.toDate ? d.toDate() : new Date(d)).getTime();

  const metadadosRecurso = () => ({ resource: base + '/mcp', authorization_servers: [base], bearer_methods_supported: ['header'], scopes_supported: [ESCOPO], resource_name: 'Radar de Shows' });
  const metadadosServidor = () => ({
    issuer: base, authorization_endpoint: base + '/oauth/autorizar', token_endpoint: base + '/oauth/token', registration_endpoint: base + '/oauth/registrar',
    response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'], scopes_supported: [ESCOPO],
  });

  async function registrarCliente(corpo) {
    const uris = Array.isArray(corpo && corpo.redirect_uris) ? corpo.redirect_uris : [];
    if (!uris.length || !uris.every(redirecionamentoValido)) return { status: 400, json: { error: 'invalid_redirect_uri', error_description: 'Somente destinos do Claude são aceitos.' } };
    const id = 'cli_' + aleatorio(18);
    const t = agora();
    const doc = { redirect_uris: uris, client_name: String((corpo && corpo.client_name) || 'Cliente').slice(0, 80), criadoEm: t };
    await col('oauth_clientes').doc(id).set(doc);
    return { status: 201, json: { client_id: id, client_id_issued_at: Math.floor(t.getTime() / 1000), redirect_uris: uris, client_name: doc.client_name,
      token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] } };
  }

  async function iniciarAutorizacao(q) {
    const cli = q.client_id ? await col('oauth_clientes').doc(String(q.client_id)).get() : null;
    if (!cli || !cli.exists) return { status: 400, texto: 'Cliente desconhecido.' };
    const c = cli.data();
    if (!q.redirect_uri || !c.redirect_uris.includes(q.redirect_uri)) return { status: 400, texto: 'Destino de retorno não autorizado.' };
    const volta = (erro) => { const u = new URL(q.redirect_uri); u.searchParams.set('error', erro); if (q.state) u.searchParams.set('state', q.state); return { redirecionar: u.toString() }; };
    if (q.response_type !== 'code') return volta('unsupported_response_type');
    if (!q.code_challenge || q.code_challenge_method !== 'S256') return volta('invalid_request');
    const pedidos = String(q.scope || '').split(/\s+/).filter(Boolean);
    if (pedidos.some((s) => s !== ESCOPO)) return volta('invalid_scope');
    if (q.resource && String(q.resource).replace(/\/+$/, '') !== base + '/mcp') return volta('invalid_target');
    const id = aleatorio(18);
    await col('oauth_pedidos').doc(id).set({ cliente: String(q.client_id), nomeCliente: c.client_name, redirect: q.redirect_uri, state: q.state || null,
      desafio: q.code_challenge, expira: new Date(agora().getTime() + 10 * 60000) });
    return { redirecionar: base + '/autorizar.html?req=' + encodeURIComponent(id) };
  }

  async function detalhesPedido(id) {
    const d = await col('oauth_pedidos').doc(String(id)).get();
    if (!d.exists || ms(d.data().expira) < agora().getTime()) return null;
    return { cliente: d.data().nomeCliente, destino: new URL(d.data().redirect).hostname, escopo: ESCOPO };
  }

  async function aprovar({ req, idToken, decisao }) {
    const ref = col('oauth_pedidos').doc(String(req || ''));
    const d = await ref.get();
    if (!d.exists || ms(d.data().expira) < agora().getTime()) return { status: 400, json: { erro: 'Pedido de autorização expirado. Volte ao Claude e conecte de novo.' } };
    let u;
    try { u = await verificarIdToken(String(idToken || '')); } catch { return { status: 401, json: { erro: 'Login inválido.' } }; }
    if (!DONO || !u.email || String(u.email).toLowerCase() !== DONO || u.email_verified !== true) return { status: 403, json: { erro: 'Esta conta não pode autorizar o Radar de Shows.' } };
    const p = d.data();
    await ref.delete();
    const destino = new URL(p.redirect);
    if (p.state) destino.searchParams.set('state', p.state);
    if (decisao !== 'aprovar') { destino.searchParams.set('error', 'access_denied'); return { status: 200, json: { redirecionar: destino.toString() } }; }
    const codigo = aleatorio(32);
    await col('oauth_codigos').doc(H(codigo)).set({ cliente: p.cliente, redirect: p.redirect, desafio: p.desafio, expira: new Date(agora().getTime() + 5 * 60000) });
    destino.searchParams.set('code', codigo);
    return { status: 200, json: { redirecionar: destino.toString() } };
  }

  async function emitirTokens(cliente) {
    const acesso = aleatorio(32), renovacao = aleatorio(40), t = agora().getTime();
    await col('oauth_tokens').doc(H(acesso)).set({ tipo: 'acesso', cliente, expira: new Date(t + 3600e3) });
    await col('oauth_tokens').doc(H(renovacao)).set({ tipo: 'renovacao', cliente, expira: new Date(t + 30 * 864e5) });
    return { access_token: acesso, token_type: 'Bearer', expires_in: 3600, refresh_token: renovacao, scope: ESCOPO };
  }

  async function token(corpo) {
    const erro = (e, d) => ({ status: 400, json: { error: e, ...(d ? { error_description: d } : {}) } });
    const g = corpo && corpo.grant_type;
    if (g === 'authorization_code') {
      const ref = col('oauth_codigos').doc(H(corpo.code || ''));
      const d = await ref.get();
      if (!d.exists) return erro('invalid_grant');
      const c = d.data();
      await ref.delete(); // uso único
      if (ms(c.expira) < agora().getTime()) return erro('invalid_grant', 'código expirado');
      if (c.cliente !== corpo.client_id || c.redirect !== corpo.redirect_uri) return erro('invalid_grant');
      if (!corpo.code_verifier || b64url(crypto.createHash('sha256').update(String(corpo.code_verifier)).digest()) !== c.desafio) return erro('invalid_grant', 'PKCE inválido');
      return { status: 200, json: await emitirTokens(c.cliente) };
    }
    if (g === 'refresh_token') {
      const ref = col('oauth_tokens').doc(H(corpo.refresh_token || ''));
      const d = await ref.get();
      if (!d.exists || d.data().tipo !== 'renovacao' || ms(d.data().expira) < agora().getTime()) return erro('invalid_grant');
      if (corpo.client_id && corpo.client_id !== d.data().cliente) return erro('invalid_grant');
      await ref.delete(); // rotação
      return { status: 200, json: await emitirTokens(d.data().cliente) };
    }
    return erro('unsupported_grant_type');
  }

  async function validarAcesso(cabecalho) {
    const m = /^Bearer\s+(.+)$/i.exec(String(cabecalho || ''));
    if (!m) return null;
    const d = await col('oauth_tokens').doc(H(m[1].trim())).get();
    if (!d.exists || d.data().tipo !== 'acesso' || ms(d.data().expira) < agora().getTime()) return null;
    return { cliente: d.data().cliente };
  }

  return { metadadosRecurso, metadadosServidor, registrarCliente, iniciarAutorizacao, detalhesPedido, aprovar, token, validarAcesso };
}

