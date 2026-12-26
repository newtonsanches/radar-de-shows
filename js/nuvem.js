// Nuvem do Radar de Shows (Fase 2b): login Google, sincronização entre aparelhos e avisos no celular.
// Só funciona no endereço do Firebase (radarshows.web.app, projeto Radares). No GitHub Pages o app segue em modo local.
// As chaves de IA NUNCA vão para a nuvem (CLAUDE.md, regra 10).
const SDK = 'https://www.gstatic.com/firebasejs/10.12.2/';
const BANCO = 'radar-de-shows';

export async function iniciarNuvem({ aoEntrar, aoDadosRemotos, aoCompras, aoErro }) {
  let config;
  try {
    const r = await fetch('/__/firebase/init.json', { cache: 'no-store' });
    if (!r.ok) return null;
    config = await r.json();
  } catch { return null; }
  // Login pelo próprio endereço do app (não radaresss.firebaseapp.com): o Google mostra o nome certo e o
  // iPhone não perde o login por bloquear armazenamento de outro domínio. Exige o endereço
  // https://<este site>/__/auth/handler cadastrado no cliente OAuth (docs/COMO-PUBLICAR.md).
  // Fonte: https://firebase.google.com/docs/auth/web/redirect-best-practices (opção 1)
  if (/\.(web\.app|firebaseapp\.com)$/.test(location.hostname)) config.authDomain = location.hostname;
  const [{ initializeApp }, A, F] = await Promise.all([
    import(SDK + 'firebase-app.js'), import(SDK + 'firebase-auth.js'), import(SDK + 'firebase-firestore.js')
  ]);
  const app = initializeApp(config);
  const auth = A.getAuth(app);
  const db = F.getFirestore(app, BANCO);
  let usuario = null;
  let cancelar = [];
  let ultimoEnviado = null;
  let espera = null;
  let cfgServidor = null;

  const paraNuvem = (estado) => JSON.parse(JSON.stringify({
    email: (usuario.email || '').toLowerCase(), perfil: estado.perfil, escolhas: estado.escolhas || {}, memoria: (estado.memoria || []).slice(-300),
    cadastroFeito: Boolean(estado.cadastroFeito), atualizadoEm: estado.atualizadoEm || new Date().toISOString(), aparelho: navigator.userAgent.slice(0, 80)
  }));

  async function enviar(estado) {
    if (!usuario) return;
    const dados = paraNuvem(estado);
    ultimoEnviado = dados.atualizadoEm;
    await F.setDoc(F.doc(db, 'usuarios', usuario.uid), dados);
  }

  A.onAuthStateChanged(auth, async (u) => {
    cancelar.forEach((f) => f()); cancelar = [];
    clearTimeout(espera); // envio marcado antes do login não pode sobrescrever o perfil da conta
    usuario = u;
    if (!u) return aoEntrar(null);
    try {
      const ref = F.doc(db, 'usuarios', u.uid);
      let snap = await F.getDoc(ref);
      // 1º login no projeto Radares: traz o perfil do endereço anterior (mesmo e-mail Google). Ver infra/migrar.mjs.
      if (!snap.exists()) {
        const t = await api('/api/trazer-perfil').catch(() => null);
        if (t && t.trazido) snap = await F.getDoc(ref);
      }
      aoEntrar(u, snap.exists() ? snap.data() : null, enviar);
      cancelar.push(F.onSnapshot(ref, (s) => {
        if (!s.exists() || s.metadata.hasPendingWrites) return;
        const d = s.data();
        if (d.atualizadoEm && d.atualizadoEm !== ultimoEnviado) aoDadosRemotos(d);
      }));
      cancelar.push(F.onSnapshot(F.query(F.collection(db, 'compras'), F.where('uid', '==', u.uid)), (q) => aoCompras(Object.fromEntries(q.docs.map((d) => [d.data().show_id, d.data()])))));
    } catch (e) { aoErro?.(e); }
  });

  const token = async () => (usuario ? usuario.getIdToken() : null);
  async function api(caminho, corpo) {
    const t = await token();
    const r = await fetch(caminho, { method: 'POST', headers: { 'content-type': 'application/json', ...(t ? { authorization: 'Bearer ' + t } : {}) }, body: JSON.stringify(corpo || {}) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.erro || 'erro ' + r.status), { status: r.status });
    return j;
  }
  async function configServidor() {
    if (!cfgServidor) cfgServidor = await fetch('/api/config', { cache: 'no-store' }).then((r) => r.json()).catch(() => ({}));
    return cfgServidor;
  }

  const b64 = (s) => { const p = '='.repeat((4 - (s.length % 4)) % 4); const raw = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(raw, (c) => c.charCodeAt(0)); };
  async function hash(t) { const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)); return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 40); }

  return {
    usuario: () => usuario,
    entrar: async () => {
      const p = new A.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' });
      try { await A.signInWithPopup(auth, p); }
      catch (e) { if (e && e.code === 'auth/popup-blocked') return A.signInWithRedirect(auth, p); throw e; }
    },
    sair: () => A.signOut(auth),
    salvar: (estado) => { clearTimeout(espera); espera = setTimeout(() => enviar(estado).catch((e) => aoErro?.(e)), 1200); },
    configServidor,
    pushSuportado: () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window,
    async ligarAvisos() {
      if (!usuario) throw new Error('Entre com a conta Google primeiro.');
      const cfg = await configServidor();
      if (!cfg.vapid) throw new Error('Os avisos ainda não foram configurados no servidor.');
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') throw new Error('Permissão de notificação negada. Libere nas configurações do celular.');
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(cfg.vapid) });
      const j = sub.toJSON();
      await F.setDoc(F.doc(db, 'push', await hash(j.endpoint)), { uid: usuario.uid, endpoint: j.endpoint, keys: j.keys, criadoEm: new Date().toISOString(), aparelho: navigator.userAgent.slice(0, 80) });
      return true;
    },
    async desligarAvisos() {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) { await F.deleteDoc(F.doc(db, 'push', await hash(sub.endpoint))).catch(() => {}); await sub.unsubscribe(); }
    },
    async avisosLigados() {
      if (!('serviceWorker' in navigator) || Notification.permission !== 'granted') return false;
      const reg = await navigator.serviceWorker.ready;
      return Boolean(await reg.pushManager.getSubscription());
    },
    testarAviso: () => api('/api/push-teste'),
    // Só a conta dona (DONO_EMAIL no servidor) vê o agente de compra.
    souDono: () => (usuario ? api('/api/eu').then((j) => Boolean(j.dono)).catch(() => false) : Promise.resolve(false)),
    // Notícias de um ídolo (a varredura grava em noticias/{SHA-256 do nome só com letras e números}).
    async noticias(nome) {
      if (!usuario) return [];
      const chave = String(nome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(chave));
      const id = [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, '0')).join('');
      const snap = await F.getDoc(F.doc(db, 'noticias', id));
      try { return snap.exists() ? JSON.parse(snap.data().json || '[]') : []; } catch { return []; }
    },
    chamarAgente: (texto) => api('/api/agente', { texto })
  };
}
