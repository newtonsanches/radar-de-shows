// Nuvem do Radar de Shows (Fase 2b): login Google, sincronização entre aparelhos e avisos no celular.
// Só funciona no endereço do Firebase (radarshows.web.app, projeto Radares). No GitHub Pages o app segue em modo local.
// As chaves de IA NUNCA vão para a nuvem (CLAUDE.md, regra 10).
const SDK = 'https://www.gstatic.com/firebasejs/10.12.2/';
// Banco grátis do projeto, dividido com o Radar de Leilões: as coleções daqui começam com "shows_".
// Sem servidor (plano grátis): a chave pública dos avisos vem de nuvem.json, criado na publicação.

export async function iniciarNuvem({ aoEntrar, aoDadosRemotos, aoErro }) {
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
  const db = F.getFirestore(app);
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
    await F.setDoc(F.doc(db, 'shows_usuarios', usuario.uid), dados);
  }

  A.onAuthStateChanged(auth, async (u) => {
    cancelar.forEach((f) => f()); cancelar = [];
    clearTimeout(espera); // envio marcado antes do login não pode sobrescrever o perfil da conta
    usuario = u;
    if (!u) return aoEntrar(null);
    try {
      const ref = F.doc(db, 'shows_usuarios', u.uid);
      let snap = await F.getDoc(ref);
      // 1º login no projeto Radares: traz o perfil do endereço anterior (mesmo e-mail Google). Ver infra/migrar.mjs.
      if (!snap.exists() && await trazerPerfil(ref)) snap = await F.getDoc(ref);
      aoEntrar(u, snap.exists() ? snap.data() : null, enviar);
      cancelar.push(F.onSnapshot(ref, (s) => {
        if (!s.exists() || s.metadata.hasPendingWrites) return;
        const d = s.data();
        if (d.atualizadoEm && d.atualizadoEm !== ultimoEnviado) aoDadosRemotos(d);
      }));
    } catch (e) { aoErro?.(e); }
  });

  // A cópia fica em shows_migracao/{SHA-256 do e-mail}; as regras só a mostram a quem entrou com aquele e-mail.
  async function trazerPerfil(destino) {
    try {
      const origem = F.doc(db, 'shows_migracao', await sha256((usuario.email || '').trim().toLowerCase()));
      const d = (await F.getDoc(origem)).data();
      if (!d || d.trazido) return false;
      const campos = ['email', 'perfil', 'escolhas', 'memoria', 'cadastroFeito', 'atualizadoEm', 'aparelho'];
      const dados = Object.fromEntries(campos.filter((c) => d[c] !== undefined).map((c) => [c, d[c]]));
      dados.email = (usuario.email || '').toLowerCase();
      await F.setDoc(destino, dados);
      await F.setDoc(origem, { trazido: true, em: new Date().toISOString() }).catch(() => {});
      return true;
    } catch { return false; } // sem cópia para este e-mail, as regras recusam a leitura
  }

  async function configServidor() {
    if (!cfgServidor) cfgServidor = await fetch('/nuvem.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    return cfgServidor || {};
  }

  const b64 = (s) => { const p = '='.repeat((4 - (s.length % 4)) % 4); const raw = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(raw, (c) => c.charCodeAt(0)); };
  async function sha256(t) { const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)); return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, '0')).join(''); }
  const hash = async (t) => (await sha256(t)).slice(0, 40);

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
      await F.setDoc(F.doc(db, 'shows_push', await hash(j.endpoint)), { uid: usuario.uid, endpoint: j.endpoint, keys: j.keys, criadoEm: new Date().toISOString(), aparelho: navigator.userAgent.slice(0, 80) });
      return true;
    },
    async desligarAvisos() {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) { await F.deleteDoc(F.doc(db, 'shows_push', await hash(sub.endpoint))).catch(() => {}); await sub.unsubscribe(); }
    },
    async avisosLigados() {
      if (!('serviceWorker' in navigator) || Notification.permission !== 'granted') return false;
      const reg = await navigator.serviceWorker.ready;
      return Boolean(await reg.pushManager.getSubscription());
    },
    // Sem servidor, o teste é feito pelo próprio aparelho: confere a permissão e a tela, não a entrega pela internet.
    async testarAviso() {
      const reg = await navigator.serviceWorker.ready;
      await reg.showNotification('🔔 Radar de Shows', { body: 'Este aparelho mostra os avisos do Radar.', tag: 'teste-' + Date.now(), icon: 'icones/icone.svg', data: { url: './' } });
    },
    // Só a conta dona (DONO_EMAIL, marcada na publicação em shows_donos) vê a aba do agente de compra.
    async souDono() {
      if (!usuario) return false;
      try { return (await F.getDoc(F.doc(db, 'shows_donos', await sha256((usuario.email || '').trim().toLowerCase())))).exists(); } catch { return false; }
    },
    // Notícias de um ídolo (a varredura grava em noticias/{SHA-256 do nome só com letras e números}).
    async noticias(nome) {
      if (!usuario) return [];
      const chave = String(nome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const id = await sha256(chave);
      const snap = await F.getDoc(F.doc(db, 'shows_noticias', id));
      try { return snap.exists() ? JSON.parse(snap.data().json || '[]') : []; } catch { return []; }
    }
  };
}
