import { useEffect, useState } from 'react'
import { Send, QrCode, MessageCircle, LoaderCircle, TriangleAlert, Check } from 'lucide-react'
import Portal from '../Portal'
import { supabase } from '../../lib/supabase'
import { chamar } from '../../lib/pagamento'
import { Pilula, haQuanto } from './Pecas'
import '../../cobranca-plataforma.css'

// 5.92.0 (migração 397): a situação do plano de cada salão na lista da Plataforma, e a cobrança dos vencidos.
// A conta de quem está vencido é do banco (fase_de_cobranca); aqui é só o texto e a janela de enviar.
const reais = (c) => (Number(c ?? 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const dia = (v) => new Date(v).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`

export const VENCIDAS = new Set(['vencido', 'pausado'])

// { rotulo, tom, detalhe } para a etiqueta do plano; null quando a Plataforma ainda não tem a migração 397
export function situacaoDoPlano(c, agora = Date.now()) {
  if (!c) return null
  const ate = c.ate ? new Date(c.ate) : null
  // dias de calendário (venceu ontem às 23h = há 1 dia, não "hoje")
  const meiaNoite = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime() }
  const dias = ate ? Math.round(Math.abs(meiaNoite(agora) - meiaNoite(ate.getTime())) / 86400e3) : 0
  const ha = dias === 0 ? 'hoje' : `há ${plural(dias, 'dia', 'dias')}`
  const oQue = c.teste ? 'o teste acabou' : 'a mensalidade venceu'
  switch (c.fase) {
    case 'gratis': return { rotulo: 'Grátis', tom: 'cinza', detalhe: 'agenda autônoma, sem mensalidade' }
    case 'teste': return ate
      ? { rotulo: dias === 0 ? 'Teste · acaba hoje' : `Teste · faltam ${plural(dias, 'dia', 'dias')}`, tom: 'ambar', detalhe: `até ${dia(ate)}` }
      : { rotulo: 'Teste · ainda não começou', tom: 'ambar', detalhe: 'os 7 dias contam quando a agenda estiver pronta' }
    case 'em_dia': return { rotulo: 'Em dia', tom: 'menta', detalhe: ate ? `pago até ${dia(ate)}` : 'sem prazo' }
    case 'vencido': return { rotulo: dias === 0 ? 'Venceu hoje' : `Vencido ${ha}`, tom: 'carmim', detalhe: `${oQue} em ${ate ? dia(ate) : '?'} · modo leitura` }
    case 'pausado': return { rotulo: `Vencido ${ha}`, tom: 'carmim', detalhe: `${oQue} em ${ate ? dia(ate) : '?'} · painel pausado` }
    case 'cancelou': return { rotulo: 'Cancelou', tom: 'cinza', detalhe: ate ? `usou até ${dia(ate)}` : 'assinatura cancelada pela dona' }
    default: return { rotulo: 'Sem plano ainda', tom: 'cinza', detalhe: 'não começou o teste' }
  }
}

// as linhas do plano dentro do cartão do salão
export function PlanoDoSalao({ c }) {
  const s = situacaoDoPlano(c)
  if (!s) return null
  const a = c.ultimo_aviso
  return (
    <>
      <span className="pc-plano" data-teste="plano-do-salao"><Pilula tom={s.tom}>{s.rotulo}</Pilula> <small className="muted">{s.detalhe}</small></span>
      {c.mensalidade_cents != null && (
        <span className="muted">Mensalidade {reais(c.mensalidade_cents)}{c.pix ? ` · Pix de ${reais(c.pix.total_cents)} ${c.pix.pronto ? 'aguardando' : 'sendo gerado'}, vence ${dia(c.pix.vencimento + 'T12:00')}` : ''}{c.ultimo_pagamento ? ` · último pagamento ${dia(c.ultimo_pagamento)}` : ''}</span>
      )}
      {a && <span className={'pc-aviso' + (a.whatsapp === 'enviado' ? '' : ' falhou')} data-teste="ultima-cobranca">Cobrança enviada {haQuanto(a.em)} · {a.com_pix ? 'com Pix' : 'sem Pix'}{a.whatsapp === 'enviado' ? '' : a.whatsapp === 'sem_telefone' ? ' · só no app (sem telefone)' : ' · o WhatsApp não saiu'}{Number(c.avisos) > 1 ? ` · ${c.avisos} no total` : ''}</span>}
    </>
  )
}

const RESULTADO = {
  enviado: ['WhatsApp enviado', 'menta'],
  falhou: ['O WhatsApp não saiu', 'carmim'],
  sem_telefone: ['Sem telefone: só no app', 'ambar'],
}

// A janela de cobrar: um salão (dá para editar o texto) ou vários (cada um recebe o texto com o nome e o valor dele).
export function CobrarVencidos({ saloes, cob, onFechar, onFeito }) {
  const [comPix, setComPix] = useState(true)
  const [previa, setPrevia] = useState(null)
  const [texto, setTexto] = useState('')
  const [mexeu, setMexeu] = useState(false)
  const [indo, setIndo] = useState(false)
  const [res, setRes] = useState(null)   // { [id]: { whatsapp, erro, pix } | { falha } }
  const [erro, setErro] = useState('')
  const um = saloes.length === 1
  const primeiro = saloes[0]

  useEffect(() => {
    let vivo = true
    setPrevia(null); setErro('')
    supabase.rpc('plataforma_cobranca_texto', { salao: primeiro.id, com_pix: comPix }).then(({ data, error }) => {
      if (!vivo) return
      if (error) { setErro(error.message); return }
      setPrevia(data); setTexto(data?.texto ?? ''); setMexeu(false)
    })
    return () => { vivo = false }
  }, [primeiro.id, comPix])

  async function enviar() {
    setIndo(true); setErro('')
    const tudo = {}
    for (const [i, s] of saloes.entries()) {
      try {
        tudo[s.id] = await chamar('assinatura-metodo', { salao: s.id, acao: 'cobrar', com_pix: comPix, ...(um && mexeu && texto.trim() ? { texto: texto.trim() } : {}) })
      } catch (e) { tudo[s.id] = { falha: e.message } }
      setRes({ ...tudo })
      if (i < saloes.length - 1) await new Promise((r) => setTimeout(r, 1500))   // um de cada vez, sem rajada
    }
    setIndo(false)
    onFeito?.()
  }

  const semTelefone = saloes.filter((s) => cob?.[s.id] && !cob[s.id].tem_telefone)
  const pronto = res && !indo
  return (
    <Portal><div className="modal-fundo plat-modal-fundo" onClick={() => { if (!indo) onFechar() }}>
      <div className="modal-caixa plat-modal pc-cobrar" onClick={(e) => e.stopPropagation()} data-teste="cobrar-vencidos">
        <h3>{um ? `Cobrar ${primeiro.nome}` : `Cobrar ${saloes.length} salões vencidos`}</h3>
        {!res && (
          <>
            <div className="pc-modos" role="radiogroup" aria-label="Tipo de mensagem">
              <button type="button" role="radio" aria-checked={comPix} className={comPix ? 'ativo' : ''} onClick={() => setComPix(true)} data-teste="cobrar-com-pix"><QrCode size={16} /><span><b>Com Pix</b><small>Gera o Pix da mensalidade e manda o código para copiar e colar</small></span></button>
              <button type="button" role="radio" aria-checked={!comPix} className={!comPix ? 'ativo' : ''} onClick={() => setComPix(false)} data-teste="cobrar-sem-pix"><MessageCircle size={16} /><span><b>Sem Pix</b><small>Só o lembrete, com o link do painel para ela pagar por lá</small></span></button>
            </div>
            {erro && <div className="alert alert-error">{erro}</div>}
            {previa && !previa.pode && <div className="alert alert-error">{previa.motivo}</div>}
            {previa?.pode && (
              <>
                <label className="pc-texto">{um ? 'Mensagem (pode ajustar antes de enviar)' : `Mensagem (exemplo com ${primeiro.nome}; cada salão recebe com o nome e o valor dele)`}
                  <textarea rows={9} value={texto} readOnly={!um} maxLength={1500} onChange={(e) => { setTexto(e.target.value); setMexeu(true) }} data-teste="cobrar-texto" />
                </label>
                {comPix && <p className="pc-nota"><QrCode size={13} /> Logo depois vai uma segunda mensagem só com o código do Pix. O Pix vale 3 dias; se ela não pagar, ele é cancelado sozinho.</p>}
                <ul className="pc-para">
                  {saloes.map((s) => <li key={s.id}><b>{s.nome}</b><span className="muted">{s.dona || 'sem dona'}{cob?.[s.id]?.tem_telefone ? ` · WhatsApp final ${cob[s.id].telefone_final}` : ' · sem telefone no cadastro'}</span></li>)}
                </ul>
                {semTelefone.length > 0 && <p className="pc-nota aviso"><TriangleAlert size={13} /> {semTelefone.length === 1 ? 'Um salão não tem' : `${semTelefone.length} salões não têm`} telefone no cadastro: o aviso chega só no app.</p>}
                <p className="pc-nota">Sai do número comercial da MIMO (se ele estiver desconectado, do número da casa). A dona também é avisada no app.</p>
              </>
            )}
          </>
        )}
        {res && (
          <ul className="pc-resultado" data-teste="cobrar-resultado">
            {saloes.map((s) => {
              const r = res[s.id]
              if (!r) return <li key={s.id}><LoaderCircle size={15} className="girando" /> <b>{s.nome}</b> <span className="muted">enviando…</span></li>
              if (r.falha) return <li key={s.id}><TriangleAlert size={15} /> <b>{s.nome}</b> <Pilula tom="carmim">Não foi</Pilula> <small>{r.falha}</small></li>
              const [rot, tom] = RESULTADO[r.whatsapp] ?? [r.whatsapp, 'cinza']
              return <li key={s.id}><Check size={15} /> <b>{s.nome}</b> <Pilula tom={tom}>{rot}</Pilula>{r.pix && <small> Pix de {reais(r.pix.total_cents)}</small>}{r.erro && <small> {r.erro}</small>}{r.anotado === false && <small> (não deu para anotar: {r.erro_ao_anotar})</small>}</li>
            })}
          </ul>
        )}
        <div className="modal-acoes">
          <button className="btn btn-ghost" onClick={onFechar} disabled={indo}>{pronto ? 'Fechar' : 'Cancelar'}</button>
          {!res && <button className="btn btn-primary" onClick={enviar} disabled={indo || !previa?.pode} data-teste="cobrar-enviar">{indo ? <LoaderCircle size={15} className="girando" /> : <Send size={15} />} {um ? 'Enviar cobrança' : `Enviar para ${saloes.length}`}</button>}
        </div>
      </div>
    </div></Portal>
  )
}
