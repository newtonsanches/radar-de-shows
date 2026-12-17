# Como publicar

1. Criar o repositório **radar-de-shows** (público, para o GitHub Pages grátis): https://github.com/new?name=radar-de-shows&visibility=public
2. Dar acesso ao app Claude nesse repositório: https://github.com/apps/claude/installations/select_target
3. Me avisar: eu copio os arquivos desta pasta para lá.
4. Ligar o Pages (Branch `main`, pasta `/ (root)`): https://github.com/newtonsanches/radar-de-shows/settings/pages
5. Endereço do app: https://newtonsanches.github.io/radar-de-shows/
6. No celular, abrir o endereço e "Adicionar à tela de início".
7. (Opcional, liga a IA da varredura) Escolher UMA IA e salvar a chave como segredo do repositório em https://github.com/newtonsanches/radar-de-shows/settings/secrets/actions/new
   - **Grátis:** Gemini. Chave em https://aistudio.google.com/apikey, segredo `GEMINI_API_KEY`. Lê as notícias, mas não procura o link oficial na web.
   - **Pago, mais completo:** Claude. Chave em https://platform.claude.com/settings/keys, segredo `ANTHROPIC_API_KEY`. Lê as notícias e procura o link oficial (busca na web só em sites oficiais).
   - **Pago:** ChatGPT. Chave em https://platform.openai.com/api-keys, segredo `OPENAI_API_KEY`. Lê as notícias.
   - Com mais de uma chave, a ordem é Claude, Gemini, OpenAI. Para forçar uma, crie a variável `RADAR_IA` (claude, gemini ou openai) em https://github.com/newtonsanches/radar-de-shows/settings/variables/actions/new
8. Rodar a primeira varredura na hora: https://github.com/newtonsanches/radar-de-shows/actions/workflows/varredura.yml (botão "Run workflow").
9. Cadastrar na Vitrine (`apps.json` do repositório newtonsanches.github.io).

O repositório pode ser público: seus dados (perfil, ídolos, parceiros, pedidos, memória e chaves de IA do app) ficam só no aparelho, nunca no repositório. As chaves da varredura ficam nos segredos do GitHub, que não aparecem para ninguém.
