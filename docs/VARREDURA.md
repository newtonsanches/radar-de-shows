# Varredura automática (Fase 2)

Roda 2 vezes por dia (06h17 e 18h17 de Brasília) pelo GitHub Actions (`.github/workflows/varredura.yml`) e grava os dados em `data/`.

## O que ela faz
1. **Lê as fontes** cadastradas em `data/fontes.json`:
   - feeds de notícias de música (RSS);
   - o agregador de calendário (tabelas mês a mês).
2. **Transforma o que leu em fatos:** show novo, venda, cancelamento, mudança de local ou de data, link oficial.
   - **Modo básico (sem IA):** lê as tabelas do agregador e, nas notícias, só o que dá para afirmar com segurança: cancelamentos, alertas de mudança e links oficiais que trazem o nome do artista.
   - **Modo inteligente (com uma chave de IA nos segredos):** lê o texto corrido das notícias (datas de pré-venda, parceiros, descontos, preços, local novo).
     - `GEMINI_API_KEY` (plano gratuito do Google), `ANTHROPIC_API_KEY` (Claude) ou `OPENAI_API_KEY` (ChatGPT). As instruções e as regras de validação são as mesmas para todas.
     - Só com o Claude a varredura também procura o link oficial dos shows que ainda não têm (busca na web restrita aos sites oficiais).
3. **Junta os fatos à base** (`coletor/fundir.mjs`) sem duplicar:
   - "&" e "e" contam como o mesmo nome;
   - atrações de festival entram no próprio festival;
   - cada mudança é guardada com data, fonte e link.
4. **Aprende** com o tempo (detalhes abaixo).
5. **Confere tudo com os testes** antes de gravar. Se os dados estiverem quebrados, nada é gravado.

## Regra do link oficial
- O botão de compra só aponta para **site oficial de venda**: as ticketeiras da lista em `fontes.json` ou o site oficial do festival.
- Agregador e portal de notícias **nunca** viram botão de compra; aparecem só como "fonte".
- O link é escolhido nesta ordem:
  1. link da página do evento citado numa notícia (com o nome do artista no endereço);
  2. link de outra data da mesma turnê;
  3. busca com IA restrita aos domínios oficiais;
  4. página inicial da ticketeira, com o aviso "procure pelo show";
  5. nenhum botão, com o aviso "site oficial ainda não identificado".
- A IA não pode inventar link: na leitura de notícias, só vale link que está no artigo; na busca, só domínio oficial e com certeza média ou alta.

## Como aprende
| O quê | Regra |
|---|---|
| Confiança de cada fonte | Fatos confirmados por outra fonte ÷ (confirmados + contraditos). Começa em 50%. |
| Fonte com erro | 5 erros seguidos: pausada, com o motivo registrado. |
| Ticketeira nova | Domínio de venda citado 3 vezes por 2 fontes diferentes: entra na lista oficial. |
| Site de notícias novo | Citado 3 vezes por 2 fontes diferentes: o coletor procura o feed. Se achar, a fonte entra "em teste"; se trouxer algo útil, fica ativa; se passar 5 execuções sem nada relevante, é pausada. |
| Dados do mesmo artista | Show novo herda estilos e ticketeira de outras datas do artista; data nova herda o link da turnê. |
| Show incompleto | Sem cidade, UF ou data: fica em `data/pendentes.json` até outra fonte completar. |
| Artigos já lidos | Ficam em `data/aprendizado.json` e não são relidos com IA (economia). |

Tudo o que aprendeu aparece em **Perfil > Varredura automática** e em `data/relatorio-varredura.json`.

## Adicionar uma fonte à mão
Edite `data/fontes.json` e acrescente em `fontes`:
`{"id":"nome-curto","nome":"Nome do site","tipo":"imprensa","metodo":"rss","url":"https://site/feed/","situacao":"em_teste","origem":"manual","estatisticas":{}}`

## Limitações (verificadas em 17/12/2026)
- **Eventim, Ticketmaster, Ingresse e Clube do Ingresso bloqueiam acesso automático.** A Ticketmaster responde `{"response":"block"}`. Por isso o coletor não lê esses sites diretamente: o link vem das notícias ou da busca com IA.
- As fontes iniciais são quase todas de rock e metal. Outros estilos dependem do agregador e do aprendizado de novas fontes.
- Sem chave de IA, a varredura não cria shows a partir de notícias, só do agregador.
- No plano gratuito do Gemini o Google pode usar o que é enviado para melhorar os produtos dele. Aqui só vão notícias públicas.
- O GitHub Models (IA grátis dentro do GitHub) foi descontinuado em 30/07/2026, por isso não é opção.

