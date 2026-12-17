// Análise de ingressos: compara os setores de um show pelo "custo real"
// (preço + o que você gastaria lá dentro) e pela qualidade esperada.
//
// IMPORTANTE: as notas de visão/conforto/experiência abaixo são ESTIMATIVAS GENÉRICAS
// por tipo de setor, não avaliações reais daquele local. Quando houver mapa do local
// ou avaliações de público, elas entram no lugar destas (Fase 3, pelo agente).

export const TIPOS_INGRESSO = {
  pista:            { nome: 'Pista',                visao: 3, conforto: 2, experiencia: 4 },
  pista_vip:        { nome: 'Pista VIP / Premium',  visao: 5, conforto: 2, experiencia: 5 },
  arquibancada:     { nome: 'Arquibancada',         visao: 2, conforto: 3, experiencia: 3 },
  cadeira_superior: { nome: 'Cadeira superior',     visao: 2, conforto: 4, experiencia: 2 },
  cadeira_inferior: { nome: 'Cadeira inferior',     visao: 3, conforto: 4, experiencia: 3 },
  cadeira_premium:  { nome: 'Cadeira premium',      visao: 4, conforto: 4, experiencia: 3 },
  camarote:         { nome: 'Camarote',             visao: 3, conforto: 5, experiencia: 4 },
  open_bar:         { nome: 'Bebida liberada',      visao: 3, conforto: 4, experiencia: 4, bebida: true },
  all_inclusive:    { nome: 'All inclusive',        visao: 3, conforto: 5, experiencia: 5, bebida: true, comida: true },
  vip_pacote:       { nome: 'Pacote VIP',           visao: 4, conforto: 4, experiencia: 5 }
};

const temItem = (setor, palavra) => (setor.inclui || []).some((i) => i.toLowerCase().includes(palavra));

export const real = (v) => (v == null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));

function parceiroBate(meus, nome) {
  if (!nome) return false;
  const n = nome.toLowerCase();
  return meus.some((m) => m && (n.includes(m.toLowerCase()) || m.toLowerCase().includes(n)));
}

/**
 * perfil: { meia, gastoBebida, gastoComida, parceiros[], tiposPreferidos[],
 *           prioridades: { preco, visao, conforto, experiencia } (0 a 5) }
 */
