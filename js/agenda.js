// Agenda: gera arquivo .ics (abre direto na agenda do celular) e link do Google Agenda.

const pad = (n) => String(n).padStart(2, '0');

// Data em UTC no formato do iCalendar: 20261218T170000Z
export function dataICS(d) {
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}

const escapar = (t) => String(t || '')
  .replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

// Linhas do .ics não podem passar de 75 caracteres: quebra com espaço no início.
function dobrar(linha) {
  if (linha.length <= 74) return linha;
  const partes = [];
  for (let i = 0; i < linha.length; i += 73) partes.push((i ? ' ' : '') + linha.slice(i, i + 73));
  return partes.join('\r\n');
}

// eventos: [{ uid, titulo, inicio: Date, fim: Date, descricao, local, url, alarmesMin: [1440, 30] }]
export function gerarICS(eventos, agora = new Date()) {
  const linhas = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Radar de Shows//PT-BR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  for (const e of eventos) {
    linhas.push('BEGIN:VEVENT',
      `UID:${e.uid}@radar-de-shows`,
      `DTSTAMP:${dataICS(agora)}`,
      `DTSTART:${dataICS(e.inicio)}`,
      `DTEND:${dataICS(e.fim || new Date(e.inicio.getTime() + 30 * 60000))}`,
      `SUMMARY:${escapar(e.titulo)}`);
    if (e.descricao) linhas.push(`DESCRIPTION:${escapar(e.descricao)}`);
    if (e.local) linhas.push(`LOCATION:${escapar(e.local)}`);
    if (e.url) linhas.push(`URL:${e.url}`);
    for (const min of e.alarmesMin || []) {
      linhas.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapar(e.titulo)}`, `TRIGGER:-PT${min}M`, 'END:VALARM');
    }
    linhas.push('END:VEVENT');
  }
  linhas.push('END:VCALENDAR');
  return linhas.map(dobrar).join('\r\n') + '\r\n';
}

export function linkGoogleAgenda(e) {
  const fim = e.fim || new Date(e.inicio.getTime() + 30 * 60000);
  const p = new URLSearchParams({
    action: 'TEMPLATE',
    text: e.titulo,
    dates: `${dataICS(e.inicio)}/${dataICS(fim)}`,
    details: [e.descricao, e.url].filter(Boolean).join('\n'),
    location: e.local || ''
  });
  return `https://calendar.google.com/calendar/render?${p.toString()}`;
}

// Monta os lembretes de um show: aberturas de venda futuras (+ o dia do show).
export function eventosDoShow(show, { incluirShow = true, soMeusParceiros = false, temParceiro = () => false } = {}, agora = new Date()) {
  const eventos = [];
  for (const [i, v] of (show.vendas || []).entries()) {
    if (!v.inicio || new Date(v.inicio) < agora) continue;
    if (soMeusParceiros && v.tipo !== 'geral' && !temParceiro(v.parceiro)) continue;
    const rotulo = v.tipo === 'geral' ? 'Venda geral' : `Pré-venda ${v.parceiro || ''}`.trim();
    eventos.push({
      uid: `${show.id}-venda-${i}`,
      titulo: `🎟️ ${rotulo}: ${show.artista} (${show.cidade})`,
      inicio: new Date(v.inicio),
      fim: new Date(new Date(v.inicio).getTime() + 60 * 60000),
      descricao: [v.publico, v.desconto_regra, show.ticketeira && `Venda: ${show.ticketeira}`, 'Lembrete do Radar de Shows'].filter(Boolean).join(' · '),
      url: show.url_compra,
      alarmesMin: [1440, 60, 10]
    });
  }
  if (incluirShow) {
    const hora = show.abertura_portoes || '20:00';
    eventos.push({
      uid: `${show.id}-show`,
      titulo: `🎤 ${show.artista} – ${show.cidade}`,
      inicio: new Date(`${show.data}T${hora}:00-03:00`),
      fim: new Date(`${show.data_fim || show.data}T23:59:00-03:00`),
      descricao: [show.titulo, show.abertura_portoes && `Abertura dos portões: ${show.abertura_portoes}`].filter(Boolean).join(' · '),
      local: show.local ? `${show.local}, ${show.cidade}/${show.uf}` : `${show.cidade}/${show.uf}`,
      url: show.url_compra,
      alarmesMin: [2880]
    });
  }
  return eventos;
}
