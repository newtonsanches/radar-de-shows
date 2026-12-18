// Gera data/municipios.json: todos os municípios do Brasil, por UF, com o centro geográfico (centroide) de cada um.
// Fonte oficial: IBGE (API de localidades para nomes e API de malhas v3 para o centroide).
// Uso: node ferramentas/municipios.mjs   (rodar de novo só se o IBGE mudar a lista de municípios)
import { writeFile } from 'node:fs/promises';

const IBGE = 'https://servicodados.ibge.gov.br/api';
const pegar = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(`${r.status} ${u}`); return r.json(); };

const lista = await pegar(`${IBGE}/v1/localidades/municipios?view=nivelado`);
const nomes = new Map(lista.map((m) => [String(m['municipio-id']), { nome: m['municipio-nome'], uf: m['UF-sigla'] }]));
const ufs = [...new Set(lista.map((m) => m['UF-sigla']))].sort();
const saida = {};
for (const uf of ufs) {
  const meta = await pegar(`${IBGE}/v3/malhas/estados/${uf}/metadados?intrarregiao=municipio`);
  const centro = new Map(meta.map((m) => [String(m.id), m.centroide]));
  saida[uf] = lista.filter((m) => m['UF-sigla'] === uf).map((m) => {
    const c = centro.get(String(m['municipio-id']));
    return c ? [m['municipio-nome'], +c.latitude.toFixed(4), +c.longitude.toFixed(4)] : [m['municipio-nome']];
  }).sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'));
}
const total = Object.values(saida).reduce((n, l) => n + l.length, 0);
const semCentro = Object.values(saida).flat().filter((m) => m.length < 3).length;
await writeFile(new URL('../data/municipios.json', import.meta.url), JSON.stringify({
  fonte: 'IBGE: servicodados.ibge.gov.br (localidades v1 e malhas v3, centroide de cada município)',
  gerado_em: new Date().toISOString().slice(0, 10), total, ufs: saida
}) + '\n');
console.log(`${total} municípios em ${ufs.length} UFs (${semCentro} sem centroide)`);
