# JURO.SA — Troca de Cheques (Offline)

## Visão
App mobile para calcular e controlar troca de cheques. Uso pessoal, 100% offline (sem servidor, sem login). Dados ficam no próprio dispositivo via AsyncStorage.

## Escopo atual
- 🧮 Cálculo de juros (simples/composto, mensal/diário) na troca de cheques
- 📝 Cadastro simples de clientes (auto-cadastra ao digitar um nome novo)
- 📋 Lista de operações (histórico)
- 🔁 Marcar cheques como recebido/devolvido
- 💸 Receber juros parcial, amortizar capital, prorrogar vencimento, quitação antecipada
- 📄 Gerar PDF e compartilhar via WhatsApp (mobile)
- 📊 Painel com métricas de cheques (operado, capital na rua, juros total, recebidos)
- 💾 Backup/restaurar (exportar JSON e re-importar)
- 🧡 Identidade visual: laranja vibrante (#FF6B35)

## Fora do escopo (removido)
- Autenticação / login / Google OAuth
- Backend / API / banco MongoDB
- Empréstimos (valor em dinheiro com prazo)
- Despesas, notas, movimentos de caixa, relatórios multi-usuário
- Assinatura Premium / IAP
- Multi-tenant SaaS

## Tech
Frontend: Expo Router SDK 54, React Native, @react-native-async-storage, expo-print, expo-sharing, expo-document-picker, expo-file-system/legacy. Tema laranja vibrante (#FF6B35). Cheques armazenados em `jurosa.operations.v1`, clientes em `jurosa.clients.v1`.

## Deploy
- **Android (APK/AAB):** gerado pela Emergent via Publish → Google Play Console.
- **Web (opcional):** exporta pra Vercel se quiser.
- **Backend:** removido — não existe mais.

## Dados históricos
Os dados antigos (33 clientes + 74 empréstimos) do backend anterior `minimal-hello-8` NÃO foram migrados (indisponíveis). O usuário tem opção de digitar manualmente ou importar via JSON se o suporte Emergent recuperá-los.
