// Varredura diária do Radar de Shows.
// Uso: node coletor/varrer.mjs   (com ANTHROPIC_API_KEY, lê notícias com IA; sem a chave, só o modo básico)
// Variáveis opcionais: MAX_ARTIGOS_IA (padrão 20), MAX_BUSCAS_LINK (padrão 5), RADAR_MODELO.
import { readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { buscarTexto, normalizar, dominio, dominioNaLista } from './util.mjs';
import { lerRss, artigoRelevante, fatosHeuristicos, lerTabelaAgregador, descobrirDominios, feedDaPagina } from './leitores.mjs';
import { fundir } from './fundir.mjs';
import { iaDisponivel, extrairFatos, buscarLinkOficial } from './ia.mjs';
import { lerIdolos, urlBusca, artigoDoIdolo, registrarNoticia, arrumarNoticias } from './idolos.mjs';

const DADOS = new URL('../data/', import.meta.url);
const ler = async (n, padrao) => { try { return JSON.parse(await readFile(new URL(n, DADOS), 'utf8')); } catch { return padrao; } };
const gravar = (n, obj) => writeFile(new URL(n, DADOS), JSON.stringify(obj, null, 1) + '\n');

// Confiança de uma fonte: entre os fatos que deu para conferir com outra fonte, quantos bateram.
// Começa neutra (0,5) e sobe ou desce com o tempo.
export const confiancaFonte = (e) => +(((e.confirmados || 0) + 1) / ((e.confirmados || 0) + (e.conflitos || 0) + 2)).toFixed(2);

// aprendizado.json é público, e o endereço de um artigo achado pela busca por ídolo mostraria quem alguém segue.
// Por isso guarda só uma marca do endereço, que serve para saber se o artigo já foi lido.
export const marcaLink = (link) => createHash('sha256').update(String(link)).digest('hex').slice(0, 24);
export const soMarcas = (obj = {}) => Object.fromEntries(Object.entries(obj).map(([k, x]) => [/^https?:/i.test(k) ? marcaLink(k) : k, x]));

// Ordem de leitura da IA: ídolos de quem usa o app, depois títulos sobre venda ou mudança, depois os da última semana.
export function prioridadeLeitura(item, { doIdolo = false, agora = new Date().toISOString() } = {}) {
  const venda = /pre-?venda|ingresso|venda geral|vendas|cancelad|adiad|remarcad/.test(normalizar(item.titulo));
  const recente = Boolean(item.publicado) && Date.parse(agora) - Date.parse(item.publicado) <= 7 * 864e5;
  return (doIdolo ? 4 : 0) + (venda ? 2 : 0) + (recente ? 1 : 0);
}

export const REGRAS = {
  pausarAposErros: 5,           // erros seguidos para pausar uma fonte
  testeSemResultado: 5,         // execuções de uma fonte em teste sem nada relevante -> pausa
  ticketeiraMencoes: 3,         // menções para virar ticketeira oficial aprendida...
  ticketeiraFontesDistintas: 2, // ...vindas de pelo menos 2 fontes diferentes
  imprensaMencoes: 3,           // menções para testar um site de notícias novo...
  imprensaFontesDistintas: 2    // ...vindas de pelo menos 2 fontes diferentes
};

// Registra domínios citados; promove ticketeiras e testa novos sites de notícias.
export async function aprenderDominios(registro, achados, agora, { testarFeed = true } = {}) {
  const novidades = [];
  for (const a of achados) {
    let c = registro.candidatas.find((x) => x.dominio === a.dominio);
    if (!c) { c = { dominio: a.dominio, tipo: a.tipo, mencoes: 0, citado_por: [], exemplos: [], primeira_vez: agora, situacao: 'observando' }; registro.candidatas.push(c); }
    if (a.tipo === 'ticketeira') c.tipo = 'ticketeira';
    c.mencoes++;
    if (!c.citado_por.includes(a.fonte)) c.citado_por.push(a.fonte);
    if (c.exemplos.length < 3 && !c.exemplos.includes(a.exemplo)) c.exemplos.push(a.exemplo);
  }
  for (const c of registro.candidatas) {
    if (c.situacao !== 'observando') continue;
    if (c.tipo === 'ticketeira' && c.mencoes >= REGRAS.ticketeiraMencoes && c.citado_por.length >= REGRAS.ticketeiraFontesDistintas) {
      registro.ticketeiras.push({ dominio: c.dominio, nome: c.dominio, pagina_inicial: `https://${c.dominio}/`, situacao: 'oficial', origem: `aprendida em ${agora.slice(0, 10)} (${c.mencoes} menções em ${c.citado_por.join(', ')})`, bloqueia_robo: false });
      c.situacao = 'promovida'; novidades.push(`Nova ticketeira aprendida: ${c.dominio}`);
    } else if (c.tipo === 'imprensa' && c.mencoes >= REGRAS.imprensaMencoes && c.citado_por.length >= REGRAS.imprensaFontesDistintas && testarFeed) {
      c.situacao = 'testada';
      const home = await buscarTexto(`https://${c.dominio}/`);
      const feed = home.ok ? feedDaPagina(home.texto, `https://${c.dominio}/`) : null;
      if (feed) {
        const f = await buscarTexto(feed);
        if (f.ok && lerRss(f.texto).length) {
          registro.fontes.push({ id: c.dominio.replace(/[^a-z0-9]/g, ''), nome: c.dominio, tipo: 'imprensa', metodo: 'rss', url: feed, situacao: 'em_teste',
            origem: `aprendida em ${agora.slice(0, 10)} (citada ${c.mencoes}x)`, estatisticas: { execucoes: 0, itens_lidos: 0, relevantes: 0, fatos: 0, confirmados: 0, erros_seguidos: 0, ultima_execucao: null, ultimo_erro: null } });
          c.situacao = 'promovida'; novidades.push(`Nova fonte de notícias em teste: ${c.dominio}`);
        }
      }
    }
  }
  return novidades;
}

export function atualizarSaudeFonte(f, agora) {
  const e = f.estatisticas;
  f.confianca = confiancaFonte(e);
  if (e.erros_seguidos >= REGRAS.pausarAposErros && f.situacao !== 'pausada') { f.situacao = 'pausada'; f.motivo_pausa = `${e.erros_seguidos} erros seguidos (${e.ultimo_erro})`; return `Fonte pausada: ${f.nome} (${f.motivo_pausa})`; }
  if (f.situacao === 'em_teste') {
    if (e.fatos > 0) { f.situacao = 'ativa'; return `Fonte aprovada no teste: ${f.nome}`; }
    if (e.execucoes >= REGRAS.testeSemResultado && e.relevantes === 0) { f.situacao = 'pausada'; f.motivo_pausa = 'nada relevante no período de teste'; return `Fonte reprovada no teste: ${f.nome}`; }
  }
  return null;
}

export async function varrer({ agora = new Date().toISOString(), log = console.log } = {}) {
  const base = await ler('shows.json', { shows: [], fontes: {} });
  const registro = await ler('fontes.json', { ticketeiras: [], fontes: [], candidatas: [] });
  const memoria = await ler('aprendizado.json', { vistos: {} });
  memoria.vistos = soMarcas(memoria.vistos);
  if (memoria.falhas_ia) memoria.falhas_ia = soMarcas(memoria.falhas_ia);
  base.pendentes = (await ler('pendentes.json', { pendentes: [] })).pendentes;

  const oficiais = registro.ticketeiras.filter((t) => t.situacao === 'oficial').map((t) => t.dominio);
  const usarIa = iaDisponivel();
  const maxIa = +(process.env.MAX_ARTIGOS_IA || 20);
  const maxBuscas = +(process.env.MAX_BUSCAS_LINK || 5);
  // Tempo total reservado para a IA. O GitHub cancela o trabalho aos 20 min sem gravar nada, então a IA para bem antes.
  const ateIa = Date.now() + +(process.env.RADAR_IA_MINUTOS || 10) * 60000;
  let artigosIa = 0; let iaParou = '';
  const falharam = new Set(); let lidosIa = 0; let cortados = 0;
  const fatos = [];
  const achadosDominios = [];
  const avisos = [];
  const porFonte = {};
  log(`Varredura ${agora} | IA: ${usarIa || 'desligada (modo básico)'} | ${oficiais.length} ticketeiras oficiais`);

  // Os artigos entram numa fila; a IA lê depois, começando pelo que mais importa (ver prioridadeLeitura).
  const fila = new Map();
  function paraIa(item, fonteId, doIdolo) {
    if (!usarIa || memoria.vistos[marcaLink(item.link)]) return;
    const prioridade = prioridadeLeitura(item, { doIdolo, agora });
    if (!(fila.get(item.link)?.prioridade >= prioridade)) fila.set(item.link, { item, fonteId, doIdolo, prioridade });
  }

  // 1º) Busca pelo nome de cada ídolo nas fontes com busca (antes do feed do dia, para a IA ler primeiro o que mais importa).
  let arquivoIdolos = '';
  if (process.env.RADAR_IDOLOS_ARQUIVO) { try { arquivoIdolos = await readFile(process.env.RADAR_IDOLOS_ARQUIVO, 'utf8'); } catch { avisos.push('Arquivo de ídolos da nuvem não encontrado'); } }
  const idolos = lerIdolos(arquivoIdolos); // só os ídolos cadastrados no app (lidos do banco na hora)
  const noticias = { artistas: {} }; // privado: nunca vai para data/
  const buscaIdolos = { idolos: idolos.length, buscas: 0, artigos: 0, noticias_novas: 0, erros: 0 };
  const comBusca = registro.fontes.filter((f) => f.busca && f.situacao !== 'pausada');
  for (const idolo of idolos) {
    for (const f of comBusca) {
      buscaIdolos.buscas++;
      const r = await buscarTexto(urlBusca(f, idolo), { seguir: !f.feed_em_redirecionamento });
      if (!r.ok) { buscaIdolos.erros++; continue; }
      for (const item of lerRss(r.texto)) {
        if (!artigoDoIdolo(item, idolo, new Date(agora))) continue;
        buscaIdolos.artigos++;
        if (registrarNoticia(noticias, idolo, item, f.nome)) buscaIdolos.noticias_novas++;
        fatos.push(...fatosHeuristicos(item, base.shows, oficiais, f.id));
        achadosDominios.push(...descobrirDominios(item, oficiais, dominio(f.url)).map((a) => ({ ...a, fonte: f.id })));
        paraIa(item, f.id, true);
      }
      await new Promise((ok) => setTimeout(ok, Number(process.env.PAUSA_BUSCA_MS ?? 300))); // educado com os sites
    }
  }
  if (idolos.length) log(`Busca por ídolo: ${idolos.length} ídolos, ${buscaIdolos.buscas} buscas, ${buscaIdolos.artigos} artigos, ${buscaIdolos.noticias_novas} notícias novas`);

  for (const f of registro.fontes) {
    if (f.situacao === 'pausada') continue;
    const e = f.estatisticas; e.execucoes++; e.ultima_execucao = agora;
    const antes = fatos.length;
    try {
      if (f.metodo === 'rss') {
        const r = await buscarTexto(f.url, { seguir: !f.feed_em_redirecionamento });
        if (!r.ok) throw new Error(r.bloqueado ? 'site bloqueou o robô' : r.erro || `HTTP ${r.status}`);
        const itens = lerRss(r.texto);
        e.itens_lidos += itens.length;
        for (const item of itens) {
          if (!artigoRelevante(item)) continue;
          e.relevantes++;
          fatos.push(...fatosHeuristicos(item, base.shows, oficiais, f.id));
          achadosDominios.push(...descobrirDominios(item, oficiais, dominio(f.url)).map((a) => ({ ...a, fonte: f.id })));
          paraIa(item, f.id, false);
        }
      } else if (f.metodo === 'tabela_agregador') {
        let erros = 0;
        for (const pag of f.paginas || [f.url]) {
          const r = await buscarTexto(pag);
          if (r.status === 404) continue; // mês sem página = mês sem shows
          if (!r.ok) { erros++; continue; }
          const fs = lerTabelaAgregador(r.texto, f.id, pag);
          e.itens_lidos += fs.length; e.relevantes += fs.length;
          fatos.push(...fs);
        }
        if (erros === (f.paginas || [f.url]).length) throw new Error('nenhuma página respondeu');
        if (erros) avisos.push(`${f.nome}: ${erros} página(s) sem resposta`);
      }
      e.erros_seguidos = 0; e.ultimo_erro = null;
    } catch (erro) {
      e.erros_seguidos++; e.ultimo_erro = erro.message; avisos.push(`${f.nome}: ${erro.message}`);
    }
    e.fatos += fatos.length - antes;
    porFonte[f.id] = fatos.length - antes;
  }

  // A IA lê a fila. Duas falhas seguidas em todos os modelos = o problema é da IA, não do artigo: para por hoje.
  const esgotados = new Set(); let seguidas = 0; let semProva = 0;
  const ordem = [...fila.values()].sort((a, b) => b.prioridade - a.prioridade || String(b.item.publicado || '').localeCompare(String(a.item.publicado || '')));
  for (const { item, fonteId, doIdolo } of ordem) {
    if (artigosIa >= maxIa) { iaParou = 'limite de artigos por varredura'; break; }
    if (Date.now() >= ateIa) { iaParou = 'acabou o tempo reservado'; break; }
    const marca = marcaLink(item.link);
    artigosIa++;
    try {
      const x = await extrairFatos(item, fonteId, { ate: ateIa, esgotados });
      fatos.push(...x.fatos); semProva += x.semProva || 0;
      if (!doIdolo) {
        const f = registro.fontes.find((y) => y.id === fonteId);
        if (f) f.estatisticas.fatos += x.fatos.length;
        porFonte[fonteId] = (porFonte[fonteId] || 0) + x.fatos.length;
      }
      if (x.cortado) cortados++;
      memoria.vistos[marca] = agora.slice(0, 10);
      if (memoria.falhas_ia) delete memoria.falhas_ia[marca];
      lidosIa++; seguidas = 0;
    } catch (erroIa) {
      if (Date.now() >= ateIa) { iaParou = 'acabou o tempo reservado'; break; } // interrompido no meio: não é culpa do artigo
      falharam.add(marca); seguidas++;
      // Cota esgotada ou chave recusada: as próximas também falhariam. O resto fica para a próxima varredura.
      if ([401, 402, 403, 429].includes(erroIa.status)) iaParou = erroIa.status === 429 ? 'limite de uso atingido' : 'chave recusada ou sem créditos';
      else if (seguidas >= 2) iaParou = 'a IA está lotada ou fora do ar';
      if (iaParou) break;
    }
  }
  const iaComProblema = iaParou && !/^(limite de artigos|acabou o tempo)/.test(iaParou);
  const leituraIa = usarIa ? { lidos: lidosIa, faltam: fila.size - lidosIa, parou: iaParou || null } : null;

  const tiposFonte = Object.fromEntries(registro.fontes.map((f) => [f.id, f.tipo]));
  const resultado = fundir(base, fatos, { oficiais, tiposFonte, agora });

  // Aprendizado: confirmações sobem a confiança da fonte.
  for (const [id, n] of Object.entries(resultado.confirmacoes)) {
    const f = registro.fontes.find((x) => x.id === id); if (f) f.estatisticas.confirmados += n;
  }
  for (const c of resultado.conflitos) {
    const f = registro.fontes.find((x) => x.id === c.fonte); if (f) f.estatisticas.conflitos = (f.estatisticas.conflitos || 0) + 1;
  }
  const novidades = await aprenderDominios(registro, achadosDominios, agora);
  for (const f of registro.fontes) { const m = atualizarSaudeFonte(f, agora); if (m) novidades.push(m); }

  // Busca inteligente de link oficial (só com o Claude): prioriza shows mais próximos sem link de evento.
  const buscados = [];
  if (usarIa === 'claude' && maxBuscas > 0) { // só o Claude faz a busca na web restrita aos sites oficiais
    const hoje = agora.slice(0, 10);
    const semLink = base.shows.filter((s) => s.url_compra_tipo !== 'evento' && s.situacao !== 'cancelado' && (s.data_fim || s.data) >= hoje
      && !(memoria.link_tentado?.[s.id] && memoria.link_tentado[s.id] > new Date(Date.now() - 7 * 864e5).toISOString()))
      .sort((a, b) => a.data.localeCompare(b.data)).slice(0, maxBuscas);
    for (const s of semLink) {
      if (iaComProblema || Date.now() >= ateIa) break;
      (memoria.link_tentado ||= {})[s.id] = agora;
      try {
        const achou = await buscarLinkOficial(s, oficiais);
        if (achou) {
          (s.historico ||= []).push({ em: agora, campo: 'url_compra', de: s.url_compra || null, para: achou.url, fonte: 'busca-ia', url: null });
          Object.assign(s, { url_compra: achou.url, url_compra_tipo: 'evento', url_compra_origem: `busca com IA em site oficial (certeza ${achou.certeza})` });
          s.confianca = 'oficial'; buscados.push(s.id);
        }
      } catch (erroIa) { avisos.push(`Busca de link falhou (${s.id}): ${erroIa.message}`); }
    }
  }

  // Artigo que falha em 3 varreduras em que a IA leu outros sai da fila, para não ocupar o lugar deles.
  // Se a IA não leu nenhum, o problema é dela (fora do ar, cota), não do artigo: não conta.
  if (lidosIa && !iaComProblema) for (const link of falharam) {
    const n = ((memoria.falhas_ia ||= {})[link] || 0) + 1;
    if (n >= 3) { delete memoria.falhas_ia[link]; memoria.vistos[link] = agora.slice(0, 10); } else memoria.falhas_ia[link] = n;
  }
  // Só contagens: o registro é público e o endereço do artigo pode mostrar qual ídolo alguém segue.
  if (falharam.size) avisos.push(`IA: ${falharam.size} de ${artigosIa} artigo(s) sem leitura; voltam na próxima varredura`);
  if (cortados) avisos.push(`${cortados} artigo(s) com mais de 20 mil caracteres: a IA leu só o começo`);
  if (semProva) avisos.push(`IA: ${semProva} informação(ões) descartada(s) porque o trecho citado não está na notícia`);
  if (iaParou) avisos.push(`IA parou antes do fim: ${iaParou}`);

  // Grava tudo
  base.atualizado_em = agora.slice(0, 10);
  base.fontes = Object.fromEntries(registro.fontes.map((f) => [f.id, { nome: f.nome, url: f.url, tipo: f.tipo, ...(f.observacao ? { observacao: f.observacao } : {}) }]).concat(
    Object.entries(base.fontes || {}).filter(([id]) => !registro.fontes.some((f) => f.id === id))));
  base.ticketeiras = Object.fromEntries(registro.ticketeiras.filter((t) => t.situacao === 'oficial').map((t) => [t.nome, t.pagina_inicial]));
  const pendentes = base.pendentes; delete base.pendentes;
  base.shows.sort((a, b) => a.data.localeCompare(b.data));
  await gravar('shows.json', base);
  await gravar('fontes.json', registro);
  // Notícias por ídolo: arquivo temporário, fora do repositório; coletor/enviar-noticias.mjs leva ao banco.
  const arquivoNoticias = process.env.RADAR_NOTICIAS_ARQUIVO || join(tmpdir(), 'radar-noticias.json');
  await writeFile(arquivoNoticias, JSON.stringify({ em: agora, artistas: Object.values(arrumarNoticias(noticias, new Date(agora)).artistas) }));
  await gravar('pendentes.json', { explicacao: 'Shows achados sem dados mínimos (cidade, UF ou data). Entram na base quando outra fonte completar.', pendentes: pendentes.slice(-300) });
  const vistos = Object.entries(memoria.vistos).sort((a, b) => b[1].localeCompare(a[1])).slice(0, 3000);
  await gravar('aprendizado.json', { ...memoria, vistos: Object.fromEntries(vistos) });

  const resumo = {
    em: agora, ia: usarIa, artigos_lidos_com_ia: lidosIa, leitura_ia: leituraIa, busca_idolos: buscaIdolos,
    fatos: fatos.length, por_fonte: porFonte,
    novos: resultado.novos, atualizados: resultado.atualizados, cancelados: resultado.cancelados,
    alertas: resultado.alertas, links_oficiais: [...new Set([...resultado.links, ...buscados])],
    conflitos: resultado.conflitos, pendentes_novos: resultado.pendentes, aprendizado: novidades, avisos
  };
  const rel = await ler('relatorio-varredura.json', { execucoes: [] });
  rel.ultima = resumo; rel.execucoes = [resumo, ...rel.execucoes].slice(0, 30).map((x, i) => (i ? { ...x, avisos: undefined, conflitos: undefined } : x));
  await gravar('relatorio-varredura.json', rel);

  log(`Fatos: ${fatos.length} | novos: ${resultado.novos.length} | atualizados: ${resultado.atualizados.length} | cancelados: ${resultado.cancelados.length} | alertas: ${resultado.alertas.length} | links oficiais: ${resumo.links_oficiais.length} | pendentes novos: ${resultado.pendentes}`);
  novidades.forEach((n) => log('Aprendizado: ' + n));
  avisos.forEach((a) => log('Aviso: ' + a));
  return resumo;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  varrer().catch((e) => { console.error(e); process.exit(1); });
}
