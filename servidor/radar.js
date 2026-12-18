// Núcleo do servidor do Radar de Shows: pedidos ao agente, registro das tentativas de compra e avisos.
// Regras fixas (CLAUDE.md): só site oficial, nunca acima do teto, concluir só com autorização e aprovação no Cofre.
import { proximaVenda, situacaoVenda, temParceiro, showPassou, ehIdolo, linkCompra } from './comum/recomendar.js';
import { analisarIngressos, melhorDentroDoTeto } from './comum/analise.js';

export class ErroRadar extends Error {}

export const ESTADOS_COMPRA = {
  iniciada: 'Agente entrou no site oficial',
  fila: 'Na fila virtual (precisa de você)',
  verificacao: 'Pede "não sou robô" ou código (precisa de você)',
  carrinho: 'Carrinho montado',
  aguardando_aprovacao: 'Esperando sua aprovação no Cofre',
  comprado: 'Comprado',
  sem_ingresso: 'Esgotado ou setor indisponível',
  bloqueado: 'O site bloqueou o acesso automático',
  desistiu: 'Parou: regra do pedido (teto, setor ou autorização)',
  falhou: 'Falhou'
};
const PRECISA_VOCE = new Set(['fila', 'verificacao', 'aguardando_aprovacao', 'bloqueado', 'falhou', 'sem_ingresso']);

const limpo = (o) => JSON.parse(JSON.stringify(o ?? null));

