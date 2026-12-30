# Radar de Shows

App (PWA) que acompanha shows no Brasil: aberturas de **pré-venda** e **venda geral**, **parceiros** de pré-venda (bancos, cartões, operadoras, fã-clubes), recomendações pelo seu gosto e um **agente** que, na hora da venda, entra no site oficial para comprar com a sua aprovação.

- Versão 1.0.0. App: https://newtonsanches.github.io/radar-de-shows/ (local) e https://radarshows.web.app (com login, avisos e agente; projeto Radares). Plano: [docs/PROJETO.md](docs/PROJETO.md)
- Rotina do agente de compra: [docs/ROTINA_COMPRA.md](docs/ROTINA_COMPRA.md)
- Pesquisa de apps parecidos e fontes de dados: [docs/PESQUISA.md](docs/PESQUISA.md)
- Varredura automática (Fase 2): [docs/VARREDURA.md](docs/VARREDURA.md)
- Decisões tomadas: [docs/DECISOES.md](docs/DECISOES.md)
- Como publicar: [docs/COMO-PUBLICAR.md](docs/COMO-PUBLICAR.md)
- Limites do agente (obrigatórios): [CLAUDE.md](CLAUDE.md)

## Rodar e testar
```bash
python3 -m http.server 8765   # abre em http://localhost:8765
npm install && npm test       # testes (Node 20+)
cd servidor && npm install && npm test   # servidor (conector, avisos, agente)
npm run varrer                # varredura manual (IA com GEMINI_API_KEY, ANTHROPIC_API_KEY ou OPENAI_API_KEY)
```
