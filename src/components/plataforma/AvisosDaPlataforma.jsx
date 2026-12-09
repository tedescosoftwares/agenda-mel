// 5.61.0: os avisos de dentro da Plataforma.
//  - FaixaDeNumeros: enquanto um número de WhatsApp da MIMO (do guia ou de vendas) está caído, uma faixa no topo de
//    todas as telas diz qual caiu, desde quando e por qual número o atendimento segue. Some quando ele volta.
//  - SinoDaPlataforma: o sino do topo, que era só um desenho, abre os avisos de quem está logado (caiu / voltou).
// Só no painel: nada disso sai por e-mail, push ou WhatsApp.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { TriangleAlert, X } from 'lucide-react'
import { supabase, isDemo } from '../../lib/supabase'
import { BellIcon } from '../icons'

const demoLigada = () => { try { return isDemo && sessionStorage.getItem('demo-numero-caiu') === '1' } catch { return false } }
const hora = (iso) => {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const h = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  return d.toDateString() === new Date().toDateString() ? `às ${h}` : `em ${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}, às ${h}`
}
const haQuanto = (iso) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
  return m < 1 ? 'agora' : m < 60 ? `há ${m} min` : m < 1440 ? `há ${Math.round(m / 60)} h` : `há ${Math.round(m / 1440)} d`
}
const lista = (nomes) => nomes.length <= 1 ? (nomes[0] ?? '') : `${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1)}`

// o texto de um número caído: qual, desde quando e quem está no lugar
export function textoDoNumeroCaido(n) {
  const no = Array.isArray(n.no_lugar) ? n.no_lugar.filter(Boolean) : []
  if (n.papel === 'guia') return {
    titulo: `O WhatsApp do guia caiu ${hora(n.fora_desde)}`,
    resto: `${n.rotulo}. ${no.length ? `O atendimento do guia segue pelo ${lista(no)}.` : 'Nenhum outro número do guia está conectado: o guia está sem atendimento no WhatsApp.'}`,
  }
  return {
    titulo: `O número de vendas caiu ${hora(n.fora_desde)}`,
    resto: `${n.rotulo}. As conversas dele ficam paradas até ele voltar. ${no.length ? `Novas abordagens saem pelo ${lista(no)}.` : 'Nenhum outro número de vendas está conectado.'}`,
  }
}

const DEMO_CAIDOS = () => [{ instancia: 'mimo-guia', papel: 'guia', rotulo: 'Número principal do guia (final 0000)', fora_desde: new Date(Date.now() - 42 * 60000).toISOString(), no_lugar: ['Número do guia (final 0002)'] }]

export function FaixaDeNumeros() {
  const navigate = useNavigate()
  const [caidos, setCaidos] = useState([])
  const [fechados, setFechados] = useState(() => { try { return JSON.parse(sessionStorage.getItem('mimo-numero-caiu-fechados') || '[]') } catch { return [] } })
  useEffect(() => {
    let vivo = true
    const ler = async () => {
      if (document.hidden) return
      if (isDemo) { if (vivo) setCaidos(demoLigada() ? DEMO_CAIDOS() : []); return }
      const { data, error } = await supabase.rpc('numeros_vigia_situacao')
      if (vivo && !error && Array.isArray(data)) setCaidos(data)   // banco sem a 371: fica como está (sem faixa)
    }
    ler()
    const t = setInterval(ler, 60000)
    document.addEventListener('visibilitychange', ler)
    return () => { vivo = false; clearInterval(t); document.removeEventListener('visibilitychange', ler) }
  }, [])
  const chave = (n) => `${n.instancia}:${n.fora_desde}`
  const fechar = (n) => { const v = [...fechados, chave(n)].slice(-30); setFechados(v); try { sessionStorage.setItem('mimo-numero-caiu-fechados', JSON.stringify(v)) } catch { /* sem armazenamento: só não lembra */ } }
  const visiveis = caidos.filter((n) => !fechados.includes(chave(n)))
  if (!visiveis.length) return null
  return (
    <div className="plat-faixas" data-teste="plat-numero-caiu">
      {visiveis.map((n) => {
        const t = textoDoNumeroCaido(n)
        return (
          <div key={chave(n)} className="plat-faixa" role="alert">
            <TriangleAlert size={18} aria-hidden="true" />
            <p><b>{t.titulo}.</b> {t.resto}</p>
            <button type="button" className="plat-faixa-ir" onClick={() => navigate('/plataforma/comercial')}>Ver os números</button>
            <button type="button" className="plat-faixa-x" onClick={() => fechar(n)} aria-label="Fechar este aviso"><X size={16} /></button>
          </div>
        )
      })}
    </div>
  )
}

