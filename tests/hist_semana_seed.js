() => {
 // iteration_38 seed: hist_seed.js + contracts due today / in 1-7 days / 8 days, plus loan & cheque history types
 const d=(n)=>{const x=new Date();x.setHours(0,0,0,0);x.setDate(x.getDate()+n);const p=v=>String(v).padStart(2,'0');return x.getFullYear()+'-'+p(x.getMonth()+1)+'-'+p(x.getDate());};
 const now=new Date().toISOString();
 localStorage.clear();
 localStorage.setItem('jurosa.clients.v1', JSON.stringify([{id:'TEST_c1',nome:'TEST_Cli',telefone:'(11) 99999-8888',created_at:now},{id:'TEST_c2',nome:'TEST_Outro',created_at:now}]));
 const emp=(id,cid,cn,v,t,venc,jt,extra)=>Object.assign({id,client_id:cid,client_name:cn,valor_principal:v,taxa:t,periodo_taxa:'mensal',tipo_juros:'simples',data_emprestimo:d(-60),prazo_dias:30,data_vencimento:venc,juros_total:jt,valor_total:v+jt,status:'aberto',created_at:now,juros_pago:0,juros_pendente:0,juros_pagamentos:[],amortizacoes:[]},extra||{});
 localStorage.setItem('jurosa.emprestimos.v1', JSON.stringify([
  emp('TEST_eA','TEST_c1','TEST_Cli',1000,5,d(20),50),
  emp('TEST_eB','TEST_c1','TEST_Cli',2000,10,d(-30),200),
  emp('TEST_eC','TEST_c1','TEST_Cli',1000,5,d(20),50,{juros_pago:50,juros_pendente:30,juros_pagamentos:[{tipo:'juros',valor:20,data:d(-5)},{tipo:'rolagem',valor:30,pagar_agora:true,data:d(-5)},{tipo:'rolagem',valor:30,pagar_agora:false,data:d(-5)}]}),
  emp('TEST_eQ','TEST_c2','TEST_Outro',700,5,d(-10),35,{status:'quitado',data_quitacao:d(-2),juros_pago:35}),
  emp('TEST_eH','TEST_c2','TEST_Outro',1000,5,d(0),50,{data_emprestimo:d(-30)}),
  emp('TEST_eS','TEST_c2','TEST_Outro',1000,5,d(3),50,{data_emprestimo:d(-27)}),
  emp('TEST_eL','TEST_c1','TEST_Cli',3000,10,d(30),300,{data_emprestimo:d(-20),prazo_dias:60,juros_pago:400,juros_pendente:50,juros_pagamentos:[
    {tipo:'juros',valor:100,data:d(-10)},
    {tipo:'rolagem',pagar_agora:true,valor:300,dias:30,data:d(-8)},
    {tipo:'rolagem',pagar_agora:false,valor:50,dias:30,data:d(-6)},
    {tipo:'quitacao',valor:350,data:d(-1)}]})
 ]));
 const op=(id,cid,cn,taxa,per,ch)=>({id,client_id:cid,client_name:cn,cheques:ch,tipo_juros:'simples',taxa,periodo_taxa:per,data_operacao:d(-40),total_bruto:ch.reduce((a,c)=>a+c.valor,0),total_juros:ch.reduce((a,c)=>a+c.juros,0),total_liquido:0,dias_medio:30,created_at:now});
 localStorage.setItem('jurosa.operations.v1', JSON.stringify([
  op('TEST_o1','TEST_c2','TEST_Outro',5,'mensal',[{numero:'111',banco:'Itau',valor:1000,juros:50,vencimento:d(-15),recebido:false,juros_pago:0,juros_pendente:0}]),
  op('TEST_o2','TEST_c2','TEST_Outro',5,'mensal',[{numero:'222',banco:'BB',valor:500,juros:20,vencimento:d(10),recebido:false},{numero:'224',banco:'BB',valor:300,juros:15,vencimento:d(-20),recebido:true,data_recebimento:d(-19)}]),
  op('TEST_o3','TEST_c1','TEST_Cli',2,'diaria',[{numero:'333',banco:'Caixa',valor:800,juros:40,vencimento:d(-5),recebido:false,juros_pendente:10}]),
  op('TEST_o4','TEST_c1','TEST_Cli',5,'mensal',[{numero:'444',banco:'Itau',valor:400,juros:10,vencimento:d(7),recebido:false},{numero:'555',banco:'Itau',valor:600,juros:12,vencimento:d(8),recebido:false}]),
  op('TEST_o5','TEST_c2','TEST_Outro',5,'mensal',[{numero:'666',banco:'BB',valor:900,juros:30,vencimento:d(20),recebido:false,juros_pago:45,juros_pendente:20,juros_pagamentos:[
    {tipo:'rolagem',pagar_agora:true,valor:30,dias:30,data:d(-12),vencimento_anterior:d(-10),vencimento_novo:d(20)},
    {tipo:'rolagem',pagar_agora:false,valor:20,dias:15,data:d(-11),vencimento_anterior:d(5),vencimento_novo:d(20)},
    {tipo:'juros',valor:15,data:d(-3),dias_usados:5}]}])
 ]));
 localStorage.setItem('jurosa.movimentos.v1', JSON.stringify([{id:'TEST_m1',tipo:'aporte',valor:10000,data:d(-60),created_at:now}]));
 return d(0);
}
