// 5.26: para o WhatsApp avisar que o contato está digitando, o chip precisa (1) ter pedido a presença daquele contato e
// (2) estar "disponível". O envio com atraso faz só a primeira parte. Esta chamada faz as duas, sem mandar mensagem.
// Efeito visível: o chip aparece online para o contato enquanto a conversa está sendo acompanhada.
export async function vigiarPresenca(instancia:string,telefone:string):Promise<{ok:boolean;status:number}>{
 const raiz=Deno.env.get('EVOLUTION_URL')?.replace(/\/+$/,''),api=Deno.env.get('EVOLUTION_API_KEY')
 const numero=String(telefone).replace(/\D/g,'')
 if(!raiz||!api||!instancia||!numero)return {ok:false,status:0}
 let status=0
 // 'available' deixa o chip disponível; se esta versão da Evolution não aceitar, 'paused' ao menos pede a presença
 for(const presence of ['available','paused']){
  try{
   const r=await fetch(raiz+'/chat/sendPresence/'+encodeURIComponent(instancia),{method:'POST',headers:{apikey:api,'Content-Type':'application/json'},body:JSON.stringify({number:numero,presence,delay:300}),signal:AbortSignal.timeout(8000)})
   status=r.status;await r.body?.cancel()
   if(r.ok)return {ok:true,status}
  }catch{/* melhor-esforço */}
 }
 return {ok:false,status}
}
