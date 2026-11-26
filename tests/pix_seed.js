() => {
 const d=(n)=>{const x=new Date();x.setHours(0,0,0,0);x.setDate(x.getDate()+n);const p=v=>String(v).padStart(2,'0');return x.getFullYear()+'-'+p(x.getMonth()+1)+'-'+p(x.getDate());};
 const now=new Date().toISOString();
 localStorage.clear();
 localStorage.setItem('jurosa.clients.v1', JSON.stringify([{id:'c1',nome:'Jairo',telefone:'(11) 99999-8888',created_at:now}]));
 const emp=(id,venc)=>({id,client_id:'c1',client_name:'Jairo',valor_principal:6000,taxa:10,periodo_taxa:'mensal',tipo_juros:'simples',data_emprestimo:d(-80),prazo_dias:30,data_vencimento:venc,juros_total:600,valor_total:6600,status:'aberto',created_at:now,juros_pago:0,juros_pendente:0,juros_pagamentos:[],amortizacoes:[]});
 localStorage.setItem('jurosa.emprestimos.v1', JSON.stringify([emp('E11',d(-11)),emp('E45',d(-45)),emp('EF',d(10))]));
 const op=(id,ch)=>({id,client_id:'c1',client_name:'Jairo',cheques:ch,tipo_juros:'simples',taxa:5,periodo_taxa:'mensal',data_operacao:d(-60),total_bruto:ch.reduce((a,c)=>a+c.valor,0),total_juros:ch.reduce((a,c)=>a+c.juros,0),total_liquido:0,dias_medio:30,created_at:now});
 localStorage.setItem('jurosa.operations.v1', JSON.stringify([
  op('O1',[{numero:'111',banco:'Itau',valor:1000,juros:50,vencimento:d(-40),recebido:false,juros_pago:0,juros_pendente:0},{numero:'112',banco:'Itau',valor:700,juros:35,vencimento:d(15),recebido:false}]),
  op('O2',[{numero:'211',banco:'Itau',valor:1000,juros:50,vencimento:d(-40),recebido:false},{numero:'222',banco:'BB',valor:500,juros:25,vencimento:d(-10),recebido:false}]),
  op('O3',[{numero:'333',banco:'Caixa',valor:800,juros:40,vencimento:d(12),recebido:false},{numero:'334',banco:'Caixa',valor:300,juros:15,vencimento:d(-20),recebido:true,data_recebimento:d(-19)}])
 ]));
 return d(0)+' | E11 '+d(-11)+' | E45 '+d(-45)+' | ch40 '+d(-40);
}
