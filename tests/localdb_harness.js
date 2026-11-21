// Unit harness for offline localdb.ts (cheque payment flows, dividas, import validation).
// Run: node /app/tests/localdb_harness.js
const fs = require("fs");
const path = require("path");
const Module = require("module");
const { transform } = require("/app/frontend/node_modules/sucrase");

// In-memory AsyncStorage mock
const store = {};
const AsyncStorage = {
  getItem: async (k) => (k in store ? store[k] : null),
  setItem: async (k, v) => { store[k] = v; },
  removeItem: async (k) => { delete store[k]; },
  multiRemove: async (ks) => ks.forEach((k) => delete store[k]),
};
const origLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req === "@react-native-async-storage/async-storage") return { __esModule: true, default: AsyncStorage };
  return origLoad.call(this, req, ...rest);
};
const src = fs.readFileSync("/app/frontend/src/lib/localdb.ts", "utf8");
const out = transform(src, { transforms: ["typescript", "imports"] }).code;
const m = new Module("/app/frontend/src/lib/localdb.js");
m.paths = Module._nodeModulePaths("/app/frontend/src/lib");
m._compile(out, "/app/frontend/src/lib/localdb.js");
const { localdb } = m.exports;

let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log("PASS", name); } else { fail++; console.log("FAIL", name, extra); }
};
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; };

(async () => {
  const c = await localdb.createClient({ nome: "TEST_Unit" });
  const op = await localdb.createOperation({
    client_id: c.id, client_name: c.nome, taxa: 5, tipo_juros: "simples", periodo_taxa: "mensal",
    cheques: [{ valor: 500, vencimento: addDays(30) }, { valor: 500, vencimento: addDays(60) }, { valor: 300, vencimento: addDays(-5) }],
  });
  check("createOperation totals", op.total_bruto === 1300, JSON.stringify(op));

  let d = await localdb.dividas();
  check("dividas qtd=3", d.qtd === 3, d.qtd);
  check("dividas total_aberto=1300", d.total_aberto === 1300, d.total_aberto);
  check("dividas total_vencido=300", d.total_vencido === 300, d.total_vencido);
  check("dividas sorted by vencimento", d.items[0].valor === 300);
  check("dividas ids unique", new Set(d.items.map((i) => i.id)).size === d.items.length);

  // receberCheque (Na data)
  let o = await localdb.receberCheque(op.id, 0);
  check("receberCheque marks recebido", o.cheques[0].recebido === true && !!o.cheques[0].data_recebimento);
  let dash = await localdb.dashboard();
  check("dashboard recebidos_face=500", dash.cheques_recebidos_face === 500, dash.cheques_recebidos_face);
  check("dashboard aberto_face=800", dash.cheques_aberto_face === 800, dash.cheques_aberto_face);
  d = await localdb.dividas();
  check("dividas excludes received (qtd=2)", d.qtd === 2, d.qtd);
  const pagas = await localdb.dividasPagas();
  check("dividasPagas qtd=1", pagas.qtd === 1, pagas.qtd);
  const dev = await localdb.devedores();
  check("devedores total=800", dev.total_devedores === 800, dev.total_devedores);
  const jm = await localdb.jurosPorMes();
  check("jurosPorMes has 1 month", jm.meses.length === 1, JSON.stringify(jm.meses.map((x) => x.mes)));

  // receberJurosCheque partial
  o = await localdb.receberJurosCheque(op.id, 1, 10);
  check("receberJurosCheque juros_pago=10", o.cheques[1].juros_pago === 10, o.cheques[1].juros_pago);
  o = await localdb.deletePagamentoCheque(op.id, 1, 0);
  check("deletePagamentoCheque reverts juros_pago", o.cheques[1].juros_pago === 0);

  // prorrogar sem pagar: should go to juros_pendente (UI expects juros_pendente + tipo 'rolagem')
  const vencAntes = o.cheques[1].vencimento;
  const jurosAntes = o.cheques[1].juros;
  const liqAntes = o.total_liquido;
  o = await localdb.prorrogarCheque(op.id, 1, 30, false);
  const p = o.cheques[1].juros_pagamentos.slice(-1)[0];
  check("prorrogar advances vencimento", o.cheques[1].vencimento !== vencAntes);
  check("prorrogar no-final sets juros_pendente (UI reads it)", (o.cheques[1].juros_pendente || 0) > 0, `juros_pendente=${o.cheques[1].juros_pendente} juros ${jurosAntes}->${o.cheques[1].juros}`);
  check("prorrogar entry tipo 'rolagem' with vencimento_anterior/novo/pagar_agora (UI reads it)", p.tipo === "rolagem" && p.vencimento_anterior && p.vencimento_novo && "pagar_agora" in p, JSON.stringify(p));
  check("prorrogar does not change op.total_liquido (already paid to client)", o.total_liquido === liqAntes, `${liqAntes} -> ${o.total_liquido}`);
  o = await localdb.deletePagamentoCheque(op.id, 1, o.cheques[1].juros_pagamentos.length - 1);
  check("deleting prorrogação reverts vencimento", o.cheques[1].vencimento === vencAntes, `${vencAntes} vs ${o.cheques[1].vencimento}`);
  check("deleting prorrogação reverts juros", o.cheques[1].juros === jurosAntes, `${jurosAntes} vs ${o.cheques[1].juros}`);

  // amortizar
  const jurosCh1 = o.cheques[1].juros;
  o = await localdb.amortizarCheque(op.id, 1, 100);
  check("amortizar reduces valor to 400", o.cheques[1].valor === 400, o.cheques[1].valor);
  check("amortizar recalculates juros on new face (UI message claims so)", o.cheques[1].juros !== jurosCh1, `juros stays ${o.cheques[1].juros}`);
  o = await localdb.deleteAmortizacaoCheque(op.id, 1, 0);
  check("deleteAmortizacao restores valor 500", o.cheques[1].valor === 500, o.cheques[1].valor);
  o = await localdb.amortizarCheque(op.id, 2, 300);
  check("full amortization marks recebido", o.cheques[2].recebido === true);

  // antecipado
  const op2 = await localdb.createOperation({ client_name: "TEST_Ant", taxa: 5, tipo_juros: "simples", periodo_taxa: "mensal", cheques: [{ valor: 1000, vencimento: addDays(60) }] });
  o = await localdb.quitarChequeAntecipado(op2.id, 0);
  check("antecipado marks recebido + flag", o.cheques[0].recebido && o.cheques[0].antecipado);

  // import validation
  const snapshot = JSON.stringify(store);
  let threw = false;
  try { await localdb.importAll({ foo: 1 }); } catch { threw = true; }
  check("importAll rejects {foo:1}", threw && JSON.stringify(store) === snapshot);
  threw = false;
  try { await localdb.importAll(null); } catch { threw = true; }
  check("importAll rejects null", threw);
  threw = false;
  try { await localdb.importAll({ clients: [1, 2, 3] }); } catch { threw = true; }
  const clientsAfter = JSON.parse(store["jurosa.clients.v1"] || "[]");
  const opsAfter = JSON.parse(store["jurosa.operations.v1"] || "[]");
  check("importAll {clients:[1,2,3]} must not wipe existing data", threw || (clientsAfter.length > 0 && opsAfter.length > 0), `threw=${threw} clients=${clientsAfter.length} ops=${opsAfter.length}`);

  console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
})().catch((e) => { console.error("HARNESS ERROR", e); process.exit(1); });
