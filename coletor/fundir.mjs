// Junta fatos novos à base de shows, guardando histórico e de onde veio cada mudança.
// Regras de ouro:
//  1. Link de compra (url_compra) só de domínio OFICIAL de venda. Agregador e imprensa nunca viram botão de compra.
//  2. Nada é apagado: show cancelado fica marcado como cancelado.
//  3. Show novo só entra na base com artista, cidade, UF e data; senão fica em "pendentes" até outra fonte completar.
import { normalizar, slug, dominio, dominioNaLista } from './util.mjs';

const nomeBase = (a) => normalizar(a).replace(/\(.*?\)/g, '').replace(/^the /, '').replace(/\s+/g, ' ').trim();
export const mesmoArtista = (a, b) => {
  const x = normalizar(a).replace(/&/g, 'e').replace(/^the /, ''); const y = normalizar(b).replace(/&/g, 'e').replace(/^the /, '');
  return x === y || (nomeBase(a).length > 3 && nomeBase(a) === nomeBase(b));
};
const mesmaCidade = (a, b) => normalizar(a) === normalizar(b);

const dentroDoFestival = (s, data) => data >= s.data && data <= (s.data_fim || s.data);
export function acharShow(shows, f) {
  if (f.festival) return shows.find((s) => mesmoArtista(s.artista, f.artista) && mesmaCidade(s.cidade, f.cidade)) || null;
  return shows.find((s) => mesmoArtista(s.artista, f.artista) && mesmaCidade(s.cidade, f.cidade) && (!f.data || s.data === f.data || (s.data_fim && dentroDoFestival(s, f.data))))
    || null;
}

function anotar(show, fato, campo, de, para, agora) {
  (show.historico ||= []).push({ em: agora, campo, de: de ?? null, para, fonte: fato.fonte, url: fato.fonte_url || null });
}
function referenciar(show, fato, agora) {
  if (fato.fonte && !(show.fontes ||= []).includes(fato.fonte)) show.fontes.push(fato.fonte);
  if (fato.fonte_url && !(show.referencias ||= []).some((r) => r.url === fato.fonte_url)) show.referencias.push({ fonte: fato.fonte, url: fato.fonte_url, em: agora });
}

export function linkOficial(url, oficiais) {
  const dom = dominio(url);
  if (!dominioNaLista(dom, oficiais)) return null;
  const caminho = new URL(url).pathname.replace(/\/+$/, '');
  return { url, tipo: caminho ? 'evento' : 'pagina_inicial' };
}

// Atualiza a "confiança" do show conforme as fontes que o sustentam.
export function classificarConfianca(show, tiposFonte) {
  const tipos = new Set((show.fontes || []).map((f) => tiposFonte[f]));
  if (show.url_compra_tipo === 'evento') return 'oficial';
  if (tipos.has('oficial') || tipos.has('api')) return 'oficial';
  if (tipos.has('imprensa')) return (show.fontes || []).length > 1 ? 'confirmado' : 'imprensa';
  return (show.fontes || []).length > 1 ? 'confirmado' : 'agregador';
}

/**
 * base: { shows, pendentes }  fatos: [...]  ctx: { oficiais: [dominios], tiposFonte: {id: tipo}, agora }
 * Devolve um resumo do que mudou, e as confirmações por fonte (usadas no aprendizado).
 */
