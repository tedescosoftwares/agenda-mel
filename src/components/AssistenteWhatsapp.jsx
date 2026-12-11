import { useEffect, useRef, useState } from 'react'
import { Loader2, QrCode, RotateCcw, Send } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { chamar } from '../lib/pagamento'
import { codigoBonito } from '../lib/assistente'

// 3.97: as peças da assistente do WhatsApp usadas em dois lugares: a área WhatsApp do salão (AdminAssistente) e a
// etapa WhatsApp da configuração inicial (EtapaWhatsapp). Antes viviam dentro da tela da assistente.
//   Bolhas            a conversa no visual do WhatsApp (prévia e teste)
//   ConectarWhatsapp  o número, o código de pareamento (com "Gerar outro código"), o QR e a espera pelo celular
//   ConversaDeTeste   escrever como cliente e ver a assistente responder com a agenda real, sem gravar nada

export function Bolhas({ mensagens, nome, digitando }) {
  return (
    <div className="as-conversa">
      {mensagens.map((m, i) => m.quem === 'aviso' ? <div key={i} className="as-bolha-aviso">{m.texto}</div> : (
        <div key={i} className={'as-bolha ' + (m.quem === 'cliente' ? 'dela' : 'nossa')}>
          {m.quem !== 'cliente' && i > 0 && mensagens[i - 1]?.quem === 'cliente' && <span className="as-bolha-quem">{nome}</span>}
          {m.texto}
        </div>
      ))}
      {digitando && <div className="as-bolha nossa as-digitando" aria-label="digitando"><i /><i /><i /></div>}
    </div>
  )
}

// no computador o QR já abre: ler com a câmera leva segundos e não depende de digitar dentro do prazo
const naTelaGrande = () => { try { return window.matchMedia('(min-width: 900px)').matches } catch { return false } }

// 5.72.1: o relógio do código de pareamento: um anel que esvazia e os segundos no meio
function Relogio({ resta, total }) {
  const C = 2 * Math.PI * 22
  return (
    <div className={'as-relogio' + (resta <= 10 ? ' quase' : '') + (resta === 0 ? ' zerou' : '')} role="timer" aria-label={`O código vale por mais ${resta} segundos`} data-teste="as-relogio">
      <svg viewBox="0 0 52 52" aria-hidden="true">
        <circle className="as-relogio-fundo" cx="26" cy="26" r="22" />
        <circle className="as-relogio-anel" cx="26" cy="26" r="22" strokeDasharray={C} strokeDashoffset={C * (1 - resta / total)} />
      </svg>
      <span><b>{resta}</b><small>s</small></span>
    </div>
  )
}

