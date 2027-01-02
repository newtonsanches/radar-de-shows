// Servidor do Radar de Shows: OAuth + conector MCP "Radar de Shows" (/mcp) + API do app (/api/*).
// O servidor não paga nada: o pagamento é do agente, só com a aprovação do usuário no Cofre.
import express from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import crypto from 'node:crypto';
import { criarOAuth, ESCOPO } from './oauth.js';
import { criarRadar, ErroRadar, ESTADOS_COMPRA, REGRAS } from './radar.js';
import { criarAgente, criarUsuario } from './agente.js';

export const VERSAO_CONECTOR = '1.0.0';
const INSTRUCOES = 'Radar de Shows: pedidos de compra de ingresso do usuário. Comece por radar_pedidos. '
  + 'Regras fixas: ' + REGRAS.join(' ');

export function criarMcp(radar) {
  const s = new McpServer({ name: 'Radar de Shows', version: VERSAO_CONECTOR }, { instructions: INSTRUCOES });
  const resposta = (o) => ({ content: [{ type: 'text', text: JSON.stringify(o, null, 2) }] });
  const seguro = (fn) => async (args) => {
    try { return resposta(await fn(args || {})); }
    catch (e) { return { isError: true, content: [{ type: 'text', text: e instanceof ErroRadar ? e.message : 'Erro interno do Radar de Shows.' }] }; }
  };

  s.registerTool('radar_pedidos', {
    title: 'Pedidos de compra',
    description: 'Lista os shows em que o usuário pediu ao agente para preparar ou concluir a compra: site oficial, vendas (com quais o usuário pode usar), '
      + 'quantidade, teto total, setor sugerido (já dentro do teto), autorização e o último estado registrado. Traz também as regras fixas.',
    inputSchema: { incluir_passados: z.boolean().optional() },
    annotations: { readOnlyHint: true }
  }, seguro((a) => radar.pedidos({ incluirPassados: a.incluir_passados })));

  s.registerTool('radar_show', {
    title: 'Dados de um show',
    description: 'Tudo o que o Radar sabe de um show: setores e preços, vendas, fontes, alertas e o link oficial.',
    inputSchema: { id: z.string().min(1).max(160) },
    annotations: { readOnlyHint: true }
  }, seguro((a) => radar.show(a)));

  s.registerTool('radar_registrar_compra', {
    title: 'Registrar passo da compra',
    description: 'Registra o que aconteceu na compra, para o usuário ver no app e receber aviso quando precisar dele. Estados: '
      + Object.entries(ESTADOS_COMPRA).map(([k, v]) => `${k} (${v})`).join(', ') + '. '
      + 'aguardando_aprovacao e comprado exigem autorização "concluir", teto e valor_total (com taxas) dentro do teto; o servidor recusa se não. '
      + 'url, se enviada, tem de ser do site oficial do show. Nunca registre dados de cartão.',
    inputSchema: {
      show_id: z.string().min(1).max(160),
      estado: z.enum(Object.keys(ESTADOS_COMPRA)),
      texto: z.string().max(600).optional(),
      setor: z.string().max(120).optional(),
      quantidade: z.number().int().min(1).max(10).optional(),
      valor_total: z.number().min(0).max(100000).optional(),
      url: z.string().url().max(500).optional()
    }
  }, seguro((a) => radar.registrarCompra(a)));
  return s;
}

