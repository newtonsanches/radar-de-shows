import { ESTILOS, UFS, RAIOS, recomendar, proximaVenda, situacaoVenda, temParceiro, showPassou, normalizar, ehIdolo, locaisDoPerfil, criarGeo, linkCompra as linkCompraOficial } from './recomendar.js';
import { doRadar, doCatalogo, juntar, grafiaCerta } from './sugestoes.js';
import { gerarICS, eventosDoShow, linkGoogleAgenda } from './agenda.js';
import { analisarIngressos, melhorDentroDoTeto, TIPOS_INGRESSO, real } from './analise.js';
import { iniciarNuvem } from './nuvem.js';
import { conectarSpotify, voltaDoSpotify, redirecionamento as spotifyVolta } from './spotify.js';
import { PROVEDORES, testarChave, perguntarJSON, INSTRUCOES_AGENTE, SCHEMA_ANALISE, montarPedidoAnalise, validarAnalise, guardarAprendizados } from './ia.js';

import { buscarJSON, acompanhar, htmlBusca } from './comum/busca.js';

// ---------- Estado (fica só neste aparelho, no localStorage) ----------
const CHAVE = 'radar-de-shows.v1';
const PARCEIROS_COMUNS = ['Itaú', 'Santander', 'Bradesco', 'Banco do Brasil', 'Caixa', 'Nubank', 'Inter', 'C6', 'Mercado Pago',
  'Mastercard', 'Visa', 'Elo', 'American Express', 'Vivo', 'Claro', 'TIM', 'Spotify', 'Livelo', 'Esfera'];
const PERFIL_PADRAO = {
  estilos: [], idolos: [], cidades: [], cidadesUf: [], estados: [], parceiros: [],
  tiposPreferidos: ['pista_vip', 'pista', 'cadeira_premium'], meia: false, gastoBebida: 100, gastoComida: 60,
  prioridades: { preco: 3, visao: 4, conforto: 2, experiencia: 3 }, quantidade: 2
};
let estado = carregar();
let dados = { shows: [], fontes: {} };
let dadosProntos = false;  // enquanto a lista de shows não chega, a tela é do aviso de busca
let geo = null;            // municípios do IBGE (para cidade por estado e raio em km)
let noticias = {};         // notícias por ídolo, vindas do banco (só com login): chave compacta → lista, 'buscando' ou 'falhou'
let ehDono = false;        // só a conta dona vê o agente de compra (o app público não compra)
const chaveIdolo = (n) => normalizar(n).replace(/[^a-z0-9]/g, '');
let sugestoesIdolo = [];
let ufEscolhida = null;
let aba = 'descobrir';
let filtro = 'todos';
let termo = '';

function carregar() {
  try {
    const s = JSON.parse(localStorage.getItem(CHAVE));
    if (s) return { perfil: { ...PERFIL_PADRAO, ...s.perfil }, escolhas: s.escolhas || {}, cadastroFeito: Boolean(s.cadastroFeito), ia: s.ia || { ativo: null, contas: {} }, memoria: s.memoria || [], atualizadoEm: s.atualizadoEm || null, spotify: s.spotify || {} };
  } catch { /* começa do zero */ }
  return { perfil: structuredClone(PERFIL_PADRAO), escolhas: {}, cadastroFeito: false, ia: { ativo: null, contas: {} }, memoria: [], atualizadoEm: null, spotify: {} };
}
const gravarLocal = () => localStorage.setItem(CHAVE, JSON.stringify(estado));
const salvar = () => { estado.atualizadoEm = new Date().toISOString(); gravarLocal(); nuvem?.salvar(estado); };

// ---------- Nuvem (login, sincronização, avisos) e Spotify ----------
let nuvem = null;         // null = modo local (GitHub Pages ou sem internet)
let conta = null;         // usuário Google logado
let compras = {};         // o que o agente registrou, por show
let avisosOn = false;
let spotifyArtistas = null;
const ENDERECO_NUVEM = 'https://radardeshows.web.app/';
function adotar(d) {
  estado = { ...estado, perfil: { ...PERFIL_PADRAO, ...d.perfil }, escolhas: d.escolhas || {}, memoria: d.memoria || [], cadastroFeito: Boolean(d.cadastroFeito), atualizadoEm: d.atualizadoEm };
  gravarLocal();
}
const escolha = (id) => (estado.escolhas[id] ||= {});