// onConectou(dados, { jaEstava }): o celular conectou (dados = assistente_do_salao); onComecou: limpar avisos da tela
export function ConectarWhatsapp({ salaoId, onConectou, onComecou, dica = true }) {
  const [numero, setNumero] = useState('')
  const [con, setCon] = useState({ fase: 'livre' })   // livre · gerando · codigo · erro
  const [verQr, setVerQr] = useState(false)
  const avisar = useRef(onConectou)
  useEffect(() => { avisar.current = onConectou }, [onConectou])

  // enquanto o código está na tela, pergunta a cada 4 s se o celular já conectou (até 10 min).
  // 5.72.0: o WhatsApp troca o código e o QR a cada 45 segundos. A resposta traz o que está valendo agora, e a tela
  // acompanha: antes ficava mostrando o primeiro código, que depois de 45 s já não conectava.
  const numeroRef = useRef('')
  useEffect(() => { numeroRef.current = con.numero || numero }, [con.numero, numero])
  useEffect(() => {
    if (con.fase !== 'codigo') return
    let vivo = true
    const desde = Date.now()
    // 5.73.0: conectar não basta. Há um defeito conhecido no servidor do WhatsApp em que a conexão abre e é encerrada
    // segundos depois (código 401), e o aparelho fica órfão na lista do celular. Por isso a tela só dá a conexão como
    // feita depois de vê-la de pé por 12 segundos; até lá o banco não anota nada (anotar: false).
    let abriuEm = 0
    const caiu = () => { clearInterval(t); if (vivo) setCon({ fase: 'erro', jaGerou: true, caiu: true, erro: 'O WhatsApp conectou e encerrou a conexão em seguida.' }) }
    const t = setInterval(async () => {
      if (Date.now() - desde > 600_000) { clearInterval(t); if (vivo) setCon({ fase: 'erro', erro: 'Passou muito tempo sem o celular conectar. Gere outro código quando estiver com o WhatsApp do salão aberto.', jaGerou: true }); return }
      try {
        const firme = abriuEm > 0 && Date.now() - abriuEm >= 12_000
        const e = await chamar('assistente', { acao: 'estado', salao: salaoId, numero: numeroRef.current, anotar: firme })
        if (!vivo) return
        if (e?.estado === 'open') {
          if (!abriuEm) { abriuEm = Date.now(); setCon((c) => (c.fase === 'codigo' ? { ...c, confirmando: true } : c)) }
          if (!firme) return
          clearInterval(t)
          const { data } = await supabase.rpc('assistente_do_salao', { salao: salaoId })
          if (!vivo) return
          setCon({ fase: 'livre' })
          await avisar.current?.(data, { jaEstava: false })
          return
        }
        // já tinha aberto e fechou, ou o servidor avisou que o WhatsApp encerrou logo depois de conectar
        if ((abriuEm && e?.estado !== 'connecting') || e?.caiu_ao_conectar) { caiu(); return }
        // o código ou o QR mudou: mostra o novo e recomeça a contagem
        if (e?.pairingCode || e?.qr) setCon((c) => (c.fase !== 'codigo' || ((e.pairingCode ?? c.codigo) === c.codigo && (e.qr ?? c.qr) === c.qr) ? c
          : { ...c, codigo: e.pairingCode ?? c.codigo, qr: e.qr ?? c.qr, desde: Date.now(), trocas: (c.trocas ?? 0) + 1 }))
      } catch { /* tenta de novo no próximo */ }
    }, 4000)
    return () => { vivo = false; clearInterval(t) }
  }, [con.fase, salaoId])
  // quanto ainda vale o código da tela (o primeiro já chega com uns segundos de idade; os seguintes são vistos com até 4 s)
  const [agora, setAgora] = useState(() => Date.now())
  useEffect(() => {
    if (con.fase !== 'codigo') return
    const t = setInterval(() => setAgora(Date.now()), 1000)
    return () => clearInterval(t)
  }, [con.fase])
  // 5.72.1: o relógio. O primeiro código conta 45 s a partir do toque em "Gerar código" (o WhatsApp começa a contar
  // quase junto); os seguintes são vistos com até 4 s de atraso, então contam 40 s.
  const total = con.trocas ? 40 : 45
  const resta = con.fase === 'codigo' && con.desde ? Math.max(0, Math.min(total, Math.round((total * 1000 - (agora - con.desde)) / 1000))) : null

  // novo (3.96.2): "Gerar outro código" recomeça a conexão do zero (o código anterior deixa de valer)
  async function gerarCodigo(novo = false) {
    onComecou?.(); setCon({ fase: 'gerando' }); setVerQr(false)
    const inicio = Date.now()   // o relógio começa no toque, não na chegada da resposta
    try {
      const r = await chamar('assistente', { acao: 'conectar', salao: salaoId, numero, novo })
      if (r?.estado === 'open') {
        const { data } = await supabase.rpc('assistente_do_salao', { salao: salaoId })
        setCon({ fase: 'livre' })
        await avisar.current?.(data, { jaEstava: true })
        return
      }
      setCon({ fase: 'codigo', codigo: r?.pairingCode ?? null, qr: r?.qr ?? null, numero: r?.numero ?? numero, desde: inicio, trocas: 0 })
      setAgora(Date.now())
      setVerQr(naTelaGrande())
    } catch (e) {
      setCon({ fase: 'erro', erro: e.message || 'Não deu para gerar o código agora.', jaGerou: novo })
    }
  }

  if (con.fase !== 'codigo') {
    return (
      <div className="asx-conectar">
        <label className="asx-rot-campo">
          <span>WhatsApp do salão, com DDD</span>
          <input className="asx-input" inputMode="tel" autoComplete="tel" placeholder="(13) 99999-9999" value={numero} onChange={(e) => setNumero(e.target.value)} />
        </label>
        <button type="button" className="btn btn-primary asx-btn" disabled={con.fase === 'gerando' || numero.replace(/\D/g, '').length < 10} onClick={() => gerarCodigo(Boolean(con.jaGerou))}>
          {con.fase === 'gerando' ? <><Loader2 size={16} className="as-gira" /> Gerando…</> : con.jaGerou ? <><RotateCcw size={16} /> Gerar outro código</> : 'Gerar código'}
        </button>
        {con.fase === 'erro' && <p className="as-erro-linha">{con.erro}</p>}
        {con.fase === 'erro' && con.caiu && (
          <ol className="as-passos as-caiu" data-teste="as-caiu">
            <li>No celular do salão, abra o WhatsApp › <b>Aparelhos conectados</b></li>
            <li>Toque no aparelho <b>Mac OS</b> que ficou na lista e escolha <b>Desconectar</b> (se houver mais de um, remova todos)</li>
            <li>Volte aqui e toque em <b>Gerar outro código</b></li>
          </ol>
        )}
        <small className="asx-dica asx-antes">Antes de gerar, abra o WhatsApp do salão em <b>Aparelhos conectados</b>. Se já houver um aparelho <b>Mac OS</b> de uma tentativa anterior, desconecte-o. Depois toque em <b>Conectar um aparelho</b> e deixe aberto: o código vale menos de um minuto.</small>
        {dica && <small className="asx-dica">Use o número que as clientes já conhecem (de preferência WhatsApp Business). Enquanto não conectar, nenhuma mensagem sai pelo WhatsApp: os avisos continuam no app.</small>}
      </div>
    )
  }
  return (
    <div className="as-codigo">
      <p className="as-codigo-tit">No celular do salão ({con.numero}), abra o WhatsApp e digite:</p>
      <div className="as-codigo-linha">
        {con.codigo ? <div className="as-codigo-num" aria-label="código de pareamento">{codigoBonito(con.codigo)}</div> : <p className="muted">Preparando o código… ele aparece aqui em instantes.</p>}
        {resta != null && <Relogio resta={resta} total={total} />}
      </div>
      <ol className="as-passos">
        <li>WhatsApp › <b>⋮</b> (ou <b>Configurações</b>) › <b>Aparelhos conectados</b></li>
        <li>Toque em <b>Conectar um aparelho</b></li>
        <li>Escolha <b>Conectar com número de telefone</b> e digite o código</li>
      </ol>
      {resta != null && <p className={'as-validade' + (resta <= 10 ? ' quase' : '')} role="status" data-teste="as-validade">{resta > 0 ? 'Digite antes de o relógio zerar. Quando zerar, o código novo aparece aqui sozinho e o relógio recomeça.' : 'O código está sendo trocado: espere o novo aparecer aqui antes de digitar.'}</p>}
      <p className="as-esperando" data-teste="as-esperando"><Loader2 size={16} className="as-gira" /> {con.confirmando ? 'Conectou! Conferindo se a conexão ficou de pé (uns 15 segundos)…' : 'Esperando o celular conectar…'}</p>
      <p className="asx-nao-chegou">No computador é mais rápido pelo QR code: em <b>Conectar um aparelho</b>, aponte a câmera para ele. O QR também se renova sozinho. Se nada funcionar, gere outro código.</p>
      <div className="asx-botoes">
        <button type="button" className="btn btn-ghost" onClick={() => gerarCodigo(true)}><RotateCcw size={16} /> Gerar outro código</button>
        {con.qr && <button type="button" className="btn btn-ghost" onClick={() => setVerQr((v) => !v)}><QrCode size={16} /> {verQr ? 'Esconder o QR code' : 'Ler um QR code'}</button>}
        <button type="button" className="btn btn-ghost" onClick={() => setCon({ fase: 'livre' })}>Cancelar</button>
      </div>
      {con.qr && verQr && <img className="as-qr" src={con.qr} alt="QR code para conectar o WhatsApp" />}
    </div>
  )
}