const DEMO_AVISOS = () => [
  { id: 'd1', title: 'O WhatsApp do guia caiu: Número principal do guia (final 0000)', body: 'Fora do ar desde 14:10. O atendimento do guia segue pelo Número do guia (final 0002).', action_url: '/plataforma/comercial', created_at: new Date(Date.now() - 42 * 60000).toISOString(), read_at: null },
  { id: 'd2', title: 'O número de vendas voltou: Chip 1 (final 1101)', body: 'Reconectou às 09:32. Estava fora desde 08/12 22:15.', action_url: '/plataforma/comercial', created_at: new Date(Date.now() - 6 * 3600000).toISOString(), read_at: new Date().toISOString() },
]

export function SinoDaPlataforma() {
  const navigate = useNavigate()
  const [avisos, setAvisos] = useState([])
  const [aberto, setAberto] = useState(false)
  const caixa = useRef(null)
  const ler = useCallback(async () => {
    if (isDemo) { setAvisos((v) => (v.length || !demoLigada() ? v : DEMO_AVISOS())); return }
    const { data, error } = await supabase.from('notifications').select('id, title, body, action_url, created_at, read_at').order('created_at', { ascending: false }).limit(20)
    if (!error && Array.isArray(data)) setAvisos(data)
  }, [])
  useEffect(() => {
    ler()
    const t = setInterval(() => { if (!document.hidden) ler() }, 60000)
    return () => clearInterval(t)
  }, [ler])
  useEffect(() => {
    if (!aberto) return
    const fora = (e) => { if (caixa.current && !caixa.current.contains(e.target)) setAberto(false) }
    const esc = (e) => { if (e.key === 'Escape') setAberto(false) }
    document.addEventListener('mousedown', fora); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', fora); document.removeEventListener('keydown', esc) }
  }, [aberto])
  const novos = avisos.filter((a) => !a.read_at).length
  const abrir = async () => {
    const vai = !aberto
    setAberto(vai)
    if (!vai || !novos) return
    const agora = new Date().toISOString(), ids = avisos.filter((a) => !a.read_at).map((a) => a.id)
    // a bolinha some ao abrir; o destaque de "novo" fica até fechar
    if (!isDemo) await supabase.from('notifications').update({ read_at: agora }).in('id', ids)
  }
  const fecharELer = () => { setAberto(false); setAvisos((v) => v.map((a) => (a.read_at ? a : { ...a, read_at: new Date().toISOString() }))) }
  return (
    <div className="plat-sino-caixa" ref={caixa}>
      <button type="button" className="plat-sino" aria-label={novos ? `Avisos: ${novos} ${novos === 1 ? 'novo' : 'novos'}` : 'Avisos'} aria-expanded={aberto} onClick={() => (aberto ? fecharELer() : abrir())} data-teste="plat-sino">
        <BellIcon />{novos > 0 && <span className="nav-ponto" />}
      </button>
      {aberto && (
        <div className="plat-avisos" role="dialog" aria-label="Avisos" data-teste="plat-avisos">
          <strong>Avisos</strong>
          {avisos.length === 0 && <p className="muted">Nenhum aviso por aqui.</p>}
          {avisos.map((a) => (
            <button type="button" key={a.id} className={'plat-aviso' + (a.read_at ? '' : ' novo')} onClick={() => { fecharELer(); if (a.action_url) navigate(a.action_url) }}>
              <b>{a.title}</b>
              {a.body && <span>{a.body}</span>}
              <small>{haQuanto(a.created_at)}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
