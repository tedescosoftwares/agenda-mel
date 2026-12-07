// deno test scripts/implantacao-operacao-regressao.ts — sem chamadas externas.
import { atenderOperacaoV1, catalogoParaOperacao, mesclarOperacaoV1, type OperacaoV1 } from '../supabase/functions/_shared/implantacao_v1.ts'
import type { Config, Dados, Deps, LeituraOnb } from '../supabase/functions/_shared/guia_onboarding.ts'
function eq(a:unknown,b:unknown){if(JSON.stringify(a)!==JSON.stringify(b))throw Error(JSON.stringify({a,b}))}
const cfg={provedor:'claude',modelo:'teste'} as Config
const vazio:OperacaoV1={servicos:[],equipe:[],quantidade:5,horarios:[],pendencias:[]}
const delta=(s:any[])=>({servicos:s,equipe:[],quantidade:null,horarios:[],pendencias:[],remover_servicos:[],remover_equipe:[]})
const servico=(nome:string,preco:number|null,duracao:number|null=null)=>({nome,preco,duracao,a_partir:null,catalogo_id:null,categoria_id:null})
Deno.test('alterações preservam preço conhecido, equipe e serviços anteriores',()=>{
 const antes=mesclarOperacaoV1(vazio,delta([servico('Corte',70)]))
 const depois=mesclarOperacaoV1(antes,delta([servico('Corte',null,40),servico('Pé e mão',40)]))
 eq(depois.servicos.map(s=>[s.nome,s.preco,s.duracao]),[['Corte',70,40],['Pé e mão',40,null]])
 eq(depois.quantidade,5)
})
Deno.test('catálogo limitado e focado no assunto',()=>{
 const cat=Array.from({length:300},(_,i)=>({id:String(i),nome:'Serviço '+i,categoria:i<200?'Cabelos':'Unhas'}))
 const r=catalogoParaOperacao(cat,'corte escova cabelo')
 eq(r.itens.length,40);eq(r.itens.every(x=>x.categoria==='Cabelos'),true)
})
Deno.test('falha com foto preserva dados e próxima fala usa esquema operacional',async()=>{
 const d:Dados={implantacao_v1:true,implantacao_sugestoes:{profissionais:'5'}}
 const foto='[Dados extraídos de imagem; confirmar com a cliente]\nPé e mão simples: R$ 40,00'
 let vezes=0
 const deps={rpc:async()=>({data:[],error:null}),ia:async(p:any)=>{vezes++;eq(p.modo,'operacao_v1');if(vezes===1)return {leitura:null,erro:'Timeout'};eq(p.sistema.includes('Pé e mão simples: R$ 40,00'),true);return {leitura:{resposta:'Consegui ler os valores! Quanto tempo leva pé e mão?',servicos:JSON.stringify(delta([servico('Pé e mão simples',40)])),passo_concluido:false} as LeituraOnb}}} as unknown as Deps
 const a=await atenderOperacaoV1(deps,cfg,d,foto,[]);eq(a.includes('não precisa mandar de novo'),true);eq(d.implantacao_operacao_pendentes,[foto])
 await atenderOperacaoV1(deps,cfg,d,'continuar',[]);eq(d.implantacao_operacao_pendentes,[]);eq(d.operacao_v1?.servicos[0]?.preco,40);eq(d.operacao_v1?.quantidade,5)
})