// rascunho: { assistente, recado, cliente_nome } (o jeito dela ainda não salvo); sugestoes: frases prontas para tocar
export function ConversaDeTeste({ salaoId, nome, rascunho, sugestoes = [] }) {
  const [teste, setTeste] = useState([])
  const [escrito, setEscrito] = useState('')
  const [testando, setTestando] = useState(false)
  const [erroTeste, setErroTeste] = useState('')
  const fimDoTeste = useRef(null)
  useEffect(() => { if (teste.length || testando) fimDoTeste.current?.scrollIntoView({ block: 'nearest' }) }, [teste, testando])

  async function enviar(texto) {
    const t = String(texto ?? '').trim()
    if (!t || testando) return
    const conversa = [...teste.filter((m) => m.quem !== 'aviso'), { quem: 'cliente', texto: t }]
    setTeste((c) => [...c, { quem: 'cliente', texto: t }]); setEscrito(''); setTestando(true); setErroTeste('')
    try {
      const r = await chamar('assistente', { acao: 'testar', salao: salaoId, mensagens: conversa, rascunho })
      setTeste((c) => [...c, { quem: 'assistente', texto: r.resposta, acoes: r.acoes }, ...(r.acoes?.marcou || r.acoes?.remarcou || r.acoes?.cancelou ? [{ quem: 'aviso', texto: 'Teste: nada foi gravado na agenda.' }] : [])])
    } catch (er) {
      setErroTeste(er.message || 'Não deu para testar agora.')
    }
    setTestando(false)
  }

  return (
    <>
      {(teste.length > 0 || testando) && <Bolhas mensagens={teste} nome={nome} digitando={testando} />}
      <div ref={fimDoTeste} />
      {erroTeste && <p className="as-erro-linha">{erroTeste}</p>}
      {teste.length === 0 && sugestoes.length > 0 && (
        <div className="asx-sugestoes">{sugestoes.map((s) => <button key={s} type="button" onClick={() => enviar(s)} disabled={testando}>{s}</button>)}</div>
      )}
      <form className="as-teste-form" onSubmit={(e) => { e.preventDefault(); enviar(escrito) }}>
        <input value={escrito} maxLength={500} onChange={(e) => setEscrito(e.target.value)} placeholder={teste.length ? 'Responda…' : 'Oi! Tem horário amanhã?'} aria-label="Mensagem de teste" />
        <button type="submit" className="btn btn-primary as-enviar" disabled={!escrito.trim() || testando} aria-label="Enviar"><Send size={16} /></button>
      </form>
      {teste.length > 0 && <button type="button" className="as-link-botao as-recomecar" onClick={() => { setTeste([]); setErroTeste('') }}><RotateCcw size={14} /> Recomeçar a conversa</button>}
    </>
  )
}
