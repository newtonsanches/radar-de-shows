// Testes das regras do banco radar-de-shows no emulador (rodam no GitHub antes de publicar).
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, getDocs, collection, deleteDoc } from 'firebase/firestore';
import { readFileSync } from 'node:fs';

const regras = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
const env = await initializeTestEnvironment({ projectId: 'demo-radar-de-shows', firestore: { rules: regras } });

const eu = env.authenticatedContext('u-eu', { email: 'Eu@Teste.dev', email_verified: true }).firestore();
const outro = env.authenticatedContext('u-outro', { email: 'outro@teste.dev', email_verified: true }).firestore();
const naoVerificado = env.authenticatedContext('u-nv', { email: 'nv@teste.dev', email_verified: false }).firestore();
const anonimo = env.unauthenticatedContext().firestore();

await env.withSecurityRulesDisabled(async (c) => {
  const db = c.firestore();
  await setDoc(doc(db, 'compras/u-eu__alanis'), { uid: 'u-eu', estado: 'carrinho' });
  await setDoc(doc(db, 'compras/u-outro__alanis'), { uid: 'u-outro', estado: 'carrinho' });
  await setDoc(doc(db, 'noticias/abc123'), { nome: 'Gilberto Gil', json: '[]', atualizadoEm: '2026-12-20' });
  await setDoc(doc(db, 'push/celular-do-outro'), { uid: 'u-outro', endpoint: 'https://push.example/outro', keys: { p256dh: 'a', auth: 'b' } });
  await setDoc(doc(db, 'oauth_tokens/x'), { tipo: 'acesso' });
  await setDoc(doc(db, 'avisos/u-eu'), { enviados: {} });
  await setDoc(doc(db, 'migracao/hash-do-email'), { email: 'eu@teste.dev', perfil: { idolos: ['Alanis'] } });
});

const perfil = { email: 'eu@teste.dev', perfil: { idolos: ['Alanis'] }, escolhas: { alanis: { interesse: true } }, memoria: [], cadastroFeito: true, atualizadoEm: '2026-12-18T10:00:00Z' };
let falhas = 0;
async function caso(nome, fn) { try { await fn(); console.log('  ✓ ' + nome); } catch (e) { falhas++; console.log('  ✗ ' + nome + ' — ' + e.message); } }

await caso('grava o próprio perfil', () => assertSucceeds(setDoc(doc(eu, 'usuarios/u-eu'), perfil)));
await caso('lê o próprio perfil', () => assertSucceeds(getDoc(doc(eu, 'usuarios/u-eu'))));
await caso('outra conta não lê', () => assertFails(getDoc(doc(outro, 'usuarios/u-eu'))));
await caso('outra conta não grava', () => assertFails(setDoc(doc(outro, 'usuarios/u-eu'), { ...perfil, email: 'outro@teste.dev' })));
await caso('sem login não lê', () => assertFails(getDoc(doc(anonimo, 'usuarios/u-eu'))));
await caso('e-mail não verificado não grava', () => assertFails(setDoc(doc(naoVerificado, 'usuarios/u-nv'), { ...perfil, email: 'nv@teste.dev' })));
await caso('não finge outro e-mail', () => assertFails(setDoc(doc(eu, 'usuarios/u-eu'), { ...perfil, email: 'dono@outro.dev' })));
await caso('chave de IA nunca vai para o banco', () => assertFails(setDoc(doc(eu, 'usuarios/u-eu'), { ...perfil, ia: { contas: { gemini: { chave: 'x' } } } })));
await caso('campo estranho é recusado', () => assertFails(setDoc(doc(eu, 'usuarios/u-eu'), { ...perfil, senha: '123' })));
await caso('memória grande demais é recusada', () => assertFails(setDoc(doc(eu, 'usuarios/u-eu'), { ...perfil, memoria: Array.from({ length: 301 }, () => ({ sobre: 'x', texto: 'y' })) })));
const sub = { uid: 'u-eu', endpoint: 'https://push.example/abc', keys: { p256dh: 'a', auth: 'b' }, criadoEm: '2026-12-18', aparelho: 'iPhone' };
await caso('cadastra o próprio celular para avisos', () => assertSucceeds(setDoc(doc(eu, 'push/p1'), sub)));
await caso('não cadastra avisos em nome de outro', () => assertFails(setDoc(doc(eu, 'push/p2'), { ...sub, uid: 'u-outro' })));
await caso('endpoint sem https é recusado', () => assertFails(setDoc(doc(eu, 'push/p3'), { ...sub, endpoint: 'http://x' })));
await caso('outra conta não lê o celular', () => assertFails(getDoc(doc(outro, 'push/p1'))));
await caso('apaga o próprio celular', () => assertSucceeds(deleteDoc(doc(eu, 'push/p1'))));
await caso('não sobrescreve o celular de outra conta (mesmo sabendo o id)', () => assertFails(setDoc(doc(eu, 'push/celular-do-outro'), { ...sub })));
await caso('lê as próprias compras', () => assertSucceeds(getDoc(doc(eu, 'compras/u-eu__alanis'))));
await caso('não lê compras de outro', () => assertFails(getDoc(doc(eu, 'compras/u-outro__alanis'))));
await caso('não grava compras (só o servidor)', () => assertFails(setDoc(doc(eu, 'compras/u-eu__alanis'), { uid: 'u-eu', estado: 'comprado' })));
await caso('lê notícia de um ídolo pelo id', () => assertSucceeds(getDoc(doc(outro, 'noticias/abc123'))));
await caso('não lista as notícias (não revela ídolos)', () => assertFails(getDocs(collection(eu, 'noticias'))));
await caso('anônimo não lê notícias', () => assertFails(getDoc(doc(anonimo, 'noticias/abc123'))));
await caso('não grava notícias (só a varredura)', () => assertFails(setDoc(doc(eu, 'noticias/abc123'), { nome: 'x', json: '[]' })));
await caso('OAuth fechado', () => assertFails(getDoc(doc(eu, 'oauth_tokens/x'))));
await caso('estado dos avisos fechado', () => assertFails(getDoc(doc(eu, 'avisos/u-eu'))));
await caso('perfis trazidos do projeto anterior: fechados (só o servidor entrega)', () => assertFails(getDoc(doc(eu, 'migracao/hash-do-email'))));
await caso('perfis trazidos: não lista', () => assertFails(getDocs(collection(eu, 'migracao'))));
await caso('perfis trazidos: não grava', () => assertFails(setDoc(doc(eu, 'migracao/hash-do-email'), { email: 'eu@teste.dev' })));

await env.cleanup();
console.log(falhas ? `${falhas} falha(s)` : 'Todas as regras ok');
process.exit(falhas ? 1 : 0);
