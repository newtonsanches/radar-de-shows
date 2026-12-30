import { temParceiro, showPassou, ehIdolo } from './recomendar.js';

// ---------- Avisos no celular ----------
const MIN = 60000;
export const LEMBRETES = [[1440, 'amanhã'], [60, 'em 1 hora'], [10, 'em 10 minutos']];
// Sem servidor quem avisa é o GitHub, que roda com horas de atraso: um aviso só, um dia e meio antes, com a data no texto.
export const LEMBRETE_GRATIS = [[2160, 'em breve']];

// Calcula os avisos devidos agora para um usuário. Puro: quem envia e grava é o agendador.
export function calcularAvisos({ shows, usuario, estado = {}, compras = [], agora = new Date(), base = '', lembretes = LEMBRETES }) {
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
        const devidos = lembretes.filter(([m]) => t >= ini - m * MIN && t < ini);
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

export function prune(enviados, agora = new Date(), dias = 120) {
  const limite = agora.getTime() - dias * 864e5;
  return Object.fromEntries(Object.entries(enviados).filter(([, em]) => em === 'coberto' || Date.parse(em) > limite).slice(-3000));
}