export function criarRadar({ db, dono, carregarShows, agora = () => new Date() }) {
  const DONO = String(dono || '').trim().toLowerCase();

  async function usuarioDono() {
    if (!DONO) throw new ErroRadar('Servidor sem DONO_EMAIL configurado.');
    const r = await db.collection('usuarios').where('email', '==', DONO).get();
    if (!r.docs.length) throw new ErroRadar('O dono ainda não entrou no app com a conta Google (abra o app e toque em Entrar).');
    const d = r.docs[0];
    return { uid: d.id, ...d.data() };
  }

  function montarPedido(s, e, perfil, ticketeiras, compra) {
    const qtd = Number(e.qtd || perfil.quantidade || 1);
    const teto = e.teto ? Number(e.teto) : null;
    const a = analisarIngressos(s, perfil);
    const sugerido = e.setor ? { setor: e.setor, origem: 'escolha do usuário' }
      : a.linhas?.length ? (() => { const m = melhorDentroDoTeto(a, qtd, teto); return m ? { setor: m.setor.nome, preco_unitario: m.preco, total: m.preco * qtd, origem: teto ? 'melhor da análise dentro do teto' : 'melhor da análise' } : { setor: null, origem: 'nenhum setor cabe no teto: NÃO comprar' }; })()
      : { setor: null, origem: 'preços ainda não coletados: escolher no site respeitando o teto' };
    const vendas = (s.vendas || []).map((v) => ({ tipo: v.tipo, parceiro: v.parceiro || null, publico: v.publico || null, inicio: v.inicio || null, fim: v.fim || null,
      situacao: situacaoVenda(v, agora()), usuario_tem: v.tipo === 'geral' || !v.parceiro || temParceiro(perfil, v.parceiro), desconto: v.desconto_regra || null }));
    const link = linkCompra(s, ticketeiras);
    return {
      show_id: s.id, artista: s.artista, cidade: s.cidade, uf: s.uf, data: s.data, local: s.local || null, situacao_show: s.situacao || null,
      site_oficial: link ? { url: link.url, tipo: link.tipo, ticketeira: s.ticketeira || null } : null,
      proxima_venda: proximaVenda(s, perfil, agora()), vendas,
      quantidade: qtd, teto_total: teto,
      autorizacao: e.comprar ? 'concluir com aprovação no Cofre' : 'só preparar o carrinho e chamar o usuário',
      setor: sugerido, meia_entrada: Boolean(perfil.meia), parceiros_do_usuario: perfil.parceiros || [],
      limite_cpf: s.limite_cpf || null,
      compra: compra || null
    };
  }

  async function pedidos({ incluirPassados = false } = {}) {
    const u = await usuarioDono();
    const base = await carregarShows();
    const compras = await db.collection('compras').where('uid', '==', u.uid).get();
    const porShow = Object.fromEntries(compras.docs.map((d) => [d.data().show_id, d.data()]));
    const perfil = u.perfil || {};
    const lista = [];
    for (const [id, e] of Object.entries(u.escolhas || {})) {
      if (!e || !(e.preparar || e.comprar)) continue;
      const s = base.shows.find((x) => x.id === id);
      if (!s) { lista.push({ show_id: id, erro: 'show não está mais na base' }); continue; }
      if (!incluirPassados && showPassou(s, agora())) continue;
      lista.push(montarPedido(s, e, perfil, base.ticketeiras || {}, porShow[id]));
    }
    lista.sort((a, b) => String(a.proxima_venda?.inicio || 'z').localeCompare(String(b.proxima_venda?.inicio || 'z')));
    return { usuario: u.email, regras: REGRAS, pedidos: lista };
  }

  async function show({ id }) {
    const base = await carregarShows();
    const s = base.shows.find((x) => x.id === id);
    if (!s) throw new ErroRadar('Show não encontrado: ' + id);
    return { ...s, link_oficial: linkCompra(s, base.ticketeiras || {}) };
  }

  async function registrarCompra(a) {
    const estado = String(a.estado || '');
    if (!ESTADOS_COMPRA[estado]) throw new ErroRadar('Estado inválido. Use: ' + Object.keys(ESTADOS_COMPRA).join(', '));
    const u = await usuarioDono();
    const e = (u.escolhas || {})[a.show_id];
    if (!e || !(e.preparar || e.comprar)) throw new ErroRadar('Não há pedido do usuário para este show. Nada a registrar.');
    const teto = e.teto ? Number(e.teto) : null;
    const total = a.valor_total == null ? null : Number(a.valor_total);
    if (['aguardando_aprovacao', 'comprado'].includes(estado)) {
      if (!e.comprar) throw new ErroRadar('O usuário autorizou só preparar o carrinho. Registre "carrinho" e chame o usuário; não peça pagamento.');
      if (teto == null) throw new ErroRadar('Pedido sem teto: não pode seguir para pagamento. Registre "desistiu" e chame o usuário.');
      if (total == null || !(total > 0)) throw new ErroRadar('Informe valor_total (com taxas) lido na tela final.');
      if (total > teto) throw new ErroRadar(`Valor ${total.toFixed(2)} passa do teto ${teto.toFixed(2)}. Não pague: registre "desistiu" com o motivo.`);
    }
    if (a.url) {
      const base = await carregarShows();
      const s = base.shows.find((x) => x.id === a.show_id);
      const oficial = s && linkCompra(s, base.ticketeiras || {});
      const dominio = (x) => { try { return new URL(x).hostname.replace(/^www\./, ''); } catch { return ''; } };
      const ok = oficial && (dominio(a.url) === dominio(oficial.url) || dominio(a.url).endsWith('.' + dominio(oficial.url)) || dominio(oficial.url).endsWith('.' + dominio(a.url)));
      if (!ok) throw new ErroRadar('Endereço fora do site oficial deste show. Use só o site oficial.');
    }
    const id = `${u.uid}__${a.show_id}`;
    const ref = db.collection('compras').doc(id);
    const atual = (await ref.get()).data() || {};
    const em = agora().toISOString();
    const passo = limpo({ em, estado, texto: a.texto ? String(a.texto).slice(0, 600) : null, setor: a.setor || null, quantidade: a.quantidade || null, valor_total: total, url: a.url || null });
    await ref.set({
      uid: u.uid, show_id: a.show_id, estado, rotulo: ESTADOS_COMPRA[estado], precisa_voce: PRECISA_VOCE.has(estado),
      texto: passo.texto, setor: passo.setor, quantidade: passo.quantidade, valor_total: total, url: passo.url, atualizadoEm: em,
      historico: [...(atual.historico || []), passo].slice(-30)
    });
    return { ok: true, registrado: ESTADOS_COMPRA[estado], aviso_ao_usuario: PRECISA_VOCE.has(estado) ? 'O usuário recebe um aviso no celular.' : null };
  }

  return { usuarioDono, pedidos, show, registrarCompra };
}

export const REGRAS = [
  'Comprar só no site_oficial do pedido. Nunca em revenda, agregador ou site desconhecido.',
  'Login só com o acesso do Cofre (solicitar_acesso). Nunca pedir senha no chat.',
  'Fila virtual, CAPTCHA, "não sou robô" e códigos por SMS: não burlar. Registrar o estado (fila/verificacao) e chamar o usuário.',
  'Uma sessão só, como uma pessoa faria. Respeitar o limite por CPF.',
  'Nunca passar do teto_total (com taxas). Sem teto: não pagar.',
  'autorizacao "só preparar": montar o carrinho, registrar "carrinho" e parar.',
  'autorizacao "concluir": antes de pagar, registrar "aguardando_aprovacao" com valor_total e pedir solicitar_aprovacao no Cofre. Sem o sim, não paga.',
  'Registrar cada passo com radar_registrar_compra.'
];

// ---------- Avisos no celular ----------
const MIN = 60000;
const LEMBRETES = [[1440, 'amanhã'], [60, 'em 1 hora'], [10, 'em 10 minutos']];

