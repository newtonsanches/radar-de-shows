// Avisos no celular sem servidor: roda no GitHub Actions (avisos.yml), lê os perfis no banco e manda o que é devido.
// O GitHub costuma atrasar as rodadas (as varreduras de dezembro/2026 saíram de 3 a 10 horas depois do horário marcado),
// por isso há um lembrete só por venda, um dia e meio antes. O lembrete de 10 minutos é o da agenda do celular (js/agenda.js).
// Uso: RADAR_TOKEN_GOOGLE=<token> node coletor/avisar.mjs
import { readFile } from 'node:fs/promises';
import { calcularAvisos, prune, LEMBRETE_GRATIS } from '../js/avisos.js';
import { criarBanco } from './banco.mjs';

const SITE = 'https://radarshows.web.app';

export async function avisar({ banco, shows, enviar, agora = new Date(), base = SITE }) {
  const r = { usuarios: 0, avisos: 0, aparelhos_removidos: 0, falhas: 0 };
  const porUid = {};
  for (const p of await banco.listar('shows_push')) (porUid[p.dados.uid] ||= []).push(p);
  for (const { id: uid, dados: usuario } of await banco.listar('shows_usuarios')) {
    r.usuarios++;
    try {
      const antes = (await banco.pegar('shows_avisos', uid)) || {};
      const c = calcularAvisos({ shows, usuario, estado: antes, agora, base, lembretes: LEMBRETE_GRATIS });
      const enviados = { ...c.estado.enviados };
      let aparelhos = porUid[uid] || [];
      if (aparelhos.length) for (const a of c.avisos) {
        const respostas = [];
        for (const s of aparelhos) {
          const res = await enviar(s.dados, { titulo: a.titulo, corpo: a.corpo, url: a.url, tag: a.chave });
          respostas.push(res);
          if (res === 'expirada') { await banco.apagar('shows_push', s.id); r.aparelhos_removidos++; aparelhos = aparelhos.filter((x) => x !== s); }
        }
        if (respostas.includes('ok')) r.avisos++;
        else if (respostas.includes('erro')) { delete enviados[a.chave]; r.falhas++; } // tenta de novo na próxima rodada
      }
      const novo = { enviados: prune(enviados, agora), conhecidos: c.estado.conhecidos.slice(-5000) };
      // Só grava se mudou: a cota grátis é de 20 mil gravações por dia para os dois radares.
      if (JSON.stringify(novo) !== JSON.stringify({ enviados: antes.enviados, conhecidos: antes.conhecidos })) await banco.gravar('shows_avisos', uid, novo);
    } catch { r.falhas++; } // o problema de uma pessoa não impede os avisos das outras
  }
  return r;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const token = process.env.RADAR_TOKEN_GOOGLE;
  if (!token) { console.log('Sem acesso ao banco: nenhum aviso enviado.'); process.exit(0); }
  const banco = criarBanco({ token });
  const k = await banco.pegar('shows_config', 'vapid');
  if (!k) { console.log('Chave dos avisos ainda não criada (a publicação cria).'); process.exit(0); }
  const { default: webpush } = await import('web-push');
  const enviar = async (s, msg) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify(msg),
        { TTL: 12 * 3600, urgency: 'high', timeout: 20000, vapidDetails: { subject: SITE, publicKey: k.publicKey, privateKey: k.privateKey } });
      return 'ok';
    } catch (e) { return e && (e.statusCode === 404 || e.statusCode === 410) ? 'expirada' : 'erro'; }
  };
  const { shows } = JSON.parse(await readFile(new URL('../data/shows.json', import.meta.url), 'utf8'));
  const r = await avisar({ banco, shows, enviar });
  console.log(`Pessoas: ${r.usuarios} · avisos enviados: ${r.avisos} · aparelhos desligados: ${r.aparelhos_removidos} · falhas: ${r.falhas}`);
  if (r.falhas) process.exit(1);
}
