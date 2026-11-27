() => {
 // Seed for /juros-recebidos extrato (iteration_39). Fixed dates Sep/Oct/Nov 2026.
 const now=new Date().toISOString();
 localStorage.clear();
 localStorage.setItem('jurosa.clients.v1', JSON.stringify([
  {id:'TEST_cA',nome:'TEST_Ana',created_at:now},
  {id:'TEST_cB',nome:'TEST_Bruno',created_at:now},
  {id:'TEST_cC',nome:'TEST_Caio & <Cia>',created_at:now}
 ]));
 const emp=(id,cid,cn,v,pg,extra)=>Object.assign({id,client_id:cid,client_name:cn,valor_principal:v,taxa:10,periodo_taxa:'mensal',tipo_juros:'simples',data_emprestimo:'2026-08-01',prazo_dias:30,data_vencimento:'2026-12-20',juros_total:v*0.1,valor_total:v*1.1,status:'aberto',created_at:now,juros_pago:pg.reduce((a,p)=>a+p.valor,0),juros_pendente:0,juros_pagamentos:pg,amortizacoes:[]},extra||{});
 localStorage.setItem('jurosa.emprestimos.v1', JSON.stringify([
  emp('TEST_eA','TEST_cA','TEST_Ana',1000,[
   {tipo:'juros',valor:100,data:'2026-11-05'},
   {tipo:'rolagem',valor:50,pagar_agora:true,data:'2026-10-10'},
   {tipo:'rolagem',valor:70,pagar_agora:false,data:'2026-11-06'},
   {tipo:'juros',valor:25.5,data:'2026-09-15'}]),
  emp('TEST_eB','TEST_cB','TEST_Bruno',2000,[
   {tipo:'juros',valor:200,data:'2026-11-10'},
   {tipo:'quitacao',valor:80,data:'2026-10-20'}])
 ]));
 localStorage.setItem('jurosa.operations.v1', JSON.stringify([
  {id:'TEST_o1',client_id:'TEST_cC',client_name:'TEST_Caio & <Cia>',tipo_juros:'simples',taxa:5,periodo_taxa:'mensal',data_operacao:'2026-09-20',total_bruto:1500,total_juros:60,total_liquido:1440,dias_medio:30,created_at:now,
   cheques:[
    {numero:'901',banco:'Itau',valor:1000,juros:40,vencimento:'2026-11-12',recebido:true,data_recebimento:'2026-11-12'},
    {numero:'902',banco:'BB',valor:500,juros:20,vencimento:'2026-12-12',recebido:false,juros_pagamentos:[{tipo:'juros',valor:15,data:'2026-10-03'}]}
   ]}
 ]));
 localStorage.setItem('jurosa.movimentos.v1', JSON.stringify([{id:'TEST_m1',tipo:'aporte',valor:10000,data:'2026-08-01',created_at:now}]));
 return 'ok';
}