// Calcula os avisos devidos agora para um usuário. Puro: quem envia e grava é o agendador.
export function calcularAvisos({ shows, usuario, estado = {}, compras = [], agora = new Date(), base = '' }) {
  const enviados = estado.enviados || {};
  const conhecidos = new Set(estado.conhecidos || []);
  const primeiraVez = !estado.conhecidos;
  const perfil = usuario.perfil || {};
  const escolhas = usuario.escolhas || {};
  const avisos = [];
  const add = (chave, titulo, corpo, url) => { if (!enviados[chave]) avisos.push({ chave, titulo, corpo, url: url || base + '/' }); };
  const t = agora.getTime();

  for (const s of shows) {
    const e = escolhas[s.id];
    const marcado = e && (e.agenda || e.interesse || e.preparar || e.comprar);
    if (marcado && !showPassou(s, agora)) {
      for (const [i, v] of (s.vendas || []).entries()) {
        if (!v.inicio) continue;
        if (v.tipo !== 'geral' && v.parceiro && !temParceiro(perfil, v.parceiro)) continue;
        const ini = new Date(v.inicio).getTime();
        const rot = v.tipo === 'geral' ? 'Venda geral' : `Pré-venda ${v.parceiro || ''}`.trim();
        const devidos = LEMBRETES.filter(([m]) => t >= ini - m * MIN && t < ini);
        if (devidos.length) {
          const [m, quando] = devidos[devidos.length - 1];
          add(`${s.id}|${i}|${m}`, `🎟️ ${rot} de ${s.artista} abre ${quando}`, `${s.cidade} · ${new Date(v.inicio).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' })}${v.desconto_regra ? ' · ' + v.desconto_regra : ''}`);
          for (const [m2] of devidos) enviados[`${s.id}|${i}|${m2}`] ||= 'coberto';
        } else if (t >= ini && t < ini + 30 * MIN) {
          add(`${s.id}|${i}|abriu`, `🟢 Abriu: ${rot} de ${s.artista}`, `${s.cidade}. Compre só no site oficial.`);
        }
      }
      for (const a of s.alertas || []) {
        add(`${s.id}|alerta|${a.tipo}|${a.em}`, a.tipo === 'cancelado' ? `❌ ${s.artista} em ${s.cidade}: cancelado` : `⚠️ ${s.artista} em ${s.cidade}: mudança anunciada`, String(a.texto || '').slice(0, 140), a.url || undefined);
      }
    }
    if (!conhecidos.has(s.id)) {
      if (!primeiraVez && !showPassou(s, agora) && s.situacao !== 'cancelado' && ehIdolo(s, perfil).length) {
        add(`${s.id}|novo`, `⭐ Show novo: ${s.artista}`, `${s.cidade}/${s.uf} · ${s.data.split('-').reverse().join('/')}`);
      }
      conhecidos.add(s.id);
    }
  }
  for (const c of compras) {
    if (c.precisa_voce) add(`compra|${c.show_id}|${c.estado}|${c.atualizadoEm}`, `🛒 Agente: ${c.rotulo}`, `${c.texto || ''}`.slice(0, 160) || 'Abra o Radar para ver.');
  }
  return { avisos, estado: { enviados: { ...enviados, ...Object.fromEntries(avisos.map((a) => [a.chave, agora.toISOString()])) }, conhecidos: [...conhecidos] } };
}

// Pedidos cuja venda (que o usuário pode usar) abre nos próximos minutos: hora de chamar o agente.
export function pedidosAbrindo({ shows, usuario, agora = new Date(), antecedenciaMin = 6, disparados = {} }) {
  const perfil = usuario.perfil || {};
  const t = agora.getTime();
  const saida = [];
  for (const [id, e] of Object.entries(usuario.escolhas || {})) {
    if (!e || !(e.preparar || e.comprar)) continue;
    const s = shows.find((x) => x.id === id);
    if (!s || s.situacao === 'cancelado' || showPassou(s, agora)) continue;
    for (const [i, v] of (s.vendas || []).entries()) {
      if (!v.inicio) continue;
      if (v.tipo !== 'geral' && v.parceiro && !temParceiro(perfil, v.parceiro)) continue;
      const ini = new Date(v.inicio).getTime();
      const chave = `${id}|${i}`;
      if (t >= ini - antecedenciaMin * MIN && t < ini + 20 * MIN && !disparados[chave]) saida.push({ chave, show: s, venda: v });
    }
  }
  return saida;
}

export function prune(enviados, agora = new Date(), dias = 120) {
  const limite = agora.getTime() - dias * 864e5;
  return Object.fromEntries(Object.entries(enviados).filter(([, em]) => em === 'coberto' || Date.parse(em) > limite).slice(-3000));
}
