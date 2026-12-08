import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { BellRing, Send, RefreshCw, Search } from 'lucide-react'
import { Painel, Pilula, Vazio } from './Pecas'
import { IndicadorInstalacao } from './InstalacoesPro'
import { supabase, isDemo } from '../../lib/supabase'
import { useDialogo } from '../../context/DialogoContext'

export default function CentralPushPro({ pessoa }) {
  const { confirmar } = useDialogo()
  const [dados, setDados] = useState(null)
  const [erro, setErro] = useState('')
  const [salao, setSalao] = useState('')
  const [filtro, setFiltro] = useState('todos')
  const [papel, setPapel] = useState('todos')
  const [busca, setBusca] = useState('')
  const [sel, setSel] = useState(new Set())
  const [titulo, setTitulo] = useState('')
  const [texto, setTexto] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [resultado, setResultado] = useState(null)
  const pedido = useRef(null)
  const ocupado = useRef(false)
  async function carregar() {
    setErro('')
    if (isDemo) { setDados([]); return }
    try {
      const { data, error } = await supabase.rpc('plataforma_publico_push_pro_v2')
      if (error) throw error
      setDados(data ?? [])
      const aptos = new Set((data ?? []).filter(p => Number(p.aparelhos)>0).map(p => p.user_id))
      setSel(s => new Set([...s].filter(id => aptos.has(id))))
    } catch (e) { setErro(e.message || 'Não foi possível consultar o público.'); setDados(null) }
  }
  useEffect(() => { carregar() }, [])
  const pessoaAplicada = useRef(false)
  useEffect(() => { if (pessoa && dados && !pessoaAplicada.current) { pessoaAplicada.current = true; setSel(new Set(dados.filter(p => p.user_id===pessoa && Number(p.aparelhos)>0).map(p=>p.user_id))); setBusca(dados.find(p=>p.user_id===pessoa)?.nome || ''); } }, [pessoa, dados])
  const unicos = useMemo(() => [...new Map((dados ?? []).map(p=>[p.user_id,p])).values()], [dados])
  const saloes = useMemo(() => [...new Map((dados ?? []).map(p=>[p.salao_id,p.salao])).entries()], [dados])
  const vis = (dados ?? []).filter(p => (!salao || p.salao_id===salao) && (papel==='todos' || p.papel===papel) &&
    (!busca.trim() || (p.nome+' '+p.salao).toLowerCase().includes(busca.trim().toLowerCase())) &&
    (filtro==='todos' || filtro==='push' && Number(p.aparelhos)>0 || filtro==='sem_push' && !Number(p.aparelhos) ||
      filtro==='instalou_sem_push' && p.sistemas?.length && !Number(p.aparelhos) || filtro==='sem_instalacao' && !p.sistemas?.length))
  const visAptos = [...new Set(vis.filter(p=>Number(p.aparelhos)>0).map(p=>p.user_id))]
  const grupos = [...new Set(vis.map(p=>p.salao_id))]
  const escolhidos = unicos.filter(p=>sel.has(p.user_id) && Number(p.aparelhos)>0)
  const disponiveis = unicos.filter(p=>Number(p.aparelhos)>0)
  const instalados = unicos.filter(p=>p.sistemas?.length)
  const semPush = instalados.filter(p=>!Number(p.aparelhos))
  const legado = disponiveis.filter(p=>!Number(p.confirmados)&&Number(p.legados)>0)
  function alternar(id) { setSel(s=>{ const n=new Set(s); if(n.has(id)) n.delete(id); else n.add(id); return n }) }
  function selecionar(ids) { setSel(s=>new Set([...s,...ids])) }
  async function enviar() {
    if (ocupado.current || isDemo || !escolhidos.length || escolhidos.length>500 || titulo.trim().length<3 || !texto.trim()) return
    ocupado.current=true; setEnviando(true); setErro(''); setResultado(null)
    try {
      if (!await confirmar({titulo:'Enviar push para '+escolhidos.length+' pessoas?',texto:'O aviso será enfileirado para as contas selecionadas que ainda possuem assinatura push. A entrega depende do aparelho.',ok:'Enviar push'})) return
      const chave=JSON.stringify([escolhidos.map(p=>p.user_id).sort(),titulo.trim(),texto.trim()])
      if (pedido.current?.chave!==chave) pedido.current={chave,id:crypto.randomUUID()}
      const {data,error}=await supabase.rpc('plataforma_enviar_push_pro',{contas_:escolhidos.map(p=>p.user_id),titulo_:titulo,texto_:texto,pedido_:pedido.current.id})
      if(error) throw error
      setResultado(data); setSel(new Set()); setTitulo(''); setTexto(''); pedido.current=null
    } catch(e) { setErro(e.message || 'Falha ao enfileirar.') }
    finally { ocupado.current=false; setEnviando(false) }
  }
  return <div style={{marginBottom:'1rem'}}>
    <Painel Icon={BellRing} titulo="Central de push · MIMO Pro" sub="Donas e profissionais de salões ativos. Instalação identificada e assinaturas de avisos são informações diferentes." direita={<button className="btn btn-ghost btn-mini" onClick={carregar} disabled={enviando}><RefreshCw size={14}/> Atualizar</button>}>
      {erro && <div className="alert alert-error">{erro}</div>}
      {resultado && <p role="status"><strong>{resultado.enfileiradas} pessoas na fila.</strong> {resultado.ignoradas ? resultado.ignoradas+' ficaram sem assinatura ou vínculo válido. ' : ''}A entrega não é garantida.</p>}
      <div className="plat-grade-4 compacta" style={{marginBottom:'1rem'}}>
        {[['Pessoas no Pro',unicos.length],['Instalação identificada',instalados.length],['Com push disponível',disponiveis.length],['Instalou, sem push',semPush.length]].map(([r,n])=><div key={r} className="msg-regra"><small className="muted">{r}</small><h2>{dados===null?'—':n}</h2></div>)}
      </div>
      {legado.length>0 && <p className="muted" style={{marginBottom:'.75rem'}}>{legado.length} pessoa(s) com push antigo recuperado. O envio usa o endereço Pro, mas a instalação de origem ainda não foi confirmada.</p>}
      <div className="msg-duas">
        <div>
          <div className="plat-filtros">
            <div className="plat-busca-local"><Search size={15}/><input value={busca} onChange={e=>setBusca(e.target.value)} placeholder="Buscar pessoa ou salão"/></div>
            <label className="msg-campo">Salão<select value={salao} onChange={e=>setSalao(e.target.value)}><option value="">Todos os salões</option>{saloes.map(([id,n])=><option key={id} value={id}>{n}</option>)}</select></label>
            <label className="msg-campo">Papel<select value={papel} onChange={e=>setPapel(e.target.value)}><option value="todos">Todos</option><option value="dona">Donas</option><option value="profissional">Profissionais</option></select></label>
            <div className="plat-chips">{[['todos','Todos'],['push','Com push'],['sem_push','Sem push'],['instalou_sem_push','Instalou, sem push'],['sem_instalacao','Instalação não identificada']].map(([k,r])=><button key={k} className={'plat-chip'+(filtro===k?' ativo':'')} onClick={()=>setFiltro(k)}>{r}</button>)}</div>
          </div>
          <div className="plat-botoes" style={{marginBottom:'.6rem'}}><button className="btn btn-ghost btn-mini" disabled={enviando||!visAptos.length} onClick={()=>selecionar(visAptos)}>Selecionar disponíveis ({visAptos.length})</button><button className="plat-link" disabled={enviando} onClick={()=>setSel(new Set())}>Limpar seleção</button></div>
          {dados===null ? <Vazio>{erro?'Consulta indisponível.':'Carregando…'}</Vazio> : !vis.length ? <Vazio>Ninguém neste filtro.</Vazio> : <div style={{maxHeight:480,overflow:'auto'}}>
            {grupos.map(id=>{const ps=vis.filter(p=>p.salao_id===id); const aptos=ps.filter(p=>Number(p.aparelhos)>0).map(p=>p.user_id); return <div key={id} className="msg-grupo">
              <h4><Link className="plat-link" to={'/plataforma/saloes/'+id}>{ps[0].salao}</Link> · {aptos.length}/{ps.length} com push</h4>
              {aptos.length>0 && <button className="plat-link" disabled={enviando} onClick={()=>selecionar(aptos)}>Selecionar salão</button>}
              {ps.map(p=><label key={p.user_id} className="msg-item" style={{display:'flex',alignItems:'center',gap:8}}>
                <input type="checkbox" checked={sel.has(p.user_id)} disabled={enviando||!Number(p.aparelhos)} onChange={()=>alternar(p.user_id)}/>
                <span style={{flex:1}}><strong>{p.nome||'Sem nome'}</strong><small className="muted" style={{display:'block'}}>{p.papel==='dona'?'Dona':'Profissional'}</small><IndicadorInstalacao sistemas={p.sistemas}/></span>
                <Pilula tom={Number(p.aparelhos)>0?'menta':'cinza'}>{Number(p.confirmados)>0?p.confirmados+' Pro':Number(p.aparelhos)>0?'Push legado · disponível':'Sem push'}</Pilula>
              </label>)}
            </div>})}
          </div>}
        </div>
        <div className="msg-editor">
          <h3>Nova notificação</h3>
          <p className="muted">Selecionadas: <strong>{escolhidos.length}</strong> pessoas únicas, inclusive fora do filtro atual. Máximo de 500 por envio.</p>
          {escolhidos.length>0 && <div className="msg-chips" style={{maxHeight:130,overflow:'auto'}}>{escolhidos.map(p=><span className="msg-chip" key={p.user_id}>{p.nome||'Sem nome'} <button disabled={enviando} aria-label={'Remover '+p.nome} onClick={()=>alternar(p.user_id)}>×</button></span>)}</div>}
          <label className="msg-campo">Título<input value={titulo} maxLength={80} disabled={enviando} onChange={e=>setTitulo(e.target.value)}/></label>
          <label className="msg-campo">Mensagem<textarea className="msg-textarea" rows={4} maxLength={300} disabled={enviando} value={texto} onChange={e=>setTexto(e.target.value)}/></label>
          <small className="muted">{texto.length}/300</small>
          <div className="msg-previa"><span className="msg-previa-tit">Prévia</span><div className="msg-notif"><img src="/pro-192.png" alt=""/><div className="msg-notif-corpo"><div className="msg-notif-topo"><span>MIMO Pro</span><span>agora</span></div><strong>{titulo||'Título do aviso'}</strong><span>{texto||'Sua mensagem'}</span></div></div></div>
          <button className="btn btn-primary" onClick={enviar} disabled={enviando||!escolhidos.length||escolhidos.length>500||titulo.trim().length<3||!texto.trim()}><Send size={15}/> {enviando?'Enviando…':'Enviar push para '+escolhidos.length+' pessoas'}</button>
          <small className="muted">Prioriza assinaturas Pro. Se não houver Pro confirmado, usa assinatura antiga com destino Pro; o aviso pode aparecer no app antigo. Abrir o Pro atualizado confirma o ambiente. O aviso também fica no app. Não envia WhatsApp ou e-mail.</small>
        </div>
      </div>
    </Painel>
  </div>
}
