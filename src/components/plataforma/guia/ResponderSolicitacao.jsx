// Comercial › Solicitações › Responder (5.39, migração 356). A resposta a uma solicitação sai por dentro da MIMO:
//   · WhatsApp: por um chip de vendas (o mesmo envio do Copiloto); a conversa fica na aba Conversas, com a IA;
//   · E-mail: em nome da MIMO, pela fila de e-mails da casa, só para o endereço que a pessoa deixou.
// A IA só escreve o rascunho; quem envia é a pessoa da equipe, depois de ler. Tudo o que sai fica no histórico.
import { useEffect, useRef, useState } from 'react'
import { X, Send, Sparkles, MessageCircle, Mail, LoaderCircle, Check, TriangleAlert, MessagesSquare } from 'lucide-react'
import Portal from '../../Portal'
import { supabase, isDemo } from '../../../lib/supabase'
import { disparo } from '../../../lib/disparo'
import { enviarAbordagem } from '../../../lib/abordagemEnvio'
import { haQuanto } from '../Pecas'
import { tel } from '../../../lib/guiaWa'

const TIPO = { quero_marcar: 'Quero marcar', sou_dono: 'Reivindicação', corrigir: 'Correção', remover: 'Pedido de remoção' }
const soDigitos = (t) => String(t ?? '').replace(/\D/g, '')
const numeroDe = (c) => { const d = soDigitos(c); return !String(c ?? '').includes('@') && /^(55)?[1-9][0-9]{9,10}$/.test(d) ? d : '' }
const bonito = (n) => { const d = soDigitos(n).replace(/^55(?=\d{10,11}$)/, ''); return d.length >= 10 ? `(${d.slice(0, 2)}) ${d.slice(2, d.length - 4)}-${d.slice(-4)}` : String(n ?? '') }
const STATUS_EMAIL = { na_fila: 'na fila', enviando: 'saindo', enviado: 'enviado', falhou: 'não saiu', erro: 'não saiu' }
const DEMO_IA = {
  whatsapp: { assunto: '', texto: 'Oi! Aqui é da MIMO, o guia de salões. Recebemos o seu pedido pela página do salão e queria confirmar alguns dados com você. Pode ser por aqui?' },
  email: { assunto: 'Sobre o seu pedido no guia da MIMO', texto: 'Recebemos o seu pedido pela página do salão no guia da MIMO.\n\nPara seguir, precisamos confirmar que você responde pelo salão. Pode nos contar qual é a sua relação com ele?' },
}

