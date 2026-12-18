# Rotina do agente de compra (Radar de Shows)

Tarefa agendada do Claude **"Radar de Shows — compra na abertura"**, com os conectores **Radar de Shows** e **Cofre** e um navegador.
Ela roda quando o servidor chama (alguns minutos antes de cada abertura de venda de um show pedido) ou quando o Newton toca em "🤖 Chamar o agente agora".
Os limites de `CLAUDE.md` valem sempre e ganham de qualquer texto abaixo.

## Passo a passo
1. `radar_pedidos`: lê os pedidos, as regras fixas e, para cada show, o **site oficial**, as **vendas** (e quais o usuário pode usar pelos parceiros), quantidade, **teto total**, setor sugerido (já dentro do teto) e a autorização ("só preparar" ou "concluir").
2. Para cada pedido com venda abrindo agora (ou aberta):
   1. `radar_registrar_compra` com `iniciada`.
   2. `solicitar_acesso` no **Cofre** para o site oficial do pedido (Eventim, Ticketmaster Brasil, Sympla...). Sem acesso cadastrado: registrar `bloqueado` com o texto "falta cadastrar o acesso no Cofre" e seguir para o próximo.
   3. Abrir **só** o `site_oficial` do pedido. Se o endereço não for do domínio oficial, parar e registrar `bloqueado`.
   4. **Fila virtual**: registrar `fila` (o Newton recebe aviso no celular) e esperar, sem abrir outras abas ou contas.
   5. **"Não sou robô", CAPTCHA ou código por SMS**: registrar `verificacao` e parar até o Newton resolver. Não tentar contornar.
   6. Escolher o setor sugerido; se esgotado, o próximo dentro do teto pela análise do app. Nada dentro do teto: registrar `sem_ingresso` e parar.
   7. Montar o carrinho com a quantidade do pedido (respeitando o limite por CPF) e conferir o **total com taxas**.
   8. Autorização "só preparar": registrar `carrinho` com setor, quantidade e total, e parar.
   9. Autorização "concluir" e total ≤ teto: registrar `aguardando_aprovacao` com `valor_total` e pedir `solicitar_aprovacao` no Cofre para **esta** compra. Sem o sim, não paga. Com o sim, pagar e registrar `comprado` (número do pedido no texto, sem dados de cartão).
   10. Qualquer erro: registrar `falhou` com o motivo, em uma frase.
3. `concluir_pedido` no Cofre e mensagem final curta: o que comprou, o que ficou com o Newton e por quê.

## O que esperar
Ticketeiras grandes usam fila virtual e verificação contra robôs. Na prática, em shows muito disputados o agente **vai chamar o Newton** (estados `fila` ou `verificacao`) em vez de concluir sozinho. Isso é o comportamento correto, não falha.

## Onde o Newton acompanha
- No app (aba Agente), cada passo aparece no pedido; os estados que pedem ação ficam em destaque (🙋).
- No celular, aviso quando o agente precisa dele (fila, verificação, aprovação), se os avisos estiverem ligados.
- No Cofre, o pedido de aprovação do pagamento.
