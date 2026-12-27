// IA plugável: o mesmo app conversa com Gemini, Claude ou ChatGPT usando a chave da própria pessoa.
// Funciona no navegador e no Node 22 (só usa fetch). As instruções e a memória são do app, não da IA:
// por isso trocar de IA não perde nada do que já foi aprendido.

export const PROVEDORES = {
  gemini: {
    nome: 'Gemini (Google)',
    gratis: true,
    selo: 'Grátis',
    modeloPadrao: 'gemini-3.8-flash',
    modelos: ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-4-hydrogen'],
    linkChave: 'https://aistudio.google.com/apikey',
    passos: [
      ['Abra o Google AI Studio e entre com a sua conta Google', 'https://aistudio.google.com/apikey'],
      ['Aceite os termos. Na primeira vez o Google já cria um projeto e uma chave para você', null],
      ['Se não aparecer chave, toque em "Create API key" (Criar chave de API)', 'https://aistudio.google.com/api-keys'],
      ['Copie a chave e cole aqui embaixo. Se o teste der erro logo de cara, espere 1 minuto (chave nova demora até 1 minuto para ativar)', null]
    ],
    custo: 'Plano gratuito sem cartão, com limite de uso por dia (veja o seu em https://aistudio.google.com/rate-limit).',
    privacidade: 'No plano gratuito o Google pode usar o que é enviado para melhorar os produtos dele (está na página de preços do Google). O app só manda dados de shows e as suas preferências de ingresso, nunca senhas.'
  },
  claude: {
    nome: 'Claude (Anthropic)',
    gratis: false,
    selo: 'Pago à parte',
    modeloPadrao: 'claude-haiku-5-5',
    modelos: ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'],
    linkChave: 'https://platform.claude.com/settings/keys',
    passos: [
      ['Entre no Console do Claude (é diferente do app do Claude)', 'https://platform.claude.com/'],
      ['Coloque créditos em Billing (a API é pré-paga)', 'https://platform.claude.com/settings/billing'],
      ['Em API Keys, toque em "Create Key"', 'https://platform.claude.com/settings/keys'],
      ['Copie a chave (ela só aparece uma vez) e cole aqui embaixo', null]
    ],
    custo: 'A assinatura Claude Pro NÃO inclui uso da API: a API é cobrada à parte, por uso. O modelo Haiku 5.5 é o mais barato (US$ 0,10 por milhão de tokens de entrada).',
    privacidade: 'A chave fica só neste aparelho. O app manda dados de shows e as suas preferências de ingresso, nunca senhas.'
  },
  openai: {
    nome: 'ChatGPT (OpenAI)',
    gratis: false,
    selo: 'Pago à parte',
    modeloPadrao: 'gpt-6-luna',
    modelos: ['gpt-6-luna', 'gpt-6.2-sol', 'gpt-6.3-astra'],
    linkChave: 'https://platform.openai.com/api-keys',
    passos: [
      ['Entre na plataforma da OpenAI (é diferente do app do ChatGPT)', 'https://platform.openai.com/login'],
      ['Coloque créditos em Billing (a API é pré-paga)', 'https://platform.openai.com/settings/organization/billing'],
      ['Abra a página de chaves e crie uma nova chave', 'https://platform.openai.com/api-keys'],
      ['Copie a chave e cole aqui embaixo', null]
    ],
    custo: 'A assinatura do ChatGPT não é a mesma coisa que a API: a API é cobrada à parte, por uso. O modelo gpt-6-luna é o mais barato (US$ 0,10 por milhão de tokens de entrada).',
    privacidade: 'A chave fica só neste aparelho. O app manda dados de shows e as suas preferências de ingresso, nunca senhas.'
  }
};

const ANTHROPIC_VERSAO = '2023-06-01';

class ErroIA extends Error {
  constructor(msg, { status, recusado, demorou } = {}) { super(msg); this.status = status; this.recusado = Boolean(recusado); this.demorou = Boolean(demorou); }
}

// Tempo máximo de espera por uma resposta (inclui baixar o texto dela). Sem isso, uma IA que aceita o pedido e não
// responde segura a varredura por minutos a cada tentativa, até o GitHub cancelar tudo sem gravar nada.
export const TEMPO_MAXIMO_MS = 180000;

async function pedir(url, opcoes, f = fetch, tempoMs = TEMPO_MAXIMO_MS) {
  const ctrl = new AbortController();
  const relogio = setTimeout(() => ctrl.abort(), tempoMs);
  const demorou = () => new ErroIA(`A IA não respondeu em ${Math.round(tempoMs / 1000)} segundos`, { demorou: true });
  let r; let corpo;
  try {
    try { r = await f(url, { ...opcoes, signal: ctrl.signal }); } catch (e) {
      throw ctrl.signal.aborted ? demorou() : new ErroIA('Sem conexão com a IA: ' + e.message);
    }
    corpo = await r.json().catch(() => { if (ctrl.signal.aborted) throw demorou(); return {}; });
  } finally { clearTimeout(relogio); }
  if (!r.ok) {
    const msg = corpo?.error?.message || corpo?.message || `erro ${r.status}`;
    const dica = r.status === 401 || r.status === 403 ? ' (chave inválida ou ainda não ativada)'
      : r.status === 429 ? ' (limite de uso atingido: tente mais tarde)'
      : r.status === 402 || /credit|billing|quota/i.test(msg) ? ' (sem créditos ou cota)' : '';
    throw new ErroIA(msg + dica, { status: r.status });
  }
  return corpo;
}

