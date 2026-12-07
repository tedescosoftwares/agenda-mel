// deno test scripts/implantacao-prontidao-regressao.ts
import { mesclarOperacaoV1, pendenciasDe, resumoOperacaoV1, formatarClara, atenderOperacaoV1, type OperacaoV1 } from '../supabase/functions/_shared/implantacao_v1.ts'
import type { Config, Dados, Deps } from '../supabase/functions/_shared/guia_onboarding.ts'
const eq=(a:unknown,b:unknown)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw Error(JSON.stringify({a,b}))}
const horas=Array.from({length:7},(_,weekday)=>({weekday,open:weekday!==0,start_time:'08:00',end_time:'18:00'}))
const base:OperacaoV1={servicos:[{nome:'Corte',preco:60,duracao:45,a_partir:false,catalogo_id:null,categoria_id:null}],equipe:[{nome:'Ana',telefone:null,servicos:['Corte'],herda:true,horarios:[]}],quantidade:1,horarios:horas,pendencias:['Confirmar preço (já resolvido)','Observação comercial']}
Deno.test('pendências são derivadas dos dados e resolvidas ao completar telefone',()=>{
 eq(pendenciasDe(base),['Completar WhatsApp de 1 profissional(is)'])
 const o=mesclarOperacaoV1(base,{servicos:[],equipe:[{nome:'Ana',telefone:'11912345678',servicos:[],herda:null,horarios:[]}],quantidade:null,horarios:[],pendencias:['antiga']})
 eq(pendenciasDe(o),[]);eq(o.equipe[0].servicos,['Corte'])
})
Deno.test('resumo agrupa dias e não imprime pendências antigas',()=>{
 const s=resumoOperacaoV1(base)
 eq(s.includes('Observação comercial'),false);eq(s.includes('Seg, Ter, Qua, Qui, Sex, Sáb: 08:00 às 18:00'),true)
 eq(formatarClara('**Equipe** • Ana • Bia'),'*Equipe*\n• Ana\n• Bia')
})
Deno.test('link com pendências exige decisão explícita e não repete resumo depois',async()=>{
 const d:Dados={implantacao_v1:true,operacao_v1:base,operacao_revisao:true}
 const deps={} as Deps,cfg={} as Config
 const aviso=await atenderOperacaoV1(deps,cfg,d,'link',[]);eq(aviso.includes('rascunho'),true);eq(!!d.operacao_confirmada,false)
 await atenderOperacaoV1(deps,cfg,d,'sim',[]);eq(!!d.operacao_confirmada,false)
 await atenderOperacaoV1(deps,cfg,d,'deixar para o painel',[]);eq(d.operacao_confirmada,true);eq(d.resumo_ok,true)
})
