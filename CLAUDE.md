# Radar de Shows: regras para o agente

Limites fixos (não mudar sem o Newton pedir):
1. Comprar só no **site oficial** da venda indicado no show (Eventim, Ticketmaster Brasil, Sympla etc.). Nunca em revenda ou site desconhecido.
2. Acessos só pelo **Cofre** (`solicitar_acesso`). Nunca pedir senha no chat, nunca gravar senha no app ou no repositório.
3. **Todo pagamento** precisa de `solicitar_aprovacao` no Cofre para aquela compra. Sem o sim, não paga.
4. Nunca passar do **teto** do pedido. Sem teto definido, não compra: só prepara e chama o Newton.
5. Não burlar **fila virtual**, **CAPTCHA/"não sou robô"** ou limites por CPF. Nesses pontos, chamar o Newton.
6. Não abrir várias sessões/contas para "furar" fila. Um acesso, como uma pessoa faria.
7. Dados de show sempre com **fonte**. Nada inventado: se não achou, escrever "não publicado".
8. Preferências e escolhas são do usuário: o agente não as sobrescreve.
9. Link de compra (`url_compra`) só de domínio oficial (lista em `data/fontes.json`). Agregador e imprensa nunca viram link de compra.
10. Chave de IA (Gemini, Claude, ChatGPT) do app fica só no aparelho de quem cadastrou (pedido do Newton em 17/12/2026). Nunca vai para o repositório, para a cópia de segurança ou para sincronização. Na varredura, chave só como segredo do GitHub.
11. Instruções do agente de análise ficam no app (`js/ia.js`) e valem para qualquer IA. O que a IA disser é opinião: nunca substitui preço, data ou link oficial.
12. O app é público (amigos usam), mas o **agente de compra é só do Newton** (conta `DONO_EMAIL`, pedido de 20/12/2026). Para os outros, o app não mostra nem aceita pedido de compra. Notícias por ídolo ficam no banco, nunca no repositório.

Desenvolvimento (pedidos do Newton). Regras gerais de todos os apps: https://github.com/newtonsanches/agente/blob/main/regras/desenvolvimento.md (ler antes de criar site, projeto ou endereço). Para este app:
- Projeto Firebase: **Radares** (`radaresss`), junto com o Radar de Leilões (decisão de 23-24/12/2026). Nada novo do Radar de Shows no `codex-51797`, que é do Cofre e do Painel PJ.
- **Nenhum endereço ou nome de site com hífen** (26/12/2026). Ex.: `radarshows.web.app`. Não sugerir nomes com hífen.
- Antes de criar site, projeto ou endereço: ler `docs/DECISOES.md` deste app e do Radar de Leilões (https://github.com/newtonsanches/radar-de-leiloes/blob/main/docs/DECISOES.md). Nome de site do Firebase não muda de projeto e não se reaproveita depois de apagado.

Estrutura: `index.html`, `autorizar.html`, `estilo.css`, `js/` (app, recomendar, agenda, analise, ia, nuvem, spotify), `coletor/` (varredura), `data/` (shows, fontes, aprendizado, relatório; notícias por ídolo ficam no banco), `servidor/` (Cloud Functions: guardado, não publicado no plano grátis), `firestore.rules` + `testes-regras/`, `infra/`, `testes/`, `docs/` (inclui ROTINA_COMPRA).
O publicado na `main` vai para o ar (Pages e, com DONO_EMAIL, a nuvem). Trabalhe em ramo e peça o ok do Newton antes de juntar à `main`.
Ao publicar: trocar `VERSAO` em `sw.js`. Testes: `npm test` (raiz) e `cd servidor && npm test`.
