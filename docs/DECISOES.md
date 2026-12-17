# Decisões

- **17/12/2026 — Nome e pasta:** "Radar de Shows", em `rascunhos/radar-de-shows` (regra: nasce no rascunhos, vira repositório próprio quando pronto, termina na Vitrine).
- **Dados no aparelho (Fase 1):** perfil e escolhas no localStorage. Firebase só na Fase 2, para sincronizar e para o agente ler os pedidos.
- **Sem dados inventados:** a base começa com 37 shows reais, cada um com fonte. Datas sem ano na fonte ficam com observação.
- **Notas de visão/conforto:** estimativas por tipo de setor, avisadas na tela. Avaliações reais por local entram na Fase 3.
- **Agente nunca paga sozinho:** sempre aprovação no Cofre, teto obrigatório, sem burlar fila/CAPTCHA (ver `CLAUDE.md`). Motivo: segurança do dinheiro e risco de o site cancelar ingressos comprados por robô.
- **Imagens:** capas geradas por cor + iniciais, para não usar fotos com direitos autorais.
- **17/12/2026 — Fase 2, varredura:** fontes em `data/fontes.json`, lógica em `coletor/`. Ticketeiras bloqueiam robôs, então o link oficial vem das notícias, da mesma turnê ou da busca com IA restrita a domínios oficiais.
- **IA com Claude Opus 5.5** (modelo padrão recomendado), esforço baixo, com fallback automático do servidor em caso de recusa. Pode trocar por `RADAR_MODELO`. Custo estimado em `docs/VARREDURA.md`.
- **Cancelado não some:** fica marcado e com aviso de reembolso para quem tinha salvo o show.
- **Sem IA, mudança de local só gera alerta** (não troca o local), porque a regra simples não consegue ler o local novo com segurança.
