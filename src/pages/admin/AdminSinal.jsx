import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowUpRight, BadgeCheck, Banknote, Check, ChevronRight, CircleAlert, CircleHelp, Clock, HandCoins, KeyRound, Landmark, LoaderCircle, Lock, Percent, QrCode, Receipt, ShieldCheck, SlidersHorizontal, Sparkles, Wallet, X } from 'lucide-react'
import AdminShell from '../../components/AdminShell'
import PagarComSaldo, { dataCheia } from '../../components/PagarComSaldo'
import ApresentacaoPix, { vistaNoAparelho, marcarVista } from '../../components/pix/ApresentacaoPix'
import { useAuth } from '../../context/AuthContext'
import { useDialogo } from '../../context/DialogoContext'
import { supabase } from '../../lib/supabase'
import { chamar, formatCents, valorDoSinal, simularSinal, POLITICAS_DO_SALAO, SINAL_TERMO_VERSAO, NOME_PIX } from '../../lib/pagamento'
import '../../sinal-pix.css'

// Pix pelo app (5.105; nasceu como "Sinal por Pix" na 5.97.0, migração 402). EM TESTE: só aparece para o salão que a Plataforma liberou.
// A cliente paga o sinal pelo app; o Pix entra na conta da MIMO e vira saldo do salão (menos a tarifa do Pix e a taxa
// da MIMO). O salão pede o saque (5.108: quantos quiser; antes era um por dia) para a chave Pix dele (mesmo CPF/CNPJ do cadastro). Cancelou: a
// devolução é combinada entre o salão e a cliente; a MIMO não devolve.
// 5.98.0 (migração 403): o valor do sinal é livre (qualquer porcentagem ou valor fixo), existe a política "não devolvo",
// e a chave Pix do saque tem registro único: a titular informa, o banco mostra o titular, ela declara e registra.
// Registrou, travou: trocar é um pedido à MIMO, com o motivo.
// 5.107: a tela foi redesenhada (topo com o saldo e o estado, quatro abas, montagem em três passos). As regras são as mesmas.
const TIPOS = [['CPF', 'CPF'], ['CNPJ', 'CNPJ'], ['PHONE', 'Celular'], ['EMAIL', 'E-mail'], ['EVP', 'Chave aleatória']]
const EXEMPLO = { CPF: '000.000.000-00', CNPJ: '00.000.000/0000-00', PHONE: '(13) 99999-0000', EMAIL: 'voce@email.com', EVP: 'a chave aleatória, com os traços' }
const MODOS = [['obrigatorio', 'Só com Pix', 'O horário só fica guardado depois que o Pix cai.'], ['opcional', 'A cliente escolhe', 'Ela paga pelo app ou acerta com você no atendimento.'], ['nao', 'Não cobrar agora', 'A cobrança fica pausada. O saldo e o saque continuam.']]
const SAQUE = { solicitado: ['Em análise', 'espera'], aguardando_aprovacao: ['Enviando', 'espera'], pago: ['Concluído', 'ok'], falhou: ['Não saiu', 'erro'], recusado: ['Não enviado', 'erro'] }
const docBonito = (d) => (String(d ?? '').length === 14 ? String(d).replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : String(d ?? '').replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4'))
const quando = (v) => new Date(v).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
const quandoCompleto = (v) => new Date(v).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const chaveBonita = (tipo, chave) => (tipo === 'CPF' || tipo === 'CNPJ' ? docBonito(String(chave ?? '').replace(/\D/g, '')) : String(chave ?? ''))
const paraCents = (t) => Math.round(Number(String(t ?? '').replace(/\./g, '').replace(',', '.')) * 100)
const emReais = (c) => (Number(c ?? 0) / 100).toFixed(2).replace('.', ',')
const dia = (v) => (v ? new Date(String(v).slice(0, 10) + 'T12:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '')
// 5.107: a tela em abas. O saldo e o estado ficam no topo; o resto se divide em quatro assuntos.
const ABAS = [['resumo', 'Resumo', Wallet], ['cobrar', 'Como cobrar', SlidersHorizontal], ['conta', 'Conta e tarifas', Landmark], ['ajuda', 'Como funciona', CircleHelp]]
const iniciais = (n) => String(n ?? '').trim().split(/\s+/).slice(0, 2).map((x) => x[0] ?? '').join('').toUpperCase() || '?'
const NOME_PLANO = { 1: 'Mensal', 6: 'Semestral', 12: 'Anual' }
// 5.108: todo saque passa pela análise da MIMO; o prazo combinado é de até 15 minutos
const PRAZO_DO_SAQUE_MIN = 15
// 5.109: o saque resolvido continua no topo por um dia (concluído em verde; o que não saiu, com o motivo), até ela fechar
const SAQUE_NO_TOPO_H = 24
const CHAVE_VISTOS = 'mimo-saques-vistos'
const vistosGuardados = () => { try { return JSON.parse(localStorage.getItem(CHAVE_VISTOS) || '[]') } catch { return [] } }
const cobrancaDeHoje = (s) => (s.sinal_modo === 'fixo' && s.sinal_fixo_cents ? `Sinal de ${formatCents(s.sinal_fixo_cents)} por horário` : Number(s.sinal_pct) >= 100 ? 'Serviço inteiro' : `Sinal de ${s.sinal_pct}%`)

export default function AdminSinal() {
  const { salao } = useAuth()
  const { confirmar } = useDialogo()
  const [q, setQ] = useSearchParams()
  const [d, setD] = useState(null)
  // 5.99.3: o erro aparece no quadro em que a pessoa está mexendo (antes saía só no topo da página, fora da vista)
  const [erro, setErro] = useState('')
  const [erroEm, setErroEm] = useState('topo')   // 'topo' | 'sinal' (Como cobrar) | 'saque'
  const [indo, setIndo] = useState('')
  const [li, setLi] = useState(false)
  // 5.108 (419): a mensalidade da MIMO paga com o saldo. Sem a migração (ou sem assinatura), fica null e o quadro some
  const [mens, setMens] = useState(null)
  const [pagando, setPagando] = useState(false)
  // 5.116: a apresentação abre sozinha na primeira vez que o salão entra aqui (e pelo "Rever a apresentação")
  const [apresentando, setApresentando] = useState(null)   // null = ainda não decidi; true/false depois
  // 5.117 (425): quem viu fica no banco. Sem a migração (ou sem rede) vale só o que o aparelho lembra.
  const liberado = d?.liberado === true
  const gravarApresentacao = useCallback((concluiu) => {
    if (!salao?.id) return
    supabase.rpc('sinal_apresentacao_marcar', { salao: salao.id, concluiu }).then(({ data, error }) => { if (!error && data?.contou) marcarVista(salao.id, true) }, () => {})
  }, [salao?.id])
  useEffect(() => {
    if (!liberado || !salao?.id || apresentando !== null) return
    let vivo = true
    const aqui = vistaNoAparelho(salao.id)
    if (aqui) { if (aqui === '1') gravarApresentacao(false); setApresentando(false); return }
    supabase.rpc('sinal_apresentacao_vi', { salao: salao.id }).then(({ data, error }) => {
      if (!vivo) return
      if (!error && data === true) { marcarVista(salao.id, true); setApresentando(false) } else { setApresentando(true); gravarApresentacao(false) }
    }, () => { if (vivo) setApresentando(true) })
    return () => { vivo = false }
  }, [liberado, salao?.id, apresentando, gravarApresentacao])
  const [vistos, setVistos] = useState(vistosGuardados)   // saques resolvidos que ela já fechou no topo
  const fecharSaque = (id) => setVistos((v) => { const n = [...v.filter((x) => x !== id), id].slice(-30); try { localStorage.setItem(CHAVE_VISTOS, JSON.stringify(n)) } catch { /* sem armazenamento */ } return n })

  const ler = useCallback(() => {
    if (!salao?.id) return
    supabase.rpc('assinatura_pelo_saldo', { salao: salao.id }).then(({ data, error }) => setMens(error || !data?.disponivel ? null : data), () => setMens(null))
    supabase.rpc('sinal_painel', { salao: salao.id }).then(({ data, error }) => {
      if (error) { setD({ liberado: false }); return }
      setD(data ?? { liberado: false })
    })
  }, [salao?.id])
  useEffect(() => { ler() }, [ler])
  // 5.109: com saque em processamento a tela se atualiza sozinha (a cada 20 s e ao voltar para o app): a situação
  // muda quando a MIMO envia e quando confere que o Pix saiu
  const temSaqueAndando = (d?.saques ?? []).some((q) => q.status === 'solicitado' || q.status === 'aguardando_aprovacao')
  useEffect(() => {
    const aoVoltar = () => { if (document.visibilityState === 'visible') ler() }
    document.addEventListener('visibilitychange', aoVoltar)
    const t = temSaqueAndando ? setInterval(() => { if (document.visibilityState === 'visible') ler() }, 20000) : null
    return () => { document.removeEventListener('visibilitychange', aoVoltar); if (t) clearInterval(t) }
  }, [ler, temSaqueAndando])

  const fazer = async (nome, f) => { setIndo(nome); setErro(''); setErroEm(nome === 'sinal' || nome === 'saque' ? nome : 'topo'); try { await f() } catch (e) { setErro(e.message) } finally { setIndo('') } }
  const erroDoSinal = (m) => { setErroEm('sinal'); setErro(m) }
  const rpc = async (nome, args) => { const { data, error } = await supabase.rpc(nome, args); if (error) throw new Error(error.message); if (data?.liberado !== undefined) setD(data); return data }

  const aceitar = () => fazer('termo', () => rpc('sinal_termo_aceitar', { salao: salao.id, versao: SINAL_TERMO_VERSAO }))
  const ligar = (v) => fazer('ligar', () => rpc('sinal_ativar', { salao: salao.id, ligar: v }))
  // as regras do sinal passam pela função do banco (a tabela de salões não deixa gravar o valor fixo direto)
  const salvarSinal = (novo) => fazer('sinal', () => rpc('sinal_regras_salvar', { salao: salao.id, regras: novo }))
  const sacar = async () => {
    const liquido = d.saldo_cents - d.saque_tarifa_cents
    const ok = await confirmar({ titulo: `Sacar ${formatCents(d.saldo_cents)}?`, texto: `Vão ${formatCents(liquido)} por Pix para a sua chave (${d.chave.titular_nome || 'titular conferido'}). A tarifa do saque, ${formatCents(d.saque_tarifa_cents)}, é descontada. Todo saque passa por uma análise da MIMO e é aprovado em até ${PRAZO_DO_SAQUE_MIN} minutos.`, ok: 'Pedir o saque' })
    if (!ok) return
    fazer('saque', () => rpc('sinal_saque_pedir', { salao: salao.id }))
  }

  if (!d) return <AdminShell><p className="carregando">Carregando…</p></AdminShell>
  if (!d.liberado) return <AdminShell><div className="pxa"><section className="px-cartao"><h2>{NOME_PIX}</h2><p className="px-sub">Este recurso ainda não está disponível para o seu salão.</p></section></div></AdminShell>

  const s = d.sinal ?? {}
  const pol = POLITICAS_DO_SALAO[s.politica] ?? POLITICAS_DO_SALAO.moderada
  const pronto = Boolean(d.termo_aceito_em) && Boolean(d.chave?.confere)
  const cobrando = d.no_ar && s.pagamento_modo !== 'nao'
  const extrato = d.extrato ?? []
  const saques = d.saques ?? []
  const comp = d.composicao
  const chega = d.saldo_cents - d.saque_tarifa_cents
  const noSaldo = new Set((comp?.sinais ?? []).map((m) => m.id))
  // no topo: os saques em processamento e, por um dia, os que acabaram de ser resolvidos (até ela fechar)
  const noTopo = saques.filter((q) => q.status === 'solicitado' || q.status === 'aguardando_aprovacao'
    || (q.resolvido_em && !vistos.includes(q.id) && Date.now() - new Date(q.resolvido_em).getTime() < SAQUE_NO_TOPO_H * 3600e3)).slice(0, 3)
  // as saídas do saldo, numa lista só: saques e mensalidades pagas com ele
  const saidas = [...saques.map((q) => ({ ...q, saque: true, quando: q.solicitado_em })), ...(d.usos ?? []).map((u) => ({ ...u, saque: false }))].sort((a, b) => new Date(b.quando) - new Date(a.quando))
  const padrao = d.ativo || extrato.length > 0 || saques.length > 0 ? 'resumo' : 'cobrar'
  const aba = ABAS.some(([k]) => k === q.get('aba')) ? q.get('aba') : padrao
  const irPara = (k) => { setErro(''); setQ((p) => { const n = new URLSearchParams(p); n.set('aba', k); return n }, { replace: true }) }
  const feitos = d.termo_aceito_em ? 1 : 0
  const titulo = <h1>{NOME_PIX} <span className="px-teste">em teste</span></h1>

  return (
    <AdminShell amplo>
      <div className="pxa" data-teste="sinal-pix">
        {pronto ? (
          <header className="px-heroi" data-teste="sinal-saldo">
            <div className="px-heroi-texto">
              {titulo}
              <small className="px-rotulo">Saldo para sacar</small>
              <b className="px-saldo">{formatCents(d.saldo_cents)}</b>
              <p>{chega > 0 ? <>Chegam <b>{formatCents(chega)}</b> na sua chave Pix, já com a tarifa do saque.</> : 'Os pagamentos das clientes entram aqui, com as tarifas já descontadas.'}</p>
              <div className="px-heroi-acoes">
                <button type="button" className="btn btn-primary" disabled={!d.pode_sacar || !!indo} onClick={sacar} data-teste="sinal-sacar">{indo === 'saque' ? <LoaderCircle size={15} className="girando" /> : <ArrowUpRight size={16} />} Pedir saque</button>
                {!d.pode_sacar && d.motivo_saque && <small>{d.motivo_saque}</small>}
              </div>
              {erro && erroEm === 'saque' && <div className="alert alert-error" role="alert">{erro}</div>}
            </div>
            <div className={'px-estado' + (cobrando ? ' ligado' : '')} data-teste="sinal-estado">
              <div className="px-estado-topo">
                <span className="px-icone"><QrCode size={20} /></span>
                <div><strong>{cobrando ? 'Cobrando pelo app' : d.ativo && s.pagamento_modo === 'nao' ? 'Ligado, sem cobrar agora' : 'Desligado'}</strong>
                  <small>{cobrando ? `${cobrancaDeHoje(s)} · ${s.pagamento_modo === 'obrigatorio' ? 'obrigatório' : 'a cliente escolhe'}` : d.ativo ? 'A cobrança está pausada em Como cobrar.' : 'Ligue para as clientes pagarem ao marcar.'}</small></div>
                <label className="switch" title={d.ativo ? 'Desligar' : 'Ligar'}><input type="checkbox" checked={Boolean(d.ativo)} disabled={!!indo} onChange={(e) => ligar(e.target.checked)} aria-label="Cobrar por Pix pelo app" data-teste="sinal-chave-geral" /><span></span></label>
              </div>
              {comp && (
                <ul className="px-estado-nums">
                  <li><b>{comp.quantos}</b><span>{comp.quantos === 1 ? 'pagamento neste saldo' : 'pagamentos neste saldo'}</span></li>
                  <li><b>{formatCents(comp.bruto_cents)}</b><span>pagos pelas clientes</span></li>
                </ul>
              )}
              <button type="button" className="px-link" onClick={() => irPara('cobrar')}>Mudar como eu cobro <ChevronRight size={15} /></button>
            </div>
          </header>
        ) : (
          <header className="px-heroi montando" data-teste="sinal-estado">
            <div className="px-heroi-texto">
              {titulo}
              <b className="px-chamada">A cliente marca, paga por Pix e o horário já fica garantido</b>
              <p>Você escolhe quanto ela paga ao marcar: só um sinal ou o serviço inteiro. O dinheiro vira saldo aqui e você saca para a sua chave Pix.</p>
            </div>
            <div className="px-estado">
              <div className="px-estado-topo">
                <span className="px-anel" style={{ '--p': feitos / 3 }}><b>{feitos}</b><i>/3</i></span>
                <div><strong>{feitos === 0 ? 'Três passos para ligar' : 'Faltam dois passos'}</strong><small>Agora: {d.termo_aceito_em ? 'registrar a chave Pix do saque' : 'ler e aceitar o combinado'}.</small></div>
              </div>
            </div>
          </header>
        )}
        {erro && erroEm === 'topo' && <div className="alert alert-error" role="alert">{erro}</div>}
        {pronto && noTopo.map((q) => <SaqueNoTopo key={q.id} q={q} chave={d.chave} onFechar={() => fecharSaque(q.id)} />)}

        {!pronto && (
          <>
            <section className="px-cartao px-passos">
              <Passo n={1} titulo="O combinado" sub="As regras do Pix pelo app, em seis itens." estado={d.termo_aceito_em ? 'feito' : 'agora'}>
                {!d.termo_aceito_em && (
                  <div className="px-termo" data-teste="sinal-termo">
                    <ol>
                      <li>A MIMO <b>apenas intermedia</b> o pagamento entre a cliente e o seu salão. O serviço, a política de cancelamento e <b>qualquer devolução são responsabilidade do salão</b>.</li>
                      <li>Se a cliente cancelar, <b>a devolução é combinada e feita por você, direto com ela</b>. A MIMO não devolve valores.</li>
                      <li>De cada pagamento, seja sinal ou serviço inteiro, saem a <b>tarifa do Pix</b> e a <b>taxa da MIMO</b>, nos valores que estiverem valendo no momento do pagamento, mostrados nesta tela. Os valores podem mudar; os novos valem só para os pagamentos feitos depois da mudança.</li>
                      <li>O saque é por Pix, para a chave registrada, e <b>passa por uma análise da MIMO antes de ser enviado</b>. A chave é registrada <b>uma vez só</b>, pela titular da conta, e o titular dela tem de ter o <b>mesmo CPF ou CNPJ do cadastro do salão</b>. <b>Trocar a chave depende de pedido e análise da MIMO.</b> A tarifa do saque é descontada do valor sacado.</li>
                      <li>Se um pagamento for contestado ou devolvido pelo banco, o valor sai do seu saldo; se o saldo não cobrir, você devolve a diferença à MIMO.</li>
                      <li>Os tributos sobre o que você recebe são de sua responsabilidade.</li>
                    </ol>
                    <label className="px-li"><input type="checkbox" checked={li} onChange={(e) => setLi(e.target.checked)} /> <span>Li e aceito. Sei que a devolução de qualquer valor pago é comigo, não com a MIMO.</span></label>
                    <div className="px-acoes"><button type="button" className="btn btn-primary" disabled={!li || !!indo} onClick={aceitar} data-teste="sinal-aceitar">{indo === 'termo' ? <LoaderCircle size={15} className="girando" /> : null} Aceitar e continuar</button></div>
                  </div>
                )}
              </Passo>
              <Passo n={2} titulo="Chave Pix do saque" sub="Para onde vão os seus saques. O registro é feito uma vez só." estado={d.termo_aceito_em ? 'agora' : 'depois'}>
                {d.termo_aceito_em && <ChaveDoSaque d={d} salao={salao} setD={setD} ler={ler} embutida />}
              </Passo>
              <Passo n={3} titulo="Como cobrar e ligar" sub="Sinal ou serviço inteiro, e a sua política de devolução." estado="depois" />
            </section>
            <ComoFunciona d={d} s={s} cobrando={false} />
          </>
        )}

        {pronto && (
          <>
            {!d.ativo && <p className="px-aviso ok" data-teste="sinal-falta-ligar"><BadgeCheck size={17} /> <span><b>Está tudo pronto.</b> Confira em Como cobrar o que a cliente paga e ligue a chave ali em cima para começar.</span></p>}
            <div className="px-abas" role="tablist" aria-label={NOME_PIX}>
              {ABAS.map(([k, rot, I]) => <button key={k} type="button" role="tab" aria-selected={aba === k} onClick={() => irPara(k)} data-teste={'pix-aba-' + k}><I size={16} /> {rot}</button>)}
            </div>

            {aba === 'resumo' && (
              <div className="px-grade">
                <section className="px-cartao" data-teste="sinal-extrato">
                  <h2>Pagamentos recebidos</h2>
                  {extrato.length === 0 ? <Vazio icone={<Receipt size={20} />} titulo="Nenhum pagamento ainda" texto="Quando uma cliente pagar pelo app, o valor aparece aqui." /> : (
                    <ul className="px-lista">{extrato.map((m) => (
                      <li key={m.id}>
                        <span className="px-av">{iniciais(m.cliente)}</span>
                        <div className="px-quem">
                          <strong>{m.cliente}</strong>
                          <small>{[m.servico, m.dia ? `${dia(m.dia)}${m.hora ? ' ' + String(m.hora).slice(0, 5) : ''}` : null, `pago em ${quando(m.quando)}`].filter(Boolean).join(' · ')}</small>
                          <small>Pagou {formatCents(m.valor_cents)} · Pix − {formatCents(m.tarifa_pix_cents)} · MIMO − {formatCents(m.taxa_mimo_cents)}</small>
                          {m.cancelado && <small className="px-atencao">Horário cancelado: a devolução, se houver, é combinada por você direto com ela.</small>}
                          {m.status !== 'pago' && <small className="px-atencao">{m.status === 'estornado' ? 'Devolvido à cliente pela MIMO: saiu do seu saldo.' : 'Devolução em andamento: não conta no saldo.'}</small>}
                        </div>
                        <div className={'px-quanto' + (m.status !== 'pago' ? ' fora' : '')}>
                          <b>{formatCents(m.liquido_cents)}</b>
                          {comp && m.status === 'pago' && <small>{noSaldo.has(m.id) ? 'no saldo' : 'já sacado'}</small>}
                        </div>
                      </li>
                    ))}</ul>
                  )}
                </section>
                <div className="px-coluna">
                  {mens && <Mensalidade mens={mens} onPagar={() => setPagando(true)} />}
                  {comp && <ContaDoSaldo d={d} />}
                  <section className="px-cartao" data-teste="pix-saidas">
                    <h2>Saídas do saldo</h2>
                    {saidas.length === 0 ? <Vazio icone={<ArrowUpRight size={20} />} titulo="Nenhuma saída ainda" texto="Saques e mensalidades pagas com o saldo aparecem aqui." /> : (
                      <ul className="px-lista">{saidas.map((x) => { if (!x.saque) return (
                        <li key={'u' + x.id}>
                          <span className="px-av uso"><Sparkles size={17} /></span>
                          <div className="px-quem"><strong>{formatCents(x.valor_cents)}</strong><small>Mensalidade da MIMO{x.meses ? ` · ${NOME_PLANO[x.meses] ?? ''}` : ''} · {quando(x.quando)}</small>{x.ate && <small>Em dia até {dataCheia(x.ate)}</small>}</div>
                          <span className="px-tag ok">Pago</span>
                        </li>
                      ); const [rot, tom] = SAQUE[x.status] ?? [x.status, 'espera']; return (
                        <li key={x.id}>
                          <span className="px-av saque"><ArrowUpRight size={17} /></span>
                          <div className="px-quem"><strong>{formatCents(x.liquido_cents)}</strong><small>Saque · {quando(x.solicitado_em)} · tarifa de {formatCents(x.tarifa_cents)}</small>{(x.nota || x.erro) && <small className="px-atencao">{[x.nota, x.erro].filter(Boolean).join(' · ')}</small>}</div>
                          <span className={'px-tag ' + tom}>{rot}</span>
                        </li>
                      ) })}</ul>
                    )}
                  </section>
                </div>
              </div>
            )}

            {aba === 'cobrar' && (
              <div className="px-grade">
                <section className="px-cartao" data-teste="sinal-regras">
                  {erro && erroEm === 'sinal' && <div className="alert alert-error" role="alert" data-teste="sinal-erro-regras">{erro}</div>}
                  <div className="px-bloco">
                    <h3>Quando cobrar</h3>
                    <div className="px-opcoes">{MODOS.map(([k, r, ex]) => <button key={k} type="button" className={s.pagamento_modo === k ? 'on' : ''} disabled={!!indo} onClick={() => salvarSinal({ pagamento_modo: k })}><strong>{r}</strong><span>{ex}</span></button>)}</div>
                  </div>
                  {s.pagamento_modo !== 'nao' && (
                    <>
                      <ValorDoSinal s={s} salvar={salvarSinal} indo={indo} setErro={erroDoSinal} />
                      <div className="px-bloco">
                        <h3>Política de devolução</h3>
                        <p className="px-sub">A cliente lê antes de pagar. A devolução é feita por você, por fora do app.</p>
                        <div className="px-opcoes dois" data-teste="sinal-politicas">{Object.entries(POLITICAS_DO_SALAO).map(([k, p]) => <button key={k} type="button" className={(s.politica ?? 'moderada') === k ? 'on' : ''} disabled={!!indo} onClick={() => salvarSinal({ politica_cancelamento: k })}><strong>{p.rotulo}</strong><span>{p.explica}</span></button>)}</div>
                        {pol.horas == null && <p className="px-aviso"><CircleAlert size={16} /> <span>Com <b>{pol.rotulo}</b>, a cliente precisa aceitar, antes de pagar, que o valor não volta se ela cancelar ou faltar.</span></p>}
                      </div>
                    </>
                  )}
                </section>
                {s.pagamento_modo !== 'nao' && d.pix_tarifa_cents != null && <SimuladorDoSinal d={d} />}
              </div>
            )}

            {aba === 'conta' && (
              <div className="px-grade">
                <ChaveDoSaque d={d} salao={salao} setD={setD} ler={ler} />
                <section className="px-cartao" data-teste="pix-tarifas">
                  <h2>Tarifas de hoje</h2>
                  <ul className="px-tarifas">
                    <li><i><QrCode size={18} /></i><span><strong>Tarifa do Pix</strong><small>por Pix recebido</small></span><b>{d.pix_tarifa_cents != null ? formatCents(d.pix_tarifa_cents) : 'do banco'}</b></li>
                    <li><i><Percent size={18} /></i><span><strong>Taxa da MIMO</strong><small>{d.taxa?.modo === 'fixo' ? 'por pagamento' : 'de cada pagamento'}</small></span><b>{d.taxa?.modo === 'fixo' ? formatCents(d.taxa.fixo_cents) : `${String(d.taxa?.pct ?? 0).replace('.', ',')}%`}</b></li>
                    <li><i><ArrowUpRight size={18} /></i><span><strong>Tarifa do saque</strong><small>por saque, quantos você quiser</small></span><b>{formatCents(d.saque_tarifa_cents)}</b></li>
                  </ul>
                  <p className="px-sub">Você só paga quando recebe. Horário marcado sem pagamento pelo app não paga nada.</p>
                </section>
              </div>
            )}

            {aba === 'ajuda' && <ComoFunciona d={d} s={s} cobrando={cobrando} onRever={() => setApresentando(true)} />}
          </>
        )}
        {pagando && mens && <PagarComSaldo salaoId={salao.id} dados={mens} onFechar={() => setPagando(false)} onPagou={ler} />}
        {apresentando === true && <ApresentacaoPix d={d} salaoId={salao.id} prazoMin={PRAZO_DO_SAQUE_MIN} onFechar={(concluiu) => { setApresentando(false); if (concluiu) gravarApresentacao(true) }} />}
      </div>
    </AdminShell>
  )
}

// 5.108: o saque no topo da tela. Três marcos (pedido, análise da MIMO, Pix enviado) e o prazo combinado.
// 5.109 (420): só vira "concluído" quando a MIMO confere no Asaas que o Pix saiu; aí o quadro fica verde por um dia.
// O que não saiu (recusado, ou o Pix falhou) aparece com o motivo e a notícia de que o valor voltou ao saldo.
function SaqueNoTopo({ q, chave, onFechar }) {
  const [agora, setAgora] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setAgora(Date.now()), 30000); return () => clearInterval(t) }, [])
  const hora = (v) => new Date(v).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  const diaHora = (v) => (new Date(v).toDateString() === new Date(agora).toDateString() ? `hoje às ${hora(v)}` : quando(v))
  const banco = chave?.banco ? `${chave.banco} · ` : ''
  if (q.status === 'pago') return (
    <section className="px-andando feito" data-teste="saque-concluido">
      <div className="px-andando-topo">
        <span className="px-pulso" aria-hidden="true"><Check size={22} strokeWidth={3} /></span>
        <div>
          <small>Saque concluído</small>
          <strong>{formatCents(q.liquido_cents)} enviados para a sua chave Pix</strong>
          <span>{banco}concluído {diaHora(q.resolvido_em)}</span>
        </div>
      </div>
      <ol className="px-trilha">
        <li className="feito"><i><Check size={13} strokeWidth={3} /></i><b>Pedido</b></li>
        <li className="feito"><i><Check size={13} strokeWidth={3} /></i><b>Análise da MIMO</b></li>
        <li className="feito"><i><Check size={13} strokeWidth={3} /></i><b>Pix enviado</b></li>
      </ol>
      <p>A MIMO conferiu que o Pix saiu. Se ele não aparecer na sua conta em alguns minutos, fale com o suporte.</p>
      <button type="button" className="px-andando-x" onClick={onFechar} aria-label="Fechar este aviso"><X size={16} /></button>
    </section>
  )
  if (q.status === 'recusado' || q.status === 'falhou') return (
    <section className="px-andando ruim" data-teste="saque-nao-saiu">
      <div className="px-andando-topo">
        <span className="px-pulso" aria-hidden="true"><CircleAlert size={22} /></span>
        <div>
          <small>{q.status === 'recusado' ? 'Saque não enviado' : 'O Pix do saque não saiu'}</small>
          <strong>{formatCents(q.valor_cents)} voltaram para o seu saldo</strong>
          <span>{diaHora(q.resolvido_em)}</span>
        </div>
      </div>
      <p>{q.nota ? <>Motivo: <b>{q.nota}</b>. </> : null}Nada foi descontado. Você pode pedir o saque de novo quando quiser.</p>
      <button type="button" className="px-andando-x" onClick={onFechar} aria-label="Fechar este aviso"><X size={16} /></button>
    </section>
  )
  const enviando = q.status === 'aguardando_aprovacao'
  const min = Math.max(0, Math.floor((agora - new Date(q.solicitado_em).getTime()) / 60000))
  const noPrazo = min < PRAZO_DO_SAQUE_MIN
  return (
    <section className="px-andando" data-teste="saque-andando" aria-live="polite">
      <div className="px-andando-topo">
        <span className="px-pulso vivo" aria-hidden="true"><ArrowUpRight size={20} /></span>
        <div>
          <small>Saque em processamento</small>
          <strong>{formatCents(q.liquido_cents)} a caminho da sua chave Pix</strong>
          <span>{banco}pedido às {hora(q.solicitado_em)}{min >= 1 ? ` · há ${min < 60 ? `${min} min` : `${Math.floor(min / 60)} h`}` : ''}</span>
        </div>
      </div>
      <ol className="px-trilha">
        <li className="feito"><i><Check size={13} strokeWidth={3} /></i><b>Pedido</b></li>
        <li className={enviando ? 'feito' : 'agora'}><i>{enviando ? <Check size={13} strokeWidth={3} /> : 2}</i><b>Análise da MIMO</b></li>
        <li className={enviando ? 'agora' : ''}><i>3</i><b>Pix enviado</b></li>
      </ol>
      <p data-teste="saque-andando-prazo">{enviando
        ? <>A MIMO aprovou o saque e o Pix está sendo enviado. Ele só aparece como concluído aqui depois que a MIMO confere que saiu.</>
        : noPrazo
          ? <>Todos os saques passam por uma análise da MIMO e são aprovados em até <b>{PRAZO_DO_SAQUE_MIN} minutos</b>. Você recebe um aviso em cada etapa.</>
          : <>Está levando mais que os {PRAZO_DO_SAQUE_MIN} minutos de costume. O valor continua reservado para você e a equipe da MIMO já tem o pedido.</>}</p>
    </section>
  )
}

