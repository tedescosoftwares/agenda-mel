import { useEffect, useRef, useState } from 'react'
import { useDialogo } from '../../context/DialogoContext'
import { Link } from 'react-router-dom'
import { RefreshCw, BellRing, Trash2 } from 'lucide-react'
import { Painel, Pilula, Vazio } from './Pecas'
import { supabase, isDemo } from '../../lib/supabase'

const hora=v=>v?new Date(v).toLocaleString('pt-BR'):'—'
function estado(p) {
  if(p.aberta) return ['App em primeiro plano','menta']
  if(p.aberta_legada) return ['Abertura antiga · não validada','cinza']
  if(p.clicada) return ['Clicou','menta']
  if(p.exibida) return ['Exibição confirmada','menta']
  if(p.recebida) return ['Recebimento identificado','menta']
  if(p.aceita || /^[1-9][0-9]*\//.test(p.push_resultado||'')) return [Number(p.tentativas)>0?'Aceito pelo serviço':'Aceito · sem rastreio','azul']
  if(p.falhou || /^0\//.test(p.push_resultado||'')) return ['Falha / sem aceite','carmim']
  return [p.push_em?'Sem confirmação':'Na fila','cinza']
}
export default function HistoricoPushPro() {
  const [dados,setDados]=useState(null),[erro,setErro]=useState(''),[aberto,setAberto]=useState(null)
  const { confirmar } = useDialogo()
  const [excluindo,setExcluindo]=useState(false)
  const excluidas=useRef(new Set())
  const ocupado=useRef(false)
  async function excluir(c) {
    if(ocupado.current || isDemo)return
    ocupado.current=true;setExcluindo(true)
    try {
      if(!await confirmar({titulo:'Excluir campanha do histórico?',texto:'“'+c.titulo+'” será removida da lista para toda a Plataforma. Isso não cancela envios nem apaga notificações dos aparelhos.',ok:'Excluir',perigo:true}))return
      const {data,error}=await supabase.rpc('plataforma_excluir_campanha_push',{pedido_:c.pedido})
      if(error)throw error
      if(!data)throw new Error('Campanha não encontrada.')
      excluidas.current.add(c.pedido)
      setDados(v=>(v??[]).filter(x=>x.pedido!==c.pedido))
      setAberto(v=>v===c.pedido?null:v)
      await carregar()
    } catch(e){setErro(e.message||'Não foi possível excluir.')}
    finally{ocupado.current=false;setExcluindo(false)}
  }
  async function carregar() {
    setErro('')
    if(isDemo){setDados([]);return}
    try{const {data,error}=await supabase.rpc('plataforma_historico_push_pro');if(error)throw error;setDados((data??[]).filter(c=>!excluidas.current.has(c.pedido)))}
    catch(e){setErro(e.message||'Histórico indisponível.')}
  }
  useEffect(()=>{
    carregar()
    const atualizar=()=>{if(document.visibilityState==='visible') carregar()}
    const timer=setInterval(atualizar,10000)
    document.addEventListener('visibilitychange',atualizar)
    window.addEventListener('focus',atualizar)
    return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',atualizar);window.removeEventListener('focus',atualizar)}
  },[])
  return <Painel Icon={BellRing} titulo="Histórico de campanhas" sub="Últimos 50 envios manuais. Atualiza a cada 10 segundos enquanto aberto. Contagem por pessoa." direita={<button className="btn btn-ghost btn-mini" onClick={carregar}><RefreshCw size={14}/> Atualizar</button>}>
    {erro&&<div className="alert alert-error">{erro}</div>}
    {dados===null?<Vazio>{erro?'Não foi possível carregar.':'Carregando…'}</Vazio>:!dados.length?<Vazio>Nenhuma campanha registrada.</Vazio>:dados.map(c=><div key={c.pedido} className="msg-regra" style={{marginBottom:'.75rem'}}>
      <div style={{display:'flex',alignItems:'center',gap:8}}>
      <button style={{flex:1}} className="msg-item" onClick={()=>setAberto(aberto===c.pedido?null:c.pedido)} aria-expanded={aberto===c.pedido}><span><strong>{c.titulo}</strong><small className="muted" style={{display:'block'}}>{hora(c.quando)} · {c.total} destinatários</small></span><span>{aberto===c.pedido?'−':'+'}</span></button>
      <button type="button" className="plat-btn-ico perigo" title="Excluir campanha do histórico" aria-label={'Excluir campanha '+c.titulo} disabled={excluindo} onClick={()=>excluir(c)}><Trash2 size={17}/></button>
      </div>
      <div className="plat-grade-4 compacta">{[['Aceitos',c.aceitas],['Recebidos',c.recebidas],['Cliques',c.clicadas],['Abriram',c.abertas]].map(([r,n])=><div key={r}><small className="muted">{r}</small><h3>{n}/{c.total}</h3></div>)}</div>
      <small className="muted">Cliques por destinatário: {c.total?Math.round(c.clicadas/c.total*1000)/10:0}% · Exibição confirmada: {c.exibidas}</small>
      {aberto===c.pedido&&<><p>{c.texto}</p><div className="plat-tabela-wrap"><table className="plat-tabela"><thead><tr><th>Pessoa / salão</th><th>Status observado</th><th>Tentativas rastreadas</th><th>Recebimento</th><th>Clique</th><th>Abertura</th></tr></thead><tbody>{c.pessoas.map(p=>{const [r,t]=estado(p);return <tr key={p.id}><td><Link className="plat-link" to={'/plataforma/pessoas/'+p.user_id}>{p.nome||'Sem nome'}</Link><small className="muted" style={{display:'block'}}>{p.saloes||'Sem vínculo atual'}</small></td><td><Pilula tom={t}>{r}</Pilula></td><td>{p.tentativas}</td><td>{hora(p.recebida)}</td><td>{hora(p.clicada || p.clique_via_link)}{!p.clicada && p.clique_via_link && <small className="muted" style={{display:'block'}}>Via link</small>}</td><td>{hora(p.aberta)}</td></tr>})}</tbody></table></div></>}
    </div>)}
    <p className="muted msg-nota">Aceite não é entrega. Recebimento, exibição, clique e abertura dependem do service worker atualizado e da rede. Campanhas antigas não têm eventos retroativos. Abertura exige página visível e focada por 2 segundos. Clique via link é inferido; recebimento sem evento direto permanece não confirmado. Aberturas do rastreio antigo não entram na nova contagem. Expo não tem esta telemetria.</p>
  </Painel>
}
