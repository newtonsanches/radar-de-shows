// Peça comum ao Radar de Shows e ao Radar de Leilões: manter este arquivo igual nos dois repositórios.
// Prova do que a IA disse: o trecho citado precisa existir no texto que ela leu.
const simples = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function trechoNoTexto(trecho, texto) {
  const n = simples(trecho);
  if (n.length < 12) return false;
  const base = simples(texto);
  if (base.includes(n)) return true;
  // Tolera o fim diferente: aceita se os primeiros 60% das palavras (no mínimo 4) estiverem iguais e em sequência.
  const palavras = n.split(' ');
  return base.includes(palavras.slice(0, Math.max(4, Math.floor(palavras.length * 0.6))).join(' '));
}
