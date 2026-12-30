// IA do Radar de Shows: a parte comum aos dois radares fica em comum/ia.js; aqui, o que é deste app.
import { PROVEDORES } from './comum/ia.js';
export * from './comum/ia.js';

for (const p of Object.values(PROVEDORES)) p.privacidade += ' O app só manda dados de shows e as suas preferências de ingresso, nunca senhas.';

// ---------- O agente de análise: mesmas instruções para qualquer IA ----------
export const INSTRUCOES_AGENTE = `Você é o analista de ingressos do Radar de Shows, um app pessoal brasileiro.
Regras que valem sempre:
1. Use primeiro os DADOS fornecidos (preços, setores, vendas, descontos, cálculo do app). Não invente preço, data, setor ou desconto.
2. Sobre o local do show (visão do palco, acústica, acesso, sombra, filas), use o que você sabe só se tiver segurança. Se não souber, escreva "não sei" naquele campo. Nunca invente avaliação.
3. A MEMÓRIA DO APP traz o que já foi aprendido antes (por você, por outras IAs ou pelo usuário). O que o usuário escreveu vale mais que qualquer IA. Se discordar de algo da memória, diga isso em "incertezas".
4. Respeite o perfil: prioridades, tipos de ingresso preferidos, parceiros que o usuário tem, meia-entrada e o teto.
5. Compra só no site oficial indicado. Nunca sugira cambista, revenda ou site desconhecido.
6. Em "aprendizados", registre só fatos que servem para outros shows (sobre o local, a ticketeira ou o tipo de setor), curtos, e só se tiver segurança. Lista vazia se não houver.
7. Português do Brasil, direto e curto.`;

export const SCHEMA_ANALISE = {
  type: 'object', additionalProperties: false,
  required: ['resumo', 'setor_recomendado', 'motivo', 'sobre_o_local', 'alertas', 'como_economizar', 'aprendizados', 'incertezas'],
  properties: {
    resumo: { type: 'string', description: 'Duas ou três frases com a conclusão.' },
    setor_recomendado: { type: 'string', description: 'Nome exato de um setor da lista, ou vazio se não der para recomendar.' },
    motivo: { type: 'string' },
    sobre_o_local: { type: 'string', description: 'Visão, acústica, acesso. "não sei" se não souber.' },
    alertas: { type: 'array', items: { type: 'string' } },
    como_economizar: { type: 'array', items: { type: 'string' } },
    aprendizados: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['sobre', 'texto'],
        properties: { sobre: { type: 'string', description: 'Nome do local, da ticketeira ou do tipo de setor.' }, texto: { type: 'string' } }
      }
    },
    incertezas: { type: 'array', items: { type: 'string' } }
  }
};

// Escolhe da memória o que interessa a este show (local, cidade, artista, ticketeira) e o que veio do usuário.
export function memoriaRelevante(memoria, show, max = 30) {
  const chaves = [show.local, show.cidade, show.artista, show.ticketeira].filter(Boolean).map((x) => x.toLowerCase());
  const pontua = (m) => (m.provedor === 'voce' ? 2 : 0) + (chaves.some((k) => (m.sobre || '').toLowerCase().includes(k) || k.includes((m.sobre || '').toLowerCase())) ? 3 : 0);
  return (memoria || []).map((m) => [pontua(m), m]).filter(([p]) => p > 0).sort((a, b) => b[0] - a[0] || (b[1].em || '').localeCompare(a[1].em || '')).slice(0, max).map(([, m]) => m);
}

