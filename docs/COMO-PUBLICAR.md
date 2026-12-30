# Como publicar

## Já feito
- Repositório `newtonsanches/radar-de-shows` criado, com o GitHub Pages ligado: https://newtonsanches.github.io/radar-de-shows/ (modo local: tudo fica no aparelho).
- Varredura 2x por dia: https://github.com/newtonsanches/radar-de-shows/actions/workflows/varredura.yml

## IA da varredura (opcional)
Escolher UMA IA e salvar a chave como segredo em https://github.com/newtonsanches/radar-de-shows/settings/secrets/actions/new
- **Grátis:** Gemini. Chave em https://aistudio.google.com/apikey, segredo `GEMINI_API_KEY`. Lê as notícias, mas não procura o link oficial na web.
- **Pago, mais completo:** Claude. Chave em https://platform.claude.com/settings/keys, segredo `ANTHROPIC_API_KEY`. Lê as notícias e procura o link oficial (só em sites oficiais).
- **Pago:** ChatGPT. Chave em https://platform.openai.com/api-keys, segredo `OPENAI_API_KEY`.
- Com mais de uma, a ordem é Claude, Gemini, OpenAI. Para forçar uma: variável `RADAR_IA` (claude, gemini ou openai) em https://github.com/newtonsanches/radar-de-shows/settings/variables/actions/new

## Ídolos que a varredura procura pelo nome
Não há lista fixa: com a nuvem ligada (variável `DONO_EMAIL`), a varredura lê na hora os ídolos que cada pessoa cadastrou no app. Sem a nuvem, não há busca por ídolo.

## Nuvem (login, sincronização e avisos no celular), no plano grátis
Endereço: https://radarshows.web.app, no projeto **Radares** (`radaresss`), no mesmo banco do Radar de Leilões, em coleções próprias (`shows_*`).
Antes (até 26/12/2026) ficava no projeto `codex-51797`, em radardeshows.web.app (e, até 24/12, codex-radar-de-shows.web.app). Os dois endereços antigos só redirecionam para o novo.

### 1. Regras do banco no Radar de Leilões (antes de tudo)
O arquivo `firestore.rules` precisa ser igual nos dois repositórios. Copie o daqui para o radar-de-leiloes e publique o Leilões. A publicação do Shows para se estiver diferente.

### 2. Preparar o Google (uma vez, ~3 minutos)
1. Abra o Cloud Shell já no projeto: https://shell.cloud.google.com/?show=terminal&project=radaresss
2. Cole e dê Enter:
   ```
   curl -fsSL https://raw.githubusercontent.com/newtonsanches/radar-de-shows/main/infra/configurar-gcp.sh | bash
   ```
3. Espere aparecer **PRONTO**. Não pede plano Blaze nem cartão.

### 3. Publicar
Abra https://github.com/newtonsanches/radar-de-shows/actions/workflows/publicar.yml e toque em **Run workflow**.
Quando ficar verde, abra https://radarshows.web.app, entre com o Google (Perfil → Conta) e ligue os avisos.
No iPhone, os avisos só funcionam com o app na tela de início (Compartilhar → "Adicionar à Tela de Início"), iOS 16.4 ou mais novo.
A variável `DONO_EMAIL` (criada em 20/12/2026) continua dizendo quem vê a aba do agente.

### Login pelo endereço do app (uma vez por projeto)
O app faz o login do Google pelo próprio endereço (radarshows.web.app). Para isso, o endereço de retorno precisa estar no cliente OAuth do projeto:
1. Abra https://console.cloud.google.com/apis/credentials?project=radaresss
2. Em "IDs do cliente OAuth 2.0", abra **Web client (auto created by Google Service)**.
3. Em **URIs de redirecionamento autorizados**, toque em **Adicionar URI** e cole `https://radarshows.web.app/__/auth/handler`. Toque em **Salvar**.
Sem isso o login falha com "redirect_uri_mismatch". Fonte: https://firebase.google.com/docs/auth/web/redirect-best-practices

### Perfis do endereço anterior
As contas de login são de cada projeto, então no projeto novo o mesmo Google tem outro identificador. A publicação copia uma vez os perfis do projeto anterior para `shows_migracao/{SHA-256 do e-mail}` (`infra/migrar.mjs`). No 1º login no endereço novo, as regras do banco só mostram a cópia a quem entrou com aquele e-mail verificado, e o app a adota. Os avisos no celular precisam ser ligados de novo (são presos ao endereço). A publicação também pausa os avisos do projeto anterior, para não chegarem em dobro. Nada é apagado lá; a limpeza fica para depois, com o ok do Newton.

### 4. Agente de compra
Sem servidor, o agente não começa sozinho: na aba Agente, toque em "Copiar pedido para o Claude" e cole no Claude antes de a venda abrir. O conector e a chamada automática (`servidor/`, `docs/ROTINA_COMPRA.md`) só voltam com o plano Blaze.

### 5. Acessos das ticketeiras no Cofre
Cadastre no Cofre os acessos de Eventim, Ticketmaster Brasil e Sympla (e outros que usar). O agente só entra com o que estiver lá.

## Ídolos do Spotify (opcional)
No app: Perfil → "Ídolos do Spotify", com o passo a passo na tela (app próprio em https://developer.spotify.com/dashboard). Regra do Spotify desde fevereiro de 2026: o dono do app precisa de Premium e o modo de desenvolvimento aceita até 5 pessoas. Fonte: https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide

## Privacidade
O repositório é público, mas não guarda dados pessoais. Perfil, escolhas e memória ficam no aparelho e, se você entrar com o Google, no banco do projeto Radares (só você lê os seus). Chaves de IA ficam **só no aparelho** (regra 10 do `CLAUDE.md`).
