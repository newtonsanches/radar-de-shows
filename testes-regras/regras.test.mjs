// Testes das regras do banco dividido pelos dois radares no emulador (rodam no GitHub antes de publicar).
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
  await setDoc(doc(db, 'shows_noticias/abc123'), { nome: 'Gilberto Gil', json: '[]', atualizadoEm: '2026-12-20' });
  await setDoc(doc(db, 'shows_push/celular-do-outro'), { uid: 'u-outro', endpoint: 'https://push.example/outro', keys: { p256dh: 'a', auth: 'b' } });
  await setDoc(doc(db, 'shows_config/vapid'), { publicKey: 'p', privateKey: 's' });
  await setDoc(doc(db, 'shows_migracao/meu'), { email: 'eu@teste.dev', perfil: {} });
  await setDoc(doc(db, 'shows_donos/meu'), { email: 'eu@teste.dev' });
  await setDoc(doc(db, 'shows_avisos/u-eu'), { enviados: {} });
  await setDoc(doc(db, 'migracao/hash-do-email'), { email: 'eu@teste.dev', perfil: { idolos: ['Alanis'] } });
});

const perfil = { email: 'eu@teste.dev', perfil: { idolos: ['Alanis'] }, escolhas: { alanis: { interesse: true } }, memoria: [], cadastroFeito: true, atualizadoEm: '2026-12-18T10:00:00Z' };
let falhas = 0;
async function caso(nome, fn) { try { await fn(); console.log('  ✓ ' + nome); } catch (e) { falhas++; console.log('  ✗ ' + nome + ' — ' + e.message); } }

await caso('grava o próprio perfil', () => assertSucceeds(setDoc(doc(eu, 'shows_usuarios/u-eu'), perfil)));
await caso('lê o próprio perfil', () => assertSucceeds(getDoc(doc(eu, 'shows_usuarios/u-eu'))));
await caso('outra conta não lê', () => assertFails(getDoc(doc(outro, 'shows_usuarios/u-eu'))));
await caso('outra conta não grava', () => assertFails(setDoc(doc(outro, 'shows_usuarios/u-eu'), { ...perfil, email: 'outro@teste.dev' })));
await caso('sem login não lê', () => assertFails(getDoc(doc(anonimo, 'shows_usuarios/u-eu'))));
await caso('e-mail não verificado não grava', () => assertFails(setDoc(doc(naoVerificado, 'shows_usuarios/u-nv'), { ...perfil, email: 'nv@teste.dev' })));
await caso('não finge outro e-mail', () => assertFails(setDoc(doc(eu, 'shows_usuarios/u-eu'), { ...perfil, email: 'dono@outro.dev' })));
await caso('chave de IA nunca vai para o banco', () => assertFails(setDoc(doc(eu, 'shows_usuarios/u-eu'), { ...perfil, ia: { contas: { gemini: { chave: 'x' } } } })));
await caso('campo estranho é recusado', () => assertFails(setDoc(doc(eu, 'shows_usuarios/u-eu'), { ...perfil, senha: '123' })));
await caso('memória grande demais é recusada', () => assertFails(setDoc(doc(eu, 'shows_usuarios/u-eu'), { ...perfil, memoria: Array.from({ length: 301 }, () => ({ sobre: 'x', texto: 'y' })) })));
const sub = { uid: 'u-eu', endpoint: 'https://push.example/abc', keys: { p256dh: 'a', auth: 'b' }, criadoEm: '2026-12-18', aparelho: 'iPhone' };
await caso('cadastra o próprio celular para avisos', () => assertSucceeds(setDoc(doc(eu, 'shows_push/p1'), sub)));
await caso('não cadastra avisos em nome de outro', () => assertFails(setDoc(doc(eu, 'shows_push/p2'), { ...sub, uid: 'u-outro' })));
await caso('endpoint sem https é recusado', () => assertFails(setDoc(doc(eu, 'shows_push/p3'), { ...sub, endpoint: 'http://x' })));
await caso('outra conta não lê o celular', () => assertFails(getDoc(doc(outro, 'shows_push/p1'))));
await caso('apaga o próprio celular', () => assertSucceeds(deleteDoc(doc(eu, 'shows_push/p1'))));
await caso('não sobrescreve o celular de outra conta (mesmo sabendo o id)', () => assertFails(setDoc(doc(eu, 'shows_push/celular-do-outro'), { ...sub })));
await caso('lê notícia de um ídolo pelo id', () => assertSucceeds(getDoc(doc(outro, 'shows_noticias/abc123'))));
await caso('não lista as notícias (não revela ídolos)', () => assertFails(getDocs(collection(eu, 'shows_noticias'))));
await caso('anônimo não lê notícias', () => assertFails(getDoc(doc(anonimo, 'shows_noticias/abc123'))));
await caso('não grava notícias (só a varredura)', () => assertFails(setDoc(doc(eu, 'shows_noticias/abc123'), { nome: 'x', json: '[]' })));
await caso('chave dos avisos fechada', () => assertFails(getDoc(doc(eu, 'shows_config/vapid'))));
await caso('estado dos avisos fechado', () => assertFails(getDoc(doc(eu, 'shows_avisos/u-eu'))));
await caso('perfis trazidos do projeto anterior: fechados (só o servidor entrega)', () => assertFails(getDoc(doc(eu, 'migracao/hash-do-email'))));
await caso('perfis trazidos: não lista', () => assertFails(getDocs(collection(eu, 'migracao'))));
await caso('perfis trazidos: não grava', () => assertFails(setDoc(doc(eu, 'migracao/hash-do-email'), { email: 'eu@teste.dev' })));

