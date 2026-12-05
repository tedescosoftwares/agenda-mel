import { useEffect,useRef,useState } from 'react'
import { MessageCircle,Send,RefreshCw,X,Sparkles } from 'lucide-react'
import Portal from '../../Portal'
import { supabase,isDemo } from '../../../lib/supabase'
import { disparo } from '../../../lib/disparo'

export default function CopilotoAbordagem({inicial,dias,onFechar,avisos}){
 const [id,setId]=useState(inicial),[c,setC]=useState(null),[texto,setTexto]=useState(''),[modelo,setModelo]=useState('claude-sonnet-5-5'),[analise,setAnalise]=useState(null),[instrucao,setInstrucao]=useState(''),[erro,setErro]=useState(''),[busy,setBusy]=useState(''),[filtro,setFiltro]=useState('todos')
 const lock=useRef(false),pedido=useRef(null),tentadas=useRef(new Set()),editado=useRef(false),vivo=useRef(true)
 const {lista,novas,marcarVista,lerLista,som,mudarSom,automatico,mudarAuto,audioPronto}=avisos
 useEffect(()=>{vivo.current=true;return()=>{vivo.current=false}},[])
 useEffect(()=>{let vivo=true;setC(null);setTexto('');setAnalise(null);pedido.current=null;editado.current=false;if(!id||isDemo)return;async function ler(){const r=await supabase.rpc('abordagem_conversa',{id_:id});if(vivo){if(r.error)setErro(r.error.message);else setC(r.data)}}ler();const t=setInterval(ler,4000);return()=>{vivo=false;clearInterval(t)}},[id])
 const ultimo=c?.mensagens?.at(-1)?.id??null
 const desatualizada=analise&&String(analise.ultimo_id)!==String(ultimo)
 const ultimaCliente=c?.mensagens?.at(-1)?.direcao==='cliente'
 useEffect(()=>{if(id&&ultimo!=null)marcarVista(id,ultimo)},[id,ultimo,marcarVista])
 // Agrupa respostas em sequência; somente a conversa aberta, sem sobrescrever edição humana.
 useEffect(()=>{
  if(!automatico||!id||c?.id!==id||!ultimaCliente||ultimo==null||busy||editado.current||isDemo)return
  const chave=id+':'+ultimo
  if(tentadas.current.has(chave)||String(analise?.ultimo_id)===String(ultimo))return
  const t=setTimeout(()=>{if(!lock.current&&!editado.current){tentadas.current.add(chave);gerar()}},1800)
  return()=>clearTimeout(t)
 },[automatico,id,c?.id,ultimo,ultimaCliente,busy,analise?.ultimo_id,modelo,instrucao])
 async function gerar(){
  if(lock.current||!c||c.id!==id||isDemo)return
  tentadas.current.add(id+':'+ultimo);lock.current=true;setBusy('ia');setErro('')
  try{const r=await disparo('copiloto_analisar',{conversa:id,modelo,instrucao,dias});if(vivo.current){setAnalise(r);setTexto(r.texto??'');editado.current=false}}
  catch(e){if(vivo.current)setErro(e.message)}finally{lock.current=false;if(vivo.current)setBusy('')}
 }
 async function enviar(){
  if(lock.current||!c||!texto.trim()||desatualizada||isDemo)return
  lock.current=true;setBusy('enviar');setErro('')
  const chave=JSON.stringify([id,ultimo,texto.trim()])
  if(pedido.current?.chave!==chave)pedido.current={chave,id:crypto.randomUUID()}
  try{const r=await disparo('abordagem_enviar',{conversa:id,ultimo_id:ultimo,instancia:c.instancia,lugar:c.lugar_id,para:c.para,pedido:pedido.current.id,texto,dias});setTexto('');setAnalise(null);pedido.current=null;editado.current=false;if(!r.registrado)setErro('Mensagem aceita, mas histórico comercial não confirmado. Não reenvie.');const q=await supabase.rpc('abordagem_conversa',{id_:id});if(!q.error)setC(q.data);await lerLista()}
  catch(e){setErro(e.message)}finally{lock.current=false;setBusy('')}
 }
 const atual=lista.find(x=>x.id===id)
 const perfil=analise??c?.perfil_comercial
 const perfilAntigo=perfil&&String(analise?analise.ultimo_id:c?.perfil_ultimo_id)!==String(ultimo)
 const calor={fria:'Fria',morna:'Morna',quente:'Quente',desconhecida:'Não identificada'}
 return <Portal><div className="modal-fundo plat-modal-fundo" onClick={()=>{if(!lock.current)onFechar()}}><div className="modal-caixa plat-modal pa-copiloto" role="dialog" aria-modal="true" aria-label="Copiloto comercial" onClick={e=>e.stopPropagation()}>
 <header className="pa-modal-topo"><h3><MessageCircle size={19}/> Copiloto comercial</h3><button type="button" className="btn btn-ghost btn-mini" onClick={onFechar} disabled={!!busy}><X size={18}/></button></header>
 <div className="pa-copiloto-preferencias"><label><input type="checkbox" checked={som} onChange={e=>mudarSom(e.target.checked)}/> Notificação sonora</label><label><input type="checkbox" checked={automatico} onChange={e=>mudarAuto(e.target.checked)}/> Gerar resposta automaticamente</label><small className="muted">{som&&!audioPronto?'Clique na tela para liberar o áudio. ':''}{automatico?'Claude prepara o rascunho da conversa aberta; você aprova o envio.':'Geração manual.'}</small></div>
 {(erro||avisos.erro)&&<div className="alert alert-error">{erro||avisos.erro}</div>}
 <div className="pa-copiloto-grid">
 <aside><div className="pa-remetente-acoes"><strong>Conversas ({lista.length})</strong><button className="pa-link" onClick={lerLista}><RefreshCw size={14}/></button></div><select value={filtro} onChange={e=>setFiltro(e.target.value)}><option value="todos">Todas</option><option value="cliente">Aguardando equipe</option><option value="equipe">Aguardando cliente</option></select>
 {lista.filter(x=>filtro==='todos'||x.direcao===filtro).map(x=><button key={x.id} className={'pa-copiloto-item '+(x.id===id?'ativo':'')} disabled={!!busy} onClick={()=>setId(x.id)}><b>{x.nome}{novas[x.id]!=null&&<span className="pa-copiloto-nova">Nova</span>}</b><small>{x.rotulo} · {x.telefone}</small><span>{x.ultima}</span><small>{x.direcao==='cliente'?'Aguardando equipe':'Aguardando cliente'}</small></button>)}
 {!lista.length&&<p className="muted">As conversas aparecem após o primeiro envio direto pela Abordagem.</p>}</aside>
 <main>{!c?<p className="muted">Selecione uma conversa.</p>:<><div className="pa-copiloto-cab"><b>{atual?.nome||'Conversa'}</b><small>{c.instancia} · {c.telefone}</small></div><div className="pa-copiloto-chat">{c.mensagens?.map(m=><div key={m.id} className={'pa-copiloto-bolha '+m.direcao}><small>{m.direcao==='cliente'?'Cliente':'Equipe'}</small><div>{m.texto}</div><small>{new Date(m.em).toLocaleString('pt-BR')}</small></div>)}</div>
 <div className="pa-gerador-corpo"><label>Modelo<select value={modelo} disabled={!!busy} onChange={e=>setModelo(e.target.value)}><option value="claude-haiku-5-5">Claude Haiku 5.5</option><option value="claude-sonnet-5-5">Claude Sonnet 5.5</option><option value="claude-opus-5-5">Claude Opus 5.5</option></select></label><label>Orientação da equipe<textarea rows={2} placeholder="Ex.: descubra como organiza a agenda; seja breve e natural" maxLength={600} value={instrucao} onChange={e=>setInstrucao(e.target.value)} disabled={!!busy}/></label><button className="btn btn-ghost" onClick={gerar} disabled={!!busy||isDemo}><Sparkles size={16}/>{busy==='ia'?'Analisando…':analise?'Regenerar resposta':'Analisar e sugerir resposta'}</button>
 {perfil&&<section className="pa-copiloto-perfil"><header><strong>Inteligência comercial</strong><span className={'pa-calor '+perfil.temperatura}>{calor[perfil.temperatura]||'Não identificada'}{perfil.temperatura!=='desconhecida'&&' · '+perfil.score+'/100'}</span></header>
 {perfilAntigo&&<small className="muted">Ficha anterior: há mensagens novas. Atualize a análise.</small>}
 {perfil.temperatura!=='desconhecida'&&<div className="pa-score"><span style={{width:Math.max(0,Math.min(100,Number(perfil.score)||0))+'%'}}/></div>}
 <small className="muted">Índice estimado de interesse comercial, não probabilidade de compra.</small>
 <div className="pa-copiloto-perfil-grid">{[['Etapa',perfil.etapa],['Intenção',perfil.intencao],['Responsável',perfil.responsavel],['Como atende',perfil.forma_atendimento],['Sistema atual',perfil.sistema_atual],['Necessidades',perfil.necessidades],['Objeções',perfil.objecoes],['O que falta descobrir',perfil.desconhecido]].map(([k,v])=><div key={k}><small>{k}</small><b>{v||'Não identificado'}</b></div>)}</div>
 <div><small>Memória da negociação</small><p>{perfil.resumo}</p></div><div><small>Sinais observados</small><p>{perfil.evidencias}</p></div><div><small>Estratégia</small><p>{perfil.estrategia}</p></div><div><small>Próximo passo sugerido</small><p>{perfil.proximo_passo}</p></div><small>Status sugerido: {perfil.status} · revisão humana</small>{analise?.perfil_salvo===false&&<small className="muted">Ficha gerada, mas não salva (atualize a conversa).</small>}</section>}{desatualizada&&<div className="alert alert-error">Chegou mensagem nova. Gere outra sugestão antes de enviar.</div>}
 <textarea className="pa-msg-texto" rows={4} maxLength={2000} value={texto} disabled={!!busy} onChange={e=>{editado.current=true;setTexto(e.target.value)}} placeholder="Escreva ou gere uma resposta para revisar."/><button className="btn btn-primary" disabled={!!busy||!texto.trim()||!!desatualizada||isDemo} onClick={enviar}><Send size={16}/>{busy==='enviar'?'Enviando…':'Aprovar e enviar'}</button><small className="muted">A IA não envia automaticamente. Respostas de texto recebidas após a integração. Status comercial sugerido, não alterado automaticamente.</small></div></>}</main></div></div></div></Portal>
}
