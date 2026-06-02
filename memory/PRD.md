# JUROS — Troca de Cheques

Mobile app (Expo / React Native + FastAPI + MongoDB) for Brazilian check discounting (troca de cheques) with live interest calculation.

## Core features
- **Painel (Dashboard)** — totals operated, interest earned, monthly stats, client count.
- **Nova Operação** — multi-cheque calculator. Live calculation of days from operation date to vencimento, simple OR compound interest, monthly OR daily rate. Each cheque shows days, juros and líquido inline. Footer shows running total bruto/juros/líquido.
- **Clientes** — register/list/delete clients (nome, CPF, telefone) with masked inputs.
- **Histórico** — list of past operations sorted by date. Tap to open receipt detail with share (native Share API) and delete.
- **Operação detail / Recibo** — full breakdown per cheque, share as text.

## Interest math (server-side `/api/calc`)
- Days = `vencimento - data_operacao` (clamped >= 0)
- Monthly rate, simples: `valor * taxa * (dias/30)`
- Monthly rate, composto: `valor * ((1+taxa)^(dias/30) - 1)`
- Daily rate, simples: `valor * taxa * dias`
- Daily rate, composto: `valor * ((1+taxa)^dias - 1)`
- Líquido = valor − juros

## API
| Method | Path | Purpose |
|---|---|---|
| GET | /api/ | health |
| POST | /api/calc | live preview (no persistence) |
| GET/POST | /api/clients | list / create |
| DELETE | /api/clients/{id} | delete |
| GET/POST | /api/operations | list / create |
| GET | /api/operations/{id} | get by id |
| DELETE | /api/operations/{id} | delete |
| GET | /api/dashboard | aggregated stats |

## Tech
- Backend: FastAPI + Motor (async MongoDB). All routes prefixed `/api`. UUID ids (no Mongo `_id` leakage).
- Frontend: Expo Router (tabs + dynamic route), Ionicons, dark theme green accents, monospace numerics, BRL formatting.
- No external integrations / no auth.
