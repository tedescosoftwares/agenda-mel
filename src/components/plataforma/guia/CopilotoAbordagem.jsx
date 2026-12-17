import { enviarAbordagem } from '../../../lib/abordagemEnvio'
import { Fragment,useEffect,useRef,useState } from 'react'
import { MessageCircle,Send,RefreshCw,X,Sparkles,Maximize2,Minimize2,Check,CheckCheck,Ban,Clock,RotateCcw,MoreHorizontal } from 'lucide-react'
import Portal from '../../Portal'
import { supabase,isDemo } from '../../../lib/supabase'
import { disparo } from '../../../lib/disparo'
import TreinamentoCopiloto from './TreinamentoCopiloto'
import PersonasCopiloto from './PersonasCopiloto'
import NovaConversaCopiloto from './NovaConversaCopiloto'
import { tel } from '../../../lib/guiaWa'
import PainelDoCopiloto from './PainelDoCopiloto'

// 5.32: `pagina` mostra o mesmo Copiloto dentro da tela (aba Conversas do Comercial), sem a janela por cima
// 5.55: enquanto a IA pensa (ou uma mensagem está saindo), um aviso no meio do Copiloto com a rodinha e os segundos:
// antes só o texto do botão mudava e a tela parecia travada
const ESPERAS={ia:['A IA está pensando','Lendo a conversa e escrevendo o rascunho. Costuma levar de 5 a 30 segundos.'],enviar:['Enviando a mensagem','Saindo pelo WhatsApp do chip.'],implantacao:['Preparando a assistente de implantação','Só um instante.'],reiniciar:['Reiniciando a conversa','Só um instante.']}
// 5.60.6: enviada, entregue e lida bem visíveis em cada mensagem nossa (antes era um texto miúdo colado na hora)
// 5.62.0: 'recusada' = o WhatsApp não aceitou (conta restrita nos aparelhos conectados é o caso comum); 'pendente' =
// passou do tempo normal e o WhatsApp não confirmou. Antes as duas apareciam como mensagem enviada.
const SELOS={enviado:['Enviada',Check],entregue:['Entregue',CheckCheck],lido:['Lida',CheckCheck],recusada:['Recusada pelo WhatsApp',Ban],pendente:['Sem confirmação do WhatsApp',Clock]}
const DICA_SELO={recusada:'O WhatsApp não aceitou esta mensagem e ela não chegou ao salão. O motivo mais comum é a conta do número estar restrita nos aparelhos conectados: abra o WhatsApp do chip para ver o aviso e o prazo.',pendente:'A Evolution aceitou o envio, mas o WhatsApp ainda não confirmou. Pode não ter saído: confira no WhatsApp do chip antes de reenviar.'}
// a situação que a tela mostra: o que o banco guardou, ou "pendente" quando passaram 3 minutos (até 48 h) sem confirmação
function situacaoDaMensagem(m,agora=Date.now()){
 if(m?.direcao!=='equipe')return null
 if(m.status)return m.status
 const idade=agora-new Date(m.em).getTime()
 return idade>180000&&idade<172800000?'pendente':null
}
function Selo({status,aoReenviar}){
 const [rotulo,Icone]=SELOS[status]??[];if(!rotulo)return null
 return <span className="pa-selo-linha"><span className={'pa-selo '+status} title={DICA_SELO[status]||rotulo} data-teste="copiloto-selo"><Icone size={14} aria-hidden="true"/> {rotulo}</span>{aoReenviar&&(status==='recusada'||status==='pendente')&&<button type="button" className="pa-selo-reenviar" onClick={aoReenviar} title="Copia este texto para a caixa de resposta, para você revisar e enviar de novo" data-teste="copiloto-reenviar"><RotateCcw size={13} aria-hidden="true"/> Reenviar</button>}</span>
}
function Esperando({oque}){
 const [s,setS]=useState(0)
 useEffect(()=>{const t=setInterval(()=>setS(v=>v+1),1000);return()=>clearInterval(t)},[])
 const [titulo,sub]=ESPERAS[oque]??['Aguarde','Só um instante.']
 return <div className="pa-esperando" role="status" aria-live="polite" data-teste="copiloto-esperando"><span className="pa-esperando-roda" aria-hidden="true"/><div><b>{titulo}…</b><small>{sub}</small></div><em>{s} s</em></div>
}

