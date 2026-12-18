// Roda a cada 5 minutos: manda os avisos devidos para o celular de cada usuário e,
// quando a venda de um pedido do dono está para abrir, chama o agente de compra.
import { calcularAvisos, pedidosAbrindo, prune } from './radar.js';

export async function rodarAvisos({ db, carregarShows, enviarPush, agente, dono, agora = () => new Date(), base = '' }) {
  const t = agora();
  const { shows } = await carregarShows();
  const usuarios = await db.collection('usuarios').get();
  const resumo = { usuarios: 0, avisos: 0, assinaturas_removidas: 0, agente: [] };
  for (const doc of usuarios.docs) {
    const usuario = doc.data();
    const uid = doc.id;
    const subs = (await db.collection('push').where('uid', '==', uid).get()).docs;
    const estadoRef = db.collection('avisos').doc(uid);
    const estado = (await estadoRef.get()).data() || {};
    const compras = (await db.collection('compras').where('uid', '==', uid).get()).docs.map((d) => d.data());
    const r = calcularAvisos({ shows, usuario, estado, compras, agora: t, base });
    resumo.usuarios++;
    if (subs.length) {
      for (const a of r.avisos) {
        for (const s of subs) {
          const res = await enviarPush(s.data(), { titulo: a.titulo, corpo: a.corpo, url: a.url, tag: a.chave });
          if (res === 'expirada') { await s.ref.delete(); resumo.assinaturas_removidas++; }
        }
        resumo.avisos++;
      }
    }
    // Sem celular cadastrado, os avisos não ficam acumulados para depois: marca como vistos.
    const novo = { enviados: prune(r.estado.enviados, t), conhecidos: r.estado.conhecidos.slice(-5000), disparados: estado.disparados || {} };

    // Agente de compra: só para o dono, só com a rotina configurada.
    if (agente?.configurado() && String(usuario.email || '').toLowerCase() === String(dono || '').trim().toLowerCase()) {
      for (const p of pedidosAbrindo({ shows, usuario, agora: t, disparados: novo.disparados })) {
        const v = p.venda;
        const texto = `Abertura de venda agora (Radar de Shows): ${p.show.artista} em ${p.show.cidade}/${p.show.uf}, ${p.show.data}. `
          + `${v.tipo === 'geral' ? 'Venda geral' : 'Pré-venda ' + (v.parceiro || '')} às ${v.inicio}. `
          + `Leia radar_pedidos (show_id ${p.show.id}) e siga as regras do pedido: site oficial, Cofre, teto, aprovação.`;
        const res = await agente.disparar(texto);
        novo.disparados[p.chave] = t.toISOString();
        resumo.agente.push({ chave: p.chave, ok: res.ok, erro: res.erro || null });
      }
    }
    await estadoRef.set(novo);
  }
  return resumo;
}
