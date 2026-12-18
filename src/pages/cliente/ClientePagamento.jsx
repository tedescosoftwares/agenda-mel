import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams, Link } from 'react-router-dom'
import QRCode from 'qrcode'
import { CalendarClock, Check, CircleAlert, Clock, Copy, HandCoins, Receipt, RotateCcw, ShieldCheck, Store, Wallet } from 'lucide-react'
import ClienteShell from '../../components/ClienteShell'
import { LembreteInstalar } from '../../components/InstalarApp'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { useDialogo } from '../../context/DialogoContext'
import { chamar, formatCents, COMO_FUNCIONA, POLITICAS, CREDITO_DIAS, TERMOS_VERSAO, SINAL_TERMO_VERSAO, TAXA_PIX_TEXTO, valorDoSinal, textoPoliticaDoSalao } from '../../lib/pagamento'
import { formatDataLonga } from '../../lib/booking'
import '../../pagar.css'

// A tela do PIX (090, 096). Em ordem: o resumo do que ela está pagando
// (cada serviço, o sinal, o resto no atendimento), as condições com o
// "li e aceito", o QR com o relógio dos 15 minutos, e o comprovante.
// Depois de pago ela vê o comprovante e segue pelo botão; não pula sozinha.
// 5.110: a tela foi redesenhada (classes pgc-, em pagar.css): os três passos no alto, o valor de agora em destaque, as
// condições em linhas com ícone (a política do salão destacada), e o Pix com o relógio, o copia e cola e o QR.
const iniciais = (n) => String(n ?? '').trim().split(/\s+/).slice(0, 2).map((x) => x[0] ?? '').join('').toUpperCase() || '?'
const dataHora = (v) => (v ? new Date(v).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—')
const RESERVA_SEG = 15 * 60
const FORMA = { dinheiro: 'Dinheiro', debito: 'Cartão de débito', credito: 'Cartão de crédito', pix: 'PIX no balcão', app: 'Pago pelo app', outro: 'Outro' }
const hojeIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

export default function ClientePagamento() {
  const { appt } = useParams()
  const { user, profile, recarregarPerfil } = useAuth()
  const { confirmar } = useDialogo()
  const navigate = useNavigate()
  const [a, setA] = useState(null)
  const [itens, setItens] = useState([])
  const [regras, setRegras] = useState(null)      // pagamento_do_salao: sinal_pct, politica
  const [pg, setPg] = useState(null)              // { pagamento_id, copia_cola, valor_cents, expira_em }
  const [pago, setPago] = useState(null)          // o pagamento confirmado (comprovante)
  const [cpf, setCpf] = useState(profile?.cpf ?? '')
  const [aceite, setAceite] = useState(false)
  const [erro, setErro] = useState('')
  const [copiado, setCopiado] = useState(false)
  const [restante, setRestante] = useState(null)
  const [sinalPedido, setSinalPedido] = useState(false)   // 5.114 (422): o salão pediu o sinal deste horário já marcado
  const [comanda, setComanda] = useState(null)   // o fechamento no balcão, quando já houve (comprovante_da_comanda)
  const [estado, setEstado] = useState('carregando')   // carregando | resumo | cpf | gerando | aguardando | pago | expirado | erro
  const canvas = useRef(null)

  // o horário, os serviços e as regras da casa; se já está pago, vai direto ao comprovante
  useEffect(() => {
    let vivo = true
    ;(async () => {
      const { data } = await supabase.from('appointments').select('id, status, date, start_time, price_cents, service_name, pago_cents, salon_id, cancelado_em, cancelado_por, services (name), professionals (name), salons (name, tipo)').eq('id', appt).eq('client_id', user.id).maybeSingle()
      if (!vivo) return
      setA(data ?? null)
      if (!data) { setEstado('erro'); setErro('Não encontramos esse horário.'); return }
      const [{ data: it }, { data: r }, { data: pgs }] = await Promise.all([
        supabase.from('appointment_services').select('id, name, price_cents, preco_cheio_cents, ordem').eq('appointment_id', data.id).order('ordem'),
        data.salon_id ? supabase.rpc('pagamento_do_salao', { salao: data.salon_id }) : Promise.resolve({ data: null }),
        supabase.from('pagamentos').select('id, status, valor_cents, total_cents, sinal_pct, pago_em, cobranca_id, termos_aceitos_em, estorno_cents, estornado_em, motivo_estorno, liquido_cents, tentativas_estorno').eq('appointment_id', data.id).in('status', ['pago', 'estornado', 'estorno_pendente']).order('pago_em', { ascending: false }).limit(1),
      ])
      if (!vivo) return
      setItens(it ?? [])
      setRegras(r ?? null)
      // consulta à parte: antes da migração 422 a coluna não existe, e o erro não pode derrubar a tela
      supabase.from('appointments').select('sinal_pedido_em').eq('id', data.id).maybeSingle().then(({ data: sp, error: eSp }) => { if (vivo && !eSp) setSinalPedido(Boolean(sp?.sinal_pedido_em)) }, () => {})
      // pago: comprovante do pagamento; devolvido (ou devolvendo): comprovante da devolução
      // se o salão já fechou a visita, o comprovante do sinal mostra também como o resto foi pago
      const { data: cm } = await supabase.from('comandas').select('id').eq('status', 'fechada').or(`appointment_id.eq.${data.id},appointment_ids.cs.{${data.id}}`).limit(1).maybeSingle()
      if (cm?.id) { const { data: cp } = await supabase.rpc('comprovante_da_comanda', { comanda: cm.id }); setComanda(cp ?? null) } else setComanda(null)
      if (pgs?.[0]?.status === 'pago') { setPago(pgs[0]); setEstado('pago') }
      else if (pgs?.[0]) { setPago(pgs[0]); setEstado('devolvido') }
      else if (data.status === 'cancelado') { setEstado('erro'); setErro('Este horário foi cancelado.') }
      else setEstado('resumo')
    })()
    return () => { vivo = false }
  }, [appt, user.id])

  const gerar = useCallback(async () => {
    setErro(''); setEstado('gerando')
    try {
      const r = await chamar('pagamento-criar', { appointment_id: appt, aceite: true, termos_versao: regras?.modelo === 'mimo' ? SINAL_TERMO_VERSAO : TERMOS_VERSAO })
      if (r?.ok === false && r.motivo === 'sem_cpf') { setEstado('cpf'); return }
      if (r?.ok === false) { setErro(r.motivo); setEstado('erro'); return }
      setPg(r); setEstado('aguardando')
    } catch (e) { setErro(e.message); setEstado('erro') }
  }, [appt, regras?.modelo])

  // o QR, desenhado aqui mesmo a partir do copia e cola
  useEffect(() => {
    if (!pg?.copia_cola || !canvas.current) return
    QRCode.toCanvas(canvas.current, pg.copia_cola, { width: 200, margin: 1, color: { dark: '#1f2026', light: '#ffffff' } }).catch(() => {})
  }, [pg?.copia_cola, estado])

  // o relógio e a confirmação: pergunta ao banco a cada 4 s; pago vira comprovante
  useEffect(() => {
    if (estado !== 'aguardando' || !pg?.pagamento_id) return
    const tick = async () => {
      if (pg.expira_em) setRestante(Math.max(0, Math.floor((new Date(pg.expira_em) - Date.now()) / 1000)))
      const { data } = await supabase.from('pagamentos').select('id, status, valor_cents, total_cents, sinal_pct, pago_em, cobranca_id, termos_aceitos_em').eq('id', pg.pagamento_id).maybeSingle()
      if (data?.status === 'pago') { setPago(data); setEstado('pago') }
      else if (data?.status === 'expirado' || data?.status === 'cancelado') setEstado('expirado')
    }
    tick()
    const t = setInterval(tick, 4000)
    return () => clearInterval(t)
  }, [estado, pg?.pagamento_id, pg?.expira_em])

  async function salvarCpf(e) {
    e.preventDefault()
    const d = cpf.replace(/\D/g, '')
    if (!cpfValido(d)) { setErro('Confira o CPF: parece que tem um número errado.'); return }
    const { error } = await supabase.from('profiles').update({ cpf: d }).eq('id', user.id)
    if (error) { setErro(error.message); return }
    recarregarPerfil?.(); gerar()
  }

  async function copiar() {
    try { await navigator.clipboard.writeText(pg.copia_cola); setCopiado(true); setTimeout(() => setCopiado(false), 2000) } catch { /* sem clipboard */ }
  }

  const [simulando, setSimulando] = useState(false)
  // depois que a visita fechou, nada mais falta; e só faz sentido 'seguir' quando o horário ainda vai acontecer
  const fechado = a?.status === 'concluido' || Boolean(comanda)
  const futuro = Boolean(a) && (a.status === 'pendente' || a.status === 'confirmado') && a.date >= hojeIso()
  const [simulado, setSimulado] = useState('')
  async function simular() {
    setSimulando(true); setErro('')
    try {
      const r = await chamar('pagamento-criar', { appointment_id: appt, simular: true })
      setSimulado(r?.jeito === 'pix' && r.pendente ? (r.repetida ? 'Já existe uma transação esperando autorização no painel do sandbox da conta MIMO. Aprove lá com o token 000000; não criei outra.' : 'A conta MIMO do sandbox pediu autorização (ação crítica). Aprove no painel com o token 000000 e esta tela confirma sozinha. Não toque de novo: cada toque criaria outra transação.')
        : r?.jeito === 'pix' ? 'Pago com o saldo da conta MIMO do sandbox: o dinheiro entrou de verdade na conta da profissional (no sandbox).'
        : 'A conta MIMO do sandbox não tinha saldo' + (r?.motivo_pix ? ` (${r.motivo_pix})` : '') + ', então a cobrança foi baixada como "recebida em dinheiro". Não gera saldo; a devolução, se houver, desfaz a baixa.')
    } catch (e) { setErro(e.message) } finally { setSimulando(false) }
  }

  async function desistir() {
    if (!(await confirmar({ titulo: 'Desistir do horário?', texto: 'A vaga volta a ficar livre para outra pessoa.', ok: 'Desistir', cancelar: 'Continuar pagando', perigo: true }))) return
    await supabase.from('appointments').update({ status: 'cancelado' }).eq('id', appt)
    navigate('/cliente/home', { replace: true })
  }

  // a prévia do que ela vai pagar: o banco confirma na hora de gerar
  const total = a?.price_cents ?? 0
  // 5.97.0: o salão deste horário recebe o sinal pela MIMO (devolução combinada com ele)
  const doSalao = regras?.modelo === 'mimo'
  // 5.98.0: nesse modelo o sinal pode ser um valor fixo ou qualquer porcentagem; a conta é a do banco (sinal só para o
  // horário que espera o pagamento; pagar depois é o valor inteiro)
  const previa = doSalao && total > 0 ? (a?.status === 'aguardando_pagamento' || sinalPedido ? valorDoSinal(regras, total) : total) : null
  const pct = pg?.sinal_pct ?? (previa != null ? Math.max(1, Math.min(100, Math.round(previa * 100 / total))) : regras?.sinal_pct ?? 100)
  const agora = pg?.valor_cents ?? previa ?? (total > 0 ? Math.max(100, Math.round(total * pct / 100)) : 0)
  const resto = Math.max(0, total - agora)
  const pol = POLITICAS[regras?.politica] ?? POLITICAS.moderada
  const nomeDoSalao = a?.salons?.name ?? regras?.salao_nome ?? a?.professionals?.name ?? 'o salão'
  const minutos = restante != null ? `${String(Math.floor(restante / 60)).padStart(2, '0')}:${String(restante % 60).padStart(2, '0')}` : null
  const voltar = estado === 'pago' ? `/cliente/agendamento/${appt}` : `/cliente/agendamento/${appt}`

  const nomeDoServico = itens.length > 1 ? `${itens[0].name} e mais ${itens.length - 1}` : (itens[0]?.name ?? a?.service_name ?? a?.services?.name ?? 'Serviço')
  const prof = a?.professionals?.name
  const salaoDiferente = a?.salons?.name && a.salons.name !== prof
  const passo = estado === 'pago' ? 3 : estado === 'aguardando' ? 2 : ['resumo', 'cpf', 'gerando'].includes(estado) ? 1 : 0

  // o que ela está pagando: quem atende, quando, e o valor de agora em destaque
  const topo = a && (
    <section className="pgc-topo" data-teste="pag-topo">
      <div className="pgc-topo-quem">
        <span className="pgc-av">{iniciais(prof)}</span>
        <div>
          <strong>{nomeDoServico}</strong>
          <small>com {prof}{salaoDiferente ? ` · ${a.salons.name}` : ''}</small>
          <small>{formatDataLonga(a.date)} às {a.start_time?.slice(0, 5)}</small>
        </div>
      </div>
      <div className="pgc-topo-valor">
        <small>{pct < 100 ? 'Sinal, agora por Pix' : 'Agora por Pix'}</small>
        <b>{formatCents(agora)}</b>
        <span>{pct >= 100 ? 'o serviço inteiro' : doSalao && regras?.sinal_modo === 'fixo' ? `de ${formatCents(total)}` : `${pct}% de ${formatCents(total)}`}</span>
      </div>
    </section>
  )

  // a conta: cada serviço, o total, e a divisão entre o que vai agora e o que fica para o atendimento
  const conta = a && (
    <section className="pgc-cartao" data-teste="pag-conta">
      <h2>O que você está pagando</h2>
      <ul className="pgc-itens">
        {itens.length > 0 ? itens.map((x) => (
          <li key={x.id}><span>{x.name}</span><b>{x.preco_cheio_cents > x.price_cents ? <><s>{formatCents(x.preco_cheio_cents)}</s> </> : null}{formatCents(x.price_cents)}</b></li>
        )) : <li><span>{a.service_name ?? a.services?.name}</span><b>{formatCents(total)}</b></li>}
        <li className="total"><span>Total dos serviços</span><b>{formatCents(total)}</b></li>
      </ul>
      <div className={'pgc-divisao' + (resto > 0 ? '' : ' tudo')}>
        <div className="agora"><small>Agora, pelo app</small><b>{formatCents(agora)}</b></div>
        {resto > 0
          ? <div><small>No atendimento</small><b>{formatCents(resto)}</b></div>
          : <div><small>No atendimento</small><b>nada</b></div>}
      </div>
    </section>
  )

  // as condições, uma por linha: o que importa em negrito, a política do salão em destaque
  const linhas = !a ? [] : doSalao ? [
    [Store, `O pagamento é para ${nomeDoSalao}`, 'A MIMO só processa o Pix. No app do seu banco, o recebedor pode aparecer com o nome da MIMO.'],
    [Clock, 'Sua vaga fica guardada por 15 minutos', 'Assim que o Pix cair, o horário está confirmado.'],
    [RotateCcw, 'Se você cancelar', `A devolução é combinada direto com ${nomeDoSalao}. A MIMO não devolve valores.`, textoPoliticaDoSalao(regras?.politica, nomeDoSalao)],
    [CalendarClock, 'Se precisar remarcar', `O ${pct < 100 ? 'sinal' : 'valor pago'} vai junto para o novo horário.`],
    resto > 0 ? [Wallet, `O restante, ${formatCents(resto)}`, 'Você paga no atendimento, direto com a profissional.'] : null,
  ] : [
    [Store, `O Pix vai para ${a.salons?.name ?? prof}`, `Processado por ${COMO_FUNCIONA.provedor.split(' ')[0]}.`],
    [Clock, 'Sua vaga fica guardada por 15 minutos', 'Assim que o Pix cair, o horário está confirmado.'],
    [RotateCcw, 'Se você cancelar', `Pagando já dentro do prazo, ainda dá para desistir com devolução em até 1 hora depois de pagar.`, `Cancelando até ${pol.horas} h antes (política ${pol.rotulo.toLowerCase()}), o valor volta para a sua conta em até 1 dia útil, menos a taxa do Pix (${TAXA_PIX_TEXTO}), que o processador não devolve.`],
    [HandCoins, 'Depois desse prazo', `O sinal não é devolvido: vira crédito por ${CREDITO_DIAS} dias para marcar de novo com a mesma casa. Sem uso nesse período, fica com a casa. Remarcar leva o sinal junto, em qualquer prazo.`],
    [CircleAlert, 'Se a profissional cancelar', 'O valor volta também, menos a taxa do Pix.'],
    resto > 0 ? [Wallet, `O restante, ${formatCents(resto)}`, 'Você paga no atendimento, direto com a profissional.'] : null,
  ]

  return (
    <ClienteShell titulo={estado === 'pago' || estado === 'devolvido' ? 'Comprovante' : 'Pagar pelo app'} voltar={voltar}>
      <div className="pgc" data-estado={estado}>
        {passo > 0 && (
          <ol className="pgc-passos" aria-label="Etapas do pagamento">
            {['Conferir', 'Pagar', 'Pronto'].map((r, k) => <li key={r} className={passo > k + 1 || estado === 'pago' ? 'feito' : passo === k + 1 ? 'agora' : ''}><i>{passo > k + 1 || estado === 'pago' ? <Check size={13} strokeWidth={3} /> : k + 1}</i><span>{r}</span></li>)}
          </ol>
        )}

        {passo > 0 && passo < 3 && topo}

        {erro && <div className="alert alert-error">{erro}</div>}

        {estado === 'carregando' && <p className="carregando">Carregando…</p>}

        {/* 5.97.0 (migração 402): quando o salão recebe pela MIMO, a devolução é com ele: a cliente fica sabendo antes de pagar */}
        {estado === 'resumo' && a && (
          <>
            {conta}
            <section className="pgc-cartao pgc-termos" data-teste={doSalao ? 'pag-termos-salao' : 'pag-termos'}>
              <h2>Antes de pagar</h2>
              <ul className="pgc-condicoes">
                {linhas.filter(Boolean).map(([I, titulo, texto, destaque]) => (
                  <li key={titulo}><i><I size={18} /></i><div><strong>{titulo}</strong>{destaque && <p className="pgc-politica">{destaque}</p>}<span>{texto}</span></div></li>
                ))}
              </ul>
              <label className={'pgc-aceite' + (aceite ? ' on' : '')}>
                <input type="checkbox" checked={aceite} onChange={(e) => setAceite(e.target.checked)} />
                <span><strong>Li e aceito as condições</strong> de pagamento{doSalao ? ' e de devolução' : ', devolução e crédito'} descritas acima.</span>
              </label>
              <button type="button" className="btn btn-primary btn-block" disabled={!aceite} onClick={gerar}>Gerar o Pix de {formatCents(agora)}</button>
              <button type="button" className="pgc-link" onClick={desistir}>Desistir do horário</button>
            </section>
          </>
        )}

        {estado === 'cpf' && (
          <form className="pgc-cartao pgc-cpf" onSubmit={salvarCpf}>
            <h2>Só uma vez: o seu CPF</h2>
            <p className="pgc-sub">O Pix precisa do CPF de quem paga. Fica guardado para as próximas vezes e não aparece para a profissional.</p>
            <label>CPF<input inputMode="numeric" placeholder="000.000.000-00" value={cpf} onChange={(e) => setCpf(e.target.value)} autoFocus /></label>
            <button className="btn btn-primary btn-block">Continuar para o Pix</button>
          </form>
        )}

        {estado === 'gerando' && <section className="pgc-cartao pgc-centro"><span className="pgc-girando" aria-hidden="true" /><strong>Gerando o seu Pix…</strong><p className="pgc-sub">Leva só um instante.</p></section>}

        {estado === 'aguardando' && pg && (
          <section className="pgc-cartao pgc-pix" data-teste="pag-pix">
            {minutos && (
              <div className={'pgc-relogio' + (restante > 0 ? '' : ' venceu')}>
                <div><Clock size={16} /> {restante > 0 ? <>Sua vaga está guardada por <b>{minutos}</b></> : 'A reserva venceu'}</div>
                <span className="pgc-relogio-barra"><i style={{ width: `${Math.max(0, Math.min(100, (restante / RESERVA_SEG) * 100))}%` }} /></span>
              </div>
            )}
            <div className="pgc-pix-grade">
              <div className="pgc-copia">
                <h2>Pague com o Pix copia e cola</h2>
                <ol>
                  <li>Toque em <b>Copiar código Pix</b>.</li>
                  <li>Abra o app do seu banco e escolha <b>Pix › Copia e cola</b>.</li>
                  <li>Cole o código, confira o valor de <b>{formatCents(agora)}</b> e pague.</li>
                </ol>
                <button type="button" className={'btn btn-block ' + (copiado ? 'btn-ghost' : 'btn-primary')} onClick={copiar}>{copiado ? <><Check size={16} /> Código copiado</> : <><Copy size={16} /> Copiar código Pix</>}</button>
              </div>
              <div className="pgc-qr-caixa">
                <canvas ref={canvas} className="pgc-qr" />
                <small>Vai pagar com outro aparelho? Abra o app do banco em <b>Pix › Ler QR code</b> e aponte a câmera.</small>
              </div>
            </div>
            <p className="pgc-esperando"><span className="pgc-ponto" aria-hidden="true" /> <span><b>Esperando o seu pagamento.</b> Esta tela confirma sozinha: não precisa mandar comprovante.</span></p>
            {doSalao && <p className="pgc-sub pgc-quem-recebe">No app do banco, o recebedor pode aparecer com o nome da MIMO, que processa o Pix para {nomeDoSalao}.</p>}
            <button type="button" className="pgc-link" onClick={desistir}>Desistir do horário</button>
            {pg.sandbox && <button type="button" className="btn btn-ghost btn-block pag-simular" onClick={simular} disabled={simulando}>{simulando ? 'Simulando…' : 'Simular pagamento (teste)'}</button>}
            {simulado && <p className="pgc-sub">{simulado}</p>}
          </section>
        )}

        {estado === 'pago' && a && pago && (
          <>
            <section className="pgc-feito" data-teste="pag-pago">
              <span className="pgc-selo" aria-hidden="true"><Check size={30} strokeWidth={3} /></span>
              <h2>{fechado ? 'Atendimento concluído' : 'Pagamento confirmado!'}</h2>
              <p>{fechado ? (comanda ? 'Você pagou o sinal pelo app e o restante no salão. Está tudo aqui.' : 'O sinal foi pago pelo app.') : a.status === 'cancelado' ? 'Este horário foi cancelado.' : <>Seu horário está confirmado: <b>{formatDataLonga(a.date)} às {a.start_time?.slice(0, 5)}</b>, com {prof}.</>}</p>
            </section>
            <section className="pgc-cartao pgc-recibo">
              <h2><Receipt size={18} /> Comprovante</h2>
              <div className="pgc-recibo-valor"><small>Valor pago por Pix</small><b>{formatCents(pago.valor_cents)}</b>{pago.sinal_pct && pago.sinal_pct < 100 ? <span>sinal de {pago.sinal_pct}%</span> : null}</div>
              <ul className="pgc-linhas">
                <li><span>Pago em</span><b>{dataHora(pago.pago_em)}</b></li>
                {salaoDiferente && <li><span>Para</span><b>{a.salons.name}</b></li>}
                <li><span>Com</span><b>{prof}</b></li>
                <li><span>Horário</span><b>{formatDataLonga(a.date)} às {a.start_time?.slice(0, 5)}</b></li>
                {!comanda && (itens.length > 0 ? itens.map((x) => <li key={x.id} className="item"><span>{x.name}</span><b>{formatCents(x.price_cents)}</b></li>)
                  : <li className="item"><span>{a.service_name ?? a.services?.name}</span><b>{formatCents(total)}</b></li>)}
                {!comanda && <li><span>Total dos serviços</span><b>{formatCents(pago.total_cents ?? total)}</b></li>}
                {!fechado && (pago.total_cents ?? total) - pago.valor_cents > 0 && <li className="resto"><span>Restante, no atendimento</span><b>{formatCents((pago.total_cents ?? total) - pago.valor_cents)}</b></li>}
              </ul>
              {comanda && (
                <div className="pgc-no-salao">
                  <h3><Receipt size={16} /> No salão, ao fechar</h3>
                  <ul className="pgc-linhas">
                    {(comanda.itens ?? []).map((x, k) => <li key={k} className="item"><span>{x.nome}{(x.qtd ?? 1) > 1 ? ` × ${x.qtd}` : ''}</span><b>{formatCents(x.preco_cents * (x.qtd ?? 1))}</b></li>)}
                    {comanda.desconto_cents > 0 && <li><span>Desconto</span><b>− {formatCents(comanda.desconto_cents)}</b></li>}
                    <li className="total"><span>Total do atendimento</span><b>{formatCents(comanda.total_cents)}</b></li>
                    {(comanda.pagamentos ?? []).map((p, k) => (
                      <li key={'p' + k}><span>{p.forma === 'app' ? 'Sinal pago pelo app' : `${FORMA[p.forma] ?? p.forma}${p.parcelas > 1 ? ` em ${p.parcelas}x` : ''}${p.detalhe ? ` · ${p.detalhe}` : ''}${p.troco_cents > 0 ? ` · entregue ${formatCents(p.recebido_cents)}, troco ${formatCents(p.troco_cents)}` : ''}`}</span><b>{formatCents(p.valor_cents)}</b></li>
                    ))}
                  </ul>
                  {comanda.atendida_por && <p className="pgc-miudo">Com {comanda.atendida_por} · comprovante nº {String(comanda.id).slice(0, 8)}</p>}
                </div>
              )}
              {pago.cobranca_id && <p className="pgc-miudo">Identificação do pagamento: {pago.cobranca_id}</p>}
              {pago.termos_aceitos_em && <p className="pgc-miudo">Condições aceitas em {dataHora(pago.termos_aceitos_em)}.</p>}
            </section>
            {futuro && <LembreteInstalar lembrar="pago" titulo="Instale a MIMO e receba o lembrete deste horário" />}
            {futuro ? <Link to={`/cliente/agendamento/sucesso/${appt}`} className="btn btn-primary btn-block">Tudo certo, seguir</Link> : <Link to={`/cliente/agendamento/${appt}`} className="btn btn-primary btn-block">Ver o horário</Link>}
            {futuro && <Link to={`/cliente/agendamento/${appt}`} className="btn btn-ghost btn-block">Ver o horário</Link>}
            {comanda && <Link to={`/cliente/comanda/${comanda.id}?de=${appt}`} className="btn btn-ghost btn-block">Comprovante completo do atendimento</Link>}
          </>
        )}

        {estado === 'devolvido' && a && pago && (
          <>
            <section className="pgc-cartao pgc-recibo">
              <h2><Receipt size={18} /> {pago.status === 'estornado' ? 'Comprovante da devolução' : 'Devolução a caminho'}</h2>
              <div className="pgc-recibo-valor"><small>{pago.status === 'estornado' ? 'Devolvido' : 'Vai voltar'}</small><b>{formatCents(pago.estorno_cents ?? pago.valor_cents)}</b></div>
              <ul className="pgc-linhas">
                <li><span>Você pagou</span><b>{formatCents(pago.valor_cents)}{pago.sinal_pct && pago.sinal_pct < 100 ? ` (sinal de ${pago.sinal_pct}%)` : ''}</b></li>
                <li><span>Pago em</span><b>{dataHora(pago.pago_em)}</b></li>
                <li><span>Cancelado</span><b>{a.cancelado_em ? dataHora(a.cancelado_em) : '—'}{a.cancelado_por === 'cliente' ? ', por você' : a.cancelado_por && a.cancelado_por !== 'sistema' ? (a.salons?.tipo === 'autonoma' ? ', pela profissional' : ', pelo salão') : ''}</b></li>
                {(pago.estorno_cents ?? pago.valor_cents) < pago.valor_cents && <li><span>Taxa do Pix, não devolvida</span><b>{formatCents(pago.valor_cents - (pago.estorno_cents ?? pago.valor_cents))}</b></li>}
                <li><span>{pago.status === 'estornado' ? 'Devolvido em' : 'Situação'}</span><b>{pago.status === 'estornado' ? dataHora(pago.estornado_em) : pago.tentativas_estorno >= 3 ? 'Atrasada, já avisamos a profissional' : 'Em até 1 dia útil, na conta de onde veio o Pix'}</b></li>
                <li><span>Com</span><b>{prof}{salaoDiferente ? ` · ${a.salons.name}` : ''}</b></li>
                <li><span>Horário</span><b>{formatDataLonga(a.date)} às {a.start_time?.slice(0, 5)}</b></li>
                {itens.length > 0 ? itens.map((x) => <li key={x.id} className="item"><span>{x.name}</span><b>{formatCents(x.price_cents)}</b></li>)
                  : <li className="item"><span>{a.service_name ?? a.services?.name}</span><b>{formatCents(total)}</b></li>}
              </ul>
              {pago.motivo_estorno && <p className="pgc-miudo">Motivo: {pago.motivo_estorno}.</p>}
              {pago.cobranca_id && <p className="pgc-miudo">Identificação do pagamento: {pago.cobranca_id}</p>}
            </section>
            <Link to={`/cliente/agendamento/${appt}`} className="btn btn-ghost btn-block">Ver o horário</Link>
          </>
        )}

        {estado === 'expirado' && (
          <section className="pgc-cartao pgc-centro">
            <span className="pgc-selo ambar" aria-hidden="true"><Clock size={28} /></span>
            <strong>A reserva venceu</strong>
            <p className="pgc-sub">O Pix não chegou em 15 minutos e o horário voltou a ficar livre. Nada foi cobrado. Se ainda quiser, é só marcar de novo.</p>
            <Link to="/cliente/home" className="btn btn-primary btn-block">Voltar ao início</Link>
          </section>
        )}

        {estado === 'erro' && (
          <section className="pgc-cartao pgc-centro">
            {a && <button type="button" className="btn btn-primary btn-block" onClick={() => { setErro(''); setEstado('resumo') }}>Tentar de novo</button>}
            <Link to={a ? `/cliente/agendamento/${appt}` : '/cliente/home'} className="btn btn-ghost btn-block">{a ? 'Ver o horário' : 'Voltar ao início'}</Link>
          </section>
        )}

        <p className="pgc-rodape"><ShieldCheck size={13} /> Pagamento processado por {COMO_FUNCIONA.provedor.split(' ')[0]}, instituição autorizada pelo Banco Central.</p>
      </div>
    </ClienteShell>
  )
}

function cpfValido(d) {
  if (!/^\d{11}$/.test(d) || /^(\d)\1{10}$/.test(d)) return false
  const dv = (n) => { let s = 0; for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r }
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10])
}