// 5.108 (419): o quadro da mensalidade no Resumo: paga com o saldo, sem Pix e sem tarifa
function Mensalidade({ mens, onPagar }) {
  const mensal = (mens.planos ?? []).find((p) => p.meses === 1)
  const algumCabe = (mens.planos ?? []).some((p) => p.cobre)
  if (!mensal) return null
  return (
    <section className="px-cartao px-mensal" data-teste="pix-mensalidade">
      <div className="px-mensal-topo">
        <span className="px-mensal-icone"><Sparkles size={19} /></span>
        <div><strong>Mensalidade da MIMO</strong><small>{mens.em_dia_ate ? `${mens.no_teste ? 'Teste grátis' : 'Em dia'} até ${dataCheia(mens.em_dia_ate)}` : 'Período encerrado'} · {formatCents(mensal.total_cents)} por mês</small></div>
      </div>
      {algumCabe
        ? <><p className="px-sub">Pague com o saldo: sem Pix, sem tarifa, e o período já anda.</p>
            <button type="button" className="btn btn-primary btn-block" onClick={onPagar} data-teste="pix-mensalidade-pagar">Pagar com o saldo</button></>
        : <p className="px-sub">Quando o saldo chegar a {formatCents(mensal.total_cents)}, dá para pagar a mensalidade por aqui, sem Pix e sem tarifa.{mens.saldo_cents > 0 ? ` Faltam ${formatCents(mensal.falta_cents)}.` : ''}</p>}
    </section>
  )
}