## Limites de tempo da IA (27/12/2026)
- Cada resposta da IA tem até 90 segundos (`RADAR_IA_ESPERA_MS`), e a IA toda tem 10 minutos por varredura (`RADAR_IA_MINUTOS`). O GitHub cancela o trabalho aos 20 minutos sem gravar nada.
- Cota esgotada ou chave recusada: a IA para naquela rodada; o resto da varredura segue e grava.
- Artigo que a IA não conseguiu ler **não** conta como lido e volta na próxima varredura. Depois de 3 falhas em rodadas em que a IA leu outros, ele sai da fila.

## Fila e cota da IA (27/12/2026)
- Os artigos entram numa fila. A IA lê primeiro os dos ídolos, depois os que falam de venda ou mudança no título, depois os da última semana.
- No Gemini grátis, cada modelo tem a própria cota diária. Quando a de um acaba, a varredura usa o próximo da lista. Em IA paga, ela nunca troca sozinha para um modelo mais caro.
- Uma informação só vale quando o trecho citado pela IA existe na notícia.
- `leitura_ia` no relatório diz quantos artigos foram lidos, quantos faltam e por que a IA parou.
- `data/aprendizado.json` guarda uma marca do endereço de cada artigo, não o endereço.

## Custo
- **Gemini, plano gratuito:** US$ 0. O limite diário por projeto aparece em https://aistudio.google.com/rate-limit. Se estourar, a varredura segue no modo básico naquela rodada.
- **Claude** (estimativa abaixo) e **ChatGPT** (gpt-6-luna: US$ 0,10 por milhão de tokens de entrada e US$ 0,50 por milhão de saída) são pagos por uso, à parte de qualquer assinatura.

### Estimativa do Claude (Opus 5.5, US$ 4 por milhão de tokens de entrada e US$ 20 por milhão de saída)
Estimativa feita por mim, a conferir na fatura real:
- leitura de notícia: cerca de US$ 0,05 por artigo novo;
- busca de link: cerca de US$ 0,10 por show (inclui até 3 buscas a US$ 10 por mil).

Com os limites padrão (20 artigos e 5 buscas por execução, 2 execuções por dia), o máximo fica em torno de **US$ 3 por dia**. O normal deve ficar bem abaixo, porque artigos já lidos não são relidos.

Para gastar menos, defina a variável `RADAR_MODELO=claude-haiku-5-5` (US$ 0,10 e US$ 0,50 por milhão; extrai pior em textos difíceis) ou baixe `MAX_ARTIGOS_IA` e `MAX_BUSCAS_LINK`.

## Busca por ídolo (18/12/2026)
O feed normal de cada site traz só as últimas matérias, e as fontes iniciais eram quase só de rock. Por isso o Gilberto Gil não aparecia, mesmo com 3 festivais anunciados para 2027.
Agora, antes do feed do dia, a varredura procura **cada ídolo pelo nome** nas fontes que têm busca (feed de busca do WordPress: `/?s=nome&feed=rss2`): Tenho Mais Discos Que Amigos, Todo Dia Um Rock, LazCult, Sonoridade Underground e Billboard Brasil (nova fonte, cobre MPB, pop e sertanejo).
- **De onde vêm os ídolos:** só dos cadastrados no app, com a nuvem ligada (os nomes são lidos do banco na hora e não ficam no repositório). Não há lista fixa. Limite: 80 ídolos por varredura.
- **Com IA:** a IA lê esses artigos primeiro e transforma em shows com data, local e venda (com fonte).
- **Notícias:** cada matéria vira uma notícia (título, link e fonte) no banco, em `noticias/{id}`, e aparece no app em "Ídolos sem show na base" para quem tem aquele ídolo e está logado. Notícia nunca vira link de compra.
- Exemplo real (18/12/2026, sem IA): 1 ídolo, 5 buscas, 7 notícias do Gilberto Gil (Planeta Brasil, Nômade, ARVO, AFROPUNK e participação em BH).
- **Privacidade (20/12/2026):** as notícias saíram do repositório (o antigo `data/noticias.json` mostrava a todos quais ídolos eram buscados). Agora o id de cada documento é o SHA-256 do nome (só letras e números), o documento não tem o nome, e as regras do banco deixam ler um por vez, só logado: o app pede só os ídolos de quem está usando, e ninguém consegue listar os ídolos dos outros. O log da varredura (público) mostra só contagens, nunca nomes.
