() => {
 // Iteration 34 seed: Gilson cheques due today (OA, OB) and overdue 1 month + 10 days (OC), plus loan L1 (Lesli) for regression
 const p=v=>String(v).padStart(2,'0');
 const iso=x=>x.getFullYear()+'-'+p(x.getMonth()+1)+'-'+p(x.getDate());
 const t=new Date();t.setHours(0,0,0,0);
 const addM=(s,k)=>{const [y,m,d]=s.split('-').map(Number);const tg=new Date(y,m-1+k,1);const last=new Date(tg.getFullYear(),tg.getMonth()+1,0).getDate();return tg.getFullYear()+'-'+p(tg.getMonth()+1)+'-'+p(Math.min(d,last));};
 const addD=(s,n)=>{const x=new Date(s+'T00:00:00');x.setDate(x.getDate()+n);return iso(x);};
 const hoje=iso(t);
 const vOC=addD(addM(hoje,-1),-10);
 let m=0;while(new Date(addM(vOC,m+1)+'T00:00:00')<=t)m++;
 const last=addM(vOC,m);const resto=Math.round((t-new Date(last+'T00:00:00'))/86400000);
 const expOC=Math.round((m*50+50/30*resto)*100)/100;
 const dEmp=addD(addM(hoje,-3),-21);
 const now=new Date().toISOString();
 localStorage.clear();
 localStorage.setItem('jurosa.clients.v1', JSON.stringify([{id:'cg',nome:'Gilson',telefone:'(11) 98888-7777',created_at:now},{id:'c1',nome:'Lesli',telefone:'(11) 99999-8888',created_at:now}]));
 localStorage.setItem('jurosa.emprestimos.v1', JSON.stringify([{id:'L1',client_id:'c1',client_name:'Lesli',valor_principal:3000,taxa:10,periodo_taxa:'mensal',tipo_juros:'simples',data_emprestimo:dEmp,prazo_dias:30,data_vencimento:addM(dEmp,1),juros_total:300,valor_total:3300,status:'aberto',created_at:now,juros_pago:0,juros_pendente:0,juros_pagamentos:[],amortizacoes:[]}]));
 const op=(id,ch)=>({id,client_id:'cg',client_name:'Gilson',cheques:ch,tipo_juros:'simples',taxa:5,periodo_taxa:'mensal',data_operacao:addD(hoje,-30),total_bruto:ch.reduce((a,c)=>a+c.valor,0),total_juros:ch.reduce((a,c)=>a+c.juros,0),total_liquido:0,dias_medio:30,created_at:now});
 localStorage.setItem('jurosa.operations.v1', JSON.stringify([
  op('OA',[{numero:'501',banco:'Itau',valor:5400,juros:270,vencimento:hoje,recebido:false,juros_pago:0,juros_pendente:0}]),
  op('OB',[{numero:'601',banco:'BB',valor:1000,juros:50,vencimento:hoje,recebido:false},{numero:'602',banco:'BB',valor:2000,juros:100,vencimento:hoje,recebido:false}]),
  op('OC',[{numero:'701',banco:'Caixa',valor:1000,juros:50,vencimento:vOC,recebido:false,juros_pago:0,juros_pendente:0}])
 ]));
 return JSON.stringify({hoje,vOC,meses:m,mes1:addM(vOC,1),resto,expOC});
}