function Vazio({ icone, titulo, texto }) {
  return <div className="px-vazio"><span>{icone}</span><strong>{titulo}</strong><small>{texto}</small></div>
}

// um passo da montagem (o combinado, a chave, como cobrar): feito, o de agora (aberto) ou o que vem depois
function Passo({ n, titulo, sub, estado, children }) {
  return (
    <div className={'px-passo ' + estado}>
      <span className="px-passo-n">{estado === 'feito' ? <Check size={17} strokeWidth={3} /> : n}</span>
      <div className="px-passo-texto"><strong>{titulo}</strong><small>{sub}</small></div>
      <span className={'px-tag ' + (estado === 'feito' ? 'ok' : estado === 'agora' ? 'agora' : 'neutra')}>{estado === 'feito' ? 'Feito' : estado === 'agora' ? 'Agora' : 'Depois'}</span>
      {children ? <div className="px-passo-corpo">{children}</div> : null}
    </div>
  )
}

// 5.105: o quadro que ensina a usar. Os dois jeitos (sinal e serviço inteiro) aparecem lado a lado, com o mesmo exemplo
// de R$ 100,00, e o que está valendo fica marcado. 5.107: virou a aba "Como funciona" (e abre a tela de quem ainda
// não ligou).
function ComoFunciona({ d, s, cobrando, onRever }) {
  const inteiro = s.sinal_modo !== 'fixo' && Number(s.sinal_pct) >= 100
  const fixoMimo = d.taxa?.modo === 'fixo'
  const pctMimo = `${String(d.taxa?.pct ?? 0).replace('.', ',')}%`
  // o exemplo de R$ 100,00, com as tarifas de hoje (a mesma conta do simulador)
  const ex = simularSinal(10000, d.taxa, d.pix_tarifa_cents ?? 0)
  return (
    <div className="px-guia" data-teste="pix-guia">
      <section className="px-cartao">
        <div className="px-guia-topo"><h2>Como funciona, do começo ao fim</h2><button type="button" className="btn btn-ghost btn-mini" onClick={onRever} data-teste="pix-rever-apresentacao"><Sparkles size={14} /> Rever a apresentação</button></div>
        <ol className="px-roteiro">
          <li><i><SlidersHorizontal size={18} /></i><b>Você decide o que cobrar</b><span>Um sinal ou o serviço inteiro, e o que acontece se a cliente cancelar.</span></li>
          <li><i><QrCode size={18} /></i><b>A cliente marca e paga por Pix</b><span>O Pix aparece para ela na hora de marcar. Pagou, o horário fica confirmado.</span></li>
          <li><i><Wallet size={18} /></i><b>O dinheiro entra no seu saldo</b><span>Na hora, já com as tarifas descontadas. Você vê pagamento por pagamento.</span></li>
          <li><i><ArrowUpRight size={18} /></i><b>Você saca quando quiser</b><span>Vai por Pix para a sua chave. A MIMO analisa e aprova em até {PRAZO_DO_SAQUE_MIN} minutos.</span></li>
        </ol>
      </section>

      <section className="px-cartao">
        <h2>Quanto custa</h2>
        <p className="px-sub">Você só paga quando recebe. Não tem mensalidade a mais nem taxa de adesão.</p>
        <ul className="px-precos">
          <li><i><QrCode size={18} /></i><b>{d.pix_tarifa_cents != null ? formatCents(d.pix_tarifa_cents) : 'tarifa do Pix'}</b><strong>por Pix recebido</strong><span>Valor fixo, igual para um Pix pequeno ou grande.</span></li>
          <li><i><Percent size={18} /></i><b>{fixoMimo ? formatCents(d.taxa.fixo_cents) : pctMimo}</b><strong>{fixoMimo ? 'por pagamento' : 'de cada pagamento'}</strong><span>A taxa da MIMO por cobrar, confirmar e guardar o seu saldo.</span></li>
          <li><i><ArrowUpRight size={18} /></i><b>{formatCents(d.saque_tarifa_cents)}</b><strong>por saque</strong><span>Não é por pagamento: juntar vários antes de sacar dilui esse valor.</span></li>
        </ul>
        {d.pix_tarifa_cents != null && (
          <p className="px-exemplo"><b>Na prática:</b> de um pagamento de R$ 100,00, saem {formatCents(ex.pix)} do Pix e {formatCents(ex.mimo)} da MIMO. <b>Entram {formatCents(ex.fica)} no seu saldo.</b></p>
        )}
      </section>

      <section className="px-cartao">
        <h2>Os dois jeitos de cobrar</h2>
        <div className="px-jeitos">
          <article className={cobrando && !inteiro ? 'on' : ''} data-teste="pix-guia-sinal">
            <span className="px-jeito-icone"><HandCoins size={20} /></span>
            <div><h3>Só um sinal {cobrando && !inteiro && <em>você usa hoje</em>}</h3>
              <p>A cliente paga uma parte ao marcar e o resto no atendimento. Protege você de falta sem pesar para ela.</p>
              <small>Serviço de R$ 100,00 com sinal de 30%: <b>R$ 30,00 pelo app</b> e R$ 70,00 no salão.</small></div>
          </article>
          <article className={cobrando && inteiro ? 'on' : ''} data-teste="pix-guia-inteiro">
            <span className="px-jeito-icone"><Banknote size={20} /></span>
            <div><h3>O serviço inteiro {cobrando && inteiro && <em>você usa hoje</em>}</h3>
              <p>A cliente paga tudo ao marcar. No dia é só atender, sem cobrar nada no balcão.</p>
              <small>Serviço de R$ 100,00: <b>R$ 100,00 pelo app</b> e nada no salão.</small></div>
          </article>
        </div>
      </section>

      <section className="px-cartao">
        <h2>Bom saber</h2>
        <ul className="px-saber">
          <li><i><ShieldCheck size={18} /></i><div><b>Devolução é com você</b><span>Se a cliente cancelar, você devolve direto para ela, conforme a política que escolheu. A MIMO não devolve valores.</span></div></li>
          <li><i><HandCoins size={18} /></i><div><b>Cliente que prefere pagar no salão</b><span>Em “A cliente escolhe”, ela marca sem pagar pelo app, e esse horário não paga tarifa nenhuma.</span></div></li>
          <li><i><KeyRound size={18} /></i><div><b>O saque vai só para a sua chave</b><span>A chave Pix é registrada uma vez, no mesmo CPF ou CNPJ do cadastro do salão.</span></div></li>
        </ul>
      </section>
    </div>
  )
}

