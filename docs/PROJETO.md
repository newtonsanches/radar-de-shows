# Radar de Shows: projeto e fases

Pedido do Newton em 17/12/2026. Construção por fases, conferindo cada uma antes de seguir.

## Para quem é (20/12/2026)
App **público**: qualquer pessoa (os amigos do Newton) entra com o Google, cadastra gostos, recebe recomendações da varredura com IA, vê notícias dos próprios ídolos e salva shows na agenda. O **agente de compra é só do Newton** (conta `DONO_EMAIL`): para ele, salvar um show na agenda já vira pedido para o agente preparar a compra na abertura. Agente por pessoa ficou fora do escopo.

## O que o app faz (visão completa)
1. **Cadastro inicial**: estilos, ídolos (prioridade máxima), cidades e estados, tipos de ingresso preferidos (pista, pista VIP, cadeira, camarote, bebida liberada, all inclusive...), meia-entrada, gasto médio com bebida/comida, prioridades (preço, visão, conforto, experiência) e parceiros (bancos, cartões, operadoras, fã-clubes).
2. **Busca de shows** em várias fontes, sempre com a fonte visível.
3. **Recomendação**: ídolo > estilo; cidade > estado > estado vizinho; venda abrindo logo; pré-venda de parceiro seu.
4. **Card** com ações: Interesse, Agenda, Analisar e, só para o dono, Agente.
5. **Agenda**: no app e na agenda do celular (.ics e Google Agenda), com aviso 1 dia, 1 h e 10 min antes de cada abertura.
6. **Análise de ingressos**: custo real (preço + bebida/comida não inclusas), desconto do parceiro, meia, notas de visão/conforto, melhor escolha, mais barato, custo-benefício, melhor dentro do teto.
7. **Agente de compra (só o dono)**: no dia, entra no site oficial com o acesso do Cofre, escolhe o setor, monta o carrinho e pede aprovação antes de pagar.

## Fases
| Fase | Entrega | Situação |
|---|---|---|
| 1 | PWA com cadastro, feed, cards, filtros, agenda (.ics/Google), análise de ingressos, pedidos ao agente (copiar e colar no Claude). Dados reais com fonte, no aparelho (localStorage). | **Pronta (17/12/2026)** |
| 2 | Varredura automática 2x/dia que aprende (fontes, confiança, ticketeiras novas), detecta cancelamentos e mudanças, e garante que o card aponte só para o site oficial. Detalhes em [VARREDURA.md](VARREDURA.md). | **Pronta (17/12/2026)** |
| 2c | IA plugável: no app, cada pessoa cadastra a própria IA (Gemini grátis, Claude ou ChatGPT) com passo a passo; opinião da IA no show; memória do app compartilhada entre IAs. Na varredura, a IA é escolhida pelo segredo que existir. | **Pronta (17/12/2026)** |
| 2b | Login Google + Firebase (radarshows.web.app, projeto Radares) para sincronizar entre aparelhos, importar ídolos do Spotify e avisos no celular (1 dia, 1 h e 10 min antes; venda aberta; show novo de ídolo; agente precisa de você). | **Pronta no código (18/12/2026)**; falta o Newton ligar a nuvem (COMO-PUBLICAR) |
| 3 | Conector "Radar de Shows" (MCP, OAuth) para o Claude ler os pedidos e registrar cada passo; o servidor chama a rotina minutos antes da abertura; agente usa Cofre + navegador; aprovação de pagamento no Cofre ([ROTINA_COMPRA.md](ROTINA_COMPRA.md)). | **Pronta no código (18/12/2026)**; falta conector e rotina. Avaliações de visão por local ficam para depois |
| 4 | Migrar para repositório próprio, publicar e cadastrar na Vitrine. | **Feita (18/12/2026)** |

