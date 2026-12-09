import { useCallback,useEffect,useRef,useState } from 'react'
import { supabase,isDemo } from '../../../lib/supabase'

function preferencia(chave){try{return localStorage.getItem(chave)==='1'}catch{return false}}
function guardar(chave,valor){try{localStorage.setItem(chave,valor?'1':'0')}catch{}}

// Um único monitor por aba Abordagem. Não toca na primeira leitura, nem
// repete o som por causa de polling. Som sintetizado, sem arquivo externo.
export function useCopilotoAvisos(){
 const [som,setSom]=useState(()=>preferencia('mimo-copiloto-som'))
 const [automatico,setAutomatico]=useState(()=>preferencia('mimo-copiloto-auto'))
 const [lista,setLista]=useState([])
 const [novas,setNovas]=useState({})
 const [erro,setErro]=useState('')
 const [audioPronto,setAudioPronto]=useState(false)
 const audio=useRef(null), vistos=useRef(null), emVoo=useRef(false), vivo=useRef(false), somRef=useRef(som)
 const tocar=useCallback(()=>{
  const ctx=audio.current
  if(!ctx||ctx.state!=='running')return
  try{
   const inicio=ctx.currentTime
   ;[660,880].forEach((hz,i)=>{
    const o=ctx.createOscillator(),g=ctx.createGain(),t=inicio+i*.115
    o.type='sine';o.frequency.value=hz;g.gain.setValueAtTime(.001,t);g.gain.exponentialRampToValueAtTime(.095,t+.025);g.gain.exponentialRampToValueAtTime(.001,t+.16)
    o.connect(g);g.connect(ctx.destination);o.start(t);o.stop(t+.18)
   })
  }catch{}
 },[])
 const preparar=useCallback(async()=>{
  try{
   const Audio=window.AudioContext||window.webkitAudioContext
   if(!Audio)return false
   if(!audio.current||audio.current.state==='closed')audio.current=new Audio()
   await audio.current.resume()
   const ok=audio.current.state==='running'
   if(vivo.current)setAudioPronto(ok)
   return ok
  }catch{return false}
 },[])
 const mudarSom=useCallback(async(v)=>{
  somRef.current=v;setSom(v);guardar('mimo-copiloto-som',v)
  if(v&&await preparar())tocar()
 },[preparar,tocar])
 const mudarAuto=useCallback(v=>{setAutomatico(v);guardar('mimo-copiloto-auto',v)},[])
 const lerLista=useCallback(async()=>{
  if(isDemo||emVoo.current)return
  emVoo.current=true
  try{
   const r=await supabase.rpc('abordagem_caixa')
   if(!vivo.current)return
   if(r.error){setErro(r.error.message);return}
   const atual=r.data??[]
   const antes=vistos.current
   const recebidas=[]
   if(antes)for(const x of atual){
    const ant=antes.get(x.id)
    if(x.direcao==='cliente'&&((ant!=null&&Number(x.ultimo_id)>Number(ant))||(ant==null&&x.ultimo_em&&Date.parse(x.ultimo_em)>antes.inicio)))recebidas.push(x)
   }
   const mapa=antes||new Map();mapa.inicio=Date.now()
   for(const x of atual)mapa.set(x.id,x.ultimo_id)
   vistos.current=mapa
   setLista(atual);setErro('')
   if(recebidas.length){
    setNovas(v=>{const n={...v};for(const x of recebidas)n[x.id]=x.ultimo_id;return n})
    if(somRef.current)tocar()
   }
  }catch(e){if(vivo.current)setErro(e.message||'Não foi possível atualizar as conversas.')}
  finally{emVoo.current=false}
 },[tocar])
 useEffect(()=>{
  vivo.current=true;lerLista()
  // 5.49: de 4 em 4 s, por aba aberta, era consulta demais para um banco pequeno: agora de 10 em 10 s e só com a aba à vista
  const t=setInterval(()=>{if(document.visibilityState==='visible')lerLista()},10000)
  const atualizar=()=>{if(document.visibilityState==='visible')lerLista()}
  const desbloquear=()=>{if(somRef.current)preparar()}
  document.addEventListener('visibilitychange',atualizar)
  document.addEventListener('pointerdown',desbloquear)
  document.addEventListener('keydown',desbloquear)
  window.addEventListener('focus',atualizar)
  return()=>{vivo.current=false;clearInterval(t);document.removeEventListener('visibilitychange',atualizar);document.removeEventListener('pointerdown',desbloquear);document.removeEventListener('keydown',desbloquear);window.removeEventListener('focus',atualizar);audio.current?.close().catch(()=>{});audio.current=null}
 },[lerLista,preparar])
 const marcarVista=useCallback((id,ultimo)=>setNovas(v=>{if(v[id]==null||Number(v[id])>Number(ultimo))return v;const n={...v};delete n[id];return n}),[])
 return {som,mudarSom,automatico,mudarAuto,lista,novas,marcarVista,lerLista,erro,audioPronto}
}