// 5.99.4 (410): a conta do saldo de agora: o que as clientes pagaram desde o último saque, o que saiu de tarifa do Pix
// e de taxa da MIMO, e quanto chega na conta depois da tarifa do saque. "Saldo anterior" é a diferença para o saldo:
// saque que voltou ou Pix devolvido. 5.107: os pagamentos, um a um, ficam na lista ao lado (marcados "no saldo").
function ContaDoSaldo({ d }) {
  const c = d.composicao
  const usos = Number(c.usos_cents ?? 0)   // 419: a mensalidade paga com o saldo, desde o último saque
  const anterior = d.saldo_cents - c.liquido_cents + usos
  if (c.quantos === 0 && anterior === 0 && usos === 0) return null
  const chega = d.saldo_cents - d.saque_tarifa_cents
  return (
    <section className="px-cartao" data-teste="sinal-composicao">
      <h2>A conta deste saldo</h2>
      <ul className="px-conta">
        {c.quantos > 0 && <li><span>{c.quantos === 1 ? '1 pagamento' : `${c.quantos} pagamentos`}{c.desde ? ' desde o último saque' : ''}</span><b>{formatCents(c.bruto_cents)}</b></li>}
        {c.quantos > 0 && <li><span>Tarifa do Pix</span><b className="menos">− {formatCents(c.pix_cents)}</b></li>}
        {c.quantos > 0 && <li><span>Taxa da MIMO</span><b className="menos">− {formatCents(c.mimo_cents)}</b></li>}
        {usos > 0 && <li><span>Mensalidade da MIMO <small>paga com o saldo</small></span><b className="menos">− {formatCents(usos)}</b></li>}
        {anterior !== 0 && <li><span>Saldo anterior <small>{anterior > 0 ? 'saque que voltou para o saldo' : 'Pix devolvido à cliente depois de sacado'}</small></span><b className={anterior > 0 ? '' : 'menos'}>{anterior > 0 ? '' : '− '}{formatCents(Math.abs(anterior))}</b></li>}
        <li className="total"><span>Saldo para sacar</span><b data-teste="sinal-composicao-saldo">{formatCents(d.saldo_cents)}</b></li>
        {d.saldo_cents > 0 && <li><span>Tarifa do saque</span><b className="menos">− {formatCents(d.saque_tarifa_cents)}</b></li>}
        {d.saldo_cents > 0 && <li className={'total' + (chega <= 0 ? ' ruim' : '')}><span>Chega na sua conta</span><b data-teste="sinal-composicao-chega">{formatCents(Math.max(0, chega))}</b></li>}
      </ul>
    </section>
  )
}

