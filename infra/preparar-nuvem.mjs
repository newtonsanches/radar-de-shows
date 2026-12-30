// Passo da publicação: garante a chave dos avisos (guardada no banco, em documento fechado para os apps),
// marca a conta dona e escreve publico/nuvem.json só com a chave PÚBLICA.
// Uso: RADAR_TOKEN_GOOGLE=<token> DONO_EMAIL=<e-mail> node infra/preparar-nuvem.mjs publico/nuvem.json
import { writeFile } from 'node:fs/promises';
import { criarBanco } from '../coletor/banco.mjs';
import { idMigracao as idEmail } from './migrar.mjs';

export async function preparar({ banco, dono, gerar }) {
  let k = await banco.pegar('shows_config', 'vapid');
  if (!k) {
    await banco.criar('shows_config', 'vapid', gerar()); // se outra publicação criou antes, vale a dela
    k = await banco.pegar('shows_config', 'vapid');
  }
  if (!k?.publicKey) throw new Error('chave dos avisos não encontrada no banco');
  const email = String(dono || '').trim().toLowerCase();
  if (email) {
    const id = idEmail(email);
    for (const d of await banco.listar('shows_donos')) if (d.id !== id) await banco.apagar('shows_donos', d.id);
    await banco.criar('shows_donos', id, { email });
  }
  return { vapid: k.publicKey };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { default: webpush } = await import('web-push');
  const r = await preparar({ banco: criarBanco({ token: process.env.RADAR_TOKEN_GOOGLE }), dono: process.env.DONO_EMAIL, gerar: () => webpush.generateVAPIDKeys() });
  await writeFile(process.argv[2], JSON.stringify(r) + '\n');
  console.log('Chave pública dos avisos gravada no site.');
}
