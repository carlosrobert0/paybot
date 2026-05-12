# PayBot — Especificações

Documentação de referência do PayBot. Diferente de [docs/](../docs/) (que cobre setup, submissão e demo do hackathon), esta pasta é a **fonte de verdade do produto** — o que o PayBot é, como funciona internamente, quais contratos cada peça expõe.

Use estes specs quando:
- For mexer em código e precisar entender o porquê de uma decisão
- For estender o sistema (novo canal, novo token, novo fluxo)
- For escrever testes ou documentação derivada
- For onboardar alguém no projeto

## Índice

| # | Spec | Resumo |
|---|---|---|
| 01 | [Produto](01-product.md) | Visão, usuário, comandos, mensagens |
| 02 | [Arquitetura](02-architecture.md) | Monorepo, pacotes, fluxo de dados |
| 03 | [Modelo de dados](03-data-model.md) | Schema Postgres, relações, semântica |
| 04 | [Messaging adapter](04-messaging-adapter.md) | Contrato channel-agnostic |
| 05 | [Integração Solana](05-solana-integration.md) | Squads v4, fee payer, Solana Pay |
| 06 | [Fluxos](06-flows.md) | Linking, propose, approve, execute |
| 07 | [Segurança](07-security.md) | Self-custody, modelo de ameaça |
| 08 | [Roadmap](08-roadmap.md) | Estado atual, escopo MVP, post-hackathon |
| 09 | [Glossário](09-glossary.md) | Termos de Solana/Squads/PayBot |

## Convenções

- **MVP / Hackathon scope** = o que precisa estar pronto até a submissão (11/05/2026)
- **Devnet only** = funciona, mas não em mainnet ainda
- **Stub** = interface implementada mas sem comportamento real
- Pubkeys e TXs são em base58. Amounts USDC em decimal (`500`, não `500_000_000`)
- Quando um spec menciona um arquivo, é um link relativo a partir da raiz do repo