## Critérios de aceite da Fase 1
- [x] Cadastro em 5 passos, editável em Perfil.
- [x] Feed com seções Hora de comprar, Seus ídolos, Recomendados, Outros; filtros e busca.
- [x] Card com selos (Ídolo, Venda aberta, Em breve, Seu parceiro) e 4 ações.
- [x] .ics válido com alarmes; links do Google Agenda.
- [x] Análise com desconto de parceiro, meia, custo real e teto.
- [x] Pedido ao agente com regras de segurança, setor dentro do teto e "não comprar" quando nada cabe.
- [x] 13 testes automáticos passando e teste no navegador (iPhone 13 simulado) sem erros.

## Critérios de aceite da Fase 2
- [x] Lê 6 feeds de notícias e o agregador; 2 execuções por dia pelo GitHub Actions.
- [x] Botão de compra só para site oficial; agregador nunca vira link de compra (teste automático).
- [x] Detecta cancelamento (caso real: Rush em Brasília, notícia de 16/12/2026) e alerta mudança de local (Rush em BH).
- [x] Não duplica shows; atrações de festival entram no festival.
- [x] Aprende: confiança por fonte, pausa fontes com erro, promove ticketeiras e sites de notícias citados por 2 fontes.
- [x] IA opcional (Claude) para ler notícias e buscar link oficial, sem poder inventar link.
- [x] 25 testes automáticos; os testes rodam antes de gravar os dados.

## Critérios de aceite da Fase 2c (IA plugável)
- [x] Passo 6 do cadastro e cartão no Perfil: escolher Gemini (grátis), Claude ou ChatGPT, com passo a passo e links; testar a chave listando os modelos.
- [x] A chave fica só no aparelho; não vai para a cópia de segurança nem para o repositório.
- [x] Opinião da IA no show, com as mesmas instruções para qualquer IA; setor inventado é descartado; "não sei" quando não souber.
- [x] Memória do app: aprendizados das IAs e anotações do usuário, sem duplicar, usados por qualquer IA (o usuário pesa mais).
- [x] Varredura aceita GEMINI_API_KEY, ANTHROPIC_API_KEY ou OPENAI_API_KEY; link inventado pela IA continua descartado.
- [x] 35 testes automáticos (respostas simuladas) e teste no navegador sem erros.

## Critérios de aceite das Fases 2b e 3
- [x] Login Google; perfil, escolhas e memória sincronizam entre aparelhos; chave de IA e Spotify nunca vão para a nuvem (teste no navegador).
- [x] Regras do banco: cada um só lê e grava o próprio; e-mail conferido; compras só leitura para o app (20 testes no emulador).
- [x] Avisos: lembretes 1 dia/1 h/10 min, venda aberta, show novo de ídolo, cancelamento e "agente precisa de você"; sem repetir.
- [x] Conector MCP com OAuth (só o dono autoriza): `radar_pedidos`, `radar_show`, `radar_registrar_compra`.
- [x] O servidor recusa registrar pagamento sem autorização "concluir", sem teto, acima do teto ou com link fora do site oficial (testes).
- [x] Servidor chama a rotina do agente na abertura (no máximo a cada 2 minutos).
- [x] Publicação pelo GitHub Actions sem chave guardada (federação de identidade), só da main.

## Melhorias de 18/12/2026 (pedido do Newton)
- [x] Ídolos: sugestão de grafia enquanto digita (artistas do Radar + catálogo da Apple; MusicBrainz se cair); grava o nome escolhido.
- [x] Região: estado → cidade (lista oficial do IBGE, 5.571 municípios) e abrangência por lugar: só a cidade, raio de 30 a 300 km ou estado inteiro. Perfis antigos migram sem perder nada.
- [x] Varredura procura cada ídolo pelo nome nas fontes com busca; nova fonte Billboard Brasil (MPB/pop).
- [x] "Ídolos sem show na base": notícias recentes da varredura e atalho de busca, sem virar link de compra.
- [x] 44 testes automáticos.
