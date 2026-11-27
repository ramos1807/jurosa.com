# JURO.SA v1.0.8 — Troca de Cheques + Empréstimos (Offline)

## Visão
App mobile completo para gestão de troca de cheques, empréstimos e caixa. Uso pessoal, **100% offline** (sem servidor, sem login). Dados ficam no próprio dispositivo via AsyncStorage.

## Escopo
- 🧮 Troca de cheques (cálculo simples/composto, mensal/diário)
- 🏦 Empréstimos em dinheiro (principal, prazo, taxa, amortizar, prorrogar, receber juros)
- 💸 Despesas (fixas, variáveis, parcelas recorrentes)
- 📝 Notas / lembretes (coloridas, fixáveis)
- 💰 Movimentos de caixa (aporte, retirada, despesas)
- 📊 Painel consolidado: saldo disponível, patrimônio total, capital na rua, juros total, devedores
- 📋 Dívidas pagas, Juros do mês, Tabela de juros, Relatórios
- 📄 PDF + compartilhar WhatsApp
- 💾 Backup/restaurar JSON (via botão ☁️ no Painel)
- 🧡 Tema laranja vibrante (#FF6B35), fontes aumentadas
- 🪙 Logo/ícone/splash: logo dourada "$ GR" enviada pelo usuário (originais Juro.SA salvos em *.jurosa.bak.png)
- Nome do app: "GR" (app.json name; slug inalterado). Recibos PDF, WhatsApp, Painel, backup e prompt de digital usam "GR".
- Recibos PDF (cheque, proposta, empréstimo) mostram a logo dourada GR no topo (base64 em src/lib/receiptLogo.ts, funciona offline).
- Teclado: folhas Nova despesa, Editar valor (despesa), Nota, Aporte/Retirada/Despesa do Painel e Novo/Editar Cliente sobem acima do teclado (KeyboardAvoidingView do keyboard-controller + Modal statusBarTranslucent).
- Histórico do cliente (/cliente/[id], toque no card em Clientes): total devido (cheques abertos + capital e juros de empréstimos abertos), juros pagos, juros a receber, lista de empréstimos e cheques com status; toque abre o detalhe. Botão WhatsApp se tiver telefone. localdb.clienteHistorico (casa por client_id ou pelo nome, se a operação não tiver client_id).
- No histórico: "Cobrar no WhatsApp" (mensagem pronta com total devido, VENCIDOS com dias de atraso e A VENCER; vai pro número do cliente) e "Extrato PDF" (logo GR, resumo, tabelas de empréstimos e cheques; compartilha pelo menu do celular; no navegador abre em nova aba).
- Juros de atraso (mora): localdb.moraSobre (mesma taxa/período/tipo da operação × dias de atraso). Entra no total devido do histórico, na cobrança ("X dias em atraso", valor original, juros de atraso, "Valor para hoje (data)") e no extrato (quadro Juros de atraso + colunas Atraso/Deve). Devedores/Painel ainda não somam mora.
- Painel card "ESTE MÊS · CAIXA": juros recebidos no mês, despesas pagas no mês, resultado. Tela /resumo-mensal guarda cada mês separado (resumoMensalCalc: cheque recebido = juros no mês do recebimento; juros pagos/renovações pagas no mês do pagamento; despesas pagas no mês do pagamento).
- Gráfico do caixa (src/components/CaixaChart.tsx) no topo de /resumo-mensal: barras lado a lado dos últimos 12 meses (verde = juros recebidos, vermelho = despesas) e totais +/−/=.
- Renovação "+1 mês" (antes "+30 dias") em cheques e empréstimos: novo vencimento = mesmo dia do mês seguinte (25/12/2026 → 25/01/2027; 31/01 → 28/02). +15 dias continua somando dias. localdb.shiftVencimento; desfazer usa a diferença real anterior→novo (unshiftVencimento). Juros do período continuam = 1 mês de taxa.
- Painel (dashboard): saldo disponível agora soma juros de cheque pagos em dinheiro (ch.juros_pago: renovação paga/receber juros) e amortizações de cheque. "Juros total → ✓ Recebido" soma juros de cheques recebidos + juros de cheque pagos + juros de empréstimo pagos. Juros total inclui juros de renovações (cheque e empréstimo); a receber inclui juros pendentes de renovação. Capital na rua mostra só cheques em aberto (líquido) + principal de empréstimos abertos.
- Relatório do mês em PDF: botão "PDF" em cada mês de /resumo-mensal (logo GR, totais, tabela de juros recebidos com cliente/origem e de despesas pagas). resumoMensalCalc agora guarda itens_juros/itens_despesas. Compartilhamento centralizado em src/lib/pdfShare.ts (usado também no extrato do cliente).

## Regras recentes
- Despesa não paga com vencimento HOJE fica amarela (badge "VENCE HOJE"); vencida = vermelha.
- Despesas Parcelado/Fixo criam N itens com serie_id; "Apagar esta + futuras" funciona em qualquer item da série.
- Juros do mês = juros de cheques + empréstimos feitos no mês + renovações pagas no mês (sem contar em dobro). Tela Juros por Mês guarda o histórico mês a mês.
- Versão app.json: 1.0.8
- Teclado: formulário Novo Empréstimo rola até o campo (KeyboardAwareScrollView); folhas Editar/Amortizar sobem acima do teclado (KeyboardAvoidingView).
- PIN de 4 dígitos (tela /seguranca, botão 🔒 no Painel): pede ao abrir e após 5 min fora; digital/rosto opcional (só APK); sem recuperação. Hash SHA-256+sal no SecureStore. Trava é um Modal (fica por cima de outras janelas).
- Gráfico de barras dos últimos 12 meses (cheques roxo + empréstimos laranja) no topo da tela Juros por Mês.

## Arquitetura
- Todas as rotas da API antiga agora delegam para `src/lib/localdb.ts` (AsyncStorage)
- Telas antigas que ainda usam `fetch("/api/movimentos")` ou `fetch("/api/notas")` passam por `src/lib/offline-fetch-shim.ts` que redireciona pro localdb
- Sem servidor, sem CORS, sem autenticação

## Tech
- Expo Router SDK 54
- @react-native-async-storage/async-storage (DB)
- expo-print + expo-sharing (PDF + WhatsApp)
- expo-document-picker + expo-file-system/legacy (Import backup)

## Coleções no AsyncStorage
- `jurosa.clients.v1`
- `jurosa.operations.v1` (cheques)
- `jurosa.emprestimos.v1`
- `jurosa.despesas.v1`
- `jurosa.notas.v1`
- `jurosa.movimentos.v1`

## Deploy
APK/AAB gerado via Emergent Publish para instalar direto no Android. Backend deployed é desnecessário — pode ser desligado para economizar créditos.

## Extrato de juros recebidos (iteração 39)
- Tela /juros-recebidos: abas "Por mês" (navegação de mês, total, resumo por cliente, lançamentos) e "Por cliente" (busca, total geral, juros mês a mês).
- Botão PDF gera extrato (mês ou cliente) e abre o compartilhar (WhatsApp); no navegador abre nova aba.
