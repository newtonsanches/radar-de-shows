// Firestore em memória, só com o que o servidor usa (doc get/set/delete, coleção get/where, getAll, batch, runTransaction).


const copia = (o) => JSON.parse(JSON.stringify(o));

function mesclar(alvo, fonte) {
  for (const [k, v] of Object.entries(fonte)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && alvo[k] && typeof alvo[k] === 'object' && !Array.isArray(alvo[k])) mesclar(alvo[k], v);
    else alvo[k] = v;
  }
  return alvo;
}

function criarBanco() {
  const dados = new Map(); // "colecao/id" → objeto
  const snap = (ref) => ({ id: ref.id, ref, exists: dados.has(ref.caminho), data: () => (dados.has(ref.caminho) ? copia(dados.get(ref.caminho)) : undefined) });
  const docRef = (colecao, id) => {
    const ref = {
      id, caminho: `${colecao}/${id}`,
      get: async () => snap(ref),
      set: async (d, op) => { const v = copia(d); for (const x of [v]) for (const [k, y] of Object.entries(x)) if (y instanceof Date) x[k] = y.toISOString(); dados.set(ref.caminho, op && op.merge && dados.has(ref.caminho) ? mesclar(dados.get(ref.caminho), v) : v); },
      delete: async () => { dados.delete(ref.caminho); },
    };
    return ref;
  };
  const consulta = (colecao, filtros = []) => ({
    where: (campo, op, valor) => { if (op !== '==') throw new Error('só =='); return consulta(colecao, [...filtros, [campo, valor]]); },
    get: async () => {
      const docs = [];
      for (const [caminho, v] of dados) {
        const [c, id] = caminho.split('/');
        if (c !== colecao) continue;
        if (filtros.every(([campo, valor]) => v[campo] === valor)) docs.push(snap(docRef(c, id)));
      }
      return { docs, size: docs.length };
    },
  });
  return {
    dados,
    collection: (c) => ({ doc: (id) => docRef(c, id), ...consulta(c) }),
    getAll: async (...refs) => refs.map((r) => snap(r)),
    runTransaction: async (fn) => { const ops = []; const r = await fn({ get: (ref) => ref.get(), set: (ref, d, op) => ops.push(() => ref.set(d, op)) }); for (const f of ops) await f(); return r; },
    batch: () => { const ops = []; return { set: (ref, d, op) => ops.push(() => ref.set(d, op)), commit: async () => { for (const f of ops) await f(); } }; },
  };
}

module.exports = { criarBanco };
