import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CheckCircle2, Clock3, Scissors, UsersRound, CalendarDays, ChevronRight, MessageCircle, Sparkles, ArrowRight, Loader2, X } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import './ImplantacaoProgresso.css'

export function useImplantacaoEstado(salao){
 const [estado,setEstado]=useState(null),[carregando,setCarregando]=useState(true),[erro,setErro]=useState('')
 useEffect(()=>{let vivo=true;if(!salao?.id){setEstado(null);setCarregando(false);return}setCarregando(true);setErro('');supabase.rpc('implantacao_v1_estado',{salao_:salao.id}).then(({data,error})=>{if(!vivo)return;setEstado(error?null:data);setErro(error?'Não foi possível carregar sua implantação.':'');setCarregando(false)}).catch(()=>{if(vivo){setErro('Não foi possível carregar sua implantação.');setCarregando(false)}});return()=>{vivo=false}},[salao?.id])
 return {estado,setEstado,carregando,erro,setErro}
}
export function gruposImplantacao(e){
 const s=e.servicos??[],p=e.equipe??[],faltam=Math.max(0,(e.equipe_prevista??0)-(e.equipe_pronta??0)-p.length)
 return [
  {id:'servicos',icone:Scissors,titulo:'Serviços',pronto:!s.length&&e.servicos_prontos>0,descricao:s.length? s.length+' para completar':e.servicos_prontos?e.servicos_prontos+' na agenda':'Adicione os primeiros serviços'},
  {id:'equipe',icone:UsersRound,titulo:'Equipe',pronto:!p.length&&!faltam&&e.equipe_pronta>0,descricao:p.length+faltam>0?(p.length+faltam)+' para completar':e.equipe_pronta?e.equipe_pronta+' com agenda':'Configure quem atende'},
  {id:'horarios',icone:CalendarDays,titulo:'Horários',pronto:e.horarios_ok,descricao:e.horarios_ok?'Horário do salão definido':'Defina os dias de atendimento'}
 ]
}
export default function ImplantacaoProgresso({salao}){
 const {estado:e}=useImplantacaoEstado(salao),navigate=useNavigate()
 if(!e)return null
 const grupos=gruposImplantacao(e),feitos=grupos.filter(g=>g.pronto).length
 if(feitos===grupos.length&&e.teste_comecou_em)return null
 return <section className="ip-card ip-overview"><header className="ip-head"><div className="ip-heading"><div className="ip-mark"><Sparkles size={21}/></div><div><span className="ip-kicker">Seu espaço · Implantação</span><h3>Vamos deixar sua agenda pronta?</h3><p>Continue de onde parou com a Clara. O que você já informou está aqui.</p></div></div><span className="ip-pill">{feitos} de {grupos.length} etapas</span></header><div className="ip-track" aria-label={feitos+' de '+grupos.length+' etapas concluídas'}><span style={{width:(feitos/grupos.length*100)+'%'}}/></div><div className="ip-tiles">{grupos.map(g=><button className="ip-tile" key={g.id} onClick={()=>navigate('/admin/implantacao#'+g.id)}><span className={'ip-tile-icon'+(g.pronto?' ip-done':'')}><g.icone size={20}/></span><span><strong>{g.titulo}</strong><small>{g.descricao}</small></span>{g.pronto?<CheckCircle2 size={18} className="ip-check"/>:<ChevronRight size={18}/>}</button>)}</div><div className="ip-bottom"><span><Clock3 size={15}/>{e.teste_comecou_em?'Seu teste gratuito está em andamento.':'Seu teste começa quando a agenda estiver pronta ou você decidir começar com o que já funciona.'}</span><button className="ip-primary" onClick={()=>navigate('/admin/implantacao')}>Continuar configuração <ArrowRight size={17}/></button></div></section>
}