await caso('outra conta não lê o perfil trazido', () => assertFails(getDoc(doc(outro, 'shows_migracao/meu'))));
await caso('não lista os perfis trazidos', () => assertFails(getDocs(collection(eu, 'shows_migracao'))));
await caso('e-mail certo lê o perfil trazido', () => assertSucceeds(getDoc(doc(eu, 'shows_migracao/meu'))));
await caso('não troca o conteúdo do perfil trazido', () => assertFails(setDoc(doc(eu, 'shows_migracao/meu'), { email: 'eu@teste.dev', perfil: { x: 1 } })));
await caso('marca o perfil como trazido', () => assertSucceeds(setDoc(doc(eu, 'shows_migracao/meu'), { trazido: true, em: '2026-12-30T10:00:00Z' })));
await caso('perfil inexistente é recusado, sem erro para o app tratar diferente', () => assertFails(getDoc(doc(eu, 'shows_migracao/nada'))));
await caso('conta dona se reconhece', () => assertSucceeds(getDoc(doc(eu, 'shows_donos/meu'))));
await caso('outra conta não descobre o dono', () => assertFails(getDoc(doc(outro, 'shows_donos/meu'))));
await caso('ninguém se faz dono', () => assertFails(setDoc(doc(outro, 'shows_donos/u'), { email: 'outro@teste.dev' })));

const leiloes = { email: 'eu@teste.dev', funil: {}, filtro: {}, custos: {}, atualizadoEm: '2026-12-30T10:00:00Z' };
await caso('Leilões: grava e lê o próprio', async () => { await assertSucceeds(setDoc(doc(eu, 'usuarios/u-eu'), leiloes)); await assertSucceeds(getDoc(doc(eu, 'usuarios/u-eu'))); });
await caso('Leilões: outra conta não lê', () => assertFails(getDoc(doc(outro, 'usuarios/u-eu'))));
await caso('um radar não grava no lugar do outro', async () => { await assertFails(setDoc(doc(eu, 'usuarios/u-eu'), perfil)); await assertFails(setDoc(doc(eu, 'shows_usuarios/u-eu'), leiloes)); });

await env.cleanup();
console.log(falhas ? `${falhas} falha(s)` : 'Todas as regras ok');
process.exit(falhas ? 1 : 0);
