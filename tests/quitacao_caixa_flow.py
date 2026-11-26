# Playwright snippet (browser_automation tool, http://localhost:3000, 390x844) — Quitação lança juros no caixa
# Seed: juros_hoje_seed.js + aporte 10000. Expected (hoje relative): L1 4.110, L2 3.300, L3 4.010.
# BEFORE: saldo 1.100 | Juros total 900 (Recebido 100 / A receber 800)
# Quitar L1 -> saldo 5.210, Recebido 1.210, A receber 500, Total 1.710; Reabrir -> back to BEFORE
# Quitar L2 -> saldo 4.400, Recebido 400, Total 900; Quitar L3 -> +4.010
import asyncio
await page.set_viewport_size({"width": 390, "height": 844})
page.on("dialog", lambda d: asyncio.ensure_future(d.accept()))
await page.wait_for_timeout(2500)
await page.evaluate(open('/app/tests/juros_hoje_seed.js').read())
await page.evaluate("""() => localStorage.setItem('jurosa.movimentos.v1', JSON.stringify([{id:'TEST_m1',tipo:'aporte',valor:10000,data:'2026-01-01',created_at:new Date().toISOString()}]))""")
for eid in ["L1"]:
    await page.goto(f"http://localhost:3000/emprestimo/{eid}", wait_until="networkidle")
    await page.wait_for_selector('[data-testid="emp-toggle"]', timeout=20000)
    await page.click('[data-testid="emp-toggle"]', force=True)
    await page.wait_for_timeout(2000)
await page.goto("http://localhost:3000/", wait_until="networkidle")
await page.wait_for_selector('[data-testid="saldo-disponivel"]', timeout=20000)
print(await page.inner_text('[data-testid="saldo-disponivel"]'))
print(await page.inner_text('[data-testid="card-juros-consolidado"]'))
# iteration_37 edge: L2.juros_pendente=50 + juros_pagamentos=[{tipo:'rolagem',valor:50,pagar_agora:false}]
# BEFORE: saldo 1.100 | Total 950 (100/850) + mora warning 50 -> quitar L2: saldo 4.450, Total 950 (450/500), warning gone
# Reabrir L2 -> juros_pendente 50 restored, Painel back to BEFORE. Known open: Juros por Mês Nov 400 (should be 350), total 1.000 vs 950