// 5.99.0 (405): "se a cliente pagar R$ X, quanto fica comigo?". A dona digita o valor e vê a conta: a tarifa do Pix
// (definida pela MIMO: 412), a taxa da MIMO e o que entra no saldo. Começa no que está valendo hoje.
function SimuladorDoSinal({ d }) {
  const s = d.sinal ?? {}
  const padrao = valorDoSinal(s, 10000)   // o sinal de hoje num serviço de R$ 100,00 (ou o valor fixo)
  const [texto, setTexto] = useState(emReais(padrao))
  const [mexeu, setMexeu] = useState(false)
  useEffect(() => { if (!mexeu) setTexto(emReais(padrao)) }, [padrao, mexeu])
  const escolher = (c) => { setMexeu(true); setTexto(emReais(c)) }
  const r = simularSinal(paraCents(texto), d.taxa, d.pix_tarifa_cents)
  const fixoMimo = d.taxa?.modo === 'fixo'
  const pctMimo = `${String(d.taxa?.pct ?? 0).replace('.', ',')}%`
  const leva = r.valor > 0 ? Math.round((r.pix + r.mimo) * 100 / r.valor) : 0
  const fica = r.valor > 0 ? Math.max(0, 100 - leva) : 0
  const parte = (c) => (r.valor > 0 ? Math.max(0, Math.min(100, c * 100 / r.valor)) : 0)
  const saque = d.saque_tarifa_cents ?? 0
  const valido = r.valor >= 100
  return (
    <section className="px-cartao px-sim px-fixo" data-teste="sinal-simulador">
      <div className="px-sim-topo">
        <small>Simulador</small>
        <label htmlFor="px-sim-valor">Se a cliente pagar pelo app</label>
        <div className="px-sim-campo"><span>R$</span><input id="px-sim-valor" value={texto} inputMode="decimal" maxLength={9} size={Math.max(4, texto.length)} onChange={(e) => { setMexeu(true); setTexto(e.target.value.replace(/[^0-9,]/g, '')) }} onFocus={(e) => e.target.select()} aria-label="Valor para simular" data-teste="sinal-simular-valor" /></div>
        <div className="px-sim-atalhos">{[3000, 5000, 10000, 20000].map((c) => <button key={c} type="button" className={r.valor === c ? 'on' : ''} onClick={() => escolher(c)}>{formatCents(c).replace(',00', '')}</button>)}</div>
      </div>

      {valido ? (
        <div className="px-sim-corpo">
          <div className={'px-sim-fica' + (r.fica <= 0 ? ' ruim' : '')}>
            <div>
              <small>Fica com você</small>
              <b data-teste="sinal-simular-fica">{formatCents(Math.max(0, r.fica))}</b>
              <span>de cada {formatCents(r.valor)} que ela paga</span>
            </div>
            <span className="px-sim-anel" style={{ '--voce': parte(Math.max(0, r.fica)), '--pix': parte(r.pix) }} role="img" data-teste="sinal-simular-barra"
              aria-label={`De cada ${formatCents(r.valor)}: ${formatCents(Math.max(0, r.fica))} ficam com você, ${formatCents(r.pix)} vão para a tarifa do Pix e ${formatCents(r.mimo)} para a MIMO`}><b>{fica}%</b></span>
          </div>

          <ul className="px-sim-saem">
            <li><i className="px-ponto pix"></i><span><strong>Tarifa do Pix</strong><small>fixa, em qualquer valor</small></span><b>− {formatCents(r.pix)}</b></li>
            <li><i className="px-ponto mimo"></i><span><strong>Taxa da MIMO</strong><small>{fixoMimo ? 'valor fixo por pagamento' : `${pctMimo} do valor pago`}</small></span><b>− {formatCents(r.mimo)}</b></li>
          </ul>

          {r.fica <= 0
            ? <p className="px-aviso ruim"><CircleAlert size={16} /> <span><b>Com esse valor as tarifas levam tudo.</b> Cobre um valor maior.</span></p>
            : leva >= 25 ? <p className="px-aviso ambar"><CircleAlert size={16} /> <span><b>As tarifas levam {leva}% desse valor.</b> A tarifa do Pix é fixa: cobrar mais rende proporcionalmente mais.</span></p> : null}

          {r.fica > 0 && (
            <div className="px-sim-saque" data-teste="sinal-simular-saque">
              <strong>Quanto chega na sua conta</strong>
              <small>O saque custa {formatCents(saque)} por saque, não por pagamento. Quanto mais pagamentos você junta, menos ele pesa.</small>
              <ul>{[1, 5, 10].map((n) => { const chegam = n * r.fica - saque; return (
                <li key={n}><span>{n === 1 ? 'Sacando 1' : `Juntando ${n}`}</span><b className={chegam <= 0 ? 'ruim' : ''}>{chegam > 0 ? formatCents(chegam) : 'não cobre'}</b></li>
              ) })}</ul>
            </div>
          )}
        </div>
      ) : <div className="px-sim-corpo"><p className="px-sub">Digite um valor a partir de R$ 1,00.</p></div>}
      <p className="px-sim-nota">É só uma conta. Nada aqui muda o que está valendo.</p>
    </section>
  )
}