export function montarPedidoAnalise({ show, analise, perfil, escolha, memoria }) {
  const setores = (show.setores || []).map((s) => `- ${s.nome}${s.tipo ? ` [${s.tipo}]` : ''}: inteira ${s.inteira ?? '?'}${s.meia != null ? `, meia ${s.meia}` : ''}${s.exclusivo_parceiro ? ` (exclusivo ${s.exclusivo_parceiro})` : ''}${s.inclui ? ` inclui: ${s.inclui}` : ''}`).join('\n') || '(setores ainda não publicados)';
  const vendas = (show.vendas || []).map((v) => `- ${v.tipo === 'geral' ? 'Venda geral' : 'Pré-venda ' + (v.parceiro || '')}: ${v.inicio || v.texto || 'data não publicada'}${v.fim ? ' até ' + v.fim : ''}${v.desconto_regra ? ' · ' + v.desconto_regra : ''}`).join('\n') || '(não publicadas)';
  const calc = analise && !analise.semPrecos
    ? `Melhor para o perfil: ${analise.melhor.setor.nome}; mais barato: ${analise.maisBarato.setor.nome}; custo-benefício: ${analise.melhorCB.setor.nome}.\n${(analise.comparacoes || []).join('\n')}`
    : 'Sem preços para calcular.';
  const mem = memoriaRelevante(memoria, show);
  return `SHOW: ${show.artista} — ${show.data}${show.data_fim ? ' a ' + show.data_fim : ''}, ${show.local || 'local não informado'}, ${show.cidade}/${show.uf}
Venda oficial: ${show.ticketeira || 'não informada'}
SETORES (R$):
${setores}
VENDAS:
${vendas}
CÁLCULO DO APP (custo real = preço + bebida/comida quando não incluídas):
${calc}

PERFIL DO USUÁRIO:
- Prioridades (1 a 5): preço ${perfil.prioridades?.preco}, visão ${perfil.prioridades?.visao}, conforto ${perfil.prioridades?.conforto}, experiência ${perfil.prioridades?.experiencia}
- Tipos preferidos, em ordem: ${(perfil.tiposPreferidos || []).join(', ') || 'não informado'}
- Parceiros que tem: ${(perfil.parceiros || []).join(', ') || 'nenhum'}
- Meia-entrada: ${perfil.meia ? 'sim' : 'não'} · gasta ~R$ ${perfil.gastoBebida || 0} em bebida e ~R$ ${perfil.gastoComida || 0} em comida
- Quantidade: ${escolha?.qtd || perfil.quantidade || 1} · Teto total: ${escolha?.teto ? 'R$ ' + escolha.teto : 'não definido'}

MEMÓRIA DO APP (${mem.length} itens):
${mem.map((m) => `- [${m.provedor === 'voce' ? 'usuário' : m.provedor}] ${m.sobre}: ${m.texto}`).join('\n') || '(vazia)'}

Analise e recomende.`;
}

export function validarAnalise(j, show) {
  if (!j || typeof j !== 'object') return null;
  const lista = (x) => (Array.isArray(x) ? x.filter((y) => typeof y === 'string' && y.trim()).slice(0, 8) : []);
  const nomes = (show.setores || []).map((s) => s.nome);
  return {
    resumo: String(j.resumo || '').slice(0, 800),
    setor_recomendado: nomes.includes(j.setor_recomendado) ? j.setor_recomendado : '',
    motivo: String(j.motivo || '').slice(0, 600),
    sobre_o_local: String(j.sobre_o_local || 'não sei').slice(0, 600),
    alertas: lista(j.alertas), como_economizar: lista(j.como_economizar), incertezas: lista(j.incertezas),
    aprendizados: (Array.isArray(j.aprendizados) ? j.aprendizados : [])
      .filter((a) => a && typeof a.sobre === 'string' && typeof a.texto === 'string' && a.sobre.trim() && a.texto.trim())
      .slice(0, 5).map((a) => ({ sobre: a.sobre.trim().slice(0, 80), texto: a.texto.trim().slice(0, 300) }))
  };
}

// Junta aprendizados novos à memória sem repetir o mesmo texto.
export function guardarAprendizados(memoria, novos, { provedor, showId, em = new Date().toISOString() }) {
  const chave = (m) => `${m.sobre.toLowerCase()}|${m.texto.toLowerCase()}`;
  const ja = new Set(memoria.map(chave));
  for (const n of novos) {
    if (ja.has(chave(n))) continue;
    memoria.push({ ...n, provedor, show: showId, em });
    ja.add(chave(n));
  }
  return memoria.slice(-300);
}
