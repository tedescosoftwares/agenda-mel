// Implantação restrita à conversa autorizada no chip de abordagem.
import { atenderOnboarding, iaOnbDe, consultarCnpjDe, consultarCepDe, consultarRuaDe, type Deps } from './guia_onboarding.ts'
import { enviarPor } from './canais.ts'
import { vigiarPresenca } from './presenca.ts'
import { normalizar, respostaAutomatica } from './abordagem_guardas.ts'
type DB={rpc:(nome:string,args:Record<string,unknown>)=>PromiseLike<{data:any,error:any}>}
const videos:Record<string,{nome:string,arquivo:string}>={
  servicos:{nome:'Serviços e categorias',arquivo:'servicos-categorias'},
  profissionais:{nome:'Adicionando uma profissional',arquivo:'adicionando-profissional'},
  link:{nome:'Boas-vindas à MIMO',arquivo:'boas-vindas'}
}
export async function seguirImplantacao(db:DB,instancia:string,tel:string,espera=3500,passo=1500){
 // 5.24 (350): quem responde em duas mensagens curtas seguidas é lida de uma vez; a espera dá tempo de a segunda chegar
 if(espera>0)await new Promise(r=>setTimeout(r,espera))
 // 5.25 (351): enquanto ela estiver digitando ou tiver acabado de mandar algo, a Clara aguarda (no máximo 12 s a mais).
 // Sem a migração 351 a consulta falha e a Clara segue como antes.
 for(let i=0;i<8&&passo>0;i++){const q=await db.rpc('implantacao_espera',{instancia_:instancia,tel_:tel});if(q.error||q.data!==true)break;await new Promise(r=>setTimeout(r,passo))}
 for(let n=0;n<5;n++){
  const {data:p,error}=await db.rpc('implantacao_pegar',{instancia_:instancia,tel_:tel})
  if(error||!p)return
  const chave={id_:p.id,vez_:p.vez}
  const consultar=async()=>{const q=await db.rpc('implantacao_contexto',chave);return !q.error?q.data:null}
  const finalizar=async(erro:string|null,pausar:boolean,video:string|null=null)=>{await db.rpc('implantacao_finalizar',{...chave,erro_:erro,pausar_:pausar,video_:video})}
  try{
   const t=normalizar(p.texto)
   if(respostaAutomatica(t)||/^(?:sair|pare|parar|nao me mande|nao quero receber|cancelar cadastro|desisto|apagar meus dados)\b/.test(t)){
    await finalizar('Mensagem automática, desistência ou solicitação de privacidade: revisar manualmente.',true);return
   }
   const atual=await consultar();if(!atual){await finalizar(null,true);return}
   const deps:Deps={
    rpc:async(nome,args)=>{
     if(nome==='guia_onboarding_contexto')return {data:await consultar(),error:null}
     if(nome==='guia_onboarding_apagar')throw Error('Solicitação de privacidade requer revisão humana nesta conversa.')
     if(nome==='guia_onboarding_conversa_salvar'||nome==='guia_onboarding_gerar_link'){
      if(String(args.id_)!==String(p.lead)||!await consultar())throw Error('Implantação pausada ou ficha divergente.')
     }
     return await db.rpc(nome,args)
    },
    ia:iaOnbDe(Deno.env,fetch as unknown as Parameters<typeof iaOnbDe>[1]),
    enviar:(i,telefone,texto)=>enviarPor('evolution',{telefone,corpo:texto,identificador:i}),
    consultarCnpj:consultarCnpjDe(fetch as unknown as Parameters<typeof consultarCnpjDe>[0]),
    consultarCep:consultarCepDe(fetch as unknown as Parameters<typeof consultarCepDe>[0]),
    consultarRua:consultarRuaDe(fetch as unknown as Parameters<typeof consultarRuaDe>[0])
   }
   const o=await atenderOnboarding(deps,{telefone:p.telefone,texto:p.texto},{comercial:true,instancia,cruzou:p.cruzou==='tudo'||p.cruzou==='parte'?p.cruzou:undefined})
   const bolhas=o.bolhas?.length?o.bolhas:o.responder?[o.responder]:[]
   const enviar=async(texto:string)=>{
    if(!await consultar())throw Error('Atendimento pausado antes do envio.')
    const r=await enviarPor('evolution',{telefone:p.telefone,corpo:texto,identificador:instancia,atraso:1200})
    if(!r.ok)throw Error('Envio não confirmado. Confira o WhatsApp antes de retomar.')
    const cap=await db.rpc('abordagem_capturar',{instancia_:instancia,telefone_:p.telefone,msg_:r.providerId||crypto.randomUUID(),direcao_:'equipe',texto_:texto})
    if(cap.error)throw Error('Envio aceito, mas histórico não confirmado.')
   }
   for(const b of bolhas)await enviar(b)
   let video:string|null=null
   const v=videos[o.passo??'']
   if(v&&!p.videos?.includes(v.arquivo)&&o.acao!=='ajuda'&&!o.erro&&o.estado!=='encerrada'&&bolhas.length){
    await enviar('Se quiser, temos este tutorial para acompanhar essa etapa: '+v.nome+' — https://mimo.com.vc/videos/'+v.arquivo+'.mp4')
    video=v.arquivo
   }
   if(bolhas.length)await vigiarPresenca(instancia,p.telefone)
   // 5.103: o link não abre mesmo depois do link novo, ou ela pediu para cancelar: a Clara avisou e a conversa passa
   // para a equipe, com o motivo escrito no painel
   const comEquipe=bolhas.length&&o.acao==='link_com_equipe'?'A cliente disse que o link de criar a senha não abre, mesmo depois de um link novo. Fale com ela e, se precisar, mande outro pelo botão abaixo.':o.acao==='cancelou_depois_do_link'?'A cliente pediu para cancelar depois de receber o link. A assistente parou; fale com ela se fizer sentido.':null
   const pausa=o.acao==='ajuda'||o.acao==='passa'||o.estado==='encerrada'||!!o.erro||!!comEquipe
   await finalizar(o.erro?'O agente não concluiu a resposta; revise a conversa.':comEquipe,pausa,video)
   if(pausa)return
  }catch(e){console.error('implantacao: execução interrompida',p.id);await finalizar('Implantação interrompida. Confira a conversa antes de retomar.',true);return}
 }
}
