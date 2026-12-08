import { useEffect, useRef, useState } from 'react'
import { Send } from 'lucide-react'
import { disparo } from '../../../lib/disparo'
import { isDemo } from '../../../lib/supabase'
import { enviarAbordagem } from '../../../lib/abordagemEnvio'

// 5.22 (348): abrir uma conversa no Copiloto direto por um número, sem passar pela fila de Abordagem.
// A primeira mensagem é escrita aqui e sai na hora; a partir daí é uma conversa normal do Copiloto.
const soDigitos = (t) => String(t ?? '').replace(/\D/g, '')
export default function NovaConversaCopiloto({ digitacao, aoAbrir, onFechar, inicial = null }) {
  const [chips, setChips] = useState(null)
  const [instancia, setInstancia] = useState('')
  // 5.42: quem vem de um pedido do guia chega com o número e o nome já preenchidos
  const [telefone, setTelefone] = useState(inicial?.telefone ?? '')
  const [nome, setNome] = useState(inicial?.nome ?? '')
  const [texto, setTexto] = useState('')
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)
  const pedido = useRef(null)
  useEffect(() => {
    let vivo = true
    if (isDemo) { setChips([{ instancia: 'demo', rotulo: 'Comercial', numero: '5513999990000', estado: 'open' }]); setInstancia('demo'); return }
    disparo('estado').then((r) => {
      if (!vivo) return
      const lista = (r.numeros || []).filter((n) => n.tipo === 'chip')
      setChips(lista)
      const padrao = lista.find((n) => n.estado === 'open') ?? lista[0]
      let salvo = ''
      try { salvo = localStorage.getItem('mimo-copiloto-chip') || '' } catch { /* sem armazenamento */ }
      setInstancia(lista.some((n) => n.instancia === salvo && n.estado === 'open') ? salvo : padrao?.instancia ?? '')
    }).catch((e) => { if (vivo) { setErro(e.message); setChips([]) } })
    return () => { vivo = false }
  }, [])
  const digitos = soDigitos(telefone)
  const numeroOk = /^(55)?[1-9][0-9]{9,10}$/.test(digitos)
  const chip = chips?.find((n) => n.instancia === instancia)
  const pode = numeroOk && texto.trim() && chip?.estado === 'open' && !enviando && !isDemo
  async function enviar() {
    if (!pode) return
    setEnviando(true); setErro('')
    const chave = JSON.stringify([instancia, digitos, texto.trim()])
    if (pedido.current?.chave !== chave) pedido.current = { chave, id: crypto.randomUUID() }
    try {
      const r = await enviarAbordagem(disparo, { novo: { telefone: digitos, nome: nome.trim() }, instancia, pedido: pedido.current.id, texto: texto.trim(), digitacao })
      try { localStorage.setItem('mimo-copiloto-chip', instancia) } catch { /* sem armazenamento */ }
      await aoAbrir(r.conversa, r.existente === true)
    } catch (e) { setErro(e.message) } finally { setEnviando(false) }
  }
  return (
    <section className="pa-copiloto-perfil pa-nova-conversa" data-teste="copiloto-nova-conversa">
      <strong>Nova conversa por número</strong>
      <small>Para chamar alguém que não está na fila de Abordagem. A mensagem sai pelo WhatsApp assim que você enviar.</small>
      {erro && <div className="alert alert-error">{erro}</div>}
      <label>WhatsApp, com DDD<input inputMode="tel" autoFocus value={telefone} onChange={(e) => setTelefone(e.target.value)} placeholder="(13) 99999-0000" /></label>
      {telefone && !numeroOk && <small className="pa-nova-aviso">Confira o número: DDD + telefone.</small>}
      <label>Nome do salão ou da pessoa <small>(opcional)</small><input value={nome} maxLength={80} onChange={(e) => setNome(e.target.value)} /></label>
      <label>Enviar pelo número
        <select value={instancia} onChange={(e) => setInstancia(e.target.value)} disabled={!chips?.length}>
          {chips === null && <option value="">Carregando…</option>}
          {chips?.length === 0 && <option value="">Nenhum número de disparo cadastrado</option>}
          {chips?.map((n) => <option key={n.instancia} value={n.instancia}>{n.rotulo || n.instancia}{n.numero ? ` · ${n.numero}` : ''}{n.estado === 'open' ? '' : ' (desconectado)'}</option>)}
        </select>
      </label>
      {chip && chip.estado !== 'open' && <small className="pa-nova-aviso">Este número está desconectado. Conecte em Mensagens › Disparos.</small>}
      <label>Primeira mensagem<textarea rows={4} maxLength={2000} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Oi! Aqui é da MIMO…" /></label>
      <div className="pa-copiloto-acoes">
        <button type="button" className="btn btn-primary btn-mini" disabled={!pode} onClick={enviar}><Send size={15} aria-hidden="true" /> {enviando ? 'Enviando…' : 'Enviar e abrir conversa'}</button>
        <button type="button" className="btn btn-ghost btn-mini" disabled={enviando} onClick={onFechar}>Cancelar</button>
      </div>
    </section>
  )
}
