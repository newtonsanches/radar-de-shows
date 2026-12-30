// Peça comum ao Radar de Shows e ao Radar de Leilões: manter este arquivo igual nos dois repositórios.
// IA plugável: o mesmo app conversa com Gemini, Claude ou ChatGPT usando a chave da própria pessoa.
// Funciona no navegador e no Node 22 (só usa fetch). As instruções e a memória são do app, não da IA:
// por isso trocar de IA não perde nada do que já foi aprendido. O que cada app envia está em js/ia.js.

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
    privacidade: 'No plano gratuito o Google pode usar o que é enviado para melhorar os produtos dele (está na página de preços do Google).'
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
    privacidade: 'A chave fica só neste aparelho.'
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
    privacidade: 'A chave fica só neste aparelho.'
  }
};

const ANTHROPIC_VERSAO = '2023-06-01';

class ErroIA extends Error {
  constructor(msg, { status, recusado, sobrecarga, demorou, cotaDoDia } = {}) { super(msg); this.status = status; this.recusado = Boolean(recusado); this.sobrecarga = Boolean(sobrecarga); this.demorou = Boolean(demorou); this.cotaDoDia = Boolean(cotaDoDia); }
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
    // 429 pode ser "muitos pedidos neste minuto" (passa logo) ou "acabou a cota do dia" (só volta amanhã).
    const cotaDoDia = r.status === 429 && /per ?day|daily/i.test(msg + JSON.stringify(corpo?.error?.details || ''));
    throw new ErroIA(msg + dica, { status: r.status, cotaDoDia });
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

// O modelo está lotado ou fora do ar por um momento (não é chave errada nem cota esgotada).
export function sobrecarregado(e) {
  if (!e || e.recusado || [400, 401, 402, 403].includes(e.status)) return false;
  return [500, 502, 503, 504, 529].includes(e.status) || /high demand|overloaded|unavailable|try again later|sem conexão/i.test(e.message || '');
}
// Modelo que não existe (ou saiu do ar): vale tentar o próximo da lista.
const modeloInexistente = (e) => e?.status === 404 || /not found|is not supported|does not exist|unknown model/i.test(e?.message || '');

const dormirPadrao = (ms) => new Promise((ok) => setTimeout(ok, ms));

// Como perguntarJSON, mas resiste a sobrecarga: tenta de novo com espera e, se o modelo continuar lotado,
// passa para o próximo modelo da lista do provedor. Devolve também o modelo que respondeu.
// No plano grátis cada modelo tem a própria cota diária: quando a de um acaba, passa para o próximo. `esgotados` (um Set
// de quem chama) guarda os modelos sem cota, para não perguntar de novo a eles na mesma varredura.
// Em IA paga não troca de modelo sozinho: o próximo da lista custa mais, e gastar mais é decisão da pessoa.
// Modelo que estoura o tempo não é repetido: passa direto para o próximo. `ate` (hora em ms) é o limite do conjunto todo.
export async function perguntarComReserva(cfg, pedido, { esperas = [5000, 15000], dormir = dormirPadrao, aoTentar, ate = Infinity, esgotados = new Set() } = {}) {
  const P = PROVEDORES[cfg.provedor];
  if (!P) throw new ErroIA('IA desconhecida: ' + cfg.provedor);
  const primeiro = cfg.modelo || P.modeloPadrao;
  const modelos = P.gratis ? [primeiro, ...P.modelos.filter((m) => m !== primeiro)] : [primeiro];
  const falhas = [];
  const semTempo = () => new ErroIA('Acabou o tempo reservado para a IA', { sobrecarga: true, demorou: true });
  for (const modelo of modelos) {
    if (esgotados.has(modelo)) continue;
    for (let t = 0; t <= esperas.length; t++) {
      const resta = ate - Date.now();
      if (resta <= 0) throw semTempo();
      try {
        const r = await perguntarJSON({ ...cfg, modelo, tempoMs: Math.min(cfg.tempoMs || TEMPO_MAXIMO_MS, resta) }, pedido);
        return { ...r, modelo, falhas };
      } catch (e) {
        if (modeloInexistente(e)) { falhas.push(`${modelo}: não encontrado`); break; }
        if (e.cotaDoDia && P.gratis) { falhas.push(`${modelo}: cota do dia esgotada`); esgotados.add(modelo); break; }
        if (!e.demorou && !sobrecarregado(e)) throw e;
        falhas.push(`${modelo}: ${e.message}`);
        if (e.demorou) break;
        if (t < esperas.length) {
          if (Date.now() + esperas[t] >= ate) throw semTempo();
          aoTentar?.({ modelo, tentativa: t + 2, esperaMs: esperas[t] });
          await dormir(esperas[t]);
        }
      }
    }
  }
  if (modelos.every((m) => esgotados.has(m))) throw new ErroIA('A cota grátis de hoje acabou em todos os modelos. Ela volta amanhã.', { status: 429, sobrecarga: true, cotaDoDia: true });
  throw new ErroIA(`Todos os modelos estão lotados ou sem responder agora (${modelos.join(', ')}). Tente mais tarde.`, { sobrecarga: true });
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