export function criarApp(deps) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '20kb' }));
  app.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  const oauth = criarOAuth(deps);
  const radar = criarRadar(deps);
  const agente = criarAgente(deps);
  const usuario = criarUsuario(deps);
  const base = deps.base;
  const responder = (res, r) => (r.redirecionar ? res.redirect(302, r.redirecionar) : r.json ? res.status(r.status || 200).json(r.json) : res.status(r.status || 200).type('text').send(r.texto));
  const envolver = (fn) => (req, res) => fn(req, res).catch((e) => (e instanceof ErroRadar ? res.status(400).json({ erro: e.message }) : res.status(500).json({ error: 'server_error' })));

  app.get(['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp'], (req, res) => res.json(oauth.metadadosRecurso()));
  app.get(['/.well-known/oauth-authorization-server', '/.well-known/oauth-authorization-server/mcp'], (req, res) => res.json(oauth.metadadosServidor()));
  app.post('/oauth/registrar', envolver(async (req, res) => responder(res, await oauth.registrarCliente(req.body))));
  app.get('/oauth/autorizar', envolver(async (req, res) => responder(res, await oauth.iniciarAutorizacao(req.query))));
  app.get('/oauth/pedido', envolver(async (req, res) => { const d = await oauth.detalhesPedido(req.query.req); return d ? res.json(d) : res.status(404).json({ erro: 'expirado' }); }));
  app.post('/oauth/aprovar', envolver(async (req, res) => responder(res, await oauth.aprovar(req.body || {}))));
  app.post('/oauth/token', envolver(async (req, res) => responder(res, await oauth.token(req.body || {}))));

  // API do app
  app.get('/api/config', envolver(async (req, res) => res.json({ vapid: deps.vapidPublica ? deps.vapidPublica() : null, agente: agente.configurado(), conector: base + '/mcp' })));
  app.post('/api/agente', envolver(async (req, res) => responder(res, await agente.rodar(req.get('authorization'), req.body || {}))));
  // Diz ao app se quem entrou é o dono (só o dono vê o agente de compra).
  app.post('/api/eu', envolver(async (req, res) => {
    const u = await usuario(req.get('authorization'));
    if (!u) return res.status(403).json({ erro: 'sem_acesso' });
    const dono = String(deps.dono || '').trim().toLowerCase();
    res.json({ dono: !!dono && String(u.email || '').toLowerCase() === dono });
  }));
  // Mudança de projeto (26/12/2026): o perfil do projeto anterior espera em migracao/{SHA-256 do e-mail}
  // (infra/migrar.mjs). Só é entregue a quem entra com aquele e-mail verificado, e só se a conta ainda não tem perfil aqui.
  app.post('/api/trazer-perfil', envolver(async (req, res) => {
    const u = await usuario(req.get('authorization'));
    if (!u || !u.email) return res.status(403).json({ erro: 'sem_acesso' });
    const email = String(u.email).trim().toLowerCase();
    const destino = deps.db.collection('usuarios').doc(u.uid);
    const origem = deps.db.collection('migracao').doc(crypto.createHash('sha256').update(email).digest('hex'));
    const trazido = await deps.db.runTransaction(async (t) => {
      const [d, o] = [await t.get(destino), await t.get(origem)];
      if (d.exists || !o.exists) return false;
      const dados = o.data();
      if (dados.trazido || String(dados.email || '').toLowerCase() !== email) return false;
      t.set(destino, dados);
      t.set(origem, { trazido: true, em: new Date().toISOString() }); // marca: a cópia não volta a ser feita
      return true;
    });
    res.json({ trazido });
  }));
  app.post('/api/push-teste', envolver(async (req, res) => {
    const u = await usuario(req.get('authorization'));
    if (!u) return res.status(403).json({ erro: 'sem_acesso' });
    const subs = (await deps.db.collection('push').where('uid', '==', u.uid).get()).docs;
    if (!subs.length) return res.status(400).json({ erro: 'Este aparelho ainda não ativou os avisos.' });
    let enviados = 0;
    for (const s of subs) if ((await deps.enviarPush(s.data(), { titulo: '🔔 Radar de Shows', corpo: 'Avisos ligados neste aparelho.', url: base + '/', tag: 'teste-' + crypto.randomUUID() })) === 'ok') enviados++;
    res.json({ ok: true, enviados });
  }));

  const exigirToken = async (req, res, next) => {
    let t = null;
    try { t = await oauth.validarAcesso(req.get('authorization')); } catch { return res.status(500).json({ error: 'server_error' }); }
    if (!t) {
      res.set('WWW-Authenticate', `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource", scope="${ESCOPO}"`);
      return res.status(401).json({ error: 'invalid_token' });
    }
    next();
  };
  app.post('/mcp', exigirToken, envolver(async (req, res) => {
    const servidor = criarMcp(radar);
    const transporte = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { transporte.close(); servidor.close(); });
    await servidor.connect(transporte);
    await transporte.handleRequest(req, res, req.body);
  }));
  app.all('/mcp', (req, res) => res.status(405).set('Allow', 'POST').json({ error: 'method_not_allowed' }));
  return app;
}
