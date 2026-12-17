# Radar de Shows

App (PWA) que acompanha shows no Brasil: aberturas de **pré-venda** e **venda geral**, **parceiros** de pré-venda (bancos, cartões, operadoras, fã-clubes), recomendações pelo seu gosto e um **agente** que, na hora da venda, entra no site oficial para comprar com a sua aprovação.

- Rascunho (fase 1). Plano completo: [docs/PROJETO.md](docs/PROJETO.md)
- Pesquisa de apps parecidos e fontes de dados: [docs/PESQUISA.md](docs/PESQUISA.md)
- Varredura automática (Fase 2): [docs/VARREDURA.md](docs/VARREDURA.md)
- Decisões tomadas: [docs/DECISOES.md](docs/DECISOES.md)
- Como publicar: [docs/COMO-PUBLICAR.md](docs/COMO-PUBLICAR.md)
- Limites do agente (obrigatórios): [CLAUDE.md](CLAUDE.md)

## Rodar e testar
```bash
python3 -m http.server 8765   # abre em http://localhost:8765
npm install && npm test       # testes (Node 20+)
npm run varrer                # varredura manual (IA com GEMINI_API_KEY, ANTHROPIC_API_KEY ou OPENAI_API_KEY)
```
