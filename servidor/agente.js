// Chama a rotina do Claude ("Radar de Shows — compra") pelo gatilho oficial de API, como no Painel PF.
// O token da rotina fica só no servidor (segredo do GitHub, gravado no .env na publicação).
const LIMITE_TEXTO = 2000;
const INTERVALO_MS = 2 * 60 * 1000;

export function criarDono({ verificarIdToken, dono }) {
  return async function autorizar(cabecalho) {
    const m = /^Bearer\s+(.+)$/i.exec(cabecalho || '');
    if (!m) return null;
    try {
      const t = await verificarIdToken(m[1]);
      if (!t || !t.email_verified || String(t.email || '').toLowerCase() !== String(dono || '').trim().toLowerCase()) return null;
      return t;
    } catch { return null; }
  };
}

// Qualquer usuário logado (para sincronizar e receber avisos); o agente é só do dono.
export function criarUsuario({ verificarIdToken }) {
  return async function autorizar(cabecalho) {
    const m = /^Bearer\s+(.+)$/i.exec(cabecalho || '');
    if (!m) return null;
    try { const t = await verificarIdToken(m[1]); return t && t.email_verified ? t : null; } catch { return null; }
  };
}

export function criarAgente(deps) {
  const { db } = deps;
  const rotina = deps.rotina || {};
  const buscar = deps.fetch || fetch;
  const agora = deps.agora ? () => deps.agora().getTime() : () => Date.now();
  const autorizar = criarDono(deps);
  const configurado = () => Boolean(rotina.id && rotina.token);

  async function disparar(texto) {
    if (!configurado()) return { ok: false, erro: 'nao_configurado' };
    const r = await buscar(`https://api.anthropic.com/v1/claude_code/routines/${encodeURIComponent(rotina.id)}/fire`, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + rotina.token, 'anthropic-version': '2023-06-01', 'anthropic-beta': 'experimental-cc-routine-2026-04-01', 'content-type': 'application/json' },
      body: JSON.stringify({ text: String(texto).slice(0, LIMITE_TEXTO * 2) })
    });
    let j = null; try { j = await r.json(); } catch { /* sem corpo */ }
    if (!r.ok) return { ok: false, erro: 'falha_rotina', status: r.status };
    return { ok: true, sessao: (j && j.claude_code_session_url) || null };
  }

  // Botão "Chamar o agente agora" do app (só o dono).
  async function rodar(cabecalho, corpo) {
    if (!(await autorizar(cabecalho))) return { status: 403, json: { erro: 'sem_acesso' } };
    if (!configurado()) return { status: 503, json: { erro: 'nao_configurado' } };
    const texto = String((corpo && corpo.texto) || '').trim().slice(0, LIMITE_TEXTO);
    const ref = db.collection('config').doc('agente');
    const atual = await ref.get();
    const ultimo = atual.exists && atual.data().ultimoPedido;
    if (ultimo && agora() - Date.parse(ultimo.em) < INTERVALO_MS) return { status: 429, json: { erro: 'aguarde', desde: ultimo.em } };
    const em = new Date(agora()).toISOString();
    const r = await disparar(texto ? `Pedido do usuário, feito no Radar de Shows em ${em}:\n${texto}` : `Rodada pedida pelo usuário no Radar de Shows em ${em}: leia radar_pedidos e trate o que estiver com venda aberta.`);
    if (!r.ok) return { status: 502, json: { erro: r.erro, status: r.status } };
    const pedido = { em, texto: texto || null, sessao: r.sessao };
    await ref.set({ ultimoPedido: pedido }, { merge: true });
    return { status: 200, json: { ok: true, ...pedido } };
  }

  return { rodar, disparar, configurado };
}
