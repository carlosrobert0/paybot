# 01 — Produto

## Pitch em uma frase

PayBot leva o fluxo completo de um multisig Squads pra dentro do Telegram (e WhatsApp em fase 2): proponha pagamento por comando de chat, aprove no celular via Phantom mobile, e o bot executa quando o threshold é atingido — preservando self-custody.

## Problema

DAOs e times remotos crypto têm hoje **$600M+** em tesouro gerido pelo Squads (multisig padrão da Solana). O fluxo de aprovação é:

1. Abrir o app desktop do Squads
2. Conectar a wallet
3. Encontrar a proposta na lista
4. Navegar pra detalhe → aprovar → assinar
5. Esperar outro signatário fazer o mesmo

Resultado: payroll trava por dias. Signatários viajando, sem acesso ao desktop, esquecem.

## Solução

Mover propose/approve/execute pro chat:

| Etapa Squads original | PayBot |
|---|---|
| Login no app desktop | Comando `/pay` no Telegram |
| Procurar proposta | Notificação push no chat |
| Aprovar pelo desktop | Botão "✅ Aprovar" → Phantom mobile |
| Esperar execução | Auto-executa, manda comprovante no chat |

A wallet privada nunca sai do Phantom. PayBot apenas pré-monta a transação e patrocina a fee de rede pra UX.

## Usuários-alvo

| Persona | Caso de uso |
|---|---|
| **Treasury operator** de DAO | Faz folha de pagamento mensal em USDC pros contratados |
| **Co-signatário** de multisig | Recebe propostas e aprova pelo celular sem abrir laptop |
| **Time remoto crypto-native** | Multisig 2-de-3 de fundadores aprovando despesas operacionais |

Não é pra: usuário individual sem multisig, custódia institucional regulada (Fireblocks etc), pagamentos fiat.

## Comandos do bot

Implementação em [packages/core/src/command-parser.ts](../packages/core/src/command-parser.ts).

| Comando | Estado | Descrição |
|---|---|---|
| `/start` | ✅ | Mensagem de boas-vindas |
| `/help` | ✅ | Lista de comandos com exemplos |
| `/link` | ✅ | Inicia vinculação da wallet via assinatura de nonce |
| `/pay <valor> <token> <para> <@nick\|pubkey> [memo "..."]` | ✅ | Propõe pagamento |
| `/balance` | 🟡 stub | Mostra wallet linkada — saldo USDC do vault TBD |
| `/contacts` | 🟡 stub | Lista contatos da DAO |
| `/addcontact <nick> <pubkey>` | 🟡 stub | Adiciona contato no address book |

### Sintaxe `/pay` aceita

```
/pay 500 USDC para @joao
/pay 500 USDC @joao
/pay 100 to GxQs1abc...x9
/pay 50 USDC @joao memo "consulting april"
/pay 50,5 USDC @joao         # vírgula vira ponto
```

Tokens aceitos no MVP: `USDC` apenas. `SOL` é rejeitado com erro educado.

Destinatário pode ser:
- `@nickname` — resolve via tabela `contacts` da DAO
- pubkey base58 (32–44 chars validados via `PublicKey` constructor)
- nickname sem `@` (fallback — o parser tenta como nickname)

## Mensagens-chave (UX)

### Proposta criada (volta pro proponente)
```
✅ Proposta criada!
Aguardando assinaturas dos outros membros.

🔗 Ver no Squads
```

### Notificação pra co-signatário
```
💸 *Nova proposta de pagamento*

*500 USDC* → @joao
Proposto por: Maria
📝 _consulting april_

_DAO: Acme DAO_

[✅ Aprovar]  [❌ Rejeitar]
```

### Após clicar Aprovar
```
📱 Abra no celular pra aprovar:
[Assinar com Phantom]

_Self-custody: você assina, a gente nunca toca na sua chave._
```

### Após execução (edita a mensagem original)
```
✅ *Pagamento executado!*
🔗 Ver onchain
```

## Restrições do MVP

- Devnet apenas — RPC e USDC mint hardcoded
- USDC apenas
- Telegram apenas (WhatsApp adapter existe mas não está testado)
- 1 DAO por instância na demo (multitenancy existe no schema, falta UX)
- Sem rate limiting, sem spending limits, sem batch payments

Detalhes do que está fora de escopo em [08-roadmap.md](08-roadmap.md).

## Tracks da submissão

- **Public Goods** — AGPL-3.0, sem token, sem rent extraction
- **Main track** — concorre com produtos pra acelerador

Critérios inferidos no [docs/SUBMISSION.md](../docs/SUBMISSION.md): problem-solution fit, profundidade técnica (multisig + self-custody), produto funcional end-to-end, demo de 3 minutos.
