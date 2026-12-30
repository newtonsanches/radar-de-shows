// Leitura inteligente (opcional). Funciona com a IA que tiver chave nos segredos do repositório:
//   GEMINI_API_KEY (plano gratuito do Google), ANTHROPIC_API_KEY (Claude) ou OPENAI_API_KEY (ChatGPT).
//   RADAR_IA escolhe uma delas quando houver mais de uma; RADAR_MODELO troca o modelo.
// 1) extrairFatos: lê uma notícia e devolve fatos estruturados (shows, vendas, cancelamentos, mudanças). Qualquer IA.
// 2) buscarLinkOficial: procura, só em sites oficiais de venda, a página do show. Só Claude (usa a busca na web dele).
import Anthropic from '@anthropic-ai/sdk';
import { dominio, dominioNaLista } from './util.mjs';
import { ESTILOS, UFS } from '../js/recomendar.js';
import { perguntarComReserva, PROVEDORES } from '../js/ia.js';
import { trechoNoTexto } from '../js/comum/prova.js';

const BETAS = ['server-side-fallback-2026-07-01'];
const CHAVES = { claude: ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN'], gemini: ['GEMINI_API_KEY'], openai: ['OPENAI_API_KEY'] };
const chaveDe = (prov) => (CHAVES[prov] || []).map((n) => process.env[n]).find(Boolean);

// Qual IA usar: a pedida em RADAR_IA, senão a primeira com chave (Claude, Gemini, OpenAI).
export function provedorColetor() {
  const pedido = process.env.RADAR_IA;
  if (pedido && CHAVES[pedido]) return chaveDe(pedido) ? pedido : null;
  return ['claude', 'gemini', 'openai'].find((p) => chaveDe(p)) || null;
}
export const iaDisponivel = () => provedorColetor();
const modeloDe = (prov) => process.env.RADAR_MODELO || (prov === 'claude' ? 'claude-opus-5-5' : PROVEDORES[prov].modeloPadrao);
const MODELO = modeloDe('claude');
let fetchDeTeste = null;
export function usarFetchDeTeste(f) { fetchDeTeste = f; }

let cliente = null;
// Espera máxima por resposta na varredura (as que dão certo costumam levar bem menos).
const TEMPO_RESPOSTA_MS = Number(process.env.RADAR_IA_ESPERA_MS || 90000);
const obterCliente = () => (cliente ||= new Anthropic({ timeout: TEMPO_RESPOSTA_MS, maxRetries: 1 }));
export function usarClienteDeTeste(c) { cliente = c; }

const texto = { type: 'string' };
const VENDA = {
  type: 'object', additionalProperties: false,
  required: ['tipo', 'parceiro', 'publico', 'inicio', 'fim', 'desconto_pct', 'desconto_regra'],
  properties: {
    tipo: { type: 'string', enum: ['pre-venda', 'geral'] },
    parceiro: { ...texto, description: 'Banco, cartão, operadora ou fã-clube da pré-venda. Vazio na venda geral.' },
    publico: texto,
    inicio: { ...texto, description: 'Data e hora no formato 2026-12-18T10:00:00-03:00, ou vazio se não publicado.' },
    fim: { ...texto, description: 'Mesmo formato, ou vazio.' },
    desconto_pct: { type: 'number', description: '0 se não houver desconto.' },
    desconto_regra: { ...texto, description: 'Ex.: 15% no cartão de crédito Itaú. Vazio se não houver.' }
  }
};
const FATO = {
  type: 'object', additionalProperties: false,
  required: ['tipo', 'artista', 'cidade', 'uf', 'local', 'data', 'data_fim', 'generos', 'ticketeira', 'url_oficial', 'situacao', 'vendas', 'trecho'],
  properties: {
    tipo: { type: 'string', enum: ['show', 'cancelamento', 'mudanca_local', 'mudanca_data'] },
    artista: texto, cidade: texto,
    uf: { type: 'string', enum: [...UFS, ''] },
    local: { ...texto, description: 'Nome do local. Em mudanca_local, o local NOVO.' },
    data: { ...texto, description: 'Data do show AAAA-MM-DD, ou vazio.' },
    data_fim: { ...texto, description: 'Último dia, para festivais de vários dias. Vazio se for um dia só.' },
    generos: { type: 'array', items: { type: 'string', enum: ESTILOS } },
    ticketeira: texto,
    url_oficial: { ...texto, description: 'Só um link da lista de links do artigo que leve ao site oficial de venda. Vazio se não houver.' },
    situacao: { type: 'string', enum: ['a-venda', 'pre-venda', 'em-breve', 'esgotado', 'cancelado', ''] },
    vendas: { type: 'array', items: VENDA },
    trecho: { ...texto, description: 'Frase curta COPIADA do artigo, palavra por palavra, que sustenta o fato.' }
  }
};

const SISTEMA = `Você extrai fatos sobre shows no Brasil a partir de notícias, para um app pessoal de alertas de pré-venda.
Regras:
- Registre só o que o texto afirma. Não complete com conhecimento próprio. Campo sem informação fica vazio.
- "trecho" é uma frase copiada do texto, palavra por palavra. Fato sem trecho verdadeiro é descartado.
- Um fato por combinação de artista + cidade + data.
- Se a data de venda não trouxer ano, use o ano que vem logo depois da data de publicação do artigo.
- Horários no fuso de Brasília (-03:00).
- url_oficial: só um link da lista "Links do artigo" que seja da página de venda oficial (ticketeira ou site oficial do evento). Nunca um agregador, portal de notícias ou revenda.
- Se o artigo não fala de show no Brasil com data, local ou venda, chame a ferramenta com a lista vazia.
- Gêneros: escolha só da lista permitida e só quando for evidente pelo artista ou pelo texto.
`;
const SISTEMA_CLAUDE = SISTEMA + 'Sempre responda chamando a ferramenta registrar_fatos.';
const SCHEMA_FATOS = { type: 'object', additionalProperties: false, required: ['fatos'], properties: { fatos: { type: 'array', items: FATO } } };

function validarFato(f) {
  if (!f || typeof f !== 'object' || !f.tipo || !f.artista) return null;
  const vazio = (v) => (v === '' || v == null ? null : v);
  return {
    tipo: f.tipo, artista: f.artista.trim(), cidade: vazio(f.cidade), uf: vazio(f.uf), local: vazio(f.local),
    data: /^\d{4}-\d{2}-\d{2}$/.test(f.data || '') ? f.data : null,
    data_fim: /^\d{4}-\d{2}-\d{2}$/.test(f.data_fim || '') ? f.data_fim : null,
    generos: (f.generos || []).filter((g) => ESTILOS.includes(g)),
    ticketeira: vazio(f.ticketeira), url_oficial: vazio(f.url_oficial), situacao: vazio(f.situacao), trecho: vazio(f.trecho),
    vendas: (f.vendas || []).map((v) => ({
      tipo: v.tipo, parceiro: vazio(v.parceiro), publico: vazio(v.publico),
      ...(/^\d{4}-\d{2}-\d{2}T/.test(v.inicio || '') ? { inicio: v.inicio } : {}),
      ...(/^\d{4}-\d{2}-\d{2}T/.test(v.fim || '') ? { fim: v.fim } : {}),
      ...(v.desconto_pct > 0 ? { desconto_pct: v.desconto_pct } : {}), ...(v.desconto_regra ? { desconto_regra: v.desconto_regra } : {})
    }))
  };
}

function lerRespostaFerramenta(resp, nome) {
  if (resp.stop_reason === 'refusal') return { recusado: true };
  const bloco = resp.content.find((b) => b.type === 'tool_use' && b.name === nome);
  return bloco ? { entrada: bloco.input } : { semFerramenta: true };
}

export async function extrairFatos(item, fonteId, { maxChars = 20000, ate, esgotados, esperas } = {}) {
  let corpo = item.texto;
  let cortado = false;
  if (corpo.length > maxChars) { corpo = corpo.slice(0, maxChars); cortado = true; }
  const listaLinks = item.links.slice(0, 60).map((l) => `- ${l.href} (${l.texto || 'sem texto'})`).join('\n') || '(nenhum)';
  const pedidoTexto = `Publicado em: ${item.publicado || 'desconhecido'}\nTítulo: ${item.titulo}\nCategorias: ${item.categorias.join(', ')}\n\nTexto:\n${corpo}\n\nLinks do artigo:\n${listaLinks}`;
  const prov = provedorColetor() || 'claude';
  let entrada; let uso;
  if (prov !== 'claude') {
    try {
      // Modelo lotado ou sem cota hoje: passa para o próximo da lista (só no plano grátis).
      const r = await perguntarComReserva({ provedor: prov, chave: chaveDe(prov), modelo: modeloDe(prov), tempoMs: TEMPO_RESPOSTA_MS, ...(fetchDeTeste ? { f: fetchDeTeste } : {}) },
        { sistema: SISTEMA, usuario: pedidoTexto, schema: SCHEMA_FATOS, maxTokens: 16000 }, { ate, esgotados, esperas });
      entrada = r.json; uso = r.uso;
    } catch (e) {
      // Recusa é resposta (não adianta repetir). O resto é falha: o artigo não foi lido e volta na próxima varredura.
      if (!e.recusado) throw e;
      return { fatos: [], aviso: 'recusado', cortado };
    }
    return posProcessar(entrada, item, fonteId, cortado, uso);
  }
  const resp = await obterCliente().beta.messages.create({
    model: MODELO,
    max_tokens: 16000,
    betas: BETAS,
    fallbacks: 'default',
    output_config: { effort: 'low' },
    system: SISTEMA_CLAUDE,
    tools: [{
      name: 'registrar_fatos', strict: true,
      description: 'Registra os fatos sobre shows encontrados no artigo (lista vazia se não houver).',
      input_schema: SCHEMA_FATOS
    }],
    tool_choice: { type: 'auto' },
    messages: [{ role: 'user', content: pedidoTexto }]
  });
  const r = lerRespostaFerramenta(resp, 'registrar_fatos');
  if (!r.entrada) return { fatos: [], aviso: r.recusado ? 'recusado' : 'sem resposta estruturada', cortado };
  return posProcessar(r.entrada, item, fonteId, cortado, resp.usage);
}

function posProcessar(entrada, item, fonteId, cortado, uso) {
  // Garante que url_oficial é mesmo um link do artigo (a IA não pode inventar link)
  const doArtigo = new Set(item.links.map((l) => l.href));
  // e que o trecho citado está na notícia (a IA não pode inventar show). Sem trecho verdadeiro, o fato é descartado.
  const lidos = (Array.isArray(entrada?.fatos) ? entrada.fatos : []).map(validarFato).filter(Boolean);
  const provados = lidos.filter((f) => trechoNoTexto(f.trecho, `${item.titulo}\n${item.texto}`));
  const fatos = provados.map((f) => ({
    ...f, url_oficial: f.url_oficial && doArtigo.has(f.url_oficial) ? f.url_oficial : null, fonte: fonteId, fonte_url: item.link
  }));
  return { fatos, cortado, uso, semProva: lidos.length - provados.length };
}

export async function buscarLinkOficial(show, dominiosOficiais) {
  if (provedorColetor() !== 'claude') return null; // só o Claude tem busca na web restrita aos sites oficiais aqui
  const consulta = `Página oficial de venda de ingressos do show de ${show.artista} em ${show.cidade}/${show.uf}, ${show.data}${show.local ? ', ' + show.local : ''}${show.ticketeira ? ' (venda pela ' + show.ticketeira + ')' : ''}.`;
  const tools = [
    { type: 'web_search_20260318', name: 'web_search', max_uses: 3, allowed_domains: dominiosOficiais.slice(0, 64), user_location: { type: 'approximate', country: 'BR', timezone: 'America/Sao_Paulo' } },
    {
      name: 'informar_link', strict: true,
      description: 'Informa a URL da página do evento no site oficial de venda, ou vazio se não encontrou com segurança.',
      input_schema: { type: 'object', additionalProperties: false, required: ['url', 'certeza', 'motivo'], properties: {
        url: texto, certeza: { type: 'string', enum: ['alta', 'media', 'baixa'] }, motivo: texto } }
    }
  ];
  const messages = [{ role: 'user', content: `${consulta}\nUse a busca. Só aceite uma página do mesmo artista, cidade e data. Depois chame informar_link (url vazia se não tiver certeza).` }];
  for (let volta = 0; volta < 4; volta++) {
    const resp = await obterCliente().beta.messages.create({
      model: MODELO, max_tokens: 16000, betas: BETAS, fallbacks: 'default', output_config: { effort: 'low' },
      tools, tool_choice: { type: 'auto' }, messages
    });
    if (resp.stop_reason === 'pause_turn') { messages.push({ role: 'assistant', content: resp.content }); continue; }
    const r = lerRespostaFerramenta(resp, 'informar_link');
    if (!r.entrada?.url) return null;
    const { url, certeza, motivo } = r.entrada;
    if (!dominioNaLista(dominio(url), dominiosOficiais) || certeza === 'baixa') return null;
    return { url, certeza, motivo, uso: resp.usage };
  }
  return null;
}
