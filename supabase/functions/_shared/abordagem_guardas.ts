export function normalizar(t: string): string { return String(t??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim() }
export function respostaAutomatica(t: string): boolean {
 const s=normalizar(t)
 return /(?:agradece (?:a |o |sua |seu )?(?:mensagem|contato|preferencia)|obrigad[ao] (?:pela|pelo) (?:mensagem|contato)|recebemos sua mensagem|mensagem automatica|fora do nosso horario)/.test(s)&&/(?:em (?:breve|instantes)|retornaremos|entraremos em contato|aguarde|informe|procedimento|atendimento|horario)/.test(s)
 || /(?:informe|digite|mande|envie).{0,50}(?:seu nome|nome completo).{0,100}(?:procedimento|servico|atendimento)/.test(s)
 || /(?:digite|escolha|selecione).{0,30}(?:uma opcao|a opcao|o numero).{0,120}(?:atendimento|agendamento|servicos|menu)/.test(s)
}
export function ofertaAntiga(t:string):boolean {
 const s=normalizar(t).replace(/nao (?:existe|tem|oferecemos) (?:um )?plano gratuito/g,'sem gratuidade')
 return /(?:autonom[ao]|atende sozinha|trabalha sozinha).{0,70}(?:gratis para sempre|gratuit[ao] para sempre|plano gratuito)/.test(s)||/(?:gratis para sempre|plano gratuito).{0,70}autonom[ao]/.test(s)
}
export function portaAutomatica(ms:{de:unknown;texto:string}[]): 'pedir'|'aguardar'|null {
 const u=ms.at(-1)
 if(u?.de!=='cliente'||!respostaAutomatica(u.texto))return null
 for(let i=ms.length-2;i>=0;i--){
  const m=ms[i]
  if(m.de==='cliente')return respostaAutomatica(m.texto)?'aguardar':'pedir'
 }
 return 'pedir'
}
