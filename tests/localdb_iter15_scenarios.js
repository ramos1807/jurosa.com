// Iteration 15 scenario harness: prorrogar/rolagem undo, amortizar vs dashboard, importAll validation.
// Run: node /app/tests/localdb_iter15_scenarios.js
const fs = require("fs");
const Module = require("module");
const { transform } = require("/app/frontend/node_modules/sucrase");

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
const check = (name, cond, extra = "") => { if (cond) { pass++; console.log("PASS", name); } else { fail++; console.log("FAIL", name, extra); } };
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; };
const totalAReceber = (op) => { let t = 0; op.cheques.forEach((c) => { if (!c.recebido) t += (c.valor || 0) + (c.juros_pendente || 0); }); return Math.round(t * 100) / 100; };

(async () => {
  const c = await localdb.createClient({ nome: "TEST_Iter15" });
  const op = await localdb.createOperation({ client_id: c.id, client_name: "nickname", taxa: 5, tipo_juros: "simples", periodo_taxa: "mensal", cheques: [{ valor: 500, vencimento: addDays(30) }] });
  check("client_name canonical from client_id", op.client_name === "TEST_Iter15", op.client_name);
  check("juros 25 on 500/30d/5%", op.cheques[0].juros === 25, op.cheques[0].juros);
  const venc0 = op.cheques[0].vencimento;
  const totals0 = JSON.stringify([op.total_bruto, op.total_juros, op.total_liquido]);

  // Prorrogar 30d pagar no final
  let o = await localdb.prorrogarCheque(op.id, 0, 30, false);
  check("rolagem no-final juros_pendente=25", o.cheques[0].juros_pendente === 25, o.cheques[0].juros_pendente);
  check("rolagem no-final ch.juros unchanged", o.cheques[0].juros === 25, o.cheques[0].juros);
  check("rolagem op totals unchanged", JSON.stringify([o.total_bruto, o.total_juros, o.total_liquido]) === totals0);
  check("TOTAL A RECEBER = 525", totalAReceber(o) === 525, totalAReceber(o));
  check("vencimento +30d", o.cheques[0].vencimento === addDays(60), `${o.cheques[0].vencimento} vs ${addDays(60)}`);
  let dash = await localdb.dashboard();
  check("dashboard operado stays 500 after rolagem", dash.cheques_operado === 500, dash.cheques_operado);
  o = await localdb.deletePagamentoCheque(op.id, 0, 0);
  check("undo rolagem: vencimento restored", o.cheques[0].vencimento === venc0, o.cheques[0].vencimento);
  check("undo rolagem: juros_pendente 0", o.cheques[0].juros_pendente === 0, o.cheques[0].juros_pendente);
  check("undo rolagem: history empty", o.cheques[0].juros_pagamentos.length === 0);

  // Prorrogar 15d pagar agora + undo
  o = await localdb.prorrogarCheque(op.id, 0, 15, true);
  check("rolagem pagar agora juros_pago=12.5", o.cheques[0].juros_pago === 12.5, o.cheques[0].juros_pago);
  check("rolagem pagar agora pendente 0", (o.cheques[0].juros_pendente || 0) === 0);
  o = await localdb.deletePagamentoCheque(op.id, 0, 0);
  check("undo pagar-agora: juros_pago 0 + venc restored", o.cheques[0].juros_pago === 0 && o.cheques[0].vencimento === venc0);

  // Two stacked rolagens, undo the first (older) one
  o = await localdb.prorrogarCheque(op.id, 0, 30, false);
  o = await localdb.prorrogarCheque(op.id, 0, 30, false);
  o = await localdb.deletePagamentoCheque(op.id, 0, 0);
  check("stacked: undo older rolagem leaves consistent vencimento (+30d)", o.cheques[0].vencimento === addDays(60), `got ${o.cheques[0].vencimento}, expected ${addDays(60)}`);
  o = await localdb.deletePagamentoCheque(op.id, 0, 0);

  // Amortizar 200
  o = await localdb.amortizarCheque(op.id, 0, 200);
  check("amortizar valor=300", o.cheques[0].valor === 300, o.cheques[0].valor);
  dash = await localdb.dashboard();
  check("dashboard operado stays 500 after amortizar", dash.cheques_operado === 500, dash.cheques_operado);
  check("dashboard capital na rua = 300", dash.cheques_aberto_face === 300, dash.cheques_aberto_face);
  o = await localdb.deleteAmortizacaoCheque(op.id, 0, 0);
  check("delete amortizacao valor=500", o.cheques[0].valor === 500, o.cheques[0].valor);
  dash = await localdb.dashboard();
  check("dashboard capital na rua = 500 after undo", dash.cheques_aberto_face === 500);

  // Import validation
  const snap = JSON.stringify(store);
  let err = null;
  try { await localdb.importAll({ clients: [1, 2, 3] }); } catch (e) { err = e; }
  check("import {clients:[1,2,3]} throws", !!err, err && err.message);
  check("import {clients:[1,2,3]} no wipe", JSON.stringify(store) === snap);
  err = null;
  try { await localdb.importAll({ operations: [{ foo: 1 }] }); } catch (e) { err = e; }
  check("import invalid operations throws + no wipe", !!err && JSON.stringify(store) === snap);
  const r = await localdb.importAll({ clients: [{ id: "x", nome: "X" }] });
  const cl = JSON.parse(store["jurosa.clients.v1"]);
  const ops = JSON.parse(store["jurosa.operations.v1"]);
  check("import {clients:[X]} sets clients=[X]", cl.length === 1 && cl[0].nome === "X" && r.clients === 1, JSON.stringify(cl));
  check("import clients-only keeps operations", ops.length === 1, ops.length);
  err = null;
  try { await localdb.importAll({ clients: [] }); } catch (e) { err = e; }
  const cl2 = JSON.parse(store["jurosa.clients.v1"]);
  console.log(`INFO import {clients:[]} -> threw=${!!err}, clients now=${cl2.length}`);

  console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
})().catch((e) => { console.error("HARNESS ERROR", e); process.exit(1); });
