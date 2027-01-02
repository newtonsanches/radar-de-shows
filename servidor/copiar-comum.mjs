// O servidor usa as mesmas regras do app (recomendação, análise, link oficial).
// Copia os módulos de ../js para servidor/comum antes de testar e de publicar (a função só leva a pasta servidor).
import { mkdirSync, copyFileSync } from 'node:fs';
const dir = new URL('./comum/', import.meta.url);
mkdirSync(dir, { recursive: true });
for (const f of ['recomendar.js', 'analise.js', 'avisos.js']) copyFileSync(new URL('../js/' + f, import.meta.url), new URL(f, dir));
console.log('comum/: recomendar.js, analise.js, avisos.js');
