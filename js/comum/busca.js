// Peça comum ao Radar de Shows e ao Radar de Leilões: manter este arquivo igual nos dois repositórios.
// Busca de dados com tempo limite e acompanhamento na tela, para o app nunca parecer travado.
// Roda no navegador e no Node (nada aqui usa o DOM).

export const LENTO_S = 15; // a partir daqui a tela avisa da demora e oferece "Tentar de novo"

export class ErroBusca extends Error {
  constructor(msg, { status, cancelada } = {}) { super(msg); this.status = status; this.cancelada = Boolean(cancelada); }
}

// Baixa um JSON. O tempo limite vale até o fim da leitura, não só até a primeira resposta.
export async function buscarJSON(url, { tempo = 45000, sinal, f = fetch } = {}) {
  const ctrl = new AbortController();
  let estourou = false;
  const cancelar = () => ctrl.abort();
  const relogio = setTimeout(() => { estourou = true; ctrl.abort(); }, tempo);
  if (sinal?.aborted) cancelar(); else sinal?.addEventListener('abort', cancelar, { once: true });
  try {
    const r = await f(url, { cache: 'no-cache', signal: ctrl.signal });
    if (!r.ok) throw new ErroBusca(`o servidor respondeu com erro ${r.status}`, { status: r.status });
    return await r.json();
  } catch (e) {
    if (e instanceof ErroBusca) throw e;
    if (estourou) throw new ErroBusca('a resposta demorou demais');
    if (ctrl.signal.aborted) throw new ErroBusca('busca cancelada', { cancelada: true });
    if (e instanceof SyntaxError) throw new ErroBusca('os dados chegaram incompletos');
    throw new ErroBusca('sem conexão com a internet ou com o servidor');
  } finally {
    clearTimeout(relogio);
    sinal?.removeEventListener('abort', cancelar);
  }
}

// Acompanha uma busca e chama desenhar({ texto, segundos, feitos, total, lento }) no início, a cada segundo e a cada avanço.
// O sinal vai para buscarJSON: cancelar() interrompe os downloads desta busca.
export function acompanhar({ texto, total = 0, desenhar, agora = Date.now }) {
  const ctrl = new AbortController();
  const inicio = agora();
  let feitos = 0; let ativa = true;
  const mostrar = () => {
    if (!ativa) return;
    const segundos = Math.floor((agora() - inicio) / 1000);
    desenhar({ texto, segundos, feitos, total, lento: segundos >= LENTO_S });
  };
  const relogio = setInterval(mostrar, 1000);
  const fim = () => { ativa = false; clearInterval(relogio); };
  mostrar();
  return {
    sinal: ctrl.signal,
    avancar() { feitos++; mostrar(); },
    fim,
    cancelar() { fim(); ctrl.abort(); }
  };
}

// Os segundos ficam fora da leitura em voz alta (aria-hidden), senão o leitor de tela falaria a cada segundo.
export function htmlBusca({ texto, segundos, feitos, total, lento }, botao = '') {
  const parte = total > 1 ? ` ${feitos} de ${total}` : '';
  return `<div class="busca-andando"><span class="busca-giro" aria-hidden="true"></span><span>${texto}…<span aria-hidden="true">${parte} · ${segundos} s</span></span></div>`
    + (lento ? `<p>Está demorando mais que o normal, mas a busca continua.</p>${botao}` : '');
}