export default function ResponderSolicitacao({ i, salao, contatos = [], onFechar, onEnviou, onAbrirConversa }) {
  const numero = numeroDe(i.contato)
  const temEmail = !!i.email
  const [canal, setCanal] = useState(numero ? 'whatsapp' : 'email')
  const [texto, setTexto] = useState({ whatsapp: '', email: '' })
  const [assunto, setAssunto] = useState('')
  const [instrucao, setInstrucao] = useState('')
  const [chips, setChips] = useState(null)
  const [instancia, setInstancia] = useState('')
  const [ocupado, setOcupado] = useState('')   // 'ia' | 'enviar'
  const [erro, setErro] = useState('')
  const [feito, setFeito] = useState(null)     // { canal, conversa? }
  const pedido = useRef(null)
  const vivo = useRef(true)
  useEffect(() => { vivo.current = true; return () => { vivo.current = false } }, [])

  useEffect(() => {
    if (!numero) return
    if (isDemo) { setChips([{ instancia: 'demo', rotulo: 'Chip 1', numero: '5513990000001', estado: 'open' }]); setInstancia('demo'); return }
    disparo('estado').then((r) => {
      if (!vivo.current) return
      const lista = (r.numeros || []).filter((n) => n.tipo === 'chip')
      setChips(lista)
      let salvo = ''
      try { salvo = localStorage.getItem('mimo-copiloto-chip') || '' } catch { /* sem armazenamento */ }
      setInstancia(lista.some((n) => n.instancia === salvo && n.estado === 'open') ? salvo : (lista.find((n) => n.estado === 'open') ?? lista[0])?.instancia ?? '')
    }).catch((e) => { if (vivo.current) { setErro(e.message); setChips([]) } })
  }, [numero])

  const chip = chips?.find((n) => n.instancia === instancia)
  const atual = texto[canal]
  const podeCanal = canal === 'whatsapp' ? !!numero : temEmail
  const pode = podeCanal && !ocupado && !isDemo && (canal === 'whatsapp'
    ? atual.trim().length > 0 && chip?.estado === 'open'
    : atual.trim().length >= 10 && assunto.trim().length >= 3)

  async function gerar() {
    setOcupado('ia'); setErro('')
    try {
      const r = isDemo ? DEMO_IA[canal] : await disparo('solicitacao_escrever', { interesse: i.id, canal, instrucao: instrucao.trim() || undefined, atual: atual.trim() || undefined })
      if (!vivo.current) return
      setTexto((t) => ({ ...t, [canal]: r.texto ?? '' }))
      if (canal === 'email' && r.assunto) setAssunto(r.assunto)
    } catch (e) { if (vivo.current) setErro(e.message) } finally { if (vivo.current) setOcupado('') }
  }

  async function enviar() {
    if (!pode) return
    setOcupado('enviar'); setErro('')
    try {
      if (canal === 'email') {
        const { error } = await supabase.rpc('guia_solicitacao_email', { interesse_: i.id, assunto_: assunto.trim(), mensagem_: atual.trim() })
        if (error) throw new Error(/guia_solicitacao_email|schema cache|could not find/i.test(error.message ?? '') ? 'O banco ainda não tem a migração 356: rode o bat B.' : error.message)
        if (vivo.current) setFeito({ canal })
      } else {
        const chave = JSON.stringify([instancia, numero, atual.trim()])
        if (pedido.current?.chave !== chave) pedido.current = { chave, id: crypto.randomUUID() }
        // 5.61.2: reivindicação e correção vêm do próprio salão: a conversa nasce ligada a ele e ele vira "abordado" na fila
        const r = await enviarAbordagem(disparo, { novo: { telefone: numero, nome: [i.nome, salao?.nome].filter(Boolean).join(' · ').slice(0, 80), ...(['sou_dono', 'corrigir'].includes(i.tipo) && i.lugar_id ? { lugar: i.lugar_id } : {}) }, instancia, pedido: pedido.current.id, texto: atual.trim(), digitacao: true })
        try { localStorage.setItem('mimo-copiloto-chip', instancia) } catch { /* sem armazenamento */ }
        // o número já tinha conversa no Copiloto: nada saiu; a equipe segue por lá
        if (r.existente === true) { if (vivo.current) setFeito({ canal, conversa: r.conversa, existente: true }); return }
        await supabase.rpc('guia_solicitacao_whats', { interesse_: i.id, texto_: atual.trim(), conversa_: r.conversa ?? null })
        if (vivo.current) setFeito({ canal, conversa: r.conversa })
      }
      onEnviou?.()
    } catch (e) { if (vivo.current) setErro(e.message) } finally { if (vivo.current) setOcupado('') }
  }

  const fechar = () => { if (ocupado === 'enviar') return; if (!feito && (texto.whatsapp.trim() || texto.email.trim()) && !window.confirm('Fechar e descartar o que você escreveu?')) return; onFechar() }

  return (
    <Portal>
      <div className="modal-fundo plat-modal-fundo">
        <div className="modal-caixa plat-modal rs" role="dialog" aria-modal="true" aria-label="Responder a solicitação" onClick={(e) => e.stopPropagation()} data-teste="responder-solicitacao">
          <header className="pa-modal-topo">
            <h3>Responder · {TIPO[i.tipo] ?? i.tipo}</h3>
            <button type="button" onClick={fechar} aria-label="Fechar"><X size={18} /></button>
          </header>

          <div className="rs-pedido">
            <b>{i.nome || 'Sem nome'}</b> <span>sobre {salao?.nome ?? 'um salão do guia'} · {haQuanto(i.criado_em)}</span>
            {i.mensagem && <p>“{i.mensagem}”</p>}
          </div>

          {feito ? (
            <div className="rs-feito" data-teste="rs-feito">
              <span className="rs-feito-ico"><Check size={20} /></span>
              {feito.existente
                ? <p><b>Esse número já tem uma conversa no Copiloto.</b> Nada foi enviado agora, para não mandar mensagem repetida. Continue por lá.</p>
                : feito.canal === 'email'
                  ? <p><b>E-mail na fila de envio.</b> Sai em até um minuto, em nome da MIMO, para {i.email}. A situação aparece no histórico da solicitação.</p>
                  : <p><b>Mensagem enviada pelo WhatsApp.</b> A conversa ficou na aba Conversas: quando a pessoa responder, a resposta chega lá e a IA ajuda a continuar.</p>}
              <div className="rs-acoes">
                {feito.conversa && <button type="button" className="btn btn-primary rs-btn" onClick={() => onAbrirConversa?.(feito.conversa)}><MessagesSquare size={15} /> Abrir a conversa</button>}
                <button type="button" className="btn btn-ghost rs-btn" onClick={onFechar}>Fechar</button>
              </div>
            </div>
          ) : (<>
            <div className="pa-seg rs-canais" role="radiogroup" aria-label="Por onde responder">
              <button type="button" role="radio" aria-checked={canal === 'whatsapp'} className={canal === 'whatsapp' ? 'ativo' : ''} onClick={() => setCanal('whatsapp')}><MessageCircle size={14} /> WhatsApp</button>
              <button type="button" role="radio" aria-checked={canal === 'email'} className={canal === 'email' ? 'ativo' : ''} onClick={() => setCanal('email')}><Mail size={14} /> E-mail</button>
            </div>

            {!podeCanal ? (
              <p className="rs-sem">{canal === 'whatsapp' ? 'Esta pessoa não deixou um WhatsApp válido.' : 'Esta pessoa não deixou e-mail.'}{(canal === 'whatsapp' ? temEmail : !!numero) ? ' Use o outro canal.' : ''}</p>
            ) : (<>
              {canal === 'whatsapp' ? (
                <div className="rs-linha">
                  <span className="rs-para">Para <b>{bonito(numero)}</b></span>
                  <label className="rs-chip">Enviar pelo número
                    <select value={instancia} onChange={(e) => setInstancia(e.target.value)} disabled={!chips?.length || !!ocupado}>
                      {chips === null && <option value="">Carregando…</option>}
                      {chips?.length === 0 && <option value="">Nenhum chip de vendas cadastrado</option>}
                      {chips?.map((n) => <option key={n.instancia} value={n.instancia}>{n.rotulo || n.instancia}{n.numero ? ` · ${tel(n.numero)}` : ''}{n.estado === 'open' ? '' : ' (desconectado)'}</option>)}
                    </select>
                  </label>
                </div>
              ) : (
                <div className="rs-linha rs-coluna">
                  <span className="rs-para">Para <b>{i.email}</b> · sai como MIMO, abre com o nome da pessoa e fecha com “Equipe MIMO”</span>
                  <label className="rs-campo">Assunto<input value={assunto} maxLength={150} onChange={(e) => setAssunto(e.target.value)} placeholder="Sobre o seu pedido no guia da MIMO" disabled={!!ocupado} /></label>
                </div>
              )}
              {canal === 'whatsapp' && chip && chip.estado !== 'open' && <p className="rs-aviso"><TriangleAlert size={14} /> Este chip está desconectado. Conecte em Comercial › Números.</p>}

              <label className="rs-campo">Mensagem
                <textarea rows={canal === 'email' ? 8 : 5} maxLength={canal === 'email' ? 4000 : 2000} value={atual} onChange={(e) => setTexto((t) => ({ ...t, [canal]: e.target.value }))} placeholder={canal === 'email' ? 'Escreva o e-mail ou peça um rascunho para a IA.' : 'Oi! Aqui é da MIMO…'} disabled={ocupado === 'enviar'} data-teste="rs-texto" />
              </label>

              <div className="rs-ia">
                <input value={instrucao} maxLength={600} onChange={(e) => setInstrucao(e.target.value)} placeholder="Orientação para a IA (opcional). Ex.: mais curto, peça o CNPJ" disabled={!!ocupado} />
                <button type="button" className="btn btn-ghost rs-btn" onClick={gerar} disabled={!!ocupado} data-teste="rs-ia">{ocupado === 'ia' ? <LoaderCircle size={15} className="pg-gira" /> : <Sparkles size={15} />} {atual.trim() ? 'Reescrever com IA' : 'Gerar com IA'}</button>
              </div>
            </>)}

            {erro && <div className="alert alert-error">{erro}</div>}
            {isDemo && <p className="rs-sem">Demonstração: nada é enviado.</p>}

            <div className="rs-acoes">
              <button type="button" className="btn btn-primary rs-btn" onClick={enviar} disabled={!pode} data-teste="rs-enviar">{ocupado === 'enviar' ? <LoaderCircle size={15} className="pg-gira" /> : <Send size={15} />} {canal === 'email' ? 'Enviar e-mail' : 'Enviar e abrir conversa'}</button>
              <button type="button" className="btn btn-ghost rs-btn" onClick={fechar} disabled={ocupado === 'enviar'}>Cancelar</button>
            </div>
          </>)}

          {contatos.length > 0 && (
            <div className="rs-historico" data-teste="rs-historico">
              <h4>O que já foi enviado</h4>
              <ul>
                {contatos.map((c) => (
                  <li key={c.id}>
                    <span className={'rs-hist-canal ' + c.canal}>{c.canal === 'email' ? <Mail size={13} /> : <MessageCircle size={13} />} {c.canal === 'email' ? 'E-mail' : 'WhatsApp'}</span>
                    <div>
                      {c.assunto && <b>{c.assunto}</b>}
                      <p>{c.texto}</p>
                      <small>{haQuanto(c.criado_em)}{c.por ? ` · ${c.por}` : ''}{c.canal === 'email' && c.email_status ? ` · ${STATUS_EMAIL[c.email_status] ?? c.email_status}${c.email_erro ? `: ${c.email_erro}` : ''}` : ''}</small>
                      {c.conversa_id && <button type="button" className="plat-link" onClick={() => onAbrirConversa?.(c.conversa_id)}>Abrir a conversa</button>}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </Portal>
  )
}