export function fundir(base, fatos, ctx) {
  const { oficiais, tiposFonte, agora = new Date().toISOString() } = ctx;
  const r = { novos: [], atualizados: new Set(), cancelados: [], alertas: [], links: [], pendentes: 0, confirmacoes: {}, conflitos: [] };
  const confirmar = (fonte) => { r.confirmacoes[fonte] = (r.confirmacoes[fonte] || 0) + 1; };

  for (const f0 of fatos) {
    let f = f0;
    // Atração de festival que já existe como show próprio (mesma cidade e data): trata como esse show.
    if (f.festival && f.atracao) {
      const proprio = base.shows.find((x) => mesmoArtista(x.artista, f.atracao) && mesmaCidade(x.cidade, f.cidade) && x.data === f.data);
      if (proprio) f = { ...f, artista: proprio.artista, festival: false };
    }
    if (f.tipo === 'link_oficial') {
      const lk = linkOficial(f.url_oficial, oficiais);
      if (!lk || lk.tipo !== 'evento') continue;
      for (const s of base.shows.filter((x) => mesmoArtista(x.artista, f.artista) && !x.url_compra_manual)) {
        if (s.url_compra_tipo === 'evento' && s.url_compra) continue;
        anotar(s, f, 'url_compra', s.url_compra, lk.url, agora);
        Object.assign(s, { url_compra: lk.url, url_compra_tipo: 'evento', url_compra_origem: `link citado em ${f.fonte}` });
        referenciar(s, f, agora); r.links.push(s.id); r.atualizados.add(s.id);
      }
      continue;
    }

    const s = acharShow(base.shows, f);

    if (f.tipo === 'cancelamento') {
      if (s && s.situacao !== 'cancelado') {
        anotar(s, f, 'situacao', s.situacao, 'cancelado', agora);
        s.situacao = 'cancelado';
        (s.alertas ||= []).push({ tipo: 'cancelado', texto: f.trecho || 'Show cancelado', fonte: f.fonte, url: f.fonte_url, em: agora });
        referenciar(s, f, agora); r.cancelados.push(s.id); r.atualizados.add(s.id);
      }
      continue;
    }

    if (f.tipo === 'alerta' || f.tipo === 'mudanca_local' || f.tipo === 'mudanca_data') {
      if (!s) continue;
      const tipo = f.alerta || f.tipo;
      if ((s.alertas ||= []).some((a) => a.tipo === tipo && a.url === f.fonte_url)) continue;
      // Mudança de local vinda da IA traz o local novo: aplica e registra.
      if (f.tipo === 'mudanca_local' && f.local && normalizar(f.local) !== normalizar(s.local)) {
        anotar(s, f, 'local', s.local, f.local, agora); s.local = f.local;
      }
      s.alertas.push({ tipo, texto: f.trecho || f.observacao || 'Mudança anunciada: confira', fonte: f.fonte, url: f.fonte_url, em: agora, aplicado: f.tipo === 'mudanca_local' && Boolean(f.local) });
      referenciar(s, f, agora); r.alertas.push(s.id); r.atualizados.add(s.id);
      continue;
    }

    if (f.tipo !== 'show') continue;

    if (s && f.festival) {
      // Atração de festival: entra na lista do festival e estende as datas
      const extras = (s.artistas_extras ||= []);
      let mudou = false;
      if (f.atracao && !extras.some((a) => mesmoArtista(a, f.atracao))) { extras.push(f.atracao); anotar(s, f, 'artistas_extras', null, f.atracao, agora); mudou = true; }
      else if (!(s.fontes || []).includes(f.fonte)) confirmar(f.fonte);
      if (f.data > (s.data_fim || s.data)) { s.data_fim = f.data; mudou = true; }
      referenciar(s, f, agora); if (mudou) r.atualizados.add(s.id);
      continue;
    }

    if (s) {
      // Já existe: confirma a fonte e só preenche o que falta (não sobrescreve dado já conferido).
      if (!(s.fontes || []).includes(f.fonte)) confirmar(f.fonte);
      let mudou = false;
      for (const campo of ['local', 'uf', 'ticketeira', 'abertura_portoes', 'data_fim']) {
        if (f[campo] && !s[campo]) { anotar(s, f, campo, null, f[campo], agora); s[campo] = f[campo]; mudou = true; }
        else if (f[campo] && s[campo] && campo === 'local' && normalizar(f[campo]) !== normalizar(s[campo]) && !normalizar(s[campo]).includes(normalizar(f[campo]))) {
          r.conflitos.push({ id: s.id, campo, atual: s[campo], fonte: f.fonte, diz: f[campo] });
        }
      }
      if (f.generos?.length && !(s.generos || []).length) { s.generos = f.generos; mudou = true; }
      if (f.vendas?.length && !(s.vendas || []).some((v) => v.inicio)) { anotar(s, f, 'vendas', null, f.vendas, agora); s.vendas = f.vendas; mudou = true; }
      if (f.situacao && f.situacao !== s.situacao && s.situacao !== 'cancelado' && ['esgotado', 'cancelado'].includes(f.situacao)) {
        anotar(s, f, 'situacao', s.situacao, f.situacao, agora); s.situacao = f.situacao; mudou = true;
      }
      if (f.url_oficial) {
        const lk = linkOficial(f.url_oficial, oficiais);
        if (lk && (!s.url_compra || (s.url_compra_tipo !== 'evento' && lk.tipo === 'evento'))) {
          anotar(s, f, 'url_compra', s.url_compra, lk.url, agora);
          Object.assign(s, { url_compra: lk.url, url_compra_tipo: lk.tipo, url_compra_origem: `link citado em ${f.fonte}` });
          r.links.push(s.id); mudou = true;
        }
      }
      referenciar(s, f, agora);
      if (mudou) r.atualizados.add(s.id);
      continue;
    }

    // Show novo
    if (!f.artista || !f.cidade || !f.uf || !f.data) {
      const chave = `${slug(f.artista)}|${f.data || '?'}|${slug(f.cidade)}`;
      if (!(base.pendentes ||= []).some((p) => p.chave === chave)) { base.pendentes.push({ chave, ...f, em: agora }); r.pendentes++; }
      continue;
    }
    const lk = f.url_oficial ? linkOficial(f.url_oficial, oficiais) : null;
    // Aprende com shows do mesmo artista já conhecidos: estilos e ticketeira (mesma turnê)
    const irmaos = base.shows.filter((x) => mesmoArtista(x.artista, f.artista));
    const generosHerdados = f.generos?.length ? f.generos : (irmaos.find((x) => x.generos?.length)?.generos || []);
    const ticketeiraHerdada = f.ticketeira || irmaos.find((x) => x.ticketeira)?.ticketeira || null;
    const novo = {
      id: `${slug(f.artista)}-${slug(f.cidade)}-${f.data}`,
      artista: f.artista, generos: generosHerdados, cidade: f.cidade,
      ...(f.festival ? { artistas_extras: f.atracao ? [f.atracao] : [] } : {}), uf: f.uf, local: f.local || null, data: f.data,
      ...(f.data_fim ? { data_fim: f.data_fim } : {}),
      situacao: f.situacao || 'a-confirmar', ticketeira: ticketeiraHerdada,
      url_compra: lk?.url || null, url_compra_tipo: lk?.tipo || null, url_compra_origem: lk ? `link citado em ${f.fonte}` : null,
      vendas: f.vendas || [], ...(f.vendas_texto ? { vendas_texto: f.vendas_texto } : {}),
      ...(f.dia_a_confirmar ? { obs: 'Dia a confirmar segundo a fonte.' } : {}),
      fontes: [f.fonte], referencias: f.fonte_url ? [{ fonte: f.fonte, url: f.fonte_url, em: agora }] : [],
      descoberto_em: agora, automatico: true
    };
    if (base.shows.some((x) => x.id === novo.id)) continue;
    base.shows.push(novo); r.novos.push(novo.id);
    // Se estava pendente, sai de lá
    base.pendentes = (base.pendentes || []).filter((p) => !(mesmoArtista(p.artista, f.artista) && mesmaCidade(p.cidade, f.cidade)));
  }

  // Links: show sem link de evento herda o link de outra data do mesmo artista na mesma ticketeira (mesma turnê).
  for (const s of base.shows) {
    if (s.url_compra_tipo === 'evento' || s.url_compra_manual) continue;
    const irmao = base.shows.find((x) => x !== s && mesmoArtista(x.artista, s.artista) && x.url_compra_tipo === 'evento' && (!s.ticketeira || !x.ticketeira || normalizar(x.ticketeira) === normalizar(s.ticketeira)));
    if (irmao) {
      Object.assign(s, { url_compra: irmao.url_compra, url_compra_tipo: 'evento', url_compra_origem: `mesma turnê (${irmao.cidade})` });
      r.links.push(s.id); r.atualizados.add(s.id);
    }
  }

  for (const s of base.shows) s.confianca = classificarConfianca(s, tiposFonte);
  return { ...r, atualizados: [...r.atualizados] };
}
