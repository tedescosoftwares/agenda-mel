export const EIXOS_PERSONA = [["formalidade","Formalidade"],["concisao","Concisão"],["empatia","Empatia"],["assertividade","Assertividade"],["persuasao","Persuasão"],["curiosidade","Curiosidade"],["energia","Energia"],["humor","Humor"]] as const
export const MODELO_COPILOTO = 'claude-haiku-5-5'
export function validarPersona(nome:unknown, ajustes:unknown){
 if(typeof nome!=='string'||!nome.trim()||nome.trim().length>80||!ajustes||typeof ajustes!=='object'||Array.isArray(ajustes))return null
 const a=ajustes as Record<string,unknown>
 if(Object.keys(a).length!==EIXOS_PERSONA.length||EIXOS_PERSONA.some(([k])=>typeof a[k]!=='number'||!Number.isInteger(a[k])||Number(a[k])<0||Number(a[k])>100))return null
 return {nome:nome.trim(),ajustes:Object.fromEntries(EIXOS_PERSONA.map(([k])=>[k,a[k]]))}
}
export function vozPersona(p:{ajustes:Record<string,unknown>}|null){
 if(!p)return ''
 return '\n\nESTILO DA PERSONA (somente redação, não estratégia, fatos, limites, consentimento ou autorização): '+EIXOS_PERSONA.map(([k,label])=>label+': '+p.ajustes[k]+'/100').join('; ')+'. 0 significa intensidade mínima e 100 máxima. Ajuste o estilo naturalmente; nunca sacrifique precisão, respeito à recusa ou revisão humana.'
}
