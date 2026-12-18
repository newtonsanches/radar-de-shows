// Entrada do Cloud Functions (2ª geração) do Radar de Shows, no projeto codex-51797 (o mesmo do Cofre e dos painéis).
// Banco próprio "radar-de-shows" no Firestore; a conta radar-de-shows-servidor só tem acesso a esse banco e ao segredo dos avisos.
import { onRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { defineSecret } from 'firebase-functions/params';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import webpush from 'web-push';
import { criarApp } from './app.js';
import { criarAgente } from './agente.js';
import { rodarAvisos } from './agendador.js';

const BANCO = 'radar-de-shows';
const REGIAO = 'southamerica-east1';
const CONTA = 'radar-de-shows-servidor@codex-51797.iam.gserviceaccount.com';
const VAPID = defineSecret('RADAR_VAPID'); // {"publicKey","privateKey"} criado pelo infra/configurar-gcp.sh

const adminApp = initializeApp();
const db = getFirestore(adminApp, BANCO);
const base = process.env.BASE_URL || 'https://codex-radar-de-shows.web.app';
const dono = process.env.DONO_EMAIL;
const rotina = { id: process.env.ROTINA_ID, token: process.env.ROTINA_TOKEN };

const chaves = () => { try { return JSON.parse(VAPID.value()); } catch { return null; } };

let cache = { em: 0, dados: null };
async function carregarShows() {
  if (cache.dados && Date.now() - cache.em < 4 * 60000) return cache.dados;
  const r = await fetch(base + '/data/shows.json', { cache: 'no-store' });
  if (!r.ok) throw new Error('shows.json ' + r.status);
  cache = { em: Date.now(), dados: await r.json() };
  return cache.dados;
}

async function enviarPush(assinatura, msg) {
  const k = chaves();
  if (!k) return 'sem_chave';
  try {
    await webpush.sendNotification({ endpoint: assinatura.endpoint, keys: assinatura.keys }, JSON.stringify(msg),
      { TTL: 6 * 3600, urgency: 'high', vapidDetails: { subject: base, publicKey: k.publicKey, privateKey: k.privateKey } });
    return 'ok';
  } catch (e) {
    return e && (e.statusCode === 404 || e.statusCode === 410) ? 'expirada' : 'erro';
  }
}

const deps = {
  db, base, dono, rotina, carregarShows, enviarPush,
  verificarIdToken: (t) => getAuth().verifyIdToken(t),
  vapidPublica: () => chaves()?.publicKey || null
};

export const radarshows = onRequest({
  region: REGIAO, serviceAccount: CONTA, secrets: [VAPID],
  invoker: 'private', // aberto no Cloud Run sem conceder "allUsers" (ver publicar.yml)
  memory: '256MiB', timeoutSeconds: 120, maxInstances: 2, concurrency: 20
}, criarApp(deps));

export const radaravisos = onSchedule({
  schedule: 'every 5 minutes', timeZone: 'America/Sao_Paulo', region: REGIAO, serviceAccount: CONTA, secrets: [VAPID],
  memory: '256MiB', timeoutSeconds: 240, maxInstances: 1, retryCount: 0
}, async () => {
  const resumo = await rodarAvisos({ db, carregarShows, enviarPush, agente: criarAgente({ db, rotina }), dono, base });
  console.log(JSON.stringify(resumo));
});
