import { useEffect,useRef,useState } from 'react'
import { MessageCircle,Send,RefreshCw,X,Sparkles } from 'lucide-react'
import Portal from '../../Portal'
import { supabase,isDemo } from '../../../lib/supabase'
import { disparo } from '../../../lib/disparo'

export default function CopilotoAbordagem({inicial,dias,onFechar}){
 const [lista,setLista]=useState([]),[id,setId]=useState(inicial),[c,setC]=useState(null),[texto,setTexto]=useState(''),[modelo,setModelo]=useState('claude-haiku-5-5'),[analise,setAnalise]=useState(null),[instrucao,setInstrucao]=useState(''),[erro,setErro]=useState(''),[busy,setBusy]=useState(''),[filtro,setFiltro]=useState('todos')
 const lock=useRef(false),pedido=useRef(null)
 async function lerLista(){if(isDemo)return;const r=await supabase.rpc('abordagem_caixa');if(r.error)setErro(r.error.message);else setLista(r.data??[])}
 useEffect(()=>{lerLista();const t=setInterval(lerLista,5000);return()=>clearInterval(t)},[])
 useEffect(()=>{let vivo=true;setC(null);setTexto('');setAnalise(null);pedido.current=null;if(!id||isDemo)return;async function ler(){const r=await supabase.rpc('abordagem_conversa',{id_:id});if(vivo){if(r.error)setErro(r.error.message);else setC(r.data)}}ler();const t=setInterval(ler,4000);return()=>{vivo=false;clearInterval(t)}},[id])
 const ultimo=c?.mensagens?.at(-1)?.id??null
 const desatualizada=analise&&String(analise.ultimo_id)!==String(ultimo)
 async function gerar(){
  if(lock.current||!c||isDemo)return
  lock.current=true;setBusy('ia');setErro('')
  try{const r=await disparo('copiloto_analisar',{conversa:id,modelo,instrucao});setAnalise(r);setTexto(r.texto??'')}
  catch(e){setErro(e.message)}finally{lock.current=false;setBusy('')}
 }
 async function enviar(){
  if(lock.current||!c||!texto.trim()||desatualizada||isDemo)return
  lock.current=true;setBusy('enviar');setErro('')
  const chave=JSON.stringify([id,ultimo,texto.trim()])
  if(pedido.current?.chave!==chave)pedido.current={chave,id:crypto.randomUUID()}
  try{const r=await disparo('abordagem_enviar',{conversa:id,ultimo_id:ultimo,instancia:c.instancia,lugar:c.lugar_id,para:c.para,pedido:pedido.current.id,texto,dias});setTexto('');setAnalise(null);pedido.current=null;if(!r.registrado)setErro('Mensagem aceita, mas histórico comercial não confirmado. Não reenvie.');const q=await supabase.rpc('abordagem_conversa',{id_:id});if(!q.error)setC(q.data);await lerLista()}
  catch(e){setErro(e.message)}finally{lock.current=false;setBusy('')}
 }
 const atual=lista.find(x=>x.id===id)
 return <Portal><div className="modal-fundo plat-modal-fundo" onClick={()=>{if(!lock.current)onFechar()}}><div className="modal-caixa plat-modal pa-copiloto" role="dialog" aria-modal="true" aria-label="Copiloto comercial" onClick={e=>e.stopPropagation()}>
 <header className="pa-modal-topo"><h3><MessageCircle size={19}/> Copiloto comercial</h3><button type="button" className="btn btn-ghost btn-mini" onClick={onFechar} disabled={!!busy}><X size={18}/></button></header>
 {erro&&<div className="alert alert-error">{erro}</div>}
 <div className="pa-copiloto-grid">
 <aside><div className="pa-remetente-acoes"><strong>Conversas ({lista.length})</strong><button className="pa-link" onClick={lerLista}><RefreshCw size={14}/></button></div><select value={filtro} onChange={e=>setFiltro(e.target.value)}><option value="todos">Todas</option><option value="cliente">Aguardando equipe</option><option value="equipe">Aguardando cliente</option></select>
 {lista.filter(x=>filtro==='todos'||x.direcao===filtro).map(x=><button key={x.id} className={'pa-copiloto-item '+(x.id===id?'ativo':'')} disabled={!!busy} onClick={()=>setId(x.id)}><b>{x.nome}</b><small>{x.rotulo} · {x.telefone}</small><span>{x.ultima}</span><small>{x.direcao==='cliente'?'Aguardando equipe':'Aguardando cliente'}</small></button>)}
 {!lista.length&&<p className="muted">As conversas aparecem após o primeiro envio direto pela Abordagem.</p>}</aside>
 <main>{!c?<p className="muted">Selecione uma conversa.</p>:<><div className="pa-copiloto-cab"><b>{atual?.nome||'Conversa'}</b><small>{c.instancia} · {c.telefone}</small></div><div className="pa-copiloto-chat">{c.mensagens?.map(m=><div key={m.id} className={'pa-copiloto-bolha '+m.direcao}><small>{m.direcao==='cliente'?'Cliente':'Equipe'}</small><div>{m.texto}</div><small>{new Date(m.em).toLocaleString('pt-BR')}</small></div>)}</div>
 <div className="pa-gerador-corpo"><label>Modelo<select value={modelo} disabled={!!busy} onChange={e=>setModelo(e.target.value)}><option value="claude-haiku-5-5">Claude Haiku 5.5</option><option value="claude-sonnet-5-5">Claude Sonnet 5.5</option><option value="claude-opus-5-5">Claude Opus 5.5</option></select></label><label>Orientação opcional<input maxLength={600} value={instrucao} onChange={e=>setInstrucao(e.target.value)} disabled={!!busy}/></label><button className="btn btn-ghost" onClick={gerar} disabled={!!busy||isDemo}><Sparkles size={16}/>{busy==='ia'?'Analisando…':'Analisar e sugerir resposta'}</button>
 {analise&&<div className="pa-remetente"><b>{analise.intencao}</b><span>{analise.estrategia}</span><small>Status sugerido: {analise.status}</small></div>}{desatualizada&&<div className="alert alert-error">Chegou mensagem nova. Gere outra sugestão antes de enviar.</div>}
 <textarea className="pa-msg-texto" rows={4} maxLength={2000} value={texto} disabled={!!busy} onChange={e=>setTexto(e.target.value)} placeholder="Escreva ou gere uma resposta para revisar."/><button className="btn btn-primary" disabled={!!busy||!texto.trim()||!!desatualizada||isDemo} onClick={enviar}><Send size={16}/>{busy==='enviar'?'Enviando…':'Aprovar e enviar'}</button><small className="muted">A IA não envia automaticamente. Respostas de texto recebidas após a integração. Status comercial sugerido, não alterado automaticamente.</small></div></>}</main></div></div></div></Portal>
}