// 5.59: `embutido` mostra só a conversa (o chat, o editor e a análise) dentro da caixa de entrada do Comercial:
// a lista de conversas fica por conta da caixa, que abre uma conversa por vez (um Copiloto por conversa, pela `key`)
// 5.60: na caixa, as preferências (som, gerar automático, digitação) e o Treinamento ficam no topo da caixa;
// `digitacaoFora` é a preferência de digitação escolhida lá, e `aoAbrirSalao` leva à ficha do salão na aba Salões
// 5.104 (415): o rascunho da Clara num salão que já existe (a dona criou a conta sem usar o link)
const DIAS_CURTOS=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb']
function horariosEmTexto(hs){
 const abertos=[...(hs??[])].filter(h=>h.open).sort((a,b)=>(a.weekday||7)-(b.weekday||7))
 if(!abertos.length)return ''
 const grupos=new Map()
 for(const h of abertos){const k=h.start_time+' às '+h.end_time;grupos.set(k,[...(grupos.get(k)??[]),DIAS_CURTOS[h.weekday]])}
 return [...grupos.entries()].map(([k,d])=>d.join(', ')+': '+k).join(' · ')
}
function PassarRascunho({passar,busy,abrir,fechar,mudar,confirmar}){
 if(!passar)return <div className="pa-link-novo" data-teste="impl-passar"><button className="btn btn-ghost" disabled={!!busy} onClick={abrir} data-teste="impl-passar-abrir"><Check size={14}/> A cliente já criou a conta? Passar o que foi anotado para o painel</button><small>Use quando ela entrou na MIMO sem usar o link da assistente e o painel ficou vazio.</small></div>
 if(passar.carregando)return <div className="pa-link-novo" data-teste="impl-passar"><small>Procurando o salão dela…</small></div>
 if(passar.feito){const f=passar.feito;return <div className="pa-link-novo" data-teste="impl-passar"><small className="pa-link-novo-ok" role="status" data-teste="impl-passar-ok"><b>Pronto.</b> {f.servicos_criados} serviço{f.servicos_criados===1?'':'s'} {f.servicos_criados===1?'entrou':'entraram'} no painel de {f.salao}.{f.servicos_ja_existiam>0?` ${f.servicos_ja_existiam} já existia${f.servicos_ja_existiam===1?'':'m'} lá e ${f.servicos_ja_existiam===1?'ficou':'ficaram'} como estava${f.servicos_ja_existiam===1?'':'m'}.`:''}{f.servicos_incompletos>0?` ${f.servicos_incompletos} sem preço ou duração ${f.servicos_incompletos===1?'ficou':'ficaram'} como pendência para ela completar.`:''}{f.horarios_trocados?' Os horários do salão foram trocados pelos da conversa.':''}{f.agenda_da_dona?` A agenda dela está ligada, com ${f.servicos_na_agenda_dela} serviço${f.servicos_na_agenda_dela===1?'':'s'}.`:''}</small></div>}
 const d=passar.dados,r=d?.rascunho,lista=d?.saloes??[]
 if(!d?.tem||!r||(!r.servicos&&!r.horarios?.length))return <div className="pa-link-novo" data-teste="impl-passar"><small>A assistente ainda não anotou serviços nem horários nesta conversa: não há o que passar.</small><div className="pa-copiloto-acoes"><button className="btn btn-ghost" onClick={fechar}>Fechar</button></div></div>
 const incompletos=r.servicos-r.servicos_completos,horas=horariosEmTexto(r.horarios),escolhido=lista.find(x=>x.id===passar.salao)
 return <div className="pa-link-novo" data-teste="impl-passar">
  <small><b>O que a assistente anotou nesta conversa:</b> {r.servicos_completos} serviço{r.servicos_completos===1?'':'s'} com preço e duração{incompletos>0?` (mais ${incompletos} incompleto${incompletos===1?'':'s'}, que ${incompletos===1?'fica':'ficam'} como pendência no painel dela)`:''}{r.equipe?.length?` · equipe: ${r.equipe.join(', ')}`:''}{horas?` · horários: ${horas}`:''}.</small>
  {lista.length===0?<small data-teste="impl-passar-nada"><b>Não achei um salão com o WhatsApp, o CNPJ/CPF ou o e-mail desta conversa.</b> Se ela criou a conta com outros dados, confira em Salões.</small>:<>
   <small><b>{lista.length===1?'Salão dela:':'Salões que combinam com esta conversa:'}</b></small>
   {lista.map(x=><label key={x.id} className="pa-passar-salao"><input type="radio" name="pa-passar-salao" checked={passar.salao===x.id} disabled={!!busy} onChange={()=>mudar({salao:x.id,horarios:Number(x.servicos)===0})}/><span><b>{x.nome}</b>{x.cidade?' · '+x.cidade:''}{x.dona?' · '+x.dona:''}<small>Combina pelo {(x.combina??[]).join(', ')} · criado em {new Date(x.criado_em).toLocaleDateString('pt-BR')} · hoje com {x.servicos} serviço{Number(x.servicos)===1?'':'s'} e {x.profissionais} profissiona{Number(x.profissionais)===1?'l':'is'}{x.ja_aplicado?' · já recebeu este rascunho':''}</small></span></label>)}
   {horas&&escolhido&&<label className="pa-passar-salao"><input type="checkbox" checked={!!passar.horarios} disabled={!!busy} onChange={e=>mudar({horarios:e.target.checked})} data-teste="impl-passar-horarios"/><span>Trocar também os horários do salão pelos da conversa<small>{Number(escolhido.dias_abertos)>0?`Hoje o salão tem ${escolhido.dias_abertos} dia${Number(escolhido.dias_abertos)===1?'':'s'} aberto${Number(escolhido.dias_abertos)===1?'':'s'} no painel. Deixe desmarcado se ela já ajustou os horários por lá.`:'O salão ainda não tem horários no painel.'}</small></span></label>}
   <small>Serviço que ela já tiver com o mesmo nome fica como está. A implantação fica concluída e a assistente para nesta conversa.</small>
  </>}
  <div className="pa-copiloto-acoes">{lista.length>0&&<button className="btn btn-primary" disabled={!!busy||!passar.salao} onClick={confirmar} data-teste="impl-passar-confirmar">{busy==='implantacao'?'Passando…':'Passar para o painel dela'}</button>}<button className="btn btn-ghost" disabled={!!busy} onClick={fechar}>Cancelar</button></div>
 </div>
}
export default function CopilotoAbordagem({inicial,dias,onFechar,avisos,pagina=false,novaInicial=null,embutido=false,digitacaoFora=null,aoAbrirSalao=null,acoesCab=null}){
 const [cabMais,setCabMais]=useState(false) // 5.75.1: na caixa de conversas, as ações secundárias do cabeçalho ficam num menu
 const dentro=pagina||embutido
 const Fora=dentro?Fragment:Portal
 // 5.47: na aba Conversas o Copiloto vai até o fim da tela (a altura é medida) e tem tela cheia
 const caixaRef=useRef(null)
 const [altura,setAltura]=useState(null)
 const [cheia,setCheia]=useState(()=>{try{return pagina&&localStorage.getItem('mimo-copiloto-cheia')==='1'}catch{return false}})
 const mudarCheia=v=>{setCheia(v);try{localStorage.setItem('mimo-copiloto-cheia',v?'1':'0')}catch{}}
 useEffect(()=>{
  if(!pagina||cheia)return
  const medir=()=>{const el=caixaRef.current;if(!el)return;const topo=el.getBoundingClientRect().top;if(topo<60)return;setAltura(Math.max(520,Math.round(window.innerHeight-topo-14)))}
  medir();const t1=setTimeout(medir,120),t2=setTimeout(medir,600)
  window.addEventListener('resize',medir)
  return()=>{clearTimeout(t1);clearTimeout(t2);window.removeEventListener('resize',medir)}
 },[pagina,cheia])
 useEffect(()=>{
  if(!cheia)return
  const tecla=e=>{if(e.key==='Escape'&&!e.defaultPrevented)mudarCheia(false)}
  window.addEventListener('keydown',tecla);return()=>window.removeEventListener('keydown',tecla)
 },[cheia])
 const [id,setId]=useState(inicial),[c,setC]=useState(null),[texto,setTexto]=useState(''),[analise,setAnalise]=useState(null),[instrucao,setInstrucao]=useState(''),[erro,setErro]=useState(''),[busy,setBusy]=useState(''),[filtro,setFiltro]=useState('todos')
 const modelos=[['claude-haiku-5-5','Haiku 5.5'],['claude-sonnet-5-5','Sonnet 5.5'],['claude-opus-5-5','Opus 5.5']]
 const [modelo,setModelo]=useState(()=>{try{const m=localStorage.getItem('mimo-copiloto-modelo');return modelos.some(([id])=>id===m)?m:modelos[0][0]}catch{return modelos[0][0]}})
 const [modeloRascunho,setModeloRascunho]=useState('')
 const [objetivoInicial,setObjetivoInicial]=useState('apresentacao')
 const objetivosIniciais=[['apresentacao','Apresentar a MIMO'],['guia','Página no guia'],['agenda','Agenda online'],['assistente','Assistente WhatsApp'],['responsavel','Falar com responsável'],['apos_bot','Após resposta automática'],['pos_ligacao','Após ligação'],['retorno','Retomar contato'],['teste','Oferecer teste gratuito'],['visitas','Visitas ao guia'],['cliques','Cliques no WhatsApp'],['fotos','Atualizar fotos'],['cadastro','Revisar página'],['equipe','Gestão de equipe'],['autonoma','Profissional autônoma'],['oportunidade','Oportunidade comercial'],['lembretes','Lembretes'],['tempo','Economia de tempo'],['demonstracao','Conhecer a MIMO'],['sem_resposta','Sem resposta'],['objecao','Objeção'],['fechamento','Fechamento'],['livre','Contexto personalizado']]
 const [personas,setPersonas]=useState([]),[persona,setPersona]=useState(''),[personasProntas,setPersonasProntas]=useState(false)
 async function lerPersonas(){const r=await disparo('copiloto_personas');setPersonas(r.personas||[]);setPersonasProntas(true)}
 useEffect(()=>{if(!isDemo)lerPersonas().catch(e=>{setErro(e.message);setPersonasProntas(true)})},[])
 const [treinar,setTreinar]=useState(false),[busca,setBusca]=useState(''),[mobile,setMobile]=useState(novaInicial||(pagina&&!inicial)?'lista':'chat'),[exportando,setExportando]=useState(false),[orientar,setOrientar]=useState(false)
 const [digitacaoLocal,setDigitacao]=useState(()=>{try{return localStorage.getItem('mimo-copiloto-digitacao')==='1'}catch{return false}}),[partes,setPartes]=useState([])
 const digitacao=embutido&&digitacaoFora!=null?digitacaoFora:digitacaoLocal
 const [reiniciar,setReiniciar]=useState(false)
 const [maisOpcoes,setMaisOpcoes]=useState(false) // 5.59: na caixa de entrada, persona, modelo e dividir ficam em "Mais opções"
 const [nova,setNova]=useState(!!novaInicial),[aviso,setAviso]=useState('')
 const [transferir,setTransferir]=useState(false),[aceite,setAceite]=useState(false),[sug,setSug]=useState({profissionais:'',servicos:'',horarios:''})
 // 5.103 (414): a equipe manda um link novo de criar a senha; null = fechado, 'confirmar' = pedindo o ok, 'enviado' = saiu
 const [linkNovo,setLinkNovo]=useState(null)
 // 5.104 (415): a dona criou a conta por fora do link; a equipe passa o rascunho da Clara para o salão que já existe
 const [passar,setPassar]=useState(null) // null | {carregando} | {dados,salao,horarios} | {feito}
 const implantando=['ativa','iniciando'].includes(c?.implantacao_estado),modoImpl=c?.implantacao_estado||'comercial'
 const chatRef=useRef(null)
 const geracao=useRef(null),snapshot=useRef(null),repetir=useRef(false),[aguardando,setAguardando]=useState(false)
 const lock=useRef(false),pedido=useRef(null),tentadas=useRef(new Set()),editado=useRef(false),vivo=useRef(true)
 const {lista,novas,marcarVista,lerLista,som,mudarSom,automatico,mudarAuto,audioPronto}=avisos
 useEffect(()=>{vivo.current=true;return()=>{vivo.current=false}},[])
 useEffect(()=>{let vivo=true;setC(null);setTexto('');setModeloRascunho('');setInstrucao('');setOrientar(false);setObjetivoInicial('apresentacao');setAnalise(null);setPartes([]);setTransferir(false);setAceite(false);setReiniciar(false);setLinkNovo(null);setPassar(null);pedido.current=null;editado.current=false;snapshot.current=null;repetir.current=false;setAguardando(false);if(!id)return;let seq=0;async function ler(){if(document.hidden)return;const n=++seq;const r=await supabase.rpc('abordagem_conversa',{id_:id});if(vivo&&n===seq){if(r.error)setErro(r.error.message);else {const novo=r.data?.mensagens?.at(-1)?.id??null;const anterior=snapshot.current;snapshot.current={id,ultimo:novo};if(anterior?.id===id&&String(anterior.ultimo)!==String(novo)&&r.data?.mensagens?.at(-1)?.direcao==='cliente'){if(geracao.current){geracao.current.abort();geracao.current=null;lock.current=false;setBusy('');repetir.current=true}if(editado.current&&!repetir.current){setAguardando(true)}else{setTexto('');setPartes([]);setAnalise(null);setModeloRascunho('');editado.current=false;setAguardando(true)}}setC(r.data)}}}ler();const t=setInterval(ler,1000);return()=>{vivo=false;clearInterval(t)}},[id])
 const ultimo=c?.mensagens?.at(-1)?.id??null
 const desatualizada=aguardando||analise&&String(analise.ultimo_id)!==String(ultimo)
 // a IA analisou esta mesma conversa e devolveu o rascunho vazio (a regra era esperar): a tela diz por quê
 const semRascunho=!busy&&!!analise&&String(analise.ultimo_id)===String(ultimo)&&!String(analise.texto??'').trim()&&!texto.trim()&&!['bloqueada'].includes(analise.viabilidade)
 const ultimaCliente=c?.mensagens?.at(-1)?.direcao==='cliente'
 useEffect(()=>{if(id&&ultimo!=null)marcarVista(id,ultimo)},[id,ultimo,marcarVista])
 // 5.26: com a conversa aberta, o chip acompanha a presença do contato para o "digitando" chegar
 useEffect(()=>{if(!id||isDemo)return;const avisar=()=>{if(!document.hidden)disparo('copiloto_presenca',{conversa:id}).catch(()=>{})};avisar();const t=setInterval(avisar,40000);return()=>clearInterval(t)},[id])
 // Agrupa respostas em sequência; somente a conversa aberta, sem sobrescrever edição humana.
 useEffect(()=>{
  if(reiniciar||c?.arquivada_em||implantando||modoImpl==='concluida'||treinar||!personasProntas||(!automatico&&!repetir.current)||!id||c?.id!==id||!ultimaCliente||ultimo==null||busy||editado.current||isDemo)return
  const chave=id+':'+ultimo
  if(tentadas.current.has(chave)||String(analise?.ultimo_id)===String(ultimo))return
  const t=setTimeout(()=>{if(!lock.current&&!editado.current){tentadas.current.add(chave);gerar()}},3000)
  return()=>clearTimeout(t)
 },[reiniciar,c?.arquivada_em,implantando,modoImpl,treinar,automatico,id,c?.id,ultimo,ultimaCliente,busy,analise?.ultimo_id,modelo,instrucao,persona,personasProntas])
 // 5.60.10: forcar = "Escrever mesmo assim" (a regra era esperar e a pessoa quer o rascunho)
 async function gerar(opcoes){
  const forcar=opcoes?.forcar===true
  if(isDemo&&c&&ultimo!=null&&!lock.current){
   // na demonstração não há IA: mostra os dois estados (a IA esperando, e o rascunho escrito a pedido)
   setAnalise({ultimo_id:ultimo,texto:'',acao_comercial:'aguardar',proximo_passo:forcar?'Rascunho escrito a pedido, mesmo com o WhatsApp do salão respondendo no automático. Revise antes de enviar.':'Aguardar atendimento humano; não repetir mensagens para o bot.'})
   setTexto(forcar?'Oi! Aqui é da MIMO. Gostaria de falar com a pessoa responsável pela agenda e pelo atendimento do estabelecimento.':'');editado.current=false;return
  }
  if(c?.arquivada_em||implantando||modoImpl==='concluida'||lock.current||!c||c.id!==id||isDemo||!personasProntas)return
  const controle=new AbortController();geracao.current=controle;repetir.current=false;setAguardando(false);const vigente=()=>vivo.current&&geracao.current===controle&&!controle.signal.aborted&&snapshot.current?.id===id&&String(snapshot.current?.ultimo)===String(ultimo)
  tentadas.current.add(id+':'+ultimo);lock.current=true;setBusy('ia');setErro('')
  try{if(ultimo==null){const r=await disparo('abordagem_escrever',{lugar:c.lugar_id,para:c.para,modelo,persona,copiloto:true,intencao:objetivoInicial,instrucao,dias},{signal:controle.signal});if(vigente()){setTexto(r.texto??'');setModeloRascunho(r.modelo||modelo);setPartes([]);setAnalise(null);editado.current=true}return}const r=await disparo('copiloto_analisar',{conversa:id,modelo,persona,instrucao,dias,ultimo_id:ultimo,...(forcar?{forcar:true}:{})},{signal:controle.signal});if(vigente()&&r.obsoleta){repetir.current=true;setAguardando(true);return}if(vigente()){setAnalise(r);setTexto(r.texto??'');setModeloRascunho(r.modelo||modelo);setPartes([]);editado.current=false;if(r.diagnostico_salvo===false)setErro('Resposta gerada, mas não foi possível guardar o diagnóstico.')}}
  catch(e){if(vigente())setErro(e.message)}finally{if(geracao.current===controle){geracao.current=null;lock.current=false;if(vivo.current)setBusy('')}}
 }
 // 5.70.0 (382): continuar a conversa por outro número de vendas. A conversa muda de número (o histórico e a ficha
 // ficam); antes de trocar, a tela confere com o servidor e mostra o aviso do que muda para o salão.
 const [trocaNum,setTrocaNum]=useState(null)   // null | { numeros, para, conf, indo, erro }
 useEffect(()=>{setTrocaNum(null)},[id])
 async function abrirTroca(){
  if(!c||c.arquivada_em)return
  setTrocaNum({numeros:null,para:'',conf:null,indo:false,erro:''})
  try{const r=await disparo('abordagem_estado');setTrocaNum(t=>t&&{...t,numeros:(r.numeros??[]).filter(n=>n.instancia!==c.instancia)})}
  catch(e){setTrocaNum(t=>t&&{...t,numeros:[],erro:e.message})}
 }
 async function conferirTroca(para){
  setTrocaNum(t=>t&&{...t,para,conf:null,erro:'',indo:!!para})
  if(!para)return
  try{const r=await disparo('abordagem_trocar_numero',{conversa:id,instancia:para,modo:'conferir'});setTrocaNum(t=>t&&t.para===para?{...t,conf:r,indo:false}:t)}
  catch(e){setTrocaNum(t=>t&&t.para===para?{...t,erro:e.message,indo:false}:t)}
 }
 async function confirmarTroca(){
  const para=trocaNum?.para
  if(!para||trocaNum.indo)return
  setTrocaNum(t=>t&&{...t,indo:true,erro:''})
  try{
   const r=await disparo('abordagem_trocar_numero',{conversa:id,instancia:para})
   if(!r?.ok){setTrocaNum(t=>t&&{...t,conf:r,indo:false});return}
   setTrocaNum(null);setErro('')
   const q=await supabase.rpc('abordagem_conversa',{id_:id});if(!q.error&&q.data)setC(q.data)
   await lerLista()
  }catch(e){setTrocaNum(t=>t&&{...t,erro:e.message,indo:false})}
 }
 async function enviar(){
  if(c?.arquivada_em||implantando||lock.current||!c||!texto.trim()||desatualizada||isDemo)return
  lock.current=true;setBusy('enviar');setErro('')
  const chave=JSON.stringify([id,ultimo,texto.trim()])
  if(pedido.current?.chave!==chave)pedido.current={chave,id:crypto.randomUUID()}
  try{const r=await enviarAbordagem(disparo,{conversa:id,ultimo_id:ultimo,instancia:c.instancia,lugar:c.lugar_id,para:c.para,pedido:pedido.current.id,texto,dias,digitacao});setTexto(partes[0]??'');if(!partes.length)setModeloRascunho('');setPartes(v=>v.slice(1));setAnalise(null);pedido.current=null;editado.current=partes.length>0;if(!r.registrado)setErro('Mensagem aceita, mas histórico comercial não confirmado. Não reenvie.');const q=await supabase.rpc('abordagem_conversa',{id_:id});if(!q.error)setC(q.data);await lerLista()}
  catch(e){setErro(e.message);if(embutido&&/não está conectado, e esta conversa sai por ele/.test(e.message??''))abrirTroca()}finally{lock.current=false;setBusy('')}
 }
 useEffect(()=>{const el=chatRef.current;if(el)el.scrollTop=el.scrollHeight},[id,ultimo,mobile,treinar,c?.digitando])
 async function exportar(conversaId=id){
  if(!conversaId||exportando||isDemo)return
  setExportando(true);setErro('')
  try{const r=await disparo('copiloto_exportar',{conversa:conversaId});const dados={...r,rascunho_aberto:conversaId===id?texto:'',orientacao_atual:conversaId===id?instrucao:'',modelo_selecionado:modelo,modelo_rascunho:conversaId===id?modeloRascunho:null};const blob=new Blob([JSON.stringify(dados,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download='mimo-conversa-'+conversaId.slice(0,8)+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}catch(e){setErro(e.message)}finally{setExportando(false)}
 }
 async function reiniciarTeste(){
  if(lock.current||!c?.pode_reiniciar||isDemo)return
  lock.current=true;setBusy('reiniciar');setErro('')
  try{
   const r=await supabase.rpc('abordagem_reiniciar_teste',{id_:id,ultimo_:ultimo})
   if(r.error||!r.data)throw Error(r.error?.message||'Não foi possível reiniciar.')
   setC(null);setTexto('');setAnalise(null);setPartes([]);setInstrucao('');setOrientar(false);setObjetivoInicial('apresentacao');setTransferir(false);setAceite(false);setSug({profissionais:'',servicos:'',horarios:''});setReiniciar(false)
   pedido.current=null;editado.current=false;marcarVista(id,ultimo);setFiltro('todos');setMobile('chat');setId(r.data);await lerLista()
  }catch(e){setErro(e.message)}finally{lock.current=false;setBusy('')}
 }
 async function mudarImpl(modo){
  if(lock.current||!c||isDemo||modo==='iniciar'&&!aceite)return
  lock.current=true;setBusy('implantacao');setErro('')
  try{await disparo(modo==='iniciar'?'implantacao_iniciar':'implantacao_controle',{conversa:id,ultimo_id:ultimo,modo,confirmado:aceite,sugestoes:sug});setTransferir(false);setAceite(false);setTexto('');setPartes([]);setAnalise(null);editado.current=false}
  catch(e){setErro(e.message)}finally{const q=await supabase.rpc('abordagem_conversa',{id_:id});if(!q.error)setC(q.data);lock.current=false;setBusy('')}
 }
 async function mandarLinkNovo(){
  if(lock.current||!c)return
  lock.current=true;setBusy('implantacao');setErro('')
  try{
   if(!isDemo)await disparo('implantacao_link',{conversa:id})
   setLinkNovo('enviado')
  }catch(e){setErro(e.message);setLinkNovo(null)}
  finally{if(!isDemo){const q=await supabase.rpc('abordagem_conversa',{id_:id});if(!q.error)setC(q.data)}lock.current=false;setBusy('')}
 }
 async function abrirPassar(){
  setErro('');setPassar({carregando:true})
  const r=await supabase.rpc('plataforma_implantacao_rascunho',{conversa_:id})
  if(r.error){setPassar(null);setErro(/plataforma_implantacao_rascunho/.test(r.error.message)?'O banco ainda não tem a migração 415 (rode o bat B).':r.error.message);return}
  const lista=r.data?.saloes??[]
  setPassar({dados:r.data,salao:lista.length===1?lista[0].id:'',horarios:lista.length===1&&Number(lista[0].servicos)===0})
 }
 async function confirmarPassar(){
  if(lock.current||!passar?.salao)return
  lock.current=true;setBusy('implantacao');setErro('')
  try{
   const r=await supabase.rpc('plataforma_implantacao_aplicar',{conversa_:id,salao_:passar.salao,horarios_:!!passar.horarios})
   if(r.error)throw Error(r.error.message)
   setPassar({feito:r.data})
   const q=await supabase.rpc('abordagem_conversa',{id_:id});if(!q.error)setC(q.data)
  }catch(e){setErro(e.message)}finally{lock.current=false;setBusy('')}
 }
 function dividir(){
  const t=texto.trim();if(!t)return
  const linhas=t.split(/\n\s*\n/).map(x=>x.trim()).filter(Boolean)
  let blocos=linhas.length>1?linhas:t.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g)?.map(x=>x.trim()).filter(Boolean)??[t]
  if(blocos.length<2){setErro('Separe o texto em parágrafos para dividir.');return}
  const meio=Math.ceil(blocos.length/2);setTexto(blocos.slice(0,meio).join(' '));setPartes([blocos.slice(meio).join(' ')]);editado.current=true
 }
 const atual=lista.find(x=>x.id===id)
 const perfil=analise??c?.perfil_comercial
 const perfilAntigo=perfil&&String(analise?analise.ultimo_id:c?.perfil_ultimo_id)!==String(ultimo)
 const calor={fria:'Fria',morna:'Morna',quente:'Quente',desconhecida:'Não identificada'}
 return <Fora><div className={embutido?"pa-copiloto-emb-moldura":pagina?"pa-copiloto-moldura"+(cheia?" pa-copiloto-cheia":""):"modal-fundo plat-modal-fundo"} onClick={dentro?undefined:()=>{if(!lock.current&&(!texto.trim()||!editado.current||window.confirm('Fechar e descartar o texto que você escreveu?')))onFechar()}}><div ref={caixaRef} style={pagina&&!cheia&&altura?{height:altura}:undefined} className={embutido?"pa-copiloto pa-copiloto-embutido":pagina?"pa-copiloto pa-copiloto-pagina":"modal-caixa plat-modal pa-copiloto"} role={dentro?undefined:"dialog"} aria-modal={dentro?undefined:"true"} data-teste={embutido?"copiloto-embutido":undefined} aria-label="Copiloto comercial" onClick={e=>e.stopPropagation()}>
 {!dentro&&<header className="pa-modal-topo pa-copiloto-topo"><h3><MessageCircle size={19}/> Copiloto comercial</h3><div><button className="btn btn-ghost btn-mini" disabled={!!busy||isDemo} onClick={()=>setTreinar(v=>!v)}>{treinar?"Voltar ao chat":"Treinamento"}</button><button className="btn btn-ghost btn-mini" disabled={!c||!!busy||exportando||isDemo} onClick={()=>exportar()}>{exportando?"Exportando…":"Exportar conversa"}</button>{!pagina&&<button type="button" className="btn btn-ghost btn-mini" onClick={onFechar} disabled={!!busy} aria-label="Fechar"><X size={18}/></button>}</div></header>}
 {(()=>{const prefs=<div className="pa-copiloto-preferencias"><label><input type="checkbox" checked={som} onChange={e=>mudarSom(e.target.checked)}/> Notificação sonora</label><label><input type="checkbox" checked={automatico} onChange={e=>mudarAuto(e.target.checked)}/> Gerar resposta automaticamente</label><label><input type="checkbox" checked={digitacao} disabled={!!busy} onChange={e=>{const v=e.target.checked;setDigitacao(v);try{localStorage.setItem('mimo-copiloto-digitacao',v?'1':'0')}catch{}}}/> Indicador de digitação no envio</label><small className="muted">{som&&!audioPronto?'Clique na tela para liberar o áudio. ':''}{automatico?'Claude prepara o rascunho da conversa aberta; você aprova o envio.':'Geração manual.'}</small>{dentro&&<span className="pa-copiloto-botoes"><button className="btn btn-ghost btn-mini" disabled={!!busy||isDemo} onClick={()=>setTreinar(v=>!v)}>{treinar?"Voltar ao chat":"Treinamento"}</button><button className="btn btn-ghost btn-mini" disabled={!c||!!busy||exportando||isDemo} onClick={()=>exportar()}>{exportando?"Exportando…":"Exportar conversa"}</button>{pagina&&<button type="button" className="btn btn-ghost btn-mini" onClick={()=>mudarCheia(!cheia)} title={cheia?'Sair da tela cheia (Esc)':'Abrir em tela cheia'} data-teste="copiloto-tela-cheia">{cheia?<Minimize2 size={15}/>:<Maximize2 size={15}/>} {cheia?'Sair da tela cheia':'Tela cheia'}</button>}</span>}</div>;return embutido?null:prefs})()}
 {!!busy&&<Esperando oque={busy}/>}
 {(erro||avisos.erro)&&<div className="alert alert-error">{erro||avisos.erro}</div>}
 {treinar?<TreinamentoCopiloto onFechar={()=>setTreinar(false)}/>:<><nav className="pa-copiloto-mobile">{[["lista","Conversas"],["chat","Chat"],["perfil","Inteligência"]].filter(([k])=>!embutido||k!=="lista").map(([k,v])=><button key={k} className={mobile===k?"ativo":""} onClick={()=>setMobile(k)}>{v}</button>)}</nav><div className={"pa-copiloto-grid pa-copiloto-v3 modo-"+mobile}>
 {!embutido&&<aside><div className="pa-remetente-acoes"><strong>Conversas ({lista.length})</strong><button className="pa-link" onClick={lerLista}><RefreshCw size={14}/></button></div>{nova?<NovaConversaCopiloto inicial={novaInicial} digitacao={digitacao} onFechar={()=>setNova(false)} aoAbrir={async(conversa,existente)=>{setNova(false);setAviso(existente?'Esse número já tinha uma conversa aqui. Abri a que existe; nada foi enviado.':'');await lerLista();setId(conversa);setMobile('chat')}}/>:<button type="button" className="btn btn-ghost btn-mini" disabled={!!busy} onClick={()=>{setAviso('');setNova(true)}} data-teste="copiloto-nova"><MessageCircle size={15}/> Nova conversa por número</button>}{aviso&&<small className="pa-nova-aviso">{aviso}</small>}<input className="pa-copiloto-busca" placeholder="Buscar conversa…" value={busca} onChange={e=>setBusca(e.target.value)}/><select value={filtro} onChange={e=>setFiltro(e.target.value)}><option value="todos">Todas</option><option value="cliente">Aguardando equipe</option><option value="equipe">Aguardando cliente</option></select>
 {lista.filter(x=>(filtro==='todos'||x.direcao===filtro)&&[x.nome,x.telefone,x.rotulo].join(' ').toLowerCase().includes(busca.toLowerCase())).map(x=><button key={x.id} className={'pa-copiloto-item '+(x.id===id?'ativo':'')} disabled={!!busy} onClick={()=>{setId(x.id);setMobile('chat')}}><b>{x.nome}{novas[x.id]!=null&&<span className="pa-copiloto-nova">Nova</span>}</b><small>{x.rotulo} · {x.telefone}</small><span>{x.ultima||'Novo teste, sem mensagens'}</span><small>{x.direcao==='cliente'?'Aguardando equipe':x.direcao==='equipe'?'Aguardando cliente':'Pronto para iniciar'}</small></button>)}
 {!lista.length&&<p className="muted">As conversas aparecem após o primeiro envio direto pela fila de salões ou por “Nova conversa por número”.</p>}</aside>}
 <main>{!c?<p className="muted">Selecione uma conversa.</p>:<><div className="pa-copiloto-cab"><b>{atual?.nome||'Conversa'}</b><small>{embutido&&c.digitando&&!c.arquivada_em?<strong className="pa-cab-digitando" data-teste="copiloto-cab-digitando">digitando…</strong>:embutido?<>{tel(c.telefone)} · sai pelo {c.rotulo||atual?.rotulo||c.instancia}{modoImpl==='comercial'?'':modoImpl==='concluida'?' · cadastro concluído':' · implantação '+modoImpl}</>:<>{c.instancia} · {c.telefone} · {modoImpl==='comercial'?'Comercial':modoImpl==='concluida'?'Cadastro concluído':'Implantação '+modoImpl}</>}</small>{(()=>{const botoes=<>{embutido&&!c.arquivada_em&&<button className="btn btn-ghost btn-mini pa-cab-trocar" disabled={!!busy||['iniciando','ativa','pausada'].includes(modoImpl)} title={['iniciando','ativa','pausada'].includes(modoImpl)?'Em implantação, a conversa segue pelo número em que começou':'Continuar esta conversa por outro número de vendas'} onClick={()=>trocaNum?setTrocaNum(null):abrirTroca()} data-teste="copiloto-trocar"><RefreshCw size={13}/> Trocar número</button>}{embutido&&<button className="btn btn-ghost btn-mini pa-cab-exportar" disabled={!!busy||exportando||isDemo} onClick={()=>exportar()} data-teste="copiloto-exportar">{exportando?'Exportando…':'Exportar conversa'}</button>}{c.pode_reiniciar&&<button className="btn btn-ghost btn-mini" disabled={!!busy||exportando} onClick={()=>setReiniciar(v=>!v)}>Reiniciar conversa de teste</button>}{c.testes_anteriores?.length>0&&<select aria-label="Exportar teste anterior" value="" disabled={!!busy||exportando} onChange={e=>{if(e.target.value)exportar(e.target.value)}}><option value="">Exportar teste anterior…</option>{c.testes_anteriores.map(a=><option key={a.id} value={a.id}>{new Date(a.arquivada_em).toLocaleString('pt-BR')}</option>)}</select>}</>;if(!embutido)return botoes;return <>{acoesCab}<span className="pa-cab-mais"><button type="button" className={"cx-org-b pa-cab-mais-b"} aria-expanded={cabMais} aria-label="Mais opções da conversa" title="Mais opções: trocar número, exportar" onClick={()=>setCabMais(v=>!v)} data-teste="copiloto-cab-mais"><MoreHorizontal size={16}/></button>{cabMais&&<><button type="button" className="cx-prefs-fundo" aria-label="Fechar" onClick={()=>setCabMais(false)}/><div className="pa-cab-menu" role="menu" data-teste="copiloto-cab-menu" onClick={e=>{if(!e.target.closest('select'))setCabMais(false)}} onChange={()=>setCabMais(false)}>{botoes}</div></>}</span></>})()}</div>
 {trocaNum&&c&&<section className="pa-copiloto-perfil pa-troca" data-teste="copiloto-troca">
  <strong>Continuar por outro número</strong>
  <small>Esta conversa foi iniciada e corre pelo <b>{c.rotulo||atual?.rotulo||c.instancia}</b>. Ao trocar, o histórico e a ficha continuam aqui, e as próximas mensagens saem pelo número escolhido.</small>
  {trocaNum.numeros===null?<small className="muted">Lendo os números…</small>:trocaNum.numeros.length===0?<small className="muted">Não há outro número de vendas cadastrado. Conecte um em Comercial › Números.</small>:
   <select aria-label="Número para continuar" value={trocaNum.para} disabled={trocaNum.indo} onChange={e=>conferirTroca(e.target.value)} data-teste="copiloto-troca-numero"><option value="">Escolha o número</option>{trocaNum.numeros.map(n=><option key={n.instancia} value={n.instancia}>{n.rotulo} · {n.estado==='open'?'conectado':'desconectado'}</option>)}</select>}
  {trocaNum.para&&trocaNum.indo&&!trocaNum.conf&&<small className="muted">Conferindo…</small>}
  {trocaNum.conf?.ok&&<p className="pa-troca-aviso" role="alert" data-teste="copiloto-troca-aviso">O salão vai receber a próxima mensagem do <b>{trocaNum.conf.para}</b>, um número que ele ainda não conhece. Vale se apresentar de novo na primeira mensagem.{trocaNum.conf.respondeu?'':' Como ele ainda não respondeu nesta conversa, a troca conta como abordagem nova no teto de hoje desse número.'} O que ele ainda mandar para o {trocaNum.conf.de} continua chegando aqui.</p>}
  {trocaNum.conf&&!trocaNum.conf.ok&&<p className="pa-troca-aviso nao" role="alert" data-teste="copiloto-troca-nao">{trocaNum.conf.texto||'Não deu para trocar por esse número.'}</p>}
  {trocaNum.erro&&<p className="pa-troca-aviso nao" role="alert">{trocaNum.erro}</p>}
  <div className="pa-copiloto-acoes">
   {trocaNum.conf?.ok&&<button className="btn btn-primary" disabled={trocaNum.indo} onClick={confirmarTroca} data-teste="copiloto-troca-confirmar">{trocaNum.indo?'Trocando…':'Continuar pelo '+trocaNum.conf.para}</button>}
   {trocaNum.conf?.motivo==='ja_existe'&&trocaNum.conf.conversa&&<button className="btn btn-primary" onClick={()=>{const k=trocaNum.conf.conversa;setTrocaNum(null);setId(k)}}>Abrir a conversa que já existe</button>}
   <button className="btn btn-ghost" disabled={trocaNum.indo&&!!trocaNum.conf?.ok} onClick={()=>setTrocaNum(null)}>Cancelar</button>
  </div>
 </section>}
 <div className="pa-copiloto-chat" ref={chatRef}>{!c.mensagens?.length&&<p className="muted">Nova conversa de teste. Escreva ou gere a primeira abordagem para começar. Nenhuma mensagem é enviada automaticamente.</p>}{c.mensagens?.map((m,i)=><Fragment key={m.id}>{(c.trocas??[]).filter(t=>t.em<=m.em&&(i===0||t.em>c.mensagens[i-1].em)).map(t=><p key={t.em} className="pa-troca-marca" data-teste="copiloto-troca-marca">A conversa passou do {t.de} para o {t.para}{t.por_nome?' · '+t.por_nome.split(' ')[0]:''} · {new Date(t.em).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}</p>)}<div className={'pa-copiloto-bolha '+m.direcao}><small>{m.direcao==='cliente'?(embutido?'Salão':'Cliente'):m.por_nome?<span title={'Enviada por '+m.por_nome+', pela MIMO'} data-teste="copiloto-por">{m.por_nome.split(' ')[0]}</span>:m.fora?<>Equipe <span className="pa-fora" title="Não saiu pela MIMO: foi escrita direto no WhatsApp Web ou no celular do número" data-teste="copiloto-fora">feita pelo WhatsApp Web</span></>:'Equipe'}</small><div>{m.texto}</div><small>{embutido?new Date(m.em).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):new Date(m.em).toLocaleString('pt-BR')}</small>{situacaoDaMensagem(m)&&<Selo status={situacaoDaMensagem(m)} aoReenviar={c.arquivada_em||implantando?null:()=>{editado.current=true;setTexto(m.texto);setPartes([])}}/>}</div></Fragment>)}{(c.trocas??[]).filter(t=>!c.mensagens?.length||t.em>c.mensagens.at(-1).em).map(t=><p key={t.em} className="pa-troca-marca" data-teste="copiloto-troca-marca">A conversa passou do {t.de} para o {t.para}{t.por_nome?' · '+t.por_nome.split(' ')[0]:''} · {new Date(t.em).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}</p>)}{c.digitando&&!c.arquivada_em&&<div className="pa-copiloto-bolha cliente pa-digitando" aria-live="polite" data-teste="copiloto-digitando"><span className="pa-pontos" aria-hidden="true"><i/><i/><i/></span><div>{embutido?'O salão está digitando':'digitando'}</div></div>}</div>
 {(()=>{const u=c.mensagens?.at(-1);const su=situacaoDaMensagem(u);if(!u||!su||c.arquivada_em)return null;if(su==='recusada'||su==='pendente')return <div className={'pa-situacao '+su} role="status" data-teste="copiloto-situacao">{su==='recusada'?<Ban size={16}/>:<Clock size={16}/>} {su==='recusada'?'O WhatsApp recusou a sua última mensagem: ela não chegou ao salão. Veja o aviso de restrição no WhatsApp do chip.':'Sua última mensagem ainda não foi confirmada pelo WhatsApp. Pode não ter saído.'}</div>;const [frase,Icone]=u.status==='lido'?['Sua última mensagem foi lida',CheckCheck]:u.status==='entregue'?['Sua última mensagem foi entregue, ainda não foi lida',CheckCheck]:['Sua última mensagem saiu, ainda não chegou no celular do salão',Check];return <div className={'pa-situacao '+u.status} role="status" data-teste="copiloto-situacao"><Icone size={16}/> {frase}</div>})()}
 <div className={"pa-copiloto-editor"+(embutido&&!maisOpcoes?" pa-ed-enxuto":"")}>
 {reiniciar&&<section className="pa-copiloto-perfil"><strong>Começar do zero?</strong><small>O histórico e as análises anteriores ficam arquivados. A implantação pendente será encerrada e seu link invalidado. Contas reais, salões e mensagens do WhatsApp não serão apagados.</small><div className="pa-copiloto-acoes"><button className="btn btn-primary" disabled={!!busy} onClick={reiniciarTeste}>{busy==='reiniciar'?'Reiniciando…':'Confirmar novo teste'}</button><button className="btn btn-ghost" disabled={!!busy} onClick={()=>setReiniciar(false)}>Cancelar</button></div></section>}
 {modoImpl==='comercial'&&!transferir&&<button className="btn btn-ghost btn-mini pa-ed-extra" disabled={!!busy||isDemo} onClick={()=>{setSug({profissionais:perfil?.impl_profissionais||'',servicos:perfil?.impl_servicos||'',horarios:perfil?.impl_horarios||''});setAceite(false);setTransferir(true)}}>Ativar assistente de implantação MIMO</button>}
 {transferir&&modoImpl==='comercial'&&<section className="pa-copiloto-perfil"><strong>Transferir no mesmo WhatsApp</strong><small>Revise os dados que serão confirmados pela cliente. A assistente enviará a apresentação e assumirá após o aceite.</small><label>Profissionais<input value={sug.profissionais} onChange={e=>setSug(v=>({...v,profissionais:e.target.value}))}/></label><label>Serviços<textarea rows={2} value={sug.servicos} onChange={e=>setSug(v=>({...v,servicos:e.target.value}))}/></label><label>Horários<input value={sug.horarios} onChange={e=>setSug(v=>({...v,horarios:e.target.value}))}/></label><label><input type="checkbox" checked={aceite} onChange={e=>setAceite(e.target.checked)}/> A cliente aceitou iniciar a adesão.</label><div className="pa-copiloto-acoes"><button className="btn btn-primary" disabled={!aceite||!!busy} onClick={()=>mudarImpl('iniciar')}>Confirmar ativação</button><button className="btn btn-ghost" disabled={!!busy} onClick={()=>setTransferir(false)}>Cancelar</button></div></section>}
 {modoImpl!=='comercial'&&<section className="pa-copiloto-perfil"><strong>{implantando?'Em implantação':'Implantação'} · {c.implantacao_cadastro||modoImpl}</strong><small>Etapa: {c.implantacao_passo||'Dados cadastrais'}</small>{c.implantacao_ultimo_contato&&<small>Último contato: {new Date(c.implantacao_ultimo_contato).toLocaleString('pt-BR')}</small>}<small>Lembretes: {c.implantacao_lembrete_em?`1 tentativa (${c.implantacao_lembrete_ok===true?'enviada':c.implantacao_lembrete_ok===false?'não enviada':'aguardando resultado'})`:'0'}</small>{c.implantacao_erro&&<small>{c.implantacao_erro}</small>}{modoImpl==='ativa'&&<button className="btn btn-ghost" disabled={!!busy} onClick={()=>mudarImpl('pausar')}>Pausar e assumir atendimento</button>}{modoImpl==='pausada'&&<button className="btn btn-ghost" disabled={!!busy} onClick={()=>mudarImpl('retomar')} >{c.implantacao_cadastro==='encerrada'&&c.implantacao_passo==='documento'?'Reabrir etapa de documento':'Retomar na próxima mensagem da cliente'}</button>}{implantando&&<small>Assistente conduz o cadastro automaticamente. Pause para enviar manualmente.</small>}
  {['ativa','pausada'].includes(modoImpl)&&c.implantacao_cadastro==='enviado'&&<div className="pa-link-novo" data-teste="impl-link-novo">
   {linkNovo==='confirmar'?<>
    <small><b>Mandar um link novo de criar a senha?</b> Ele sai agora para a cliente, por este número, e o link anterior deixa de valer. O link não aparece aqui: o histórico mostra “[link enviado]”.</small>
    <div className="pa-copiloto-acoes"><button className="btn btn-primary" disabled={!!busy} onClick={mandarLinkNovo} data-teste="impl-link-confirmar">{busy==='implantacao'?'Enviando…':'Mandar link novo'}</button><button className="btn btn-ghost" disabled={!!busy} onClick={()=>setLinkNovo(null)}>Cancelar</button></div>
   </>:<>
    <button className="btn btn-ghost" disabled={!!busy} onClick={()=>setLinkNovo('confirmar')} data-teste="impl-link-abrir"><RefreshCw size={14}/> Mandar link novo de criar a senha</button>
    {linkNovo==='enviado'?<small className="pa-link-novo-ok" role="status" data-teste="impl-link-ok">Link novo enviado. O anterior deixou de valer.</small>:<small>Use quando a cliente disser que o link não abre ou expirou.</small>}
   </>}
  </div>}
  {(['ativa','pausada'].includes(modoImpl)||passar?.feito)&&<PassarRascunho passar={passar} busy={busy} abrir={abrirPassar} fechar={()=>setPassar(null)} mudar={v=>setPassar(p=>({...p,...v}))} confirmar={confirmarPassar}/>}</section>}
 {!implantando&&<><div className="pa-ed-extra"><PersonasCopiloto personas={personas} selecionada={persona} onSelecionar={setPersona} onAtualizar={lerPersonas} disabled={!!busy||isDemo||!personasProntas}/></div><div className="pa-copiloto-acoes pa-ed-ferramentas"><label className="pa-ed-extra">Modelo da IA <select aria-label="Modelo da IA comercial" value={modelo} disabled={!!busy||isDemo} onChange={e=>{const m=e.target.value;setModelo(m);try{localStorage.setItem('mimo-copiloto-modelo',m)}catch{}}}>{modelos.map(([id,nome])=><option key={id} value={id}>Claude {nome}</option>)}</select></label>{ultimo==null&&<label>Objetivo da primeira abordagem <select aria-label="Objetivo da primeira abordagem" value={objetivoInicial} disabled={!!busy||isDemo} onChange={e=>setObjetivoInicial(e.target.value)}>{objetivosIniciais.map(([valor,nome])=><option key={valor} value={valor}>{nome}</option>)}</select></label>}{ultimo!=null&&<button className="btn btn-ghost btn-mini" onClick={()=>setOrientar(v=>!v)}>Orientar IA</button>}<button className="btn btn-ghost btn-mini" onClick={()=>gerar()} data-teste="copiloto-gerar" disabled={!!busy||(isDemo&&ultimo==null)||(ultimo==null&&['livre','pos_ligacao','objecao'].includes(objetivoInicial)&&!instrucao.trim())}><Sparkles size={15}/>{busy==='ia'?'Analisando…':ultimo==null?'Gerar primeira abordagem':analise?'Regenerar':'Gerar resposta'}</button>{embutido&&<button type="button" className="btn btn-ghost btn-mini pa-ed-mais" title="Persona, modelo da IA, dividir em duas mensagens e a assistente de implantação" onClick={()=>setMaisOpcoes(v=>!v)} data-teste="copiloto-mais-opcoes">{maisOpcoes?'Menos opções':'Mais opções'}</button>}</div>{(orientar||ultimo==null)&&<textarea aria-label={ultimo==null?'Contexto inicial da conversa':'Orientação para a próxima resposta'} rows={2} maxLength={600} placeholder={ultimo==null?'Contexto inicial: informe fatos e o objetivo do contato (opcional, salvo abordagem personalizada, pós-ligação ou objeção)':'Orientação para a próxima resposta'} value={instrucao} onChange={e=>setInstrucao(e.target.value)} disabled={!!busy}/>}
 {modeloRascunho&&<small className="muted">Última geração: Claude {modelos.find(([id])=>id===modeloRascunho)?.[1]||modeloRascunho}{modeloRascunho!==modelo?' · Modelo alterado; gere novamente para comparar.':''}</small>}
 {semRascunho&&<div className="pa-sem-rascunho" role="status" data-teste="copiloto-sem-rascunho"><span><b>A IA não escreveu resposta agora.</b> {analise.risco_operacional||analise.proximo_passo||analise.estrategia||'A regra para este momento da conversa é esperar.'}</span><button type="button" className="btn btn-ghost btn-mini" disabled={!!busy} onClick={()=>gerar({forcar:true})} data-teste="copiloto-forcar"><Sparkles size={14}/>Escrever mesmo assim</button></div>}
 {aguardando&&<small className="muted">Aguardando a sequência de mensagens da cliente…</small>}{desatualizada&&<div className="alert alert-error">Chegou mensagem nova. Leia antes de enviar: gere outra sugestão{texto.trim()?<> ou <button type="button" className="plat-link" disabled={!!busy} onClick={()=>{setAguardando(false);setAnalise(a=>a?{...a,ultimo_id:ultimo}:a);editado.current=true}} data-teste="copiloto-manter">mantenha o texto que está escrito</button></>:null}.</div>}
 <div className={"pa-copiloto-acoes"+(partes.length>0?"":" pa-ed-extra")}><button type="button" className="btn btn-ghost btn-mini" disabled={!!busy||!texto.trim()||partes.length>0} onClick={dividir}>Dividir em duas mensagens</button>{partes.length>0&&<><small>Próxima parte aguardando aprovação</small><button type="button" className="btn btn-ghost btn-mini" disabled={!!busy} onClick={()=>{setTexto([texto,...partes].join('\n\n'));setPartes([])}}>Reunir</button></>}</div>{busy==='enviar'&&digitacao&&<small className="muted">Enviando mensagem aprovada…</small>}<textarea className="pa-msg-texto" rows={4} maxLength={2000} value={texto} disabled={!!busy} onChange={e=>{editado.current=true;setTexto(e.target.value)}} placeholder="Escreva ou gere uma resposta para revisar."/><button className="btn btn-primary" disabled={!!busy||!texto.trim()||!!desatualizada||isDemo} onClick={enviar}><Send size={16}/>{busy==='enviar'?'Enviando…':embutido?<><span className="cx-so-largo">Aprovar e enviar</span><span className="cx-so-estreito">Enviar</span></>:'Aprovar e enviar'}</button><small className="muted pa-ed-extra">A IA não envia automaticamente. Respostas de texto recebidas após a integração. Status comercial sugerido, não alterado automaticamente.</small></>}</div></>}</main><aside className="pa-copiloto-inteligencia">{embutido?<PainelDoCopiloto perfil={perfil} antigo={perfilAntigo} naoSalva={analise?.perfil_salvo===false} conversa={c} dias={dias} aoAbrirSalao={aoAbrirSalao}/>:<><strong>Inteligência comercial</strong> {perfil&&<section className="pa-copiloto-perfil"><header><strong>Inteligência comercial</strong><span className={'pa-calor '+perfil.temperatura}>{calor[perfil.temperatura]||'Não identificada'}{perfil.temperatura!=='desconhecida'&&' · '+perfil.score+'/100'}</span></header>
 {perfilAntigo&&<small className="muted">Ficha anterior: há mensagens novas. Atualize a análise.</small>}
 {perfil.temperatura!=='desconhecida'&&<div className="pa-score"><span style={{width:Math.max(0,Math.min(100,Number(perfil.score)||0))+'%'}}/></div>}
 <small className="muted">Índice estimado de interesse comercial, não probabilidade de compra.</small>
 <div className="pa-copiloto-perfil-grid">{[['Etapa',perfil.etapa],['Intenção',perfil.intencao],['Responsável',perfil.responsavel],['Como atende',perfil.forma_atendimento],['Sistema atual',perfil.sistema_atual],['Necessidades',perfil.necessidades],['Objeções',perfil.objecoes],['O que falta descobrir',perfil.desconhecido]].map(([k,v])=><div key={k}><small>{k}</small><b>{v||'Não identificado'}</b></div>)}</div>
 <div className="pa-copiloto-perfil-grid">{[['Compatibilidade',perfil.compatibilidade],['Necessidade',perfil.necessidade_nivel],['Intenção de compra',perfil.intencao_compra],['Viabilidade do próximo passo',perfil.viabilidade]].map(([k,v])=><div key={k}><small>{k}</small><b>{v?.replaceAll('_',' ')||'Ainda não avaliada'}</b></div>)}</div>{perfil.acao_comercial&&<><div className="pa-copiloto-perfil-grid">{[['Sinal recente',perfil.tipo_sinal],['Tom observado',perfil.tom_observado],['Próxima ação',perfil.acao_comercial],['Requisito indispensável',perfil.requisito_indispensavel]].map(([k,v])=><div key={k}><small>{k}</small><b>{v?.replaceAll('_',' ')||'Não identificado'}</b></div>)}</div><div><small>Argumentos já usados</small><p>{perfil.argumentos_ja_usados||'Não identificado'}</p></div>{Array.isArray(perfil.sinais_ids)&&perfil.sinais_ids.length>0&&<small>Mensagens de evidência: {perfil.sinais_ids.join(', ')}</small>}</>}<div><small>Objetivo comercial</small><p>{perfil.objetivo_comercial||'Ainda não avaliado'}</p></div><div><small>Lacuna crítica</small><p>{perfil.lacuna_critica||'Ainda não avaliada'}</p></div><div><small>Risco operacional</small><p>{perfil.risco_operacional||'Ainda não avaliado'}</p></div>
 <div><small>Memória da negociação</small><p>{perfil.resumo}</p></div><div><small>Sinais observados</small><p>{perfil.evidencias}</p></div><div><small>Estratégia</small><p>{perfil.estrategia}</p></div><div><small>Próximo passo sugerido</small><p>{perfil.proximo_passo}</p></div><small>Status sugerido: {perfil.status} · revisão humana</small>{analise?.perfil_salvo===false&&<small className="muted">Ficha gerada, mas não salva (atualize a conversa).</small>}</section>}{!perfil&&<p className="muted">Gere uma análise para conhecer o perfil, as necessidades e a estratégia desta negociação.</p>}</>}</aside></div></>}</div></div></Fora>
}