// Quanto a cliente paga ao marcar: um sinal (porcentagem do serviço, de 1 a 100, ou valor fixo) ou o serviço inteiro
// (5.101.1: opção própria; no banco é sinal_modo 'pct' com sinal_pct 100). Nada vale antes
// do "Salvar"; a linha "Valendo agora" mostra sempre o que está gravado.
function ValorDoSinal({ s, salvar, indo, setErro }) {
  const fixoSalvo = s.sinal_modo === 'fixo' && s.sinal_fixo_cents > 0
  const inteiroSalvo = !fixoSalvo && Number(s.sinal_pct) >= 100
  const jeitoSalvo = fixoSalvo ? 'fixo' : inteiroSalvo ? 'inteiro' : 'pct'
  // 5.101.1: "Serviço inteiro" é uma opção própria (antes era só o atalho de 100% dentro da porcentagem)
  const [jeito, setJeito] = useState(jeitoSalvo)
  const [pct, setPct] = useState(String(inteiroSalvo ? 50 : s.sinal_pct ?? 50))
  const [fixo, setFixo] = useState(s.sinal_fixo_cents ? emReais(s.sinal_fixo_cents) : '')
  useEffect(() => { setJeito(jeitoSalvo); setPct(String(inteiroSalvo ? 50 : s.sinal_pct ?? 50)); setFixo(s.sinal_fixo_cents ? emReais(s.sinal_fixo_cents) : '') }, [jeitoSalvo, inteiroSalvo, s.sinal_pct, s.sinal_fixo_cents])
  const nPct = Number(pct)
  const cFixo = paraCents(fixo)
  const mudou = jeito === 'pct' ? jeitoSalvo !== 'pct' || nPct !== s.sinal_pct : jeito === 'fixo' ? !fixoSalvo || cFixo !== s.sinal_fixo_cents : !inteiroSalvo
  const gravarPct = (n) => {
    if (!(Number.isInteger(n) && n >= 1 && n <= 100)) { setErro('A porcentagem do sinal é um número inteiro de 1 a 100.'); return }
    salvar({ sinal_modo: 'pct', sinal_pct: n })
  }
  const gravar = () => {
    if (jeito === 'inteiro') { salvar({ sinal_modo: 'pct', sinal_pct: 100 }); return }
    if (jeito === 'pct') { gravarPct(nPct); return }
    if (!(cFixo >= 100)) { setErro('Diga o valor fixo do sinal, a partir de R$ 1,00.'); return }
    salvar({ sinal_modo: 'fixo', sinal_fixo_cents: cFixo })
  }
  const exemplo = valorDoSinal(s, 10000)
  return (
    <div className="px-bloco" data-teste="sinal-valor">
      <h3>Quanto a cliente paga ao marcar</h3>
      <div className="px-seg" role="radiogroup" aria-label="Quanto a cliente paga ao marcar">
        <button type="button" role="radio" aria-checked={jeito === 'pct'} className={jeito === 'pct' ? 'on' : ''} onClick={() => setJeito('pct')} data-teste="sinal-jeito-pct">Porcentagem</button>
        <button type="button" role="radio" aria-checked={jeito === 'fixo'} className={jeito === 'fixo' ? 'on' : ''} onClick={() => setJeito('fixo')} data-teste="sinal-jeito-fixo">Valor fixo</button>
        <button type="button" role="radio" aria-checked={jeito === 'inteiro'} className={jeito === 'inteiro' ? 'on' : ''} onClick={() => setJeito('inteiro')} data-teste="sinal-jeito-inteiro">Serviço inteiro</button>
      </div>
      <form className="px-valor-linha" onSubmit={(e) => { e.preventDefault(); gravar() }}>
        {jeito === 'pct' ? (
          <label className="px-num"><input value={pct} inputMode="numeric" maxLength={3} onChange={(e) => setPct(e.target.value.replace(/\D/g, ''))} aria-label="Porcentagem do sinal" data-teste="sinal-pct-campo" /> <span>% do serviço, como sinal</span></label>
        ) : jeito === 'fixo' ? (
          <label className="px-num"><span>R$</span> <input value={fixo} inputMode="decimal" placeholder="20,00" maxLength={9} onChange={(e) => setFixo(e.target.value.replace(/[^0-9,]/g, ''))} aria-label="Valor fixo do sinal" data-teste="sinal-fixo-campo" /> <span>de sinal, por horário</span></label>
        ) : (
          <p className="px-inteiro" data-teste="sinal-inteiro-explica"><b>A cliente paga o serviço todo por Pix ao marcar.</b> Nada fica para acertar no atendimento. As tarifas e a sua política de devolução valem sobre o valor inteiro.</p>
        )}
        <button className="btn btn-primary" disabled={!!indo || !mudou} data-teste="sinal-valor-salvar">{indo === 'sinal' ? <LoaderCircle size={15} className="girando" /> : null} Salvar</button>
      </form>
      {jeito === 'pct' && <div className="px-chips">{[20, 30, 50].map((p) => <button key={p} type="button" className={jeitoSalvo === 'pct' && s.sinal_pct === p ? 'on' : ''} disabled={!!indo} onClick={() => { setPct(String(p)); gravarPct(p) }}>{p}%</button>)}</div>}
      <p className={'px-valendo' + (mudou ? ' mudou' : '')} data-teste="sinal-valendo"><Check size={15} strokeWidth={3} /> <span>Valendo agora: <b>{fixoSalvo ? `sinal de ${formatCents(s.sinal_fixo_cents)} por horário` : inteiroSalvo ? 'o serviço inteiro' : `sinal de ${s.sinal_pct}% do serviço`}</b>. Num serviço de R$ 100,00, a cliente paga {formatCents(exemplo)} ao marcar{inteiroSalvo ? ' e nada no atendimento' : ''}.{fixoSalvo ? ' Se o serviço custar menos que o sinal, ela paga o valor do serviço.' : ''}{mudou ? ' O que você mudou acima ainda não foi salvo.' : ''}</span></p>
    </div>
  )
}

