// Recomendação de shows: pontua cada show pelo cadastro do usuário.
// Regras simples e explicáveis: cada ponto vem com um "motivo" que aparece no card.

export const ESTILOS = [
  'Rock', 'Metal', 'Pop', 'MPB', 'Sertanejo', 'Funk', 'Rap/Hip-hop', 'Eletrônica',
  'Latino', 'Samba/Pagode', 'Forró/Piseiro', 'Indie/Alternativo', 'Jazz/Blues',
  'Clássica/Instrumental', 'Gospel', 'K-pop', 'Reggae', 'Infantil', 'Festival'
];

export const UFS = ['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];

// Estados que fazem fronteira terrestre entre si (usado para "perto de você").
export const VIZINHOS = {
  AC: ['AM','RO'], AL: ['PE','SE','BA'], AP: ['PA'], AM: ['AC','RO','MT','PA','RR'],
  BA: ['SE','AL','PE','PI','TO','GO','MG','ES'], CE: ['RN','PB','PE','PI'], DF: ['GO','MG'],
  ES: ['BA','MG','RJ'], GO: ['DF','MG','BA','TO','MT','MS'], MA: ['PI','TO','PA'],
  MT: ['RO','AM','PA','TO','GO','MS'], MS: ['MT','GO','MG','SP','PR'],
  MG: ['BA','ES','RJ','SP','GO','DF','MS'], PA: ['AP','RR','AM','MT','TO','MA'],
  PB: ['RN','CE','PE'], PR: ['SP','MS','SC'], PE: ['PB','CE','PI','BA','AL'],
  PI: ['MA','CE','PE','BA','TO'], RJ: ['ES','MG','SP'], RN: ['CE','PB'], RS: ['SC'],
  RO: ['AC','AM','MT'], RR: ['AM','PA'], SC: ['PR','RS'], SP: ['MG','RJ','PR','MS'],
  SE: ['AL','BA'], TO: ['MA','PI','BA','GO','MT','PA']
};

export const normalizar = (t) => String(t || '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

// Fim do dia do show (para saber se já passou)
function fimDoShow(show) {
  return new Date(`${show.data_fim || show.data}T23:59:00-03:00`);
}

export function showPassou(show, agora = new Date()) {
  return fimDoShow(show) < agora;
}

// Situação de cada venda no momento "agora": aberta, futura ou encerrada.
export function situacaoVenda(venda, agora = new Date()) {
  if (!venda.inicio) return 'sem-data';
  const ini = new Date(venda.inicio);
  const fim = venda.fim ? new Date(venda.fim) : null;
  if (agora < ini) return 'futura';
  if (venda.tipo === 'geral') return 'aberta';
  if (fim && agora > fim) return 'encerrada';
  if (!fim) return 'iniciada'; // começou, não sabemos quando termina
  return 'aberta';
}

export function temParceiro(perfil, parceiro) {
  if (!parceiro) return false;
  const p = normalizar(parceiro);
  return (perfil.parceiros || []).some((meu) => {
    const m = normalizar(meu);
    return m && (p.includes(m) || m.includes(p));
  });
}

// Próximo momento de venda relevante (aberta agora ou a próxima a abrir).
export function proximaVenda(show, perfil = {}, agora = new Date()) {
  const vendas = (show.vendas || []).map((v) => ({ ...v, situacao: situacaoVenda(v, agora), meu: temParceiro(perfil, v.parceiro) }));
  const abertas = vendas.filter((v) => v.situacao === 'aberta' && (v.tipo === 'geral' || v.meu || !v.parceiro));
  if (abertas.length) return abertas[0];
  const futuras = vendas.filter((v) => v.situacao === 'futura')
    .sort((a, b) => new Date(a.inicio) - new Date(b.inicio));
  return futuras.find((v) => v.meu || v.tipo === 'geral' || !v.parceiro) || futuras[0] || null;
}

export function ehIdolo(show, perfil) {
  const nomes = [show.artista, ...(show.artistas_extras || [])].map(normalizar);
  return (perfil.idolos || []).filter((i) => {
    const n = normalizar(i);
    return n && nomes.some((nome) => nome === n || nome.includes(n) || (n.length > 3 && n.includes(nome)));
  });
}

export function pontuar(show, perfil = {}, agora = new Date()) {
  let pontos = 0;
  const motivos = [];

  const idolos = ehIdolo(show, perfil);
  if (idolos.length) { pontos += 100; motivos.push(`Ídolo: ${idolos.join(', ')}`); }

  const estilos = (show.generos || []).filter((g) => (perfil.estilos || []).includes(g));
  if (estilos.length) { pontos += Math.min(40, 20 * estilos.length); motivos.push(`Estilo: ${estilos.join(', ')}`); }

  const cidades = (perfil.cidades || []).map(normalizar);
  const estados = new Set(perfil.estados || []);
  (perfil.cidadesUf || []).forEach((uf) => estados.add(uf));
  if (cidades.includes(normalizar(show.cidade))) { pontos += 40; motivos.push(`Na sua cidade (${show.cidade})`); }
  else if (estados.has(show.uf)) { pontos += 25; motivos.push(`No seu estado (${show.uf})`); }
  else if ([...estados].some((uf) => (VIZINHOS[uf] || []).includes(show.uf))) { pontos += 10; motivos.push(`Perto: estado vizinho (${show.uf})`); }

  const prox = proximaVenda(show, perfil, agora);
  if (prox) {
    const dias = (new Date(prox.inicio) - agora) / 86400000;
    if (prox.situacao === 'aberta') { pontos += 15; motivos.push('Venda aberta agora'); }
    else if (prox.situacao === 'futura' && dias <= 7) { pontos += 15; motivos.push('Venda abre em até 7 dias'); }
  }
  if ((show.vendas || []).some((v) => temParceiro(perfil, v.parceiro) && situacaoVenda(v, agora) !== 'encerrada')) {
    pontos += 10; motivos.push('Pré-venda de um parceiro seu');
  }

  return { pontos, motivos, idolo: idolos.length > 0 };
}

export function recomendar(shows, perfil, agora = new Date()) {
  return shows
    .filter((s) => !showPassou(s, agora) && s.situacao !== 'cancelado')
    .map((s) => ({ show: s, ...pontuar(s, perfil, agora) }))
    .sort((a, b) => b.pontos - a.pontos || a.show.data.localeCompare(b.show.data));
}

// Link de compra: só o site oficial. Página do evento quando confirmada; senão a página inicial da ticketeira.
export function linkCompra(s, ticketeiras = {}) {
  const nome = s.ticketeira || '';
  if (s.url_compra && s.url_compra_tipo === 'evento') return { url: s.url_compra, tipo: 'evento', rotulo: `Comprar no site oficial${nome ? ' (' + nome + ')' : ''} ↗`, nota: s.url_compra_origem ? `Link oficial: ${s.url_compra_origem}.` : '' };
  const home = (s.url_compra && s.url_compra_tipo === 'pagina_inicial') ? s.url_compra : ticketeiras[nome];
  if (home) return { url: home, tipo: 'pagina_inicial', rotulo: `Abrir ${nome || 'site oficial'} ↗`, nota: `Página inicial da ${nome || 'ticketeira'}: procure por "${s.artista}". O link exato do show ainda não foi confirmado.` };
  return null;
}
