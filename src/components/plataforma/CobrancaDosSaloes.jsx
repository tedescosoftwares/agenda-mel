import { useEffect, useState } from 'react'
import { numeroDosAvisos } from '../../lib/numeroDosAvisos'
import { Send, QrCode, MessageCircle, LoaderCircle, TriangleAlert, Check, Copy, History } from 'lucide-react'
import Portal from '../Portal'
import { supabase, isDemo } from '../../lib/supabase'
import { useDialogo } from '../../context/DialogoContext'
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
export function PlanoDoSalao({ c, onHistorico }) {
  const s = situacaoDoPlano(c)
  if (!s) return null
  const a = c.ultimo_aviso
  return (
    <>
      <span className="pc-plano" data-teste="plano-do-salao"><Pilula tom={s.tom}>{s.rotulo}</Pilula> <small className="muted">{s.detalhe}</small></span>
      {c.mensalidade_cents != null && (
        <span className="muted">Mensalidade {reais(c.mensalidade_cents)}{c.pix ? ` · Pix de ${reais(c.pix.total_cents)} ${c.pix.pronto ? 'aguardando' : 'sendo gerado'}, vence ${dia(c.pix.vencimento + 'T12:00')}` : ''}{c.ultimo_pagamento ? ` · último pagamento ${dia(c.ultimo_pagamento)}` : ''}</span>
      )}
      {a && <button type="button" className={'pc-aviso' + (a.whatsapp === 'enviado' ? '' : ' falhou')} onClick={onHistorico} title="Ver o que saiu para este salão" data-teste="ultima-cobranca">Cobrança enviada {haQuanto(a.em)} · {a.com_pix ? 'com Pix' : 'sem Pix'}{a.whatsapp === 'enviado' ? '' : a.whatsapp === 'sem_telefone' ? ' · só no app (sem telefone)' : ' · o WhatsApp não saiu'}{Number(c.avisos) > 1 ? ` · ${c.avisos} no total` : ''} ›</button>}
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
                <p className="pc-nota">Sai do número comercial da MIMO (se ele estiver desconectado, do número da casa ou de outro número da MIMO conectado). A dona também é avisada no app.</p>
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

// 5.93.0 (migração 398): a chave dos avisos automáticos de mensalidade pelo WhatsApp. Nasce desligada: só sai se a
// Plataforma ligar, e só enquanto um número da MIMO estiver conectado (o comercial; sem ele, o da casa).
//   casa  o estado do número da casa ({ estado }), que a lista de Salões já consulta
export function AvisosAutomaticos({ casa, onHistorico }) {
  const { confirmar } = useDialogo()
  const [cfg, setCfg] = useState(null)
  const [comercial, setComercial] = useState(undefined)   // undefined = ainda consultando
  // 5.122: os outros números da MIMO conectados (a reserva). undefined = consultando; null = a consulta falhou
  const [vivas, setVivas] = useState(undefined)
  const [indo, setIndo] = useState(false)
  const [erro, setErro] = useState('')
  const ler = () => supabase.rpc('plataforma_cobranca_config').then(({ data, error }) => setCfg(error ? null : data), () => setCfg(null))
  useEffect(() => {
    ler()
    if (isDemo) { setComercial({ estado: 'open', numero: '5513999990001' }); setVivas([]); return }
    chamar('comercial', { acao: 'estado' }).then((r) => setComercial(r ?? null), () => setComercial(null))
    chamar('assistente', { acao: 'instancias_da_mimo' }).then((r) => setVivas(r?.ok === false ? null : (r?.instancias ?? [])), () => setVivas(null))
  }, [])
  if (!cfg) return null   // sem a migração 398 o quadro não aparece

  const ligado = cfg.whatsapp_auto === true
  const consultando = comercial === undefined || casa === undefined || vivas === undefined
  // o aviso sai pelo comercial, senão pela casa, senão por qualquer outro número da MIMO conectado
  const sai = numeroDosAvisos({ comercial, casa, vivas })
  const numero = [sai.texto, sai.tom]
  const semNenhum = sai.semNenhum

  async function alternar() {
    const ligar = !ligado
    const ok = await confirmar(ligar
      ? { titulo: 'Ligar os avisos pelo WhatsApp?', texto: 'Os avisos automáticos de mensalidade (teste acabando, teste acabou, Pix pronto e painel pausado) passam a ir também para o WhatsApp da dona, pelo número da MIMO, entre 8h e 21h. No app e no push eles continuam saindo como hoje.', ok: 'Ligar' }
      : { titulo: 'Desligar os avisos pelo WhatsApp?', texto: 'Os avisos voltam a sair só no app e no push. O que estiver esperando na fila do WhatsApp é cancelado.', ok: 'Desligar', perigo: true })
    if (!ok) return
    setIndo(true); setErro('')
    const { data, error } = await supabase.rpc('plataforma_cobranca_config_salvar', { ligar })
    setIndo(false)
    if (error) { setErro(error.message); return }
    setCfg(data)
  }

  return (
    <div className="pc-auto" data-teste="avisos-automaticos">
      <div className="pc-auto-chave">
        <span><b>{ligado ? 'Ligado' : 'Desligado'}</b><small>{ligado ? 'Os avisos automáticos também vão para o WhatsApp da dona' : 'Os avisos automáticos saem só no app e no push'}</small></span>
        <label className="switch" title={ligado ? 'Desligar' : 'Ligar'}><input type="checkbox" checked={ligado} disabled={indo} onChange={alternar} data-teste="avisos-chave" aria-label="Avisos de mensalidade pelo WhatsApp" /><span></span></label>
      </div>
      {erro && <div className="alert alert-error">{erro}</div>}
      <p className="pc-auto-numero"><Pilula tom={numero[1]}>{numero[0]}</Pilula></p>
      {ligado && !consultando && semNenhum && <p className="pc-nota aviso"><TriangleAlert size={13} /> Enquanto nenhum número estiver conectado, os avisos esperam na fila; depois de 24 horas esperando, são cancelados (no app eles já saíram).</p>}
      {ligado && <p className="pc-nota">{plural(Number(cfg.na_fila ?? 0), 'na fila', 'na fila')} · {plural(Number(cfg.enviados_7d ?? 0), 'enviado', 'enviados')} em 7 dias{Number(cfg.falhas_7d ?? 0) > 0 ? ` · ${plural(Number(cfg.falhas_7d), 'não saiu', 'não saíram')}` : ''}{Number(cfg.dispensados_7d ?? 0) > 0 ? ` · ${plural(Number(cfg.dispensados_7d), 'dispensado', 'dispensados')} (o salão já tinha pago)` : ''}{cfg.ultimo_envio ? ` · último ${haQuanto(cfg.ultimo_envio)}` : ''}</p>}
      {!ligado && <p className="pc-nota">Avisos: teste acaba em 2 dias, teste acabou, Pix pronto e painel pausado. Nunca das 21h às 8h.</p>}
      <button type="button" className="btn btn-ghost btn-block plat-btn-suave pc-hist-abrir" onClick={onHistorico} data-teste="abrir-historico"><History size={14} /> Ver o que saiu e para quem</button>
    </div>
  )
}

// 5.94.0 (migração 399): o que saiu de cobrança, para quem, e o código do Pix de cada uma. Junta a cobrança feita à
// mão e os avisos automáticos que foram para o WhatsApp. salao = só as de um salão; sem ele, as de todos.
const TIPO_DO_AVISO = {
  com_pix: 'À mão · com Pix', sem_pix: 'À mão · sem Pix',
  teste_acabando: 'Automático · teste acaba em 2 dias', modo_leitura: 'Automático · venceu',
  painel_bloqueado: 'Automático · painel pausado', cobranca_pix: 'Automático · Pix pronto',
}
const SAIU = {
  enviado: ['WhatsApp enviado', 'menta'], falhou: ['O WhatsApp não saiu', 'carmim'], sem_telefone: ['Sem telefone: só no app', 'ambar'],
  na_fila: ['Na fila', 'ambar'], enviando: ['Saindo', 'ambar'], cancelado: ['Cancelado', 'cinza'],
}
const PIX_AGORA = { aguardando: 'aguardando pagamento', a_criar: 'sendo gerado', pago: 'pago', cancelado: 'cancelado', expirado: 'expirou', falhou: 'falhou' }
const quando = (v) => new Date(v).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

export function HistoricoDeCobrancas({ salao = null, nome = null, onFechar }) {
  const [lista, setLista] = useState(null)
  const [erro, setErro] = useState('')
  const [copiado, setCopiado] = useState('')
  useEffect(() => {
    let vivo = true
    supabase.rpc('plataforma_cobranca_historico', { salao, quantas: 100 }).then(({ data, error }) => {
      if (!vivo) return
      if (error) setErro(error.message)
      setLista(Array.isArray(data) ? data : [])
    })
    return () => { vivo = false }
  }, [salao])
  async function copiar(h) {
    try { await navigator.clipboard.writeText(h.codigo); setCopiado(h.id); setTimeout(() => setCopiado((v) => (v === h.id ? '' : v)), 2000) } catch { setErro('Não deu para copiar: selecione o código e copie à mão.') }
  }
  return (
    <Portal><div className="modal-fundo plat-modal-fundo" onClick={onFechar}>
      <div className="modal-caixa plat-modal pc-cobrar pc-hist" onClick={(e) => e.stopPropagation()} data-teste="historico-de-cobrancas">
        <h3>{nome ? `Cobranças enviadas a ${nome}` : 'Cobranças enviadas'}</h3>
        <p className="muted pc-hist-sub">As feitas à mão e os avisos automáticos que foram para o WhatsApp, da mais recente para a mais antiga.</p>
        {erro && <div className="alert alert-error">{erro}</div>}
        {!lista ? <p className="muted">Carregando…</p> : lista.length === 0 ? <p className="muted">Nenhuma cobrança enviada ainda.</p> : (
          <ul className="pc-hist-lista">
            {lista.map((h) => {
              const [rot, tom] = SAIU[h.status] ?? [h.status, 'cinza']
              return (
                <li key={h.origem + h.id} data-teste="historico-linha">
                  <div className="pc-hist-topo">
                    <b>{h.salao}</b>
                    <span className="muted">{h.dona || 'sem dona'}{h.telefone_final ? ` · WhatsApp final ${h.telefone_final}` : ' · sem telefone'}</span>
                    <time className="muted">{quando(h.em)}</time>
                  </div>
                  <div className="pc-hist-etiquetas">
                    <Pilula tom={h.origem === 'manual' ? 'rosa' : 'roxo'}>{TIPO_DO_AVISO[h.tipo] ?? h.tipo}</Pilula>
                    <Pilula tom={tom}>{rot}</Pilula>
                    {h.remetente && <small className="muted">{h.remetente === 'reserva' ? 'por outro número da MIMO (reserva)' : `pelo número ${h.remetente === 'comercial' ? 'comercial' : 'da casa'}`}</small>}
                    {h.enviado_por && <small className="muted">por {h.enviado_por}</small>}
                  </div>
                  {h.erro && h.status !== 'enviado' && <small className="pc-hist-erro">{h.erro}</small>}
                  {h.codigo && (
                    <div className="pc-hist-pix">
                      <small className="muted"><QrCode size={12} /> Pix{h.valor_cents != null ? ` de ${reais(h.valor_cents)}` : ''}{h.pix_status ? ` · ${PIX_AGORA[h.pix_status] ?? h.pix_status}${h.pix_status === 'pago' && h.pix_pago_em ? ` em ${dia(h.pix_pago_em)}` : ''}` : ''}</small>
                      <div><code data-teste="historico-codigo">{h.codigo}</code><button type="button" className="btn btn-ghost btn-mini" onClick={() => copiar(h)}>{copiado === h.id ? <><Check size={13} /> Copiado</> : <><Copy size={13} /> Copiar</>}</button></div>
                    </div>
                  )}
                  {h.texto && <details className="pc-hist-texto"><summary>Ver a mensagem</summary><p>{h.texto}</p></details>}
                </li>
              )
            })}
          </ul>
        )}
        <div className="modal-acoes"><button className="btn btn-ghost" onClick={onFechar}>Fechar</button></div>
      </div>
    </div></Portal>
  )
}

