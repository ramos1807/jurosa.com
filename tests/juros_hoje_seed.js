() => {
 const p=v=>String(v).padStart(2,'0');
 const iso=x=>x.getFullYear()+'-'+p(x.getMonth()+1)+'-'+p(x.getDate());
 const t=new Date();t.setHours(0,0,0,0);
 const addM=(s,k)=>{const [y,m,d]=s.split('-').map(Number);const tg=new Date(y,m-1+k,1);const last=new Date(tg.getFullYear(),tg.getMonth()+1,0).getDate();return tg.getFullYear()+'-'+p(tg.getMonth()+1)+'-'+p(Math.min(d,last));};
 const addD=(s,n)=>{const x=new Date(s+'T00:00:00');x.setDate(x.getDate()+n);return iso(x);};
 const hoje=iso(t);
 const dEmp=addD(addM(hoje,-3),-21);
 const venc=addM(dEmp,1);
 // independent expected calc
 let m=0;while(new Date(addM(dEmp,m+1)+'T00:00:00')<=t)m++;
 const last=addM(dEmp,m);const resto=Math.round((t-new Date(last+'T00:00:00'))/86400000);
 const exp=m*300+resto*10;
 const now=new Date().toISOString();
 localStorage.clear();
 localStorage.setItem('jurosa.clients.v1', JSON.stringify([{id:'c1',nome:'Lesli',telefone:'(11) 99999-8888',created_at:now}]));
 const base=(id,de,ve)=>({id,client_id:'c1',client_name:'Lesli',valor_principal:3000,taxa:10,periodo_taxa:'mensal',tipo_juros:'simples',data_emprestimo:de,prazo_dias:30,data_vencimento:ve,juros_total:300,valor_total:3300,status:'aberto',created_at:now,juros_pago:0,juros_pendente:0,juros_pagamentos:[],amortizacoes:[]});
 const L1=base('L1',dEmp,venc);
 const L2=base('L2',addD(hoje,-20),addD(hoje,10));
 const L3=Object.assign(base('L3',dEmp,venc),{juros_pago:100,juros_pagamentos:[{tipo:'juros',valor:100,data:addD(hoje,-5)}]});
 localStorage.setItem('jurosa.emprestimos.v1', JSON.stringify([L1,L2,L3]));
 return JSON.stringify({hoje,dEmp,venc,meses:m,resto,exp});
}
