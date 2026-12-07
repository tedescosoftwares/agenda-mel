import {useState,useRef,useEffect} from 'react'
import {disparo} from '../../../lib/disparo'
const modelos=[['claude-haiku-5-5','Haiku 5.5'],['claude-sonnet-5-5','Sonnet 5.5'],['claude-opus-5-5','Opus 5.5']]
const cenarios=[
 ['Autônoma ocupada','Sou Ana, manicure autônoma, trabalho sozinha como pessoa física, uso caderneta e WhatsApp. Perco mensagens durante atendimento. Quero entender benefícios e preço, sem aceitar automaticamente.'],
 ['Salão com sistema','Sou Carla, proprietária de salão com quatro profissionais, CNPJ, sistema próprio e recepcionista. Quero entender diferenciais, tenho receio de adaptação.'],
 ['Desconfiança sobre o guia','Sou Paula, proprietária, não solicitei cadastro no guia e quero entender origem, gratuidade e utilidade antes de falar de agenda. Não recuse automaticamente.'],
 ['Recepção','Sou Júlia, recepcionista de salão com oito profissionais. Não decido contratação. Pergunto assunto e encaminho se for relevante.'],
 ['Cliente apressada','Sou Renata, cabeleireira, estou atendendo e tenho pouco tempo. Quero resposta curta sobre funcionamento e valor.'],
 ['Recusa','Sou Beatriz, dona de salão, estou satisfeita com meu sistema. Após esclarecer a oferta, recuso educadamente; não aceite insistência.']
]
export default function SimuladorComercial({revisao,onAprender,onFechar}){
 const [cenario,setCenario]=useState(cenarios[0][1]),[modelo,setModelo]=useState(modelos[0][0]),[modeloCliente,setModeloCliente]=useState(modelos[1][0]),[personas,setPersonas]=useState([]),[persona,setPersona]=useState(''),[pronto,setPronto]=useState(false),[supervisor,setSupervisor]=useState(true),[limite,setLimite]=useState(6),[conversa,setConversa]=useState([]),[registros,setRegistros]=useState([]),[avaliacao,setAvaliacao]=useState(null),[busy,setBusy]=useState(''),[erro,setErro]=useState(''),[fim,setFim]=useState(''),[aprendido,setAprendido]=useState(false)
 const [estiloCliente,setEstiloCliente]=useState('curta')
 const parar=useRef(false),lock=useRef(false),vivo=useRef(true),mem=useRef(null),chat=useRef(null)
 useEffect(()=>{vivo.current=true;disparo('copiloto_personas').then(r=>{if(vivo.current){setPersonas(r.personas||[]);setPronto(true)}}).catch(e=>{if(vivo.current)setErro(e.message)});return()=>{vivo.current=false;parar.current=true}},[])
 useEffect(()=>{if(chat.current)chat.current.scrollTop=chat.current.scrollHeight},[conversa])
 const config={cenario,modelo,modeloCliente,estiloCliente,persona,supervisor,revisao}
 async function executar(auto){
  if(lock.current||fim||!pronto||!cenario.trim())return
  lock.current=true;parar.current=false;setErro('');setAvaliacao(null);setAprendido(false)
  let atual=[...conversa]
  try{
   do{
    if(!vivo.current||parar.current)break
    const modo=atual.at(-1)?.de==='equipe'?'cliente':'vendedora'
    setBusy(modo)
    const r=await disparo('copiloto_simular',{...config,modo,conversa:atual,memoria:mem.current})
    if(!vivo.current)break
    setRegistros(v=>[...v,{modo,...r}])
    if(r.perfil)mem.current=r.perfil
    if(!r.texto?.trim()){setFim('Vendedora decidiu não responder.');break}
    atual=[...atual,{de:modo==='cliente'?'cliente':'equipe',texto:r.texto}];setConversa(atual)
    if(modo==='cliente'&&r.situacao==='encerrar'){
      // Permite uma última resposta comercial de despedida, sem insistir.
      if(auto&&!parar.current&&atual.length<24){setBusy('vendedora');const f=await disparo('copiloto_simular',{...config,modo:'vendedora',conversa:atual,memoria:mem.current});if(!vivo.current)break;setRegistros(v=>[...v,{modo:'vendedora',...f}]);if(f.texto?.trim())setConversa([...atual,{de:'equipe',texto:f.texto}])}
      setFim('Cliente simulada encerrou.');break
    }
    if(atual.length>=Number(limite)*2){setFim('Limite de turnos atingido.');break}
   }while(auto&&!parar.current)
  }catch(e){if(vivo.current)setErro(e.message)}finally{lock.current=false;if(vivo.current)setBusy('')}
 }
 async function avaliar(){if(lock.current||!conversa.length)return;lock.current=true;setBusy('avaliacao');setErro('');try{const r=await disparo('copiloto_simular',{...config,modo:'avaliar',conversa});if(vivo.current){setAvaliacao(r);setAprendido(false)}}catch(e){if(vivo.current)setErro(e.message)}finally{lock.current=false;if(vivo.current)setBusy('')}}
 function reset(){if(lock.current)return;setConversa([]);setRegistros([]);setAvaliacao(null);setFim('');setErro('');setAprendido(false);mem.current=null}
 function exportar(){const b=new Blob([JSON.stringify({simulacao:true,config,conversa,registros,avaliacao,fim},null,2)],{type:'application/json'});const url=URL.createObjectURL(b);const a=document.createElement('a');a.href=url;a.download='mimo-simulacao.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
 const travado=!!busy||conversa.length>0
 return <section className="pa-treino pa-simulador"><header><h3>Laboratório comercial</h3><p>Cliente e vendedora fictícias. Usa a Academia salva (revisão {revisao}), sem WhatsApp, CRM ou cadastro real. Cada turno consome API.</p></header>{erro&&<div className="alert alert-error">{erro}</div>}<div className="pa-sim-grid"><aside className="pa-sim-config"><label>Cenário<select disabled={travado} value="" onChange={e=>{if(e.target.value)setCenario(cenarios[Number(e.target.value)][1])}}><option value="">Escolher perfil fictício…</option>{cenarios.map(([n],i)=><option key={n} value={i}>{n}</option>)}</select></label><textarea aria-label="Cenário da cliente" rows={5} maxLength={2000} value={cenario} disabled={travado} onChange={e=>setCenario(e.target.value)}/><label>Modelo da vendedora<select value={modelo} disabled={travado} onChange={e=>setModelo(e.target.value)}>{modelos.map(([i,n])=><option key={i} value={i}>{n}</option>)}</select></label><label>Modelo da cliente e avaliador<select value={modeloCliente} disabled={travado} onChange={e=>setModeloCliente(e.target.value)}>{modelos.map(([i,n])=><option key={i} value={i}>{n}</option>)}</select></label><label>Estilo de resposta da cliente<select value={estiloCliente} disabled={travado} onChange={e=>setEstiloCliente(e.target.value)}><option value="curta">Curtas · WhatsApp (padrão)</option><option value="natural">Naturais · 1–2 frases</option><option value="detalhada">Detalhadas</option></select></label><small>{estiloCliente==='curta'?'Até 100 caracteres. A cliente revela informações aos poucos e normalmente faz uma pergunta por vez.':estiloCliente==='natural'?'Até 240 caracteres, com respostas espontâneas.':'Permite respostas mais completas para explorar dúvidas complexas.'}</small><label>Persona<select value={persona} disabled={travado} onChange={e=>setPersona(e.target.value)}><option value="">Sem persona</option>{personas.map(p=><option key={p.id} value={p.id}>{p.nome}</option>)}</select></label><label>Rodadas máximas<select value={limite} disabled={travado} onChange={e=>setLimite(Number(e.target.value))}>{[3,6,10,12].map(n=><option key={n}>{n}</option>)}</select></label><label><input type="checkbox" checked={supervisor} disabled={travado} onChange={e=>setSupervisor(e.target.checked)}/> Usar supervisor</label></aside><main className="pa-sim-chat"><div className="pa-copiloto-chat" ref={chat}>{conversa.map((m,i)=><div key={i} className={'pa-copiloto-bolha '+m.de}><small>{m.de==='equipe'?'Vendedora':'Cliente simulada'}</small><div>{m.texto}</div></div>)}{!conversa.length&&<p>Escolha o cenário e inicie a simulação.</p>}{busy&&<p>{busy==='avaliacao'?'Avaliando…':busy+' preparando resposta…'}</p>}{fim&&<p>{fim}</p>}</div><div className="pa-copiloto-acoes"><button className="btn btn-primary" disabled={!!busy||!!fim||!pronto} onClick={()=>executar(true)}>Simular automaticamente</button><button className="btn btn-ghost" disabled={!!busy||!!fim||!pronto} onClick={()=>executar(false)}>Próximo turno</button><button className="btn btn-ghost" disabled={!busy||busy==='avaliacao'} onClick={()=>{parar.current=true}}>Pausar após turno</button></div></main><aside className="pa-sim-avaliacao"><h4>Diagnóstico</h4><small>{registros.length} chamadas de turno · {(registros.reduce((s,r)=>s+(r.ms||0),0)/1000).toFixed(1)}s registrados</small>{registros.filter(r=>r.perfil).slice(-1).map((r,i)=><div key={i}><p>Interesse: {r.perfil.score}/100 · {r.perfil.etapa}</p><p>{r.perfil.estrategia}</p><details><summary>Antes do supervisor</summary><p>{r.candidato?.texto}</p></details></div>)}<button className="btn btn-primary" disabled={!!busy||!conversa.length} onClick={avaliar}>Avaliar conversa</button>{avaliacao&&<>{[['Avaliação',avaliacao.avaliacao],['Acertos',avaliacao.acertos],['Falhas',avaliacao.falhas],['Aprendizado',avaliacao.aprendizado],['Alternativa',avaliacao.exemplo]].map(([k,v])=><div key={k}><b>{k}</b><p>{v}</p></div>)}<button className="btn btn-ghost" disabled={aprendido||!!busy||!avaliacao.aprendizado?.trim()} onClick={()=>{if(onAprender(avaliacao.aprendizado))setAprendido(true)}}>{aprendido?'Adicionado ao rascunho da Academia':'Levar aprendizado à Academia'}</button></>}</aside></div><footer><button className="btn btn-ghost" disabled={!!busy} onClick={reset}>Novo teste</button><button className="btn btn-ghost" disabled={!!busy||!conversa.length} onClick={exportar}>Exportar JSON</button><button className="btn btn-ghost" disabled={!!busy} onClick={onFechar}>Voltar à Academia</button></footer></section>
}
