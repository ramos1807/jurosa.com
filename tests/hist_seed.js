() => {
 const d=(n)=>{const x=new Date();x.setHours(0,0,0,0);x.setDate(x.getDate()+n);const p=v=>String(v).padStart(2,'0');return x.getFullYear()+'-'+p(x.getMonth()+1)+'-'+p(x.getDate());};
 const now=new Date().toISOString();
 localStorage.clear();
 localStorage.setItem('jurosa.clients.v1', JSON.stringify([{id:'TEST_c1',nome:'TEST_Cli',telefone:'(11) 99999-8888',created_at:now},{id:'TEST_c2',nome:'TEST_Outro',created_at:now}]));
 const emp=(id,cid,cn,v,t,venc,jt,extra)=>Object.assign({id,client_id:cid,client_name:cn,valor_principal:v,taxa:t,periodo_taxa:'mensal',tipo_juros:'simples',data_emprestimo:d(-60),prazo_dias:30,data_vencimento:venc,juros_total:jt,valor_total:v+jt,status:'aberto',created_at:now,juros_pago:0,juros_pendente:0,juros_pagamentos:[],amortizacoes:[]},extra||{});
 localStorage.setItem('jurosa.emprestimos.v1', JSON.stringify([
  emp('TEST_eA','TEST_c1','TEST_Cli',1000,5,d(20),50),
  emp('TEST_eB','TEST_c1','TEST_Cli',2000,10,d(-30),200),
  emp('TEST_eC','TEST_c1','TEST_Cli',1000,5,d(20),50,{juros_pago:50,juros_pendente:30,juros_pagamentos:[{tipo:'juros',valor:20,data:d(-5)},{tipo:'rolagem',valor:30,pagar_agora:true,data:d(-5)},{tipo:'rolagem',valor:30,pagar_agora:false,data:d(-5)}]}),
  emp('TEST_eQ','TEST_c2','TEST_Outro',700,5,d(-10),35,{status:'quitado',data_quitacao:d(-2),juros_pago:35})
 ]));
 const op=(id,cid,cn,taxa,per,ch)=>({id,client_id:cid,client_name:cn,cheques:ch,tipo_juros:'simples',taxa,periodo_taxa:per,data_operacao:d(-40),total_bruto:ch.reduce((a,c)=>a+c.valor,0),total_juros:ch.reduce((a,c)=>a+c.juros,0),total_liquido:0,dias_medio:30,created_at:now});
 localStorage.setItem('jurosa.operations.v1', JSON.stringify([
  op('TEST_o1','TEST_c2','TEST_Outro',5,'mensal',[{numero:'111',banco:'Itau',valor:1000,juros:50,vencimento:d(-15),recebido:false,juros_pago:0,juros_pendente:0}]),
  op('TEST_o2','TEST_c2','TEST_Outro',5,'mensal',[{numero:'222',banco:'BB',valor:500,juros:20,vencimento:d(10),recebido:false},{numero:'224',banco:'BB',valor:300,juros:15,vencimento:d(-20),recebido:true,data_recebimento:d(-19)}]),
  op('TEST_o3','TEST_c1','TEST_Cli',2,'diaria',[{numero:'333',banco:'Caixa',valor:800,juros:40,vencimento:d(-5),recebido:false,juros_pendente:10}])
 ]));
 localStorage.setItem('jurosa.movimentos.v1', JSON.stringify([{id:'TEST_m1',tipo:'aporte',valor:10000,data:d(-60),created_at:now}]));
 return d(0);
}
