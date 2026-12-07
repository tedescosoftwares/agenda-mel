// Deno test scripts/implantacao-cadastro-regressao.ts (sem API ou produção).
import { lerInterpretacaoV1, guardarPendentesV1, controleDiretoV1, nascimentoV1 } from '../supabase/functions/_shared/implantacao_cadastro_v1.ts'
import type { Dados } from '../supabase/functions/_shared/guia_onboarding.ts'
function igual(a:unknown,b:unknown){if(JSON.stringify(a)!==JSON.stringify(b))throw Error(JSON.stringify({obtido:a,esperado:b}))}
function leitura(texto:string,j:unknown){return lerInterpretacaoV1({servicos:JSON.stringify(j),resposta:'Entendi.'},texto)!}
Deno.test('nome com erro de digitação na introdução',()=>{const r=leitura('o nomne é Estúdio Azul',{acao:'responder',atual:'Estúdio Azul',campos:{nome:'Estúdio Azul'}});igual(r.campos.nome,'Estúdio Azul');igual(r.atual,'Estúdio Azul')})
Deno.test('saudação nunca vira nome',()=>{igual(controleDiretoV1({},'nome','opa tudo bem?'),false);igual(leitura('opa tudo bem?',{acao:'conversar',campos:{nome:'Estúdio Azul'}}).campos,{})})
Deno.test('não aceita valor inventado',()=>{const r=leitura('Meu nome é Ana',{acao:'responder',atual:'Maria',campos:{responsavel:'Maria'}});igual(r.acao,'conversar');igual(r.campos,{})})
Deno.test('guarda dados fora de ordem sem substituir os confirmados',()=>{const d:Dados={nome:'Estúdio Azul'};const r=leitura('Estúdio Verde, email exemplo@example.com, corte 50 reais',{acao:'conversar',campos:{nome:'Estúdio Verde',email:'exemplo@example.com'},operacao:'corte 50 reais'});guardarPendentesV1(d,r,'documento');igual(d.nome,'Estúdio Azul');igual(d.implantacao_pendentes_v1,{email:'exemplo@example.com'});igual(d.implantacao_contexto_operacional,['corte 50 reais'])})
Deno.test('validação de data não depende da IA',()=>{igual(nascimentoV1('31/02/1990',new Date('2026-12-07')),null);igual(nascimentoV1('01/01/2010',new Date('2026-12-07')),null);igual(nascimentoV1('01/01/1990',new Date('2026-12-07')),'1990-01-01')})