// Chamada única: devolve o texto da resposta.
export async function chamar({ provedor, chave, modelo, sistema, usuario, schema, maxTokens = 4000, f = fetch, tempoMs }) {
  const P = PROVEDORES[provedor];
  if (!P) throw new ErroIA('IA desconhecida: ' + provedor);
  modelo ||= P.modeloPadrao;

  if (provedor === 'gemini') {
    const corpo = await pedir(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': chave },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: sistema }] },
        contents: [{ role: 'user', parts: [{ text: usuario }] }],
        generationConfig: { maxOutputTokens: maxTokens, ...(schema ? { responseMimeType: 'application/json' } : {}) }
      })
    }, f, tempoMs);
    const c = corpo.candidates?.[0];
    if (!c) throw new ErroIA(corpo.promptFeedback?.blockReason ? 'A IA recusou o pedido' : 'A IA não respondeu', { recusado: Boolean(corpo.promptFeedback?.blockReason) });
    const texto = (c.content?.parts || []).filter((p) => !p.thought && p.text).map((p) => p.text).join('');
    if (!texto) throw new ErroIA(c.finishReason === 'SAFETY' ? 'A IA recusou o pedido' : 'Resposta vazia', { recusado: c.finishReason === 'SAFETY' });
    return { texto, uso: corpo.usageMetadata };
  }

  if (provedor === 'claude') {
    const comFallback = !/haiku/.test(modelo); // reserva automática de modelo em caso de recusa (Opus/Sonnet)
    const corpo = await pedir('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json', 'x-api-key': chave, 'anthropic-version': ANTHROPIC_VERSAO,
        'anthropic-dangerous-direct-browser-access': 'true',
        ...(comFallback ? { 'anthropic-beta': 'server-side-fallback-2026-07-01' } : {})
      },
      body: JSON.stringify({
        model: modelo, max_tokens: maxTokens, system: sistema, output_config: { effort: 'low' },
        ...(comFallback ? { fallbacks: 'default' } : {}),
        messages: [{ role: 'user', content: usuario }]
      })
    }, f, tempoMs);
    if (corpo.stop_reason === 'refusal') throw new ErroIA('A IA recusou o pedido', { recusado: true });
    const texto = (corpo.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
    if (!texto) throw new ErroIA('Resposta vazia');
    return { texto, uso: corpo.usage };
  }

  // openai
  const corpo = await pedir('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${chave}` },
    body: JSON.stringify({
      model: modelo, max_completion_tokens: maxTokens,
      messages: [{ role: 'system', content: sistema }, { role: 'user', content: usuario }],
      ...(schema ? { response_format: { type: 'json_schema', json_schema: { name: 'resposta', schema, strict: true } } } : {})
    })
  }, f, tempoMs);
  const m = corpo.choices?.[0]?.message;
  if (m?.refusal) throw new ErroIA('A IA recusou o pedido', { recusado: true });
  if (!m?.content) throw new ErroIA('Resposta vazia');
  return { texto: m.content, uso: corpo.usage };
}

// Extrai o JSON da resposta (tolera ```json ... ``` em volta).
export function lerJSON(texto) {
  const limpo = String(texto).replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '');
  try { return JSON.parse(limpo); } catch { /* tenta o maior bloco { … } */ }
  const i = limpo.indexOf('{'); const j = limpo.lastIndexOf('}');
  if (i >= 0 && j > i) { try { return JSON.parse(limpo.slice(i, j + 1)); } catch { /* segue */ } }
  return null;
}

// Pede uma resposta em JSON. O formato vai no texto (vale para qualquer IA) e, na OpenAI, também como schema estrito.
export async function perguntarJSON(cfg, { sistema, usuario, schema, maxTokens }) {
  const sistemaCompleto = `${sistema}\n\nResponda SOMENTE com um objeto JSON válido (sem texto antes ou depois) que siga este JSON Schema:\n${JSON.stringify(schema)}`;
  const r = await chamar({ ...cfg, sistema: sistemaCompleto, usuario, schema, maxTokens });
  const json = lerJSON(r.texto);
  if (!json) throw new ErroIA('A IA não devolveu JSON válido');
  return { json, uso: r.uso };
}

// Testa a chave listando os modelos disponíveis para ela.
export async function testarChave({ provedor, chave, f = fetch }) {
  if (provedor === 'gemini') {
    const c = await pedir('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000', { headers: { 'x-goog-api-key': chave } }, f);
    return (c.models || [])
      .filter((m) => !m.supportedGenerationMethods || m.supportedGenerationMethods.includes('generateContent'))
      .map((m) => m.name.replace(/^models\//, ''));
  }
  if (provedor === 'claude') {
    const c = await pedir('https://api.anthropic.com/v1/models?limit=100', {
      headers: { 'x-api-key': chave, 'anthropic-version': ANTHROPIC_VERSAO, 'anthropic-dangerous-direct-browser-access': 'true' }
    }, f);
    return (c.data || []).map((m) => m.id);
  }
  const c = await pedir('https://api.openai.com/v1/models', { headers: { authorization: `Bearer ${chave}` } }, f);
  return (c.data || []).map((m) => m.id);
}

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
