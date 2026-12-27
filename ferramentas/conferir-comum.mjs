// Confere se js/comum está igual nos dois radares.
// Uso: node ferramentas/conferir-comum.mjs            compara com a main do outro radar no GitHub
//      node ferramentas/conferir-comum.mjs ../outro   compara com uma pasta do computador
//      node ferramentas/conferir-comum.mjs --gravar   atualiza js/comum/resumo.json depois de uma mudança
import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const OUTRO = 'radar-de-leiloes';
const PASTA = new URL('../js/comum/', import.meta.url);
const arg = process.argv[2];
const nomes = (await readdir(PASTA)).filter((n) => n.endsWith('.js')).sort();
const resumo = Object.fromEntries(await Promise.all(nomes.map(async (n) => [n, createHash('sha256').update(await readFile(new URL(n, PASTA))).digest('hex')])));

if (arg === '--gravar') {
  await writeFile(new URL('resumo.json', PASTA), JSON.stringify(resumo, null, 1) + '\n');
  console.log('Resumo gravado. Copie a pasta js/comum para o outro radar.');
} else {
  let texto;
  if (arg) texto = await readFile(join(arg, 'js/comum/resumo.json'), 'utf8');
  else {
    const r = await fetch(`https://raw.githubusercontent.com/newtonsanches/${OUTRO}/main/js/comum/resumo.json`);
    if (!r.ok) { console.error(`Não consegui ler o resumo do ${OUTRO} (erro ${r.status}).`); process.exit(2); }
    texto = await r.text();
  }
  const outro = JSON.parse(texto);
  const diferentes = [...new Set([...nomes, ...Object.keys(outro)])].filter((n) => resumo[n] !== outro[n]);
  console.log(diferentes.length ? `Diferentes: ${diferentes.join(', ')}` : 'As peças comuns estão iguais nos dois radares.');
  process.exit(diferentes.length ? 1 : 0);
}