export function analisarIngressos(show, perfil = {}) {
  const meus = perfil.parceiros || [];
  const pri = { preco: 3, visao: 3, conforto: 2, experiencia: 3, ...(perfil.prioridades || {}) };
  const gastoBebida = Number(perfil.gastoBebida) || 0;
  const gastoComida = Number(perfil.gastoComida) || 0;
  const preferidos = perfil.tiposPreferidos || [];

  // Melhor desconto de parceiro que o usuário tem (pré-venda com % de desconto)
  const desconto = (show.vendas || [])
    .filter((v) => v.desconto_pct && parceiroBate(meus, v.parceiro))
    .sort((a, b) => b.desconto_pct - a.desconto_pct)[0] || null;

  const linhas = (show.setores || [])
    .filter((s) => s.tipo !== 'adicional' && TIPOS_INGRESSO[s.tipo])
    .map((s) => {
      const t = TIPOS_INGRESSO[s.tipo];
      const usaMeia = Boolean(perfil.meia && s.meia != null);
      const base = usaMeia ? s.meia : s.inteira;
      const preco = desconto ? +(base * (1 - desconto.desconto_pct / 100)).toFixed(2) : base;
      const bebidaInclusa = Boolean(t.bebida || temItem(s, 'bebida') || temItem(s, 'open bar'));
      const comidaInclusa = Boolean(t.comida || temItem(s, 'comida') || temItem(s, 'buffet'));
      const custoReal = preco + (bebidaInclusa ? 0 : gastoBebida) + (comidaInclusa ? 0 : gastoComida);
      const bloqueado = s.exclusivo_parceiro && !parceiroBate(meus, s.exclusivo_parceiro.split(' ')[0]);
      const rank = preferidos.indexOf(s.tipo);
      return {
        setor: s, tipo: t, usaMeia, base, preco, custoReal, bebidaInclusa, comidaInclusa,
        bloqueado: Boolean(bloqueado),
        bonusPreferencia: rank === -1 ? 0 : Math.max(0, 1 - rank * 0.25)
      };
    });

  if (!linhas.length) return { linhas: [], desconto, dicas: dicasSemPreco(show, perfil), semPrecos: true };

  const disponiveis = linhas.filter((l) => !l.bloqueado);
  const base = disponiveis.length ? disponiveis : linhas;
  const min = Math.min(...base.map((l) => l.custoReal));
  const max = Math.max(...base.map((l) => l.custoReal));
  const somaPesos = pri.preco + pri.visao + pri.conforto + pri.experiencia || 1;

  for (const l of linhas) {
    const notaPreco = max === min ? 5 : 5 - 4 * ((l.custoReal - min) / (max - min));
    l.notaPreco = +notaPreco.toFixed(2);
    l.qualidade = +(((l.tipo.visao * pri.visao) + (l.tipo.conforto * pri.conforto) + (l.tipo.experiencia * pri.experiencia)) /
      ((pri.visao + pri.conforto + pri.experiencia) || 1)).toFixed(2);
    l.nota = +(((notaPreco * pri.preco + l.tipo.visao * pri.visao + l.tipo.conforto * pri.conforto + l.tipo.experiencia * pri.experiencia) / somaPesos) + l.bonusPreferencia).toFixed(2);
    l.custoBeneficio = +(l.qualidade / (l.custoReal / 100)).toFixed(3);
  }

  const ordenadas = [...base].sort((a, b) => b.nota - a.nota);
  const melhor = ordenadas[0];
  const maisBarato = [...base].sort((a, b) => a.custoReal - b.custoReal)[0];
  const melhorCB = [...base].sort((a, b) => b.custoBeneficio - a.custoBeneficio)[0];

  const comparacoes = [];
  if (melhor && maisBarato && melhor !== maisBarato) {
    comparacoes.push(`${melhor.setor.nome} custa ${real(melhor.custoReal - maisBarato.custoReal)} a mais que ${maisBarato.setor.nome} no custo real (preço + o que você gastaria lá dentro).`);
  }
  const comInclusos = base.filter((l) => l.bebidaInclusa || l.comidaInclusa);
  const semInclusos = base.filter((l) => !l.bebidaInclusa && !l.comidaInclusa).sort((a, b) => b.tipo.visao - a.tipo.visao)[0];
  for (const l of comInclusos) {
    if (!semInclusos) break;
    const dif = l.custoReal - semInclusos.custoReal;
    comparacoes.push(dif <= 0
      ? `${l.setor.nome} sai mais em conta que ${semInclusos.setor.nome} se você gasta o que informou com bebida/comida.`
      : `${l.setor.nome} custa ${real(dif)} a mais que ${semInclusos.setor.nome} mesmo já contando bebida/comida: só vale pelo conforto.`);
  }

  return {
    linhas: linhas.sort((a, b) => b.nota - a.nota),
    melhor, maisBarato, melhorCB, desconto, comparacoes,
    dicas: dicas(show, perfil, linhas, desconto),
    aviso: 'Notas de visão, conforto e experiência são estimativas por tipo de setor, não avaliações deste local.'
  };
}

function dicas(show, perfil, linhas, desconto) {
  const d = [];
  if (desconto) d.push(`Você tem ${desconto.parceiro}: ${desconto.desconto_regra || desconto.desconto_pct + '% de desconto'} (${desconto.publico}). Os preços acima já consideram isso.`);
  const outros = (show.vendas || []).filter((v) => v.desconto_pct && !parceiroBate(perfil.parceiros || [], v.parceiro));
  for (const v of outros) d.push(`Quem tem ${v.parceiro} paga ${v.desconto_pct}% a menos (${v.publico}). Você não marcou esse parceiro no perfil.`);
  if (!perfil.meia && linhas.some((l) => l.setor.meia != null)) d.push('Meia-entrada: estudantes, pessoas com deficiência e jovens de 15 a 29 anos de baixa renda (Lei 12.933/2013); pessoas com 60 anos ou mais (Estatuto da Pessoa Idosa, Lei 10.741/2003); professores só em estados com lei própria. Alguns eventos têm "ingresso solidário" com doação: confira as regras do evento.');
  if (show.parcelamento) d.push(`Parcelamento: ${show.parcelamento}.`);
  if (show.limite_cpf) d.push(`Limite: ${show.limite_cpf}.`);
  return d;
}

function dicasSemPreco(show, perfil) {
  const d = ['Os preços deste show ainda não foram coletados. O agente pode buscá-los no site oficial.'];
  if (show.faixa_preco) d.unshift(`Faixa de preço: ${show.faixa_preco}.`);
  return d.concat(dicas(show, perfil, [], null).filter((x) => !x.startsWith('Meia')));
}

// Melhor setor que cabe no teto total (preço x quantidade). null se nenhum cabe.
export function melhorDentroDoTeto(analise, quantidade = 1, teto) {
  if (!analise?.linhas?.length) return null;
  const qtd = Math.max(1, Number(quantidade) || 1);
  const limite = Number(teto);
  const ok = analise.linhas.filter((l) => !l.bloqueado && (!limite || l.preco * qtd <= limite));
  return ok.sort((a, b) => b.nota - a.nota)[0] || null;
}