// A chave Pix do saque, com registro formal (403):
//   1. a titular informa a chave  2. o banco diz quem é o titular  3. ela declara que a chave é dela e registra.
// Registrou, travou. Trocar é um pedido à MIMO, com o motivo; liberado, vale para registrar uma chave nova.
function ChaveDoSaque({ d, salao, setD, ler, embutida = false }) {
  const [erro, setErro] = useState('')   // aparece dentro do quadro, junto do que ela está fazendo
  const erroRef = useRef(null)
  useEffect(() => { if (erro) erroRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [erro])   // nunca fora da vista
  const { avisar, confirmar } = useDialogo()
  const [tipo, setTipo] = useState('CPF')
  const [valor, setValor] = useState('')
  const [ocupado, setOcupado] = useState(null)   // { titulo, texto }: o aviso de espera por cima do quadro
  const [declaro, setDeclaro] = useState(false)
  const [pedindo, setPedindo] = useState(false)
  const [motivo, setMotivo] = useState('')
  const p = d.proposta
  const t = d.troca
  const registrada = d.chave?.confere ? d.chave : null
  const podeInformar = d.eh_titular && (!registrada || d.troca_liberada)
  const passo = p ? 3 : ocupado ? 2 : 1

  const fazer = async (aviso, f) => { setOcupado(aviso); setErro(''); try { await f() } catch (e) { setErro(e.message) } finally { setOcupado(null) } }
  const rpc = async (nome, args) => { const { data, error } = await supabase.rpc(nome, args); if (error) throw new Error(error.message); if (data?.liberado !== undefined) setD(data); return data }

  const consultar = () => fazer({ titulo: 'Consultando o titular da chave no banco…', texto: 'Leva alguns segundos. Não feche esta tela.' }, async () => {
    const r = await chamar('sinal-pix', { acao: 'chave_conferir', salao: salao.id, tipo, chave: valor })
    setDeclaro(false)
    await ler()
    if (r?.confere === false) await avisar({ titulo: 'Essa chave é de outro CPF ou CNPJ', texto: `O titular é ${r.titular_nome || 'outra pessoa'} (${r.titular_doc || 'documento não informado'}). A chave do saque tem de ser do mesmo CPF ou CNPJ do cadastro do salão. Nada foi registrado.` })
    else setValor('')
  })
  const registrar = () => fazer(p?.situacao === 'analise' ? { titulo: 'Enviando para a conferência da MIMO…', texto: 'Só um instante.' } : { titulo: 'Registrando a conta para o saque…', texto: 'Só um instante. Não feche esta tela.' }, async () => {
    const r = await rpc('sinal_chave_registrar', { salao: salao.id, declaro })
    setDeclaro(false)
    if (r?.venceu) await avisar({ titulo: 'A conferência venceu', texto: 'Passaram mais de 30 minutos desde a consulta ao banco. Informe a chave de novo.' })
  })
  const desistir = () => fazer({ titulo: 'Só um instante…', texto: '' }, async () => { await rpc('sinal_chave_desistir', { salao: salao.id }); setDeclaro(false) })
  const pedirTroca = async () => {
    if (motivo.trim().length < 10) { setErro('Conte o motivo da troca (pelo menos uma frase).'); return }
    if (!(await confirmar({ titulo: 'Pedir a troca da chave Pix?', texto: 'O pedido vai para a análise da MIMO. Enquanto ele não for liberado e a chave nova registrada, os saques continuam indo para a chave atual.', ok: 'Enviar o pedido' }))) return
    fazer({ titulo: 'Enviando o pedido de troca…', texto: 'Só um instante.' }, async () => { await rpc('sinal_chave_troca_pedir', { salao: salao.id, motivo_: motivo.trim() }); setPedindo(false); setMotivo('') })
  }

  return (
    <section className={(embutida ? '' : 'px-cartao ') + 'px-chave' + (ocupado ? ' ocupada' : '')} data-teste="sinal-chave" aria-busy={Boolean(ocupado)}>
      {!embutida && <h2><KeyRound size={18} /> Chave Pix do saque</h2>}

      {registrada && (
        <>
          <div className="px-chave-atual" data-teste="sinal-chave-registrada">
            <span className="px-cadeado"><Lock size={18} /></span>
            <div>
              <small>{TIPOS.find(([k]) => k === registrada.tipo)?.[1]}</small>
              <strong>{chaveBonita(registrada.tipo, registrada.chave)}</strong>
            </div>
            <dl>
              {registrada.banco && <div><dt>Banco</dt><dd data-teste="sinal-chave-banco">{registrada.banco}</dd></div>}
              <div><dt>Titular</dt><dd>{registrada.titular_nome || 'conferido pela MIMO'}{registrada.titular_doc ? ` · ${registrada.titular_doc}` : ''}</dd></div>
              {registrada.registrada_em && <div><dt>Registrada em</dt><dd>{quandoCompleto(registrada.registrada_em)}</dd></div>}
            </dl>
          </div>
          <p className="px-sub">Os saques só saem para esta chave, e só o suporte da MIMO altera.</p>
        </>
      )}

      {registrada && !d.troca_liberada && (
        <>
          {t?.status === 'pedido' && <p className="px-aviso" data-teste="sinal-troca-pedida"><Clock size={16} /> <span><b>Troca pedida em {quando(t.pedido_em)}.</b> A MIMO está analisando. Até a resposta, os saques continuam indo para a chave acima.</span></p>}
          {t?.status === 'recusado' && <p className="px-aviso ruim"><CircleAlert size={16} /> <span><b>A MIMO não liberou a troca pedida em {quando(t.pedido_em)}.</b> {t.nota}</span></p>}
          {!d.eh_titular ? <small className="px-sub">Só a titular da conta do salão pode pedir a troca da chave.</small> : d.pela_plataforma ? <small className="muted" data-teste="sinal-master-troca">Modo master: para mudar esta chave, use <b>Zerar a chave</b> em Plataforma › {NOME_PIX} e registre a nova aqui.</small> : t?.status === 'pedido' ? null : !pedindo ? (
            <div><button type="button" className="btn btn-ghost btn-mini" onClick={() => setPedindo(true)} data-teste="sinal-troca-abrir">Pedir a troca da chave</button></div>
          ) : (
            <form className="px-chave-form" onSubmit={(e) => { e.preventDefault(); pedirTroca() }} data-teste="sinal-troca-form">
              <label className="px-rotulo">Por que você precisa trocar a chave?
                <textarea value={motivo} maxLength={400} rows={3} placeholder="Ex.: mudei de banco e encerrei a conta antiga." onChange={(e) => setMotivo(e.target.value)} /></label>
              <small className="px-sub">A troca não é automática: o pedido passa pela análise da MIMO. Liberada, você registra a chave nova (do mesmo {d.documento_tipo ?? 'CPF ou CNPJ'} do cadastro), com a mesma conferência.</small>
              <div className="px-acoes"><button className="btn btn-primary">Enviar o pedido</button><button type="button" className="btn btn-ghost" onClick={() => { setPedindo(false); setMotivo('') }}>Cancelar</button></div>
            </form>
          )}
        </>
      )}

      {registrada && d.troca_liberada && <p className="px-aviso ok"><BadgeCheck size={16} /> <span><b>A MIMO liberou a troca.</b> Registre a chave nova abaixo. A chave acima continua valendo até a nova ser registrada.</span></p>}

      {(!registrada || d.troca_liberada) && (
        <>
          {d.chave_zerada && <p className="px-aviso ruim" data-teste="sinal-chave-zerada"><CircleAlert size={16} /> <span><b>A MIMO retirou a chave Pix do saque em {quando(d.chave_zerada.em)}.</b> {d.chave_zerada.motivo} A cobrança pelo app fica desligada até você registrar outra chave e ligar de novo; o seu saldo não mudou.</span></p>}
          <p className="px-regra"><CircleAlert size={16} /> <span>A chave tem de ser <b>do mesmo {d.documento_tipo ?? 'CPF ou CNPJ'} do cadastro do salão{d.documento ? `: ${docBonito(d.documento)}` : ''}</b>. Chave de outra pessoa ou de outra empresa não é aceita. O registro é feito <b>uma vez só</b>: depois, trocar depende de pedido e análise da MIMO.</span></p>
          {!d.documento && <div className="alert alert-error">O cadastro do salão está sem CPF ou CNPJ. Preencha em Ajustes › Dados do salão antes de registrar a chave.</div>}
          {!d.eh_titular ? <p className="px-sub">Só a titular da conta do salão registra a chave Pix do saque. Peça para ela entrar com a conta dela.</p> : (
            <>
              {d.pela_plataforma && <p className="px-aviso" data-teste="sinal-master"><ShieldCheck size={16} /> <span><b>Você está no modo master.</b> O registro fica no histórico como feito pela equipe da MIMO, e a titular do salão recebe um aviso. A chave continua tendo de ser do {d.documento_tipo ?? 'CPF ou CNPJ'} do cadastro.</span></p>}
              <ol className="px-etapas" aria-label="Passos do registro">
                {['Informar a chave', 'Conferir o titular no banco', 'Declarar e registrar'].map((r, i) => <li key={r} className={passo === i + 1 ? 'agora' : passo > i + 1 ? 'feito' : ''}><span>{i + 1}</span> {r}</li>)}
              </ol>

              {p?.declarada_em ? (
                <div className="px-titular" data-teste="sinal-chave-analise">
                  <strong><Clock size={16} /> Chave em conferência pela MIMO</strong>
                  <dl><div><dt>Chave</dt><dd>{TIPOS.find(([k]) => k === p.tipo)?.[1]}: {chaveBonita(p.tipo, p.chave)}</dd></div><div><dt>Enviada em</dt><dd>{quandoCompleto(p.declarada_em)}</dd></div></dl>
                  <small className="px-sub">O banco não mostrou o titular desta chave, então a equipe da MIMO confere antes de ela valer. Você recebe um aviso com a resposta.</small>
                  <div className="px-acoes"><button type="button" className="btn btn-ghost btn-mini" onClick={desistir}>Cancelar e informar outra chave</button></div>
                </div>
              ) : p ? (
                <div className="px-titular" data-teste="sinal-chave-proposta">
                  {p.situacao === 'conferida'
                    ? <strong className="ok"><BadgeCheck size={16} /> Encontramos a conta desta chave. Confira os dados.</strong>
                    : <strong><CircleAlert size={16} /> O banco não mostrou o titular desta chave</strong>}
                  <dl>
                    <div><dt>Chave</dt><dd>{TIPOS.find(([k]) => k === p.tipo)?.[1]}: {chaveBonita(p.tipo, p.chave)}</dd></div>
                    {p.situacao === 'conferida' && <><div><dt>Banco</dt><dd data-teste="sinal-proposta-banco">{p.banco || 'não informado pelo banco'}</dd></div><div><dt>Titular</dt><dd>{p.titular_nome || 'não informado'}</dd></div><div><dt>Documento do titular</dt><dd>{p.titular_doc || 'não informado'}</dd></div><div><dt>Cadastro do salão</dt><dd>{d.documento ? docBonito(d.documento) : ''} <b className="px-ok">confere</b></dd></div></>}
                  </dl>
                  {p.situacao !== 'conferida' && <small className="px-sub">Por isso ela vai para a conferência da equipe da MIMO antes de valer. Se não for do mesmo {d.documento_tipo ?? 'CPF ou CNPJ'} do cadastro, não será aceita.</small>}
                  {p.situacao === 'conferida' && <p className="px-regra" data-teste="sinal-confira"><CircleAlert size={16} /> <span><b>Confira o banco, o titular e a chave antes de registrar.</b> É para esta conta que os saques vão. Depois de registrada, a chave só é alterada pelo suporte da MIMO.</span></p>}
                  <label className="px-li"><input type="checkbox" checked={declaro} onChange={(e) => setDeclaro(e.target.checked)} data-teste="sinal-declaro" /> <span>{d.pela_plataforma ? `Declaro, como equipe da MIMO, que conferi com a titular do salão que esta chave Pix é dela, no mesmo ${d.documento_tipo ?? 'CPF ou CNPJ'} do cadastro, e que os saques do Pix pelo app devem ir para ela.` : `Declaro que esta chave Pix é de minha titularidade, no mesmo ${d.documento_tipo ?? 'CPF ou CNPJ'} do cadastro do salão, e autorizo a MIMO a enviar para ela os saques do Pix pelo app. Sei que o registro é feito uma vez só e que a troca depende de pedido e análise da MIMO.`}</span></label>
                  <div className="px-acoes">
                    <button type="button" className="btn btn-primary" disabled={!declaro || Boolean(ocupado)} onClick={registrar} data-teste="sinal-registrar">{p.situacao === 'conferida' ? 'Registrar esta chave' : 'Enviar para a conferência'}</button>
                    <button type="button" className="btn btn-ghost" onClick={desistir} disabled={Boolean(ocupado)}>Informar outra chave</button>
                  </div>
                </div>
              ) : (
                <form className="px-chave-form" onSubmit={(e) => { e.preventDefault(); consultar() }}>
                  <div className="px-chips">{TIPOS.map(([k, r]) => <button key={k} type="button" className={tipo === k ? 'on' : ''} onClick={() => { setTipo(k); setValor('') }}>{r}</button>)}</div>
                  <input value={valor} onChange={(e) => setValor(e.target.value)} placeholder={EXEMPLO[tipo]} inputMode={tipo === 'EMAIL' || tipo === 'EVP' ? 'text' : 'numeric'} aria-label="Chave Pix" data-teste="sinal-chave-valor" />
                  <div className="px-acoes"><button className="btn btn-primary" disabled={Boolean(ocupado) || !valor.trim() || !d.documento || !podeInformar} data-teste="sinal-conferir">Consultar o titular</button></div>
                  <small className="px-sub">A consulta mostra o nome e o documento do titular. Nada é registrado antes de você conferir e declarar. São até 5 consultas por dia.</small>
                </form>
              )}
            </>
          )}
        </>
      )}

      {erro && <div className="alert alert-error px-erro" role="alert" ref={erroRef} data-teste="sinal-erro-chave">{erro}</div>}

      {ocupado && (
        <div className="px-espera" role="status" aria-live="polite" data-teste="sinal-espera">
          <LoaderCircle size={34} className="girando" />
          <strong>{ocupado.titulo}</strong>
          {ocupado.texto && <small>{ocupado.texto}</small>}
        </div>
      )}
    </section>
  )
}