// ---------- Utilidades ----------
const $ = (s, el = document) => el.querySelector(s);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TZ = { timeZone: 'America/Sao_Paulo' };
const fmtData = (iso, op = {}) => new Date(iso).toLocaleString('pt-BR', { ...TZ, ...op });
const diaShow = (s) => new Date(`${s.data}T12:00:00-03:00`);
const quando = (iso) => fmtData(iso, { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

function falta(iso) {
  const ms = new Date(iso) - new Date();
  if (ms <= 0) return 'agora';
  const h = ms / 3600000;
  if (h < 1) return `em ${Math.ceil(ms / 60000)} min`;
  if (h < 48) return `em ${Math.round(h)} h`;
  return `em ${Math.round(h / 24)} dias`;
}
function cores(nome) {
  let h = 0; for (const c of nome) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `linear-gradient(140deg, hsl(${h} 80% 45%), hsl(${(h + 70) % 360} 70% 22%) 70%, #0b0b12)`;
}
const iniciais = (n) => n.replace(/\(.*\)/, '').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
const ehMeu = (parceiro) => temParceiro(estado.perfil, parceiro);

function avisar(msg) {
  const a = $('#aviso'); a.textContent = msg; a.hidden = false;
  clearTimeout(avisar.t); avisar.t = setTimeout(() => { a.hidden = true; }, 2600);
}
function baixar(nome, conteudo, tipo) {
  const url = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
  const a = Object.assign(document.createElement('a'), { href: url, download: nome });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// ---------- Texto da venda ----------
function textoVenda(show) {
  if (show.situacao === 'cancelado') return { classe: 'cancelado', html: '<b style="color:#ff6b6b">Show cancelado</b>' };
  const v = proximaVenda(show, estado.perfil);
  if (v) {
    const rotulo = v.tipo === 'geral' ? 'Venda geral' : `Pré-venda ${v.parceiro || ''}`;
    if (v.situacao === 'aberta' || v.situacao === 'iniciada') return { classe: 'aberta', html: `<b>${esc(rotulo)} aberta</b>${v.fim ? ` até ${esc(quando(v.fim))}` : ''}` };
    if (v.situacao === 'futura') return { classe: 'breve', html: `<b>${esc(rotulo)}</b> abre ${esc(quando(v.inicio))} (${falta(v.inicio)})` };
  }
  const textos = { 'a-venda': 'À venda', 'em-breve': 'Venda em breve', esgotado: 'Esgotado', 'pre-venda': 'Pré-venda', 'a-confirmar': 'Venda a confirmar' };
  return { classe: show.situacao === 'em-breve' ? 'breve' : '', html: `<b>${esc(textos[show.situacao] || 'Situação não informada')}</b>${show.vendas_texto ? ' · ' + esc(show.vendas_texto) : ''}` };
}

// ---------- Link oficial e confiança ----------
// O botão de compra só aponta para site oficial. Agregador e imprensa nunca viram botão de compra.
const linkCompra = (s) => linkCompraOficial(s, dados.ticketeiras || {});
const CONFIANCA = {
  oficial: ['✔ Site oficial', 'O link de compra leva ao site oficial da venda.'],
  confirmado: ['Confirmado por 2+ fontes', 'Mais de uma fonte independente traz este show.'],
  imprensa: ['Fonte: imprensa', 'Informação de portal de notícias; confira no site oficial.'],
  agregador: ['Só agregador: conferir', 'Até agora só um site agregador traz este show; confira no site oficial antes de comprar.']
};

// ---------- Card ----------
function card(r) {
  const s = r.show; const e = estado.escolhas[s.id] || {};
  const venda = textoVenda(s);
  const meuParceiro = (s.vendas || []).some((v) => ehMeu(v.parceiro) && situacaoVenda(v) !== 'encerrada');
  const d = diaShow(s);
  return `
  <article class="card" data-abrir="${esc(s.id)}">
    <div class="capa" style="background:${cores(s.artista)}">
      <div class="iniciais">${esc(iniciais(s.artista))}</div>
      <div class="selos">
        ${r.idolo ? '<span class="selo idolo">★ Ídolo</span>' : ''}
        ${venda.classe === 'aberta' ? '<span class="selo aberta">Venda aberta</span>' : ''}
        ${venda.classe === 'breve' ? '<span class="selo breve">Em breve</span>' : ''}
        ${meuParceiro ? '<span class="selo parceiro">Seu parceiro</span>' : ''}
        ${s.situacao === 'cancelado' ? '<span class="selo cancelado">Cancelado</span>' : ''}
        ${(s.alertas || []).some((a) => a.tipo !== 'cancelado') ? '<span class="selo breve">⚠ Mudança</span>' : ''}
      </div>
      <div class="data"><b>${d.toLocaleString('pt-BR', { ...TZ, day: '2-digit' })}</b><small>${d.toLocaleString('pt-BR', { ...TZ, month: 'short', year: '2-digit' })}</small></div>
    </div>
    <div class="card-corpo">
      <h3>${esc(s.artista)}</h3>
      <div class="suave">${esc(s.cidade)}/${esc(s.uf)}${s.local ? ' · ' + esc(s.local.split('(')[0].trim()) : ''}</div>
      <div class="card-venda">${venda.html}</div>
      ${s.confianca ? `<div class="conf conf-${esc(s.confianca)}">${esc(CONFIANCA[s.confianca]?.[0] || '')}</div>` : ''}
      ${r.motivos?.length ? `<div class="motivos">${esc(r.motivos.slice(0, 3).join(' · '))}</div>` : ''}
    </div>
    <div class="acoes">
      <button data-acao="interesse" data-id="${esc(s.id)}" class="${e.interesse ? 'on' : ''}"><span>${e.interesse ? '♥' : '♡'}</span>Interesse</button>
      <button data-acao="agenda" data-id="${esc(s.id)}" class="${e.agenda ? 'on' : ''}"><span>🗓</span>Agenda</button>
      <button data-acao="analisar" data-id="${esc(s.id)}" class="${e.analisar ? 'on' : ''}"><span>📊</span>Analisar</button>
      ${ehDono ? `<button data-acao="agente" data-id="${esc(s.id)}" class="${e.preparar || e.comprar ? 'on' : ''}"><span>🤖</span>Agente</button>` : ''}
    </div>
  </article>`;
}

// ---------- Tela: Para você ----------
function telaDescobrir() {
  const p = estado.perfil;
  let lista = recomendar(dados.shows, p, new Date(), geo);
  const t = normalizar(termo);
  if (t) lista = lista.filter((r) => normalizar([r.show.artista, r.show.titulo, r.show.cidade, r.show.local, ...(r.show.generos || [])].join(' ')).includes(t));
  const filtros = {
    todos: () => true,
    idolos: (r) => r.idolo,
    regiao: (r) => r.motivos.some((m) => /cidade|estado|Perto| km de /.test(m)),
    aberta: (r) => textoVenda(r.show).classe === 'aberta',
    breve: (r) => textoVenda(r.show).classe === 'breve',
    salvos: (r) => { const e = estado.escolhas[r.show.id]; return e && (e.interesse || e.agenda); }
  };
  const filtrada = lista.filter(filtros[filtro] || ((r) => (r.show.generos || []).includes(filtro)));
  const chips = [['todos', 'Tudo'], ['idolos', '★ Ídolos'], ['regiao', '📍 Minha região'], ['aberta', 'Venda aberta'], ['breve', 'Em breve'], ['salvos', '♥ Salvos'],
    ...p.estilos.map((e) => [e, e])];

  let corpo;
  if (filtro === 'todos' && !t) {
    const urgentes = lista.filter((r) => ['aberta', 'breve'].includes(textoVenda(r.show).classe) && r.pontos > 15);
    const idolos = lista.filter((r) => r.idolo);
    const recomendados = lista.filter((r) => !r.idolo && r.pontos >= 20);
    const outros = lista.filter((r) => !r.idolo && r.pontos < 20);
    corpo = `
      ${urgentes.length ? `<div class="secao"><h2>Hora de comprar</h2><span class="suave">${urgentes.length}</span></div><div class="carrossel">${urgentes.map(card).join('')}</div>` : ''}
      ${idolos.length ? `<div class="secao"><h2>Seus ídolos</h2><span class="suave">${idolos.length}</span></div><div class="carrossel">${idolos.map(card).join('')}</div>` : ''}
      ${idolosSemShow(lista)}
      ${recomendados.length ? `<div class="secao"><h2>Recomendados para você</h2></div><div class="lista">${recomendados.map(card).join('')}</div>` : ''}
      <div class="secao"><h2>Outros shows</h2><span class="suave">${outros.length}</span></div><div class="lista">${outros.map(card).join('')}</div>`;
  } else {
    corpo = filtrada.length ? `<div class="lista">${filtrada.map(card).join('')}</div>` : '<div class="vazio">Nenhum show com esse filtro.</div>';
  }
  return `
    ${$('#btn-busca').dataset.aberta ? `<input class="busca" id="campo-busca" placeholder="Artista, cidade, local ou estilo" value="${esc(termo)}">` : ''}
    <div class="chips">${chips.map(([k, n]) => `<button class="chip ${filtro === k ? 'on' : ''}" data-filtro="${esc(k)}">${esc(n)}</button>`).join('')}</div>
    ${corpo}
    <p class="suave pequeno">Base atualizada em ${esc(new Date(dados.atualizado_em + 'T12:00:00').toLocaleDateString('pt-BR'))}. ${esc(dados.aviso || '')}</p>`;
}

// ---------- Detalhe do show ----------
function detalhe(id, foco) {
  const s = dados.shows.find((x) => x.id === id); if (!s) return;
  const e = escolha(id);
  const p = estado.perfil;
  const vendas = (s.vendas || []).map((v) => ({ ...v, sit: situacaoVenda(v) }));
  const analise = analisarIngressos(s, p);
  const ticketeira = s.ticketeira ? esc(s.ticketeira) : 'não informada';
  const setoresOpc = (s.setores || []).filter((x) => x.tipo !== 'adicional').map((x) => `<option ${e.setor === x.nome ? 'selected' : ''}>${esc(x.nome)}</option>`).join('');

  $('#folha-conteudo').innerHTML = `
    <div class="capa" style="background:${cores(s.artista)}">
      <div class="iniciais">${esc(iniciais(s.artista))}</div>
      <div><h1 style="font-size:1.6rem">${esc(s.artista)}</h1><div>${esc(s.titulo || '')}</div></div>
    </div>
    <div class="bloco">
      <div><b>${esc(diaShow(s).toLocaleDateString('pt-BR', { ...TZ, weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }))}</b>${s.data_fim ? ' a ' + esc(new Date(s.data_fim + 'T12:00:00-03:00').toLocaleDateString('pt-BR', TZ)) : ''}${s.abertura_portoes ? ` · portões ${esc(s.abertura_portoes)}` : ''}</div>
      <div class="suave">${esc(s.local || 'Local não informado')} · ${esc(s.cidade)}/${esc(s.uf)}</div>
      <div class="suave">Venda: ${ticketeira}${s.limite_cpf ? ' · ' + esc(s.limite_cpf) : ''}</div>
      <div class="botoes">
        ${(() => { const l = linkCompra(s); return l && s.situacao !== 'cancelado' ? `<a class="btn prim" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.rotulo)}</a>` : ''; })()}
        <button class="btn" data-acao="agenda" data-id="${esc(id)}">🗓 Salvar na agenda</button>
      </div>
    </div>

    ${(() => { const l = linkCompra(s); return `<div class="bloco pequeno suave" style="padding-top:0">${l ? esc(l.nota) : 'Site oficial da venda ainda não identificado. A varredura diária continua procurando; não compre por links de terceiros.'}</div>`; })()}
    ${(s.alertas || []).length ? `<div class="bloco">${s.alertas.map((a) => `<div class="alerta-box ${a.tipo === 'cancelado' ? 'perigo' : ''}" style="margin-bottom:8px">
      <b>${a.tipo === 'cancelado' ? '❌ Show cancelado' : a.tipo === 'mudanca_local' ? '⚠ Mudança de local anunciada' : '⚠ Mudança de data anunciada'}</b>${a.aplicado ? ' (já atualizado aqui)' : a.tipo !== 'cancelado' ? ' (confira no site oficial)' : ''}
      <div>"${esc(a.texto)}"</div><div class="pequeno">${a.url ? `<a href="${esc(a.url)}" target="_blank" rel="noopener">Ler a notícia</a> · ` : ''}${esc(new Date(a.em).toLocaleDateString('pt-BR'))}</div></div>`).join('')}</div>` : ''}

    <div class="bloco">
      <h3>Vendas e pré-vendas</h3>
      ${vendas.length ? `<ul class="linha-tempo">${vendas.map((v) => `
        <li class="${v.sit === 'iniciada' ? 'aberta' : v.sit}">
          <b>${v.tipo === 'geral' ? 'Venda geral' : 'Pré-venda ' + esc(v.parceiro || '')}</b> ${ehMeu(v.parceiro) ? '<span class="etiqueta">você tem</span>' : ''}
          <div class="suave">${esc(v.publico || '')}</div>
          <div>${v.inicio ? esc(quando(v.inicio)) : ''}${v.fim ? ' até ' + esc(quando(v.fim)) : ''}${v.texto ? esc(v.texto) : ''}
            ${v.sit === 'futura' ? ` · <b>${falta(v.inicio)}</b>` : ''}${v.sit === 'aberta' ? ' · <b style="color:var(--ok)">aberta agora</b>' : ''}${v.sit === 'encerrada' ? ' · encerrada' : ''}</div>
          ${v.desconto_regra ? `<div class="suave">💳 ${esc(v.desconto_regra)}</div>` : ''}
        </li>`).join('')}</ul>` : `<p class="suave">${esc(s.vendas_texto || 'Datas de venda ainda não publicadas.')}</p>`}
    </div>

    <div class="bloco" id="bloco-agente">
      <h3>O que você quer fazer com este show?</h3>
      ${opcao('interesse', e, 'Tenho interesse', 'Fica nos salvos e pesa nas próximas recomendações.')}
      ${opcao('agenda', e, 'Lembrar na agenda', 'Avisa no celular antes de cada abertura de venda e no dia do show.')}
      ${opcao('analisar', e, 'Analisar as melhores condições', 'Compara setores, descontos de parceiros e o custo real.')}
      ${ehDono ? opcao('preparar', e, 'No dia da venda, o agente inicia a compra', 'Entra no site oficial com seu acesso do Cofre, escolhe o setor e monta o carrinho. Fila virtual e "não sou robô" ficam com você.')
        + opcao('comprar', e, 'O agente pode concluir a compra', 'Só paga depois da sua aprovação no Cofre, e nunca acima do teto abaixo.') : ''}
      <div class="campos">
        <div class="campo"><label>Quantidade</label><input type="number" min="1" max="8" data-campo="qtd" data-id="${esc(id)}" value="${esc(e.qtd || p.quantidade || 2)}"></div>
        <div class="campo"><label>${ehDono ? 'Teto total (R$)' : 'Quanto quer gastar no total (R$)'}</label><input type="number" min="0" step="50" data-campo="teto" data-id="${esc(id)}" value="${esc(e.teto || '')}" placeholder="ex.: 1500"></div>
        <div class="campo" style="grid-column:1/-1"><label>Setor preferido</label>
          <select data-campo="setor" data-id="${esc(id)}"><option value="">${setoresOpc ? (ehDono ? 'Deixar o agente escolher pela análise' : 'Sem preferência') : 'Setores ainda não publicados'}</option>${setoresOpc}</select></div>
      </div>
    </div>

    <div class="bloco" id="bloco-analise">
      <h3>Análise de ingressos</h3>
      ${(() => { const m = e.teto ? melhorDentroDoTeto(analise, e.qtd || p.quantidade, e.teto) : null;
        return e.teto && analise.linhas?.length ? `<div class="alerta-box" style="margin-bottom:10px">${m ? `Dentro do seu teto de ${real(Number(e.teto))} para ${esc(e.qtd || p.quantidade)} ingresso(s): <b>${esc(m.setor.nome)}</b> (${real(m.preco)} cada).` : `Nenhum setor cabe no teto de ${real(Number(e.teto))} para ${esc(e.qtd || p.quantidade)} ingresso(s).`}</div>` : ''; })()}
      ${blocoAnalise(analise, p)}
      ${blocoIA(s, e)}
    </div>

    <div class="bloco">
      <h3>Fontes desta informação</h3>
      ${s.confianca ? `<p><span class="conf conf-${esc(s.confianca)}">${esc(CONFIANCA[s.confianca]?.[0] || '')}</span> <span class="suave pequeno">${esc(CONFIANCA[s.confianca]?.[1] || '')}</span></p>` : ''}
      ${(s.fontes || []).map((id) => [id, dados.fontes[id]]).filter(([, f]) => f).map(([id, f]) => {
        const refs = (s.referencias || []).filter((r) => r.fonte === id);
        return `<div style="margin-bottom:6px"><b>${esc(f.nome)}</b> <span class="etiqueta">${esc(f.tipo)}</span>
          ${(refs.length ? refs : [{ url: f.url }]).map((r) => `<div class="pequeno"><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.url.replace(/^https?:\/\//, '').slice(0, 60))}</a></div>`).join('')}
          ${f.observacao ? `<div class="suave pequeno">${esc(f.observacao)}</div>` : ''}</div>`;
      }).join('')}
      ${(s.historico || []).length ? `<details><summary class="suave">Histórico de mudanças (${s.historico.length})</summary>${s.historico.slice().reverse().map((h) => `<div class="pequeno suave">${esc(new Date(h.em).toLocaleDateString('pt-BR'))}: ${esc(h.campo)} → ${esc(typeof h.para === 'string' ? h.para : 'atualizado')} (${esc(dados.fontes[h.fonte]?.nome || h.fonte)})</div>`).join('')}</details>` : ''}
      ${s.obs ? `<p class="suave pequeno">${esc(s.obs)}</p>` : ''}
    </div>`;
  abrirFolha();
  if (foco) $(foco)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function opcao(chave, e, titulo, desc) {
  return `<label class="opcao"><input type="checkbox" data-opcao="${chave}" ${e[chave] ? 'checked' : ''}>
    <span><b>${titulo}</b><br><span class="suave">${desc}</span></span></label>`;
}

function blocoAnalise(a, p) {
  if (a.semPrecos) return `${a.dicas.map((d) => `<p class="suave">• ${esc(d)}</p>`).join('')}`;
  const qtd = p.quantidade || 1;
  return `
    <div class="destaques">
      <div class="destaque"><small>Melhor para você</small><b>${esc(a.melhor.setor.nome)}</b>${real(a.melhor.preco)}</div>
      <div class="destaque"><small>Mais barato</small><b>${esc(a.maisBarato.setor.nome)}</b>${real(a.maisBarato.preco)}</div>
      <div class="destaque"><small>Custo-benefício</small><b>${esc(a.melhorCB.setor.nome)}</b>${real(a.melhorCB.preco)}</div>
    </div>
    ${a.comparacoes.map((c) => `<p>• ${esc(c)}</p>`).join('')}
    <div style="overflow-x:auto"><table>
      <tr><th>Setor</th><th class="num">Preço${a.desconto ? '*' : ''}</th><th class="num">Custo real</th><th class="num">Visão</th><th class="num">Conf.</th></tr>
      ${a.linhas.map((l) => `<tr class="${l.bloqueado ? 'bloq' : ''}">
        <td>${esc(l.setor.nome)}${l.bloqueado ? `<div class="suave pequeno">Exclusivo ${esc(l.setor.exclusivo_parceiro)}</div>` : ''}${l.usaMeia ? '<div class="suave pequeno">meia</div>' : ''}</td>
        <td class="num">${real(l.preco)}</td><td class="num">${real(l.custoReal)}</td>
        <td class="num">${l.tipo.visao}/5</td><td class="num">${l.tipo.conforto}/5</td></tr>`).join('')}
    </table></div>
    <p class="suave pequeno">${a.desconto ? `* Já com ${a.desconto.desconto_pct}% ${esc(a.desconto.parceiro)}. ` : ''}Custo real = preço + o que você disse que gasta com bebida (${real(Number(p.gastoBebida) || 0)}) e comida (${real(Number(p.gastoComida) || 0)}) quando não estão inclusos. Para ${qtd} pessoa(s): ${real(a.melhor.preco * qtd)} no setor indicado.</p>
    <p class="suave pequeno">⚠️ ${esc(a.aviso)}</p>
    <h3 style="margin-top:12px">Como pagar menos</h3>
    ${a.dicas.map((d) => `<p class="suave">• ${esc(d)}</p>`).join('') || '<p class="suave">Nenhuma dica extra para este show.</p>'}`;
}

// ---------- IA (opinião extra, com a chave da própria pessoa) ----------
const iasProntas = () => Object.entries(estado.ia.contas).filter(([, c]) => c.chave && c.ok_em).map(([k]) => k);
let iaPensando = null;

function blocoIA(s, e) {
  const prontas = iasProntas();
  const r = e.ia;
  const resp = r ? `<div class="ia-resp">
      <div class="pequeno suave">🤖 Opinião de ${esc(PROVEDORES[r.provedor]?.nome || r.provedor)} (${esc(r.modelo)}) em ${esc(new Date(r.em).toLocaleString('pt-BR', TZ))}</div>
      <p>${esc(r.r.resumo)}</p>
      ${r.r.setor_recomendado ? `<p>Setor recomendado: <b>${esc(r.r.setor_recomendado)}</b>. ${esc(r.r.motivo)}</p>` : r.r.motivo ? `<p>${esc(r.r.motivo)}</p>` : ''}
      <p><b>Sobre o local:</b> ${esc(r.r.sobre_o_local)}</p>
      ${r.r.alertas.length ? `<p><b>Atenção:</b><br>${r.r.alertas.map((x) => '• ' + esc(x)).join('<br>')}</p>` : ''}
      ${r.r.como_economizar.length ? `<p><b>Para pagar menos:</b><br>${r.r.como_economizar.map((x) => '• ' + esc(x)).join('<br>')}</p>` : ''}
      ${r.r.incertezas.length ? `<p class="suave"><b>O que a IA não sabe ao certo:</b><br>${r.r.incertezas.map((x) => '• ' + esc(x)).join('<br>')}</p>` : ''}
      ${r.novos ? `<p class="pequeno suave">🧠 ${r.novos} aprendizado(s) guardado(s) na memória do app. Qualquer IA que você usar depois vai ler.</p>` : ''}
      <p class="pequeno suave">É uma opinião da IA, não um dado oficial: preços e datas valem os do site oficial.</p></div>` : '';
  if (!prontas.length) return `${resp}<p class="suave pequeno" style="margin-top:10px">🤖 Quer uma segunda opinião de uma IA (tem opção grátis)? <a href="#" data-ir-ia="1">Cadastre uma IA no Perfil</a>.</p>`;
  return `${resp}<div class="botoes" style="margin-top:10px">${prontas.map((k) => `<button class="btn" data-ia-analisar="${esc(k)}" data-id="${esc(s.id)}" ${iaPensando ? 'disabled' : ''}>${iaPensando === k ? '⏳ Pensando…' : `🤖 ${r ? 'Nova opinião' : 'Opinião'} do ${esc(PROVEDORES[k].nome.split(' ')[0])}`}</button>`).join('')}</div>`;
}

async function analisarComIA(provedor, id) {
  const s = dados.shows.find((x) => x.id === id); const e = escolha(id); const conta = estado.ia.contas[provedor];
  iaPensando = provedor; detalhe(id, '#bloco-analise');
  try {
    const { json } = await perguntarJSON({ provedor, chave: conta.chave, modelo: conta.modelo }, {
      sistema: INSTRUCOES_AGENTE, schema: SCHEMA_ANALISE, maxTokens: 8000,
      usuario: montarPedidoAnalise({ show: s, analise: analisarIngressos(s, estado.perfil), perfil: estado.perfil, escolha: e, memoria: estado.memoria })
    });
    const r = validarAnalise(json, s);
    if (!r) throw new Error('resposta fora do formato');
    const antes = estado.memoria.length;
    estado.memoria = guardarAprendizados(estado.memoria, r.aprendizados, { provedor, showId: id });
    e.ia = { provedor, modelo: conta.modelo || PROVEDORES[provedor].modeloPadrao, em: new Date().toISOString(), r, novos: Math.max(0, estado.memoria.length - antes) };
    salvar();
  } catch (err) {
    avisar('IA: ' + err.message);
  } finally {
    iaPensando = null;
    if (!$('#folha').hidden) detalhe(id, '#bloco-analise');
  }
}

let iaEditando = null;
function editorIA() {
  const ia = estado.ia;
  const sel = iaEditando || ia.ativo || 'gemini';
  const P = PROVEDORES[sel]; const c = ia.contas[sel] || {};
  return `<p class="suave">Opcional. A IA lê o show, o seu perfil e a memória do app e dá uma segunda opinião sobre o melhor ingresso. Sem IA, a análise por números continua funcionando.</p>
    <div class="ia-opcoes">${Object.entries(PROVEDORES).map(([k, x]) => `<button class="ia-op ${sel === k ? 'on' : ''}" data-ia-ver="${k}">
      <b>${esc(x.nome)}</b><span class="selo-ia ${x.gratis ? 'gratis' : ''}">${esc(x.selo)}</span>${ia.contas[k]?.ok_em ? '<span class="pequeno" style="color:var(--ok)">✓ conectada</span>' : ''}</button>`).join('')}</div>
    <div class="ia-passos">
      <h3>Como pegar a chave do ${esc(P.nome)}</h3>
      <ol>${P.passos.map(([t, url]) => `<li>${esc(t)}${url ? `<br><a href="${esc(url)}" target="_blank" rel="noopener">${esc(url)}</a>` : ''}</li>`).join('')}</ol>
      <p class="pequeno suave">💰 ${esc(P.custo)}</p>
      <p class="pequeno suave">🔒 ${esc(P.privacidade)}</p>
      <div class="campo"><label>Chave de API</label><input id="ia-chave" type="password" autocomplete="off" placeholder="${c.chave ? 'chave salva (cole outra para trocar)' : 'cole a chave aqui'}"></div>
      <div class="campo"><label>Modelo</label><input id="ia-modelo" list="ia-modelos" value="${esc(c.modelo || P.modeloPadrao)}">
        <datalist id="ia-modelos">${[...new Set([...P.modelos, ...(c.modelos || [])])].map((m) => `<option value="${esc(m)}">`).join('')}</datalist></div>
      <div class="botoes">
        <button class="btn prim" data-ia="testar" data-prov="${sel}">Testar e salvar</button>
        ${c.chave ? `<button class="btn" data-ia="remover" data-prov="${sel}">Apagar chave</button>` : ''}
        ${c.ok_em && ia.ativo !== sel ? `<button class="btn" data-ia="ativar" data-prov="${sel}">Usar como principal</button>` : ''}
      </div>
      ${c.ok_em ? `<p class="pequeno" style="color:var(--ok)">✓ Funcionando (testada em ${esc(new Date(c.ok_em).toLocaleString('pt-BR', TZ))})${ia.ativo === sel ? ' · IA principal' : ''}</p>` : ''}
      <p class="pequeno suave">A chave fica guardada só neste aparelho. Ela não vai para o repositório, nem para a cópia de segurança.</p>
    </div>`;
}

function editorMemoria() {
  const m = estado.memoria;
  const nome = (k) => (k === 'voce' ? 'você' : PROVEDORES[k]?.nome.split(' ')[0] || k);
  return `<p class="suave">O que as IAs aprenderam nas análises (e o que você anotou). Vale para qualquer IA: o que uma aprendeu, a outra usa. As suas anotações valem mais que as das IAs.</p>
    ${m.length ? m.map((x, i) => [x, i]).reverse().slice(0, 60).map(([x, i]) => `<div class="mem"><b>${esc(x.sobre)}</b>: ${esc(x.texto)} <span class="etiqueta">${esc(nome(x.provedor))}</span><button class="mem-x" data-mem-apagar="${i}" aria-label="apagar">✕</button></div>`).join('') : '<p class="suave pequeno">Vazia por enquanto.</p>'}
    <h3 style="margin-top:12px">Anotar algo que você sabe</h3>
    <div class="campos" style="grid-template-columns:1fr"><div class="campo"><input id="mem-sobre" placeholder="Sobre (ex.: Allianz Parque)"></div>
    <div class="campo"><input id="mem-texto" placeholder="O quê (ex.: pista comum fica longe; vale a pista premium)"></div></div>
    <button class="btn" data-add="memoria">Guardar anotação</button>`;
}

async function testarIA(prov) {
  const conta = (estado.ia.contas[prov] ||= {});
  const nova = $('#ia-chave').value.trim();
  if (nova) conta.chave = nova;
  conta.modelo = $('#ia-modelo').value.trim() || PROVEDORES[prov].modeloPadrao;
  if (!conta.chave) return avisar('Cole a chave primeiro');
  avisar('Testando…');
  try {
    const modelos = await testarChave({ provedor: prov, chave: conta.chave });
    conta.modelos = modelos.slice(0, 80);
    if (modelos.length && !modelos.includes(conta.modelo)) {
      delete conta.ok_em; salvar(); render();
      return avisar(`A chave funciona, mas o modelo "${conta.modelo}" não está disponível para ela. Escolha outro na lista.`);
    }
    conta.ok_em = new Date().toISOString();
    if (!estado.ia.ativo) estado.ia.ativo = prov;
    salvar(); render(); avisar('IA conectada ✓');
  } catch (err) {
    delete conta.ok_em; salvar(); render(); avisar('Não funcionou: ' + err.message);
  }
}

function editorConta() {
  if (!nuvem) return `<p class="suave">Este endereço funciona só neste aparelho. Login com Google, sincronização entre aparelhos, avisos no celular e as notícias dos seus ídolos ficam no endereço novo:</p>
    <p><a class="btn prim" href="${ENDERECO_NUVEM}">Abrir ${ENDERECO_NUVEM.replace('https://', '').replace(/\/$/, '')}</a></p>
    <p class="suave pequeno">Leve seus dados: "Baixar cópia" aqui e "Restaurar cópia" lá (ou entre com o Google lá e refaça o cadastro).</p>`;
  if (!conta) return `<p class="suave">Entre com a sua conta Google para levar perfil, escolhas e memória do app para outros aparelhos e para receber avisos no celular. As chaves de IA continuam só neste aparelho.</p>
    <button class="btn prim" id="entrar">Entrar com Google</button>`;
  const iphone = /iPhone|iPad/.test(navigator.userAgent);
  const instalado = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  return `<p>Conectado como <b>${esc(conta.email)}</b> · sincronizado${estado.atualizadoEm ? ' em ' + esc(new Date(estado.atualizadoEm).toLocaleString('pt-BR', TZ)) : ''}</p>
    <h3>Avisos no celular</h3>
    <p class="suave">Avisa 1 dia, 1 hora e 10 minutos antes de cada venda dos shows que você marcou, quando a venda abre, quando sai show novo de um ídolo e cancelamentos${ehDono ? ', e quando o agente precisa de você' : ''}.</p>
    ${!nuvem.pushSuportado() ? `<div class="alerta-box">${iphone && !instalado ? 'No iPhone, os avisos só funcionam com o app na tela de início: toque em Compartilhar → "Adicionar à Tela de Início", abra por lá e volte aqui (precisa do iOS 16.4 ou mais novo).' : 'Este navegador não aceita avisos.'}</div>`
      : avisosOn ? `<p style="color:var(--ok)">✓ Avisos ligados neste aparelho</p><div class="botoes"><button class="btn" id="testar-aviso">Mandar um aviso de teste</button><button class="btn" id="desligar-avisos">Desligar</button></div>`
      : '<button class="btn prim" id="ligar-avisos">🔔 Ligar avisos neste aparelho</button>'}
    <div class="botoes" style="margin-top:12px"><button class="btn" id="sair">Sair da conta</button></div>`;
}

function editorSpotify() {
  const sp = estado.spotify || {};
  const lista = spotifyArtistas ? `<h3>Artistas que você mais ouve e segue</h3><p class="suave pequeno">Toque para virar ídolo.</p>
    <div class="chips quebra">${spotifyArtistas.map((a) => `<button class="chip ${estado.perfil.idolos.includes(a.nome) ? 'on' : ''}" data-alternar="idolos" data-valor="${esc(a.nome)}" title="${esc(a.origem)}">${esc(a.nome)}</button>`).join('')}</div>` : '';
  return `${lista}<p class="suave">Traz os artistas que você mais ouve e segue no Spotify para escolher seus ídolos.</p>
    <details ${sp.clientId ? '' : 'open'}><summary class="suave">Como ligar (uma vez)</summary>
    <ol class="pequeno">
      <li>Abra o painel de desenvolvedor do Spotify e entre com a sua conta:<br><a href="https://developer.spotify.com/dashboard" target="_blank" rel="noopener">https://developer.spotify.com/dashboard</a></li>
      <li>Toque em "Create app". Nome: Radar de Shows. Em "Redirect URIs" cole exatamente:<br><code>${esc(spotifyVolta())}</code></li>
      <li>Marque "Web API", aceite os termos e salve.</li>
      <li>Em "User Management", adicione o seu e-mail do Spotify.</li>
      <li>Copie o "Client ID" (não é senha) e cole abaixo.</li>
    </ol>
    <p class="pequeno suave">Desde 2026 o Spotify exige conta Premium do dono do app e aceita até 5 pessoas por app nesse modo.</p></details>
    <div class="campo"><label>Client ID do Spotify</label><input id="spotify-id" value="${esc(sp.clientId || '')}" placeholder="ex.: 3f2a…"></div>
    <button class="btn prim" id="spotify-conectar">Conectar e trazer artistas</button>`;
}

function abrirFolha() { $('#folha').hidden = false; document.body.style.overflow = 'hidden'; }
function fecharFolha() { $('#folha').hidden = true; document.body.style.overflow = ''; render(); }

// ---------- Agenda ----------
function folhaAgenda(id) {
  const s = dados.shows.find((x) => x.id === id);
  const e = escolha(id); e.agenda = true; e.interesse = true;
  // Dono: show salvo na agenda vira pedido para o agente preparar a compra na abertura (só prepara; pagar exige teto e o sim no Cofre).
  const agentePrepara = ehDono && !e.preparar && !e.comprado;
  if (agentePrepara) e.preparar = true;
  salvar();
  const evs = eventosDoShow(s, { soMeusParceiros: true, temParceiro: ehMeu });
  $('#folha-conteudo').innerHTML = `
    <div class="bloco" style="padding-top:22px">
      <h2>Salvo na sua agenda do app ✓</h2>
      ${ehDono && e.preparar ? `<div class="alerta-box">🤖 O agente vai preparar a compra na abertura da venda (site oficial, acesso do Cofre).${e.comprar && e.teto ? '' : ' Para ele poder concluir, abra o show e marque "O agente pode concluir a compra" com um teto.'}</div>` : ''}
      <p class="suave">Agora coloque os lembretes na agenda do celular. Os avisos tocam 1 dia, 1 hora e 10 minutos antes de cada abertura de venda.</p>
      <button class="btn prim cheio" data-baixar-ics="${esc(id)}">📲 Adicionar à agenda do celular (.ics)</button>
      <p class="suave pequeno">iPhone: toque em "Adicionar todos". Android: abra o arquivo baixado e escolha a sua agenda.</p>
      <h3 style="margin-top:14px">Ou um por um no Google Agenda</h3>
      ${evs.length ? evs.map((ev) => `<p><a href="${esc(linkGoogleAgenda(ev))}" target="_blank" rel="noopener">${esc(ev.titulo)}</a><br><span class="suave">${esc(quando(ev.inicio.toISOString()))}</span></p>`).join('') : '<p class="suave">Nenhuma data futura publicada ainda. Quando sair, o show aparece em "Hora de comprar".</p>'}
    </div>`;
  abrirFolha();
}

function icsDe(ids) {
  const evs = ids.flatMap((id) => eventosDoShow(dados.shows.find((x) => x.id === id), { soMeusParceiros: true, temParceiro: ehMeu }));
  return gerarICS(evs);
}

function telaAgenda() {
  const ids = Object.entries(estado.escolhas).filter(([, e]) => e.agenda || e.interesse || e.comprado).map(([id]) => id)
    .filter((id) => dados.shows.some((s) => s.id === id));
  if (!ids.length) return '<div class="vazio"><h2>Sua agenda está vazia</h2><p>Toque em 🗓 Agenda ou ♡ Interesse num show para ele aparecer aqui.</p></div>';
  const shows = ids.map((id) => dados.shows.find((s) => s.id === id)).filter((s) => !showPassou(s));
  const vendas = shows.flatMap((s) => (s.vendas || []).filter((v) => v.inicio && situacaoVenda(v) !== 'encerrada' && (v.tipo === 'geral' || ehMeu(v.parceiro) || !v.parceiro))
    .map((v) => ({ s, v, sit: situacaoVenda(v) }))).sort((a, b) => new Date(a.v.inicio) - new Date(b.v.inicio));
  return `
    <div class="secao"><h2>Aberturas de venda</h2></div>
    ${vendas.length ? `<ul class="linha-tempo">${vendas.map(({ s, v, sit }) => `
      <li class="${sit === 'iniciada' ? 'aberta' : sit}" data-abrir="${esc(s.id)}" style="cursor:pointer">
        <b>${esc(s.artista)}</b> · ${esc(s.cidade)}<br>
        ${v.tipo === 'geral' ? 'Venda geral' : 'Pré-venda ' + esc(v.parceiro || '')} · ${esc(quando(v.inicio))}
        <span class="suave">(${sit === 'futura' ? falta(v.inicio) : 'aberta'})</span>
      </li>`).join('')}</ul>` : '<p class="suave">Nenhuma abertura de venda futura nos seus shows.</p>'}
    <button class="btn prim cheio" id="ics-todos">📲 Mandar tudo para a agenda do celular</button>

    <div class="secao"><h2>Seus shows</h2></div>
    ${shows.sort((a, b) => a.data.localeCompare(b.data)).map((s) => {
      const e = estado.escolhas[s.id];
      return `<div class="cartao" data-abrir="${esc(s.id)}" style="cursor:pointer">
        <b>${esc(s.artista)}</b> <span class="suave">· ${esc(diaShow(s).toLocaleDateString('pt-BR', TZ))} · ${esc(s.cidade)}/${esc(s.uf)}</span>
        <div>${s.situacao === 'cancelado' ? '<span class="etiqueta" style="background:#ff4d4d;color:#fff">❌ Cancelado: veja o reembolso no site da venda</span>' : ''}${(s.alertas || []).some((a) => a.tipo !== 'cancelado') ? '<span class="etiqueta" style="background:var(--alerta);color:#2a1a00">⚠ Mudança anunciada</span>' : ''}${e.comprado ? `<span class="etiqueta">✅ Comprado: ${esc(e.comprado)}</span>` : ''}${e.preparar ? '<span class="etiqueta">🤖 agente prepara</span>' : ''}${e.comprar ? '<span class="etiqueta">💳 agente compra</span>' : ''}${e.agenda ? '<span class="etiqueta">🗓 lembrete</span>' : ''}</div>
        <div class="botoes"><button class="btn" data-comprei="${esc(s.id)}">${e.comprado ? 'Editar compra' : 'Já comprei'}</button></div>
      </div>`;
    }).join('')}`;
}

// ---------- Agente ----------
function textoPedido(itens) {
  const p = estado.perfil;
  const linhas = [
    'Pedido do Radar de Shows para o agente de compra',
    `Gerado em ${new Date().toLocaleString('pt-BR', TZ)}`,
    '',
    'Regras: usar só o site oficial da venda; acessos pelo Cofre (nunca pedir senha no chat); não burlar fila virtual nem "não sou robô" (me chamar);',
    'pedir minha aprovação no Cofre (solicitar_aprovacao) antes de qualquer pagamento; nunca passar do teto.',
    '',
    `Perfil: meia-entrada=${p.meia ? 'sim' : 'não'}; parceiros=${p.parceiros.join(', ') || 'nenhum'}; preferência de setor=${p.tiposPreferidos.map((t) => TIPOS_INGRESSO[t]?.nome).join(' > ')}`,
    ''
  ];
  for (const { s, e } of itens) {
    const v = proximaVenda(s, p);
    const a = analisarIngressos(s, p);
    linhas.push(`• ${s.artista} — ${s.cidade}/${s.uf}, ${diaShow(s).toLocaleDateString('pt-BR', TZ)} (${s.local || 'local n/i'})`,
      `  Site oficial: ${linkCompra(s)?.url || 'AINDA NÃO IDENTIFICADO: não comprar por links de terceiros'}${s.url_compra_tipo === 'evento' ? '' : ' (página inicial; procurar o show)'}`,
      `  Venda: ${!v?.inicio ? 'abertura não publicada' : `${v.tipo === 'geral' ? 'venda geral' : 'pré-venda ' + v.parceiro} ${v.situacao === 'futura' ? 'abre ' + quando(v.inicio) : 'ABERTA AGORA' + (v.fim ? ' até ' + quando(v.fim) : '')}`}`,
      `  Autorização: ${e.comprar ? 'pode concluir a compra COM minha aprovação no Cofre' : 'só preparar e me chamar antes de pagar'}`,
      `  Quantidade: ${e.qtd || p.quantidade}; teto total: ${e.teto ? real(Number(e.teto)) : 'não definido (não comprar sem eu definir)'}`,
      `  Setor: ${setorDoPedido(a, e, p)}`, '');
  }
  return linhas.join('\n');
}

function setorDoPedido(a, e, p) {
  if (e.setor) return `${e.setor} (escolha sua)`;
  if (!a.linhas?.length) return 'preços ainda não coletados: analisar no site';
  const qtd = e.qtd || p.quantidade;
  const m = melhorDentroDoTeto(a, qtd, e.teto);
  if (!m) return `nenhum setor cabe no teto para ${qtd} ingresso(s): NÃO comprar, me avisar`;
  return `${m.setor.nome} a ${real(m.preco)} cada = ${real(m.preco * qtd)} (melhor da análise${e.teto ? ' dentro do teto' : ''})`;
}

function telaAgente() {
  const itens = Object.entries(estado.escolhas).filter(([, e]) => e.preparar || e.comprar)
    .map(([id, e]) => ({ s: dados.shows.find((x) => x.id === id), e })).filter((x) => x.s && !showPassou(x.s));
  const ticketeiras = [...new Set(itens.map((x) => x.s.ticketeira).filter(Boolean))];
  return `
    <div class="cartao">
      <h2>Como o agente trabalha</h2>
      <p class="suave">1. Você marca no show: <b>iniciar a compra</b> e, se quiser, <b>concluir a compra</b>, com quantidade, setor e teto.<br>
      2. Na hora da abertura, o agente entra no <b>site oficial</b> com o seu acesso guardado no <b>Cofre</b>.<br>
      3. Ele escolhe o setor pela sua análise e monta o carrinho. <b>Fila virtual e "não sou robô" são com você</b>: o agente te chama.<br>
      4. Antes de pagar, chega um pedido de <b>aprovação no Cofre</b>. Sem o seu sim, nada é pago.</p>
      ${!nuvem ? `<div class="alerta-box">Neste endereço o agente não é chamado sozinho. Use <a href="${ENDERECO_NUVEM}">${ENDERECO_NUVEM.replace('https://', '')}</a> (com login) ou copie o pedido abaixo para o Claude.</div>`
        : !conta ? '<div class="alerta-box">Entre com o Google (em Perfil) para o agente ler seus pedidos pelo conector "Radar de Shows".</div>'
        : `<div class="alerta-box">Na abertura de cada venda, o servidor chama o agente sozinho (minutos antes). Ele lê seus pedidos pelo conector "Radar de Shows" e conta aqui cada passo. Quando precisar de você (fila, "não sou robô", aprovação), chega um aviso no celular.</div>
          <div class="botoes" style="margin-top:10px"><button class="btn" id="chamar-agente">🤖 Chamar o agente agora</button></div>`}
    </div>
    <div class="secao"><h2>Pedidos</h2><span class="suave">${itens.length}</span></div>
    ${itens.length ? itens.map(({ s, e }) => {
      const v = proximaVenda(s, estado.perfil);
      return `<div class="cartao" data-abrir="${esc(s.id)}" style="cursor:pointer">
        <b>${esc(s.artista)}</b> <span class="suave">· ${esc(s.cidade)} · ${esc(diaShow(s).toLocaleDateString('pt-BR', TZ))}</span>
        <div>${e.comprar ? '💳 pode concluir (com aprovação)' : '🛒 só preparar'} · ${esc(e.qtd || estado.perfil.quantidade)} ingresso(s) · teto ${e.teto ? real(Number(e.teto)) : '<b style="color:var(--alerta)">não definido</b>'}</div>
        <div class="suave">${v?.inicio ? `Próxima abertura: ${esc(quando(v.inicio))} (${falta(v.inicio)})` : 'Abertura ainda não publicada'}</div>
        ${compras[s.id] ? `<div class="compra ${compras[s.id].precisa_voce ? 'precisa' : ''}"><b>${compras[s.id].estado === 'comprado' ? '✅' : compras[s.id].precisa_voce ? '🙋' : '🤖'} ${esc(compras[s.id].rotulo)}</b>${compras[s.id].valor_total ? ' · ' + real(compras[s.id].valor_total) : ''}
          <div class="pequeno suave">${esc(compras[s.id].texto || '')} · ${esc(new Date(compras[s.id].atualizadoEm).toLocaleString('pt-BR', TZ))}</div>
          ${compras[s.id].url ? `<a class="pequeno" href="${esc(compras[s.id].url)}" target="_blank" rel="noopener">Abrir no site oficial</a>` : ''}</div>` : ''}
      </div>`;
    }).join('') + `
      <button class="btn prim cheio" id="copiar-pedido">📋 Copiar pedido para o Claude</button>
      <pre class="pedido">${esc(textoPedido(itens))}</pre>` : '<p class="suave">Nenhum pedido. Abra um show e marque "No dia da venda, o agente inicia a compra".</p>'}
    <div class="secao"><h2>Acessos no Cofre</h2></div>
    <p class="suave">Sites de venda que os seus pedidos usam: ${ticketeiras.length ? ticketeiras.map(esc).join(', ') : 'nenhum ainda'}. Os acessos ficam só no Cofre (nunca neste app).</p>`;
}

// Ídolos sem show na base: mostra o que a varredura achou de notícia e um atalho de busca (nunca link de compra).
function idolosSemShow(lista) {
  const comShow = new Set(lista.flatMap((r) => ehIdolo(r.show, estado.perfil)).map(normalizar));
  const sem = estado.perfil.idolos.filter((i) => !comShow.has(normalizar(i)));
  if (!sem.length) return '';
  return `<div class="cartao"><h2>Ídolos sem show na base</h2>
    <p class="suave pequeno">A varredura ainda não achou data com fonte confirmada para estes. Ela procura pelo nome de cada ídolo nas fontes de notícias 2 vezes por dia.</p>
    ${sem.map((i) => {
      const k = chaveIdolo(i);
      if (nuvem && conta && noticias[k] === undefined) {
        noticias[k] = 'buscando';
        nuvem.noticias(i).then((l) => { noticias[k] = l; render(); }).catch(() => { noticias[k] = 'falhou'; render(); });
      }
      const ns = Array.isArray(noticias[k]) ? noticias[k].slice(0, 3) : [];
      const busca = `https://news.google.com/search?q=${encodeURIComponent(`"${i}" show ingressos`)}&hl=pt-BR&gl=BR&ceid=BR:pt-419`;
      return `<div style="margin-top:10px"><b>★ ${esc(i)}</b>
        ${ns.length ? `<ul class="pequeno">${ns.map((n) => `<li><a href="${esc(n.link)}" target="_blank" rel="noopener">${esc(n.titulo)}</a> <span class="suave">· ${esc(n.fonte)} · ${esc(new Date(n.publicado).toLocaleDateString('pt-BR'))}</span></li>`).join('')}</ul>
          <p class="pequeno suave">Notícias não são link de compra: a data entra no Radar quando a varredura confirmar com fonte.</p>`
          : !(nuvem && conta) ? '<div class="pequeno suave">Entre com o Google (em Perfil) para ver as notícias que a varredura achou deste ídolo.</div>'
          : noticias[k] === 'buscando' ? '<div class="pequeno suave">Buscando notícias…</div>'
          : noticias[k] === 'falhou' ? `<div class="pequeno suave">Não consegui buscar as notícias. <button class="chip" data-noticias-de-novo="${esc(k)}">Tentar de novo</button></div>` : '<div class="pequeno suave">Nenhuma notícia recente nas fontes do Radar.</div>'}
        <a class="pequeno" href="${esc(busca)}" target="_blank" rel="noopener">🔎 Procurar notícias de shows de ${esc(i)} ↗</a></div>`;
    }).join('')}</div>`;
}

// ---------- Perfil e cadastro ----------
function editorEstilos(p) {
  return `<div class="chips quebra">${ESTILOS.map((e) => `<button class="chip ${p.estilos.includes(e) ? 'on' : ''}" data-alternar="estilos" data-valor="${esc(e)}">${esc(e)}</button>`).join('')}</div>`;
}
function editorIdolos(p) {
  return `<div class="campos" style="grid-template-columns:1fr auto"><div class="campo"><input id="novo-idolo" placeholder="Comece a digitar: artista ou banda" autocomplete="off"></div><button class="btn prim" data-add="idolo">Adicionar</button></div>
    <div id="sugestoes-idolo">${blocoSugestoes()}</div>
    <div style="margin-top:8px">${p.idolos.map((i) => `<span class="etiqueta">★ ${esc(i)}<button data-remover="idolos" data-valor="${esc(i)}" aria-label="Remover">✕</button></span>`).join('') || '<span class="suave">Nenhum ídolo ainda.</span>'}</div>
    <p class="suave pequeno">Toque numa sugestão para gravar o nome com a grafia certa. Ídolos têm prioridade máxima: os shows deles aparecem primeiro, inclusive dentro de festivais.</p>`;
}
function blocoSugestoes() {
  if (!sugestoesIdolo.length) return '';
  return `<p class="pequeno suave" style="margin:6px 0 4px">Você quis dizer:</p><div class="chips quebra">${sugestoesIdolo.map((a) => `<button class="chip" data-sugestao-idolo="${esc(a.nome)}" title="${esc(a.origem)}">★ ${esc(a.nome)} <span class="suave pequeno">${esc(a.origem)}</span></button>`).join('')}</div>`;
}
let esperaSugestao = null; let pedidoSugestao = 0;
function buscarSugestoes(termo) {
  clearTimeout(esperaSugestao);
  const n = ++pedidoSugestao;
  const local = doRadar(termo, dados.shows);
  sugestoesIdolo = juntar(local, []); $('#sugestoes-idolo') && ($('#sugestoes-idolo').innerHTML = blocoSugestoes());
  if (String(termo).trim().length < 3) return;
  esperaSugestao = setTimeout(async () => {
    const cat = await doCatalogo(termo);
    if (n !== pedidoSugestao) return; // chegou resposta de uma busca antiga
    sugestoesIdolo = juntar(local, cat);
    if ($('#sugestoes-idolo')) $('#sugestoes-idolo').innerHTML = blocoSugestoes();
  }, 350);
}
function adicionarIdolo(nome) {
  const p = estado.perfil; const v = String(nome || '').trim();
  if (!v) return;
  if (!p.idolos.some((i) => normalizar(i) === normalizar(v))) p.idolos.push(v);
  sugestoesIdolo = []; salvar(); render(); $('#novo-idolo')?.focus();
}

const rotuloRaio = (r) => (r === 'estado' ? 'estado inteiro' : Number(r) > 0 ? `até ${r} km` : 'só a cidade');
function editorRegiao(p) {
  const locais = locaisDoPerfil(p);
  const uf = ufEscolhida || locais.find((l) => l.uf)?.uf || 'SP';
  const cidades = geo ? geo.cidades(uf) : [];
  return `<div class="campos" style="grid-template-columns:90px 1fr">
      <div class="campo"><label>Estado</label><select id="local-uf">${UFS.map((u) => `<option ${u === uf ? 'selected' : ''}>${u}</option>`).join('')}</select></div>
      <div class="campo"><label>Cidade ${geo ? `<span class="suave pequeno">(${cidades.length} em ${uf})</span>` : ''}</label><input id="local-cidade" list="lista-cidades" placeholder="${geo ? 'Digite e escolha da lista' : 'Carregando cidades…'}" autocomplete="off">
        <datalist id="lista-cidades">${cidades.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></div></div>
    <div class="campo"><label>Abrangência</label><div class="chips quebra" id="local-raio">${[...RAIOS, 'estado'].map((r) => `<button class="chip ${r === 50 ? 'on' : ''}" data-raio="${r}">${rotuloRaio(r)}</button>`).join('')}</div></div>
    <button class="btn prim" data-add="local">Adicionar</button>
    <p class="suave pequeno">"Estado inteiro" não precisa de cidade. O raio é em linha reta a partir do centro da cidade (dados do IBGE). Estado inteiro também mostra os estados vizinhos como "perto".</p>
    <div style="margin-top:8px">${locais.map((l, i) => `<span class="etiqueta">${l.raio === 'estado' ? '🗺' : '📍'} ${l.cidade ? esc(l.cidade) + '/' : ''}${esc(l.uf || '')} · ${rotuloRaio(l.raio)}<button data-remover-local="${i}" aria-label="Remover">✕</button></span>`).join('') || '<span class="suave">Nenhum lugar ainda.</span>'}</div>`;
}
function editorIngressos(p) {
  const restantes = Object.keys(TIPOS_INGRESSO).filter((t) => !p.tiposPreferidos.includes(t));
  const pr = p.prioridades;
  const slider = (k, n) => `<div class="campo"><label>${n}: <b>${pr[k]}</b></label><input type="range" min="0" max="5" value="${pr[k]}" data-prioridade="${k}"></div>`;
  return `<p class="suave">Sua ordem de preferência (o 1º pesa mais):</p>
    <ol class="ordem">${p.tiposPreferidos.map((t, i) => `<li><span>${i + 1}. ${esc(TIPOS_INGRESSO[t].nome)}</span><span>
      <button data-subir="${i}" aria-label="Subir">↑</button> <button data-remover="tiposPreferidos" data-valor="${t}" aria-label="Remover">✕</button></span></li>`).join('')}</ol>
    <div class="chips quebra">${restantes.map((t) => `<button class="chip" data-alternar="tiposPreferidos" data-valor="${t}">+ ${esc(TIPOS_INGRESSO[t].nome)}</button>`).join('')}</div>
    <label class="opcao"><input type="checkbox" id="meia" ${p.meia ? 'checked' : ''}><span><b>Tenho direito a meia-entrada</b><br><span class="suave">Estudante, 60+, pessoa com deficiência, ID Jovem ou professor (onde houver lei)</span></span></label>
    <div class="campos">
      <div class="campo"><label>Quanto gasta com bebida num show (R$)</label><input type="number" min="0" step="10" id="gasto-bebida" value="${esc(p.gastoBebida)}"></div>
      <div class="campo"><label>E com comida (R$)</label><input type="number" min="0" step="10" id="gasto-comida" value="${esc(p.gastoComida)}"></div>
      <div class="campo"><label>Ingressos por compra</label><input type="number" min="1" max="8" id="quantidade" value="${esc(p.quantidade)}"></div>
    </div>
    <p class="suave" style="margin-top:12px">O que mais importa para você (0 a 5):</p>
    <div class="campos">${slider('preco', 'Preço')}${slider('visao', 'Visão do palco')}${slider('conforto', 'Conforto')}${slider('experiencia', 'Experiência')}</div>`;
}
function editorParceiros(p) {
  const extras = p.parceiros.filter((x) => !PARCEIROS_COMUNS.includes(x));
  return `<p class="suave">Marque os bancos, cartões, operadoras e programas que você tem. O app destaca as pré-vendas e descontos que você pode usar.</p>
    <div class="chips quebra">${[...PARCEIROS_COMUNS, ...extras].map((x) => `<button class="chip ${p.parceiros.includes(x) ? 'on' : ''}" data-alternar="parceiros" data-valor="${esc(x)}">${esc(x)}</button>`).join('')}</div>
    <div class="campos" style="grid-template-columns:1fr auto"><div class="campo"><input id="novo-parceiro" placeholder="Outro (ex.: fã-clube, Personnalité)"></div><button class="btn" data-add="parceiro">Adicionar</button></div>`;
}

const PASSOS = [
  ['Que estilos você curte?', editorEstilos],
  ['Quem você não pode perder?', editorIdolos],
  ['Onde você vai a shows?', editorRegiao],
  ['Como você gosta de assistir?', editorIngressos],
  ['Seus parceiros de pré-venda', editorParceiros],
  ['Sua inteligência artificial (opcional)', editorIA]
];
let passo = 0;

function telaCadastro() {
  const [titulo, editor] = PASSOS[passo];
  return `<div class="boas-vindas">
    ${passo === 0 ? `<p class="suave">Bem-vindo ao Radar de Shows. Em 6 passos rápidos o app aprende o seu gosto.</p>
      ${nuvem ? '<div class="alerta-box" style="margin-bottom:12px">Já usa o Radar em outro aparelho? <button class="btn" id="entrar" style="margin-top:8px">Entrar com Google e trazer meu perfil</button></div>' : ''}` : ''}
    <div class="passos">${PASSOS.map((_, i) => `<i class="${i <= passo ? 'on' : ''}"></i>`).join('')}</div>
    <h1>${titulo}</h1>
    ${editor(estado.perfil)}
    <div class="botoes" style="margin-top:20px">
      ${passo > 0 ? '<button class="btn" data-passo="-1">Voltar</button>' : ''}
      <button class="btn prim" style="flex:1" data-passo="1">${passo === PASSOS.length - 1 ? 'Ver meus shows' : 'Continuar'}</button>
    </div>
    <p class="suave pequeno">Você pode mudar tudo depois em Perfil.</p></div>`;
}

function telaPerfil() {
  const p = estado.perfil;
  return PASSOS.map(([t, ed]) => `<div class="cartao" ${ed === editorIA ? 'id="cartao-ia"' : ''}><h2>${t}</h2>${ed(p)}</div>`).join('') + `
    <div class="cartao"><h2>🧠 Memória do app</h2>${editorMemoria()}</div>
    <div class="cartao" id="cartao-conta"><h2>☁️ Conta, sincronização e avisos</h2>${editorConta()}</div>
    <div class="cartao" id="cartao-spotify"><h2>🎧 Ídolos do Spotify</h2>${editorSpotify()}</div>
    <div class="cartao"><h2>Seus dados</h2>
      <p class="suave">${conta ? 'Perfil, escolhas e memória ficam neste aparelho e na sua conta Google (só você lê). As chaves de IA ficam só neste aparelho.' : 'Tudo fica só neste aparelho. Faça uma cópia para levar a outro aparelho (a cópia leva a memória do app, mas não leva as chaves de IA).'}</p>
      <div class="botoes"><button class="btn" id="exportar">⬇ Baixar cópia</button>
      <label class="btn">⬆ Restaurar cópia<input type="file" id="importar" accept="application/json" hidden></label>
      <button class="btn" id="refazer">Refazer cadastro</button></div></div>
    <div class="cartao" id="painel-varredura"><h2>Varredura automática</h2>${painelVarredura()}</div>
    <p class="suave pequeno" style="text-align:center">Radar de Shows · versão 1.2.3</p>`;
}

let varredura = null; // { relatorio, fontes } carregados sob demanda
function painelVarredura() {
  if (!varredura) {
    Promise.all(['data/relatorio-varredura.json', 'data/fontes.json'].map((u) => buscarJSON(u).catch(() => null)))
      .then(([relatorio, fontes]) => { varredura = { relatorio, fontes, falhou: !relatorio || !fontes }; const el = $('#painel-varredura'); if (el) el.innerHTML = '<h2>Varredura automática</h2>' + painelVarredura(); });
    return '<p class="suave">Buscando o resultado da varredura…</p>';
  }
  const u = varredura.relatorio?.ultima; const F = varredura.fontes;
  if (varredura.falhou) return '<p class="suave">Não consegui buscar o resultado da varredura.</p><button class="btn" id="varredura-de-novo">Tentar de novo</button>';
  const situ = { ativa: '🟢', em_teste: '🟡', pausada: '⏸' };
  return `
    ${u ? `<p>Última varredura: <b>${esc(new Date(u.em).toLocaleString('pt-BR', TZ))}</b> ${u.ia ? `(com IA: ${esc(typeof u.ia === 'string' ? (PROVEDORES[u.ia]?.nome || u.ia) : 'Claude')})` : '(modo básico, sem IA)'}<br>
      <span class="suave">${dados.shows.length} shows na base · ${u.novos.length} novos · ${u.atualizados.length} atualizados · ${u.cancelados.length} cancelado(s) · ${u.links_oficiais.length} links oficiais achados</span>${u.leitura_ia ? `<br><span class="suave">Notícias lidas pela IA: ${u.leitura_ia.lidos} · na fila: ${u.leitura_ia.faltam}${u.leitura_ia.parou ? ` · parou porque: ${esc(u.leitura_ia.parou)}` : ''}</span>` : ''}</p>` : '<p class="suave">A varredura ainda não rodou.</p>'}
    ${u?.aprendizado?.length ? `<p><b>Aprendeu:</b><br>${u.aprendizado.map((a) => esc(a)).join('<br>')}</p>` : ''}
    ${F ? `<h3 style="margin-top:10px">Fontes (${F.fontes.length})</h3>
      ${F.fontes.map((f) => `<div class="pequeno">${situ[f.situacao] || ''} <a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.nome)}</a> · ${esc(f.tipo)} · confiança ${f.confianca == null ? '—' : Math.round(f.confianca * 100) + '%'}${f.origem && !f.origem.startsWith('cadastro') ? ` · <i>${esc(f.origem)}</i>` : ''}</div>`).join('')}
      <h3 style="margin-top:10px">Sites oficiais de venda (${F.ticketeiras.filter((t) => t.situacao === 'oficial').length})</h3>
      <div class="pequeno suave">${F.ticketeiras.filter((t) => t.situacao === 'oficial').map((t) => esc(t.nome)).join(' · ')}</div>
      ${F.candidatas.filter((c) => c.situacao === 'observando').length ? `<p class="pequeno suave">Observando ${F.candidatas.filter((c) => c.situacao === 'observando').length} sites citados em notícias (viram fonte quando 2 fontes diferentes os citarem 3 vezes).</p>` : ''}` : ''}`;
}

// ---------- Render e eventos ----------
function render() {
  if (!dadosProntos) return;
  const tela = $('#tela');
  document.querySelector('.abas').hidden = !estado.cadastroFeito;
  const abaAgente = document.querySelector('.abas [data-aba="agente"]'); if (abaAgente) abaAgente.hidden = !ehDono;
  if (aba === 'agente' && !ehDono) aba = 'descobrir';
  if (!estado.cadastroFeito) { tela.innerHTML = telaCadastro(); return; }
  document.querySelectorAll('.abas button').forEach((b) => b.classList.toggle('ativa', b.dataset.aba === aba));
  tela.innerHTML = { descobrir: telaDescobrir, agenda: telaAgenda, agente: telaAgente, perfil: telaPerfil }[aba]();
}

function alternarLista(lista, valor) {
  const i = lista.indexOf(valor); if (i >= 0) lista.splice(i, 1); else lista.push(valor);
}

document.addEventListener('click', (ev) => {
  const t = ev.target.closest('button, [data-abrir], [data-fechar], a');
  if (!t) return;
  const p = estado.perfil;
  const d = t.dataset;

  if (t.id === 'dados-de-novo') return iniciar();
  if (t.id === 'varredura-de-novo') { varredura = null; return render(); }
  if (d.noticiasDeNovo) { delete noticias[d.noticiasDeNovo]; return render(); }
  if (d.fechar !== undefined) return fecharFolha();
  if (d.aba) { aba = d.aba; window.scrollTo(0, 0); return render(); }
  if (d.filtro) { filtro = d.filtro; return render(); }
  if (t.id === 'btn-busca') { if (t.dataset.aberta) delete t.dataset.aberta; else t.dataset.aberta = '1'; aba = 'descobrir'; render(); $('#campo-busca')?.focus(); return; }

  if (d.acao) {
    ev.stopPropagation();
    const e = escolha(d.id);
    if (d.acao === 'interesse') { e.interesse = !e.interesse; salvar(); avisar(e.interesse ? 'Salvo nos seus shows ♥' : 'Removido dos salvos'); return render(); }
    if (d.acao === 'agenda') return folhaAgenda(d.id);
    if (d.acao === 'analisar') { e.analisar = true; salvar(); return detalhe(d.id, '#bloco-analise'); }
    if (d.acao === 'agente') return detalhe(d.id, '#bloco-agente');
  }
  if (d.abrir && !t.matches('a')) return detalhe(d.abrir);
  if (d.irIa) { ev.preventDefault(); $('#folha').hidden = true; document.body.style.overflow = ''; aba = 'perfil'; render(); $('#cartao-ia')?.scrollIntoView({ block: 'start' }); return; }
  if (d.iaAnalisar) return analisarComIA(d.iaAnalisar, d.id);
  if (d.iaVer) { iaEditando = d.iaVer; return render(); }
  if (d.ia === 'testar') return testarIA(d.prov);
  if (d.ia === 'remover') { delete estado.ia.contas[d.prov]; if (estado.ia.ativo === d.prov) estado.ia.ativo = iasProntas()[0] || null; salvar(); avisar('Chave apagada deste aparelho'); return render(); }
  if (d.ia === 'ativar') { estado.ia.ativo = d.prov; salvar(); return render(); }
  if (d.memApagar !== undefined) { estado.memoria.splice(+d.memApagar, 1); salvar(); return render(); }
  if (d.add === 'memoria') {
    const sobre = $('#mem-sobre').value.trim(); const texto = $('#mem-texto').value.trim();
    if (!sobre || !texto) return avisar('Preencha "sobre" e "o quê"');
    estado.memoria = guardarAprendizados(estado.memoria, [{ sobre, texto }], { provedor: 'voce', showId: null }); salvar(); avisar('Anotação guardada'); return render();
  }
  if (d.baixarIcs) { baixar(`shows-${d.baixarIcs}.ics`, icsDe([d.baixarIcs]), 'text/calendar'); return avisar('Arquivo de agenda gerado'); }
  if (t.id === 'ics-todos') {
    const ids = Object.entries(estado.escolhas).filter(([, e]) => e.agenda || e.interesse).map(([id]) => id);
    baixar('radar-de-shows.ics', icsDe(ids), 'text/calendar'); return avisar('Agenda completa gerada');
  }
  if (d.comprei) {
    const e = escolha(d.comprei);
    const r = prompt('Setor e valor pago (ex.: Pista, 2 x R$ 545):', e.comprado || '');
    if (r !== null) { e.comprado = r.trim() || undefined; salvar(); render(); }
    return;
  }
  if (t.id === 'copiar-pedido') {
    navigator.clipboard?.writeText($('pre.pedido').textContent).then(() => avisar('Pedido copiado. Cole numa conversa com o Claude.'), () => avisar('Não consegui copiar: selecione o texto abaixo.'));
    return;
  }

  // Cadastro / perfil
  if (d.alternar) { alternarLista(p[d.alternar], d.valor); salvar(); return render(); }
  if (d.remover) { p[d.remover] = p[d.remover].filter((x) => x !== d.valor); salvar(); return render(); }
  if (d.removerLocal !== undefined) { p.locais = locaisDoPerfil(p).filter((_, i) => i !== +d.removerLocal); salvar(); return render(); }
  if (d.raio !== undefined) { document.querySelectorAll('#local-raio .chip').forEach((b) => b.classList.toggle('on', b === t)); return; }
  if (d.sugestaoIdolo) return adicionarIdolo(d.sugestaoIdolo);
  if (d.subir !== undefined) { const i = +d.subir; if (i > 0) [p.tiposPreferidos[i - 1], p.tiposPreferidos[i]] = [p.tiposPreferidos[i], p.tiposPreferidos[i - 1]]; salvar(); return render(); }
  if (d.add === 'idolo') {
    const v = $('#novo-idolo').value.trim(); if (!v) return;
    const certo = grafiaCerta(v, sugestoesIdolo);
    if (certo === v && sugestoesIdolo.length && !sugestoesIdolo.some((x) => normalizar(x.nome) === normalizar(v))) avisar(`"${v}" não bate com nenhuma sugestão: confira a grafia.`);
    return adicionarIdolo(certo);
  }
  if (d.add === 'local') {
    const uf = $('#local-uf').value; const raioTxt = $('#local-raio .chip.on')?.dataset.raio || '0';
    const raio = raioTxt === 'estado' ? 'estado' : Number(raioTxt);
    const digitada = $('#local-cidade').value.trim();
    const locais = locaisDoPerfil(p).slice();
    if (raio === 'estado') {
      if (!locais.some((l) => l.raio === 'estado' && l.uf === uf)) locais.push({ uf, raio: 'estado' });
    } else {
      if (!digitada) return avisar('Escolha a cidade (ou marque "estado inteiro").');
      const cidade = geo ? geo.cidades(uf).find((c) => normalizar(c) === normalizar(digitada)) : digitada;
      if (!cidade) return avisar(`Não achei "${digitada}" na lista do IBGE para ${uf}. Escolha uma cidade da lista.`);
      const i = locais.findIndex((l) => l.cidade && normalizar(l.cidade) === normalizar(cidade) && l.uf === uf);
      if (i >= 0) locais[i] = { cidade, uf, raio }; else locais.push({ cidade, uf, raio });
    }
    p.locais = locais; ufEscolhida = uf; salvar(); return render();
  }
  if (d.add === 'parceiro') { const v = $('#novo-parceiro').value.trim(); if (v && !p.parceiros.includes(v)) p.parceiros.push(v); salvar(); return render(); }
  if (d.passo) {
    passo += +d.passo;
    if (passo >= PASSOS.length) { passo = 0; estado.cadastroFeito = true; salvar(); }
    window.scrollTo(0, 0); return render();
  }
  if (t.id === 'entrar') { nuvem.entrar().catch((e) => avisar('Não consegui entrar: ' + (e.code || e.message))); return; }
  if (t.id === 'sair') { nuvem.sair(); return; }
  if (t.id === 'ligar-avisos') { nuvem.ligarAvisos().then(() => { avisosOn = true; render(); avisar('Avisos ligados ✓'); }).catch((e) => avisar(e.message)); return; }
  if (t.id === 'desligar-avisos') { nuvem.desligarAvisos().then(() => { avisosOn = false; render(); avisar('Avisos desligados neste aparelho'); }); return; }
  if (t.id === 'testar-aviso') { nuvem.testarAviso().then((r) => avisar(r.enviados ? 'Aviso enviado: confira o celular' : 'Nenhum aparelho recebeu')).catch((e) => avisar(e.message)); return; }
  if (t.id === 'chamar-agente') {
    t.disabled = true;
    nuvem.chamarAgente('').then((r) => avisar('Agente chamado ✓' + (r.sessao ? '' : ''))).catch((e) => avisar(e.status === 403 ? 'Só a conta dona do Radar chama o agente.' : e.status === 503 ? 'A rotina do agente ainda não foi configurada (veja docs/COMO-PUBLICAR.md).' : e.status === 429 ? 'Espere 2 minutos para chamar de novo.' : 'Falhou: ' + e.message)).finally(() => { t.disabled = false; });
    return;
  }
  if (t.id === 'spotify-conectar') {
    const id = $('#spotify-id').value.trim();
    if (!/^[0-9a-f]{32}$/i.test(id)) return avisar('Cole o Client ID do Spotify (32 letras e números).');
    estado.spotify = { clientId: id }; salvar(); conectarSpotify(id); return;
  }
  if (t.id === 'exportar') return baixar('radar-de-shows-copia.json', JSON.stringify({ ...estado, ia: undefined, spotify: undefined, contaUid: undefined }, null, 2), 'application/json');
  if (t.id === 'refazer') { estado.cadastroFeito = false; passo = 0; salvar(); return render(); }
});

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter' && ev.target.id === 'novo-idolo') document.querySelector('[data-add="idolo"]').click();
  if (ev.key === 'Enter' && ev.target.id === 'local-cidade') document.querySelector('[data-add="local"]').click();
  if (ev.key === 'Escape' && !$('#folha').hidden) fecharFolha();
});

document.addEventListener('input', (ev) => {
  const t = ev.target; const p = estado.perfil;
  if (t.id === 'novo-idolo') return buscarSugestoes(t.value);
  if (t.id === 'campo-busca') { termo = t.value; const pos = t.selectionStart; render(); const c = $('#campo-busca'); c.focus(); c.setSelectionRange(pos, pos); return; }
  if (t.dataset.prioridade) { p.prioridades[t.dataset.prioridade] = +t.value; t.previousElementSibling.querySelector('b').textContent = t.value; salvar(); return; }
});

document.addEventListener('change', (ev) => {
  const t = ev.target; const p = estado.perfil;
  if (t.dataset.opcao) {
    const id = $('#folha-conteudo [data-campo]')?.dataset.id; const e = escolha(id);
    e[t.dataset.opcao] = t.checked;
    if (t.dataset.opcao === 'comprar' && t.checked) { e.preparar = true; $('[data-opcao="preparar"]').checked = true; if (!e.teto) avisar('Defina o teto: sem teto o agente não compra.'); }
    if (t.dataset.opcao === 'preparar' && !t.checked) { e.comprar = false; $('[data-opcao="comprar"]').checked = false; }
    if (t.dataset.opcao === 'agenda' && t.checked) { salvar(); return folhaAgenda(id); }
    salvar(); return;
  }
  if (t.id === 'local-uf') { ufEscolhida = t.value; const c = $('#local-cidade')?.value; render(); if ($('#local-cidade')) $('#local-cidade').value = c || ''; return; }
  if (t.dataset.campo) { escolha(t.dataset.id)[t.dataset.campo] = t.value || undefined; salvar(); return; }
  if (t.id === 'meia') p.meia = t.checked;
  if (t.id === 'gasto-bebida') p.gastoBebida = +t.value || 0;
  if (t.id === 'gasto-comida') p.gastoComida = +t.value || 0;
  if (t.id === 'quantidade') p.quantidade = Math.max(1, +t.value || 1);
  if (t.id === 'importar' && t.files[0]) {
    t.files[0].text().then((txt) => {
      try { const s = JSON.parse(txt); if (!s.perfil) throw new Error(); estado = { perfil: { ...PERFIL_PADRAO, ...s.perfil }, escolhas: s.escolhas || {}, cadastroFeito: true, ia: estado.ia, memoria: s.memoria || estado.memoria }; salvar(); render(); avisar('Cópia restaurada'); }
      catch { avisar('Arquivo inválido'); }
    });
    return;
  }
  salvar();
});

// ---------- Início ----------
const BOTAO_DADOS = '<button class="btn" id="dados-de-novo">Tentar de novo</button>';
let buscaShows = null;
async function iniciar() {
  buscaShows?.cancelar(); // "Tentar de novo" troca a busca lenta por uma nova
  const busca = buscaShows = acompanhar({ texto: 'Buscando shows', desenhar: (b) => { $('#tela').innerHTML = `<div class="vazio">${htmlBusca(b, BOTAO_DADOS)}</div>`; } });
  try {
    dados = await buscarJSON('data/shows.json', { sinal: busca.sinal });
  } catch (e) {
    if (e.cancelada) return;
    $('#tela').innerHTML = `<div class="vazio"><p>Não consegui buscar a lista de shows: ${esc(e.message)}.</p>${BOTAO_DADOS}</div>`;
    return;
  } finally { busca.fim(); }
  dadosProntos = true;
  render();
  fetch('data/municipios.json').then((r) => r.json()).then((m) => { geo = criarGeo(m); render(); }).catch(() => {});
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  voltaDoSpotify().then((lista) => {
    if (!lista) return;
    spotifyArtistas = lista; aba = 'perfil'; render();
    $('#cartao-spotify')?.scrollIntoView({ block: 'start' });
    avisar(`${lista.length} artistas do Spotify: toque nos seus ídolos`);
  }).catch((e) => avisar(e.message));
  nuvem = await iniciarNuvem({
    aoEntrar: (u, remoto, enviar) => {
      conta = u; noticias = {}; ehDono = false;
      if (u) nuvem?.souDono().then((v) => { ehDono = v; render(); });
      if (u) {
        // 1º login desta conta neste aparelho: a nuvem manda (o cadastro feito aqui antes do login não apaga o perfil da conta).
        const primeiraVezAqui = estado.contaUid !== u.uid;
        if (remoto && remoto.cadastroFeito && (primeiraVezAqui || !estado.cadastroFeito || (remoto.atualizadoEm || '') > (estado.atualizadoEm || ''))) {
          adotar(remoto); if (primeiraVezAqui) avisar('Perfil trazido da sua conta ✓');
        } else enviar(estado).catch((e) => avisar('Nuvem: ' + e.message));
        if (primeiraVezAqui) { estado.contaUid = u.uid; gravarLocal(); }
        nuvem?.avisosLigados().then((v) => { avisosOn = v; render(); });
      }
      render();
    },
    aoDadosRemotos: (d) => { if ((d.atualizadoEm || '') > (estado.atualizadoEm || '')) { adotar(d); render(); avisar('Atualizado de outro aparelho'); } },
    aoCompras: (c) => { compras = c; if (aba === 'agente') render(); },
    aoErro: (e) => avisar('Nuvem: ' + (e.code || e.message))
  }).catch(() => null);
  if (nuvem && conta) nuvem.souDono().then((v) => { ehDono = v; render(); });
  render();
}
iniciar();
