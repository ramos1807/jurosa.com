# JUROS — Troca de Cheques & Empréstimos

Mobile app (Expo / React Native + FastAPI + MongoDB) para serviços de factoring no Brasil: troca/desconto de cheques e empréstimos curtos, com cálculo de juros e prazos em tempo real e posição financeira consolidada da empresa.

## Funcionalidades principais

### Painel (Dashboard)
Visão consolidada da operação:
- **Capital emprestado (líquido)** — líquido pago em trocas de cheques + principal de empréstimos.
- **Saldo a receber** — face dos cheques + saldo de empréstimos abertos (principal + juros).
- **Resultado líquido da empresa** = Juros recebidos − Despesas.
- **Juros recebidos / a receber / Despesas** — breakdown.
- Cartões separados para Cheques, Empréstimos e Mês corrente.

### Cheques (Troca)
- Múltiplos cheques numa única operação com botão tracejado "Adicionar mais um cheque".
- Toggle Simples/Composto e Mensal/Diária. Data da operação configurável.
- Campo de **Despesa** opcional (somada às despesas da empresa).
- "Resumo da Operação" final mostra:
  - Total dos cheques **sem juros** (face value)
  - Juros aplicados
  - Despesa (se houver)
  - **Valor a pagar ao cliente (com juros descontado)** — em destaque verde

### Empréstimo (novo)
- Aba dedicada com lista (status aberto/quitado) + resumo de capital e a receber.
- Formulário: valor, prazo em dias, taxa, tipo de juros (simples/composto), período (mensal/diária), despesa, observações.
- Simulação em tempo real: **Valor sem juros**, **Juros**, **Valor a receber no vencimento (com juros)** + data de vencimento.
- Tela de detalhe: cabeçalho colorido por status, ações **Marcar como Quitado / Reabrir**, compartilhar recibo, excluir.

### Clientes & Histórico
- CRUD de clientes com máscaras CPF/telefone, picker reutilizado nas operações.
- Histórico de operações de cheques com badge SIMPLES/COMPOSTO; detalhe com share/excluir.

## Cálculo de juros (server-side `/api/calc` e `/api/emprestimos/calc`)
- `dias = max(0, vencimento − data_operacao)`
- Mensal simples: `valor · taxa · (dias/30)`
- Mensal composto: `valor · ((1+taxa)^(dias/30) − 1)`
- Diária simples: `valor · taxa · dias`
- Diária composto: `valor · ((1+taxa)^dias − 1)`
- Cheques: líquido = bruto − juros.  Empréstimo: total = principal + juros.

## API
| Método | Path | Propósito |
|---|---|---|
| GET | /api/ | health |
| POST | /api/calc | preview cheques |
| GET/POST/DELETE | /api/clients | CRUD clientes |
| GET/POST/DELETE | /api/operations | CRUD operações de cheques |
| GET | /api/operations/{id} | detalhe |
| POST | /api/emprestimos/calc | simulação |
| GET/POST/DELETE | /api/emprestimos | CRUD empréstimos |
| GET | /api/emprestimos/{id} | detalhe |
| POST | /api/emprestimos/{id}/quitar | marca como pago |
| POST | /api/emprestimos/{id}/reabrir | volta a aberto |
| GET | /api/dashboard | métricas consolidadas |

## Tech
Backend: FastAPI + Motor (async MongoDB), UUID, sem leak de `_id`. Frontend: Expo Router SDK 54, Ionicons, tema dark com **laranja vibrante (#FF6B35)**, monospace para valores, BRL (R$ 1.234,56). Autenticação JWT + Google OAuth (Emergent-managed). Google Play Billing (IAP) para assinatura Premium.

## Deploy
- **Mobile:** Google Play Console (Teste Interno + Teste Fechado ativos, v1.0.7).
- **Web:** Vercel — `https://jurosa-com.vercel.app` (auto-deploy via GitHub push).
- **Backend:** Emergent preview — `https://mobile-forge-381.preview.emergentagent.com`.
- **Domínio próprio pendente:** `jurosa.com.br` (usuário vai registrar no Registro.br).

## CORS
Backend aceita `*.vercel.app`, `*.netlify.app`, `*.emergentagent.com`, `jurosa.com.br`, `localhost` e schemes nativos (`capacitor://`, `file://`). Ver `server.py:2823-2837`.
