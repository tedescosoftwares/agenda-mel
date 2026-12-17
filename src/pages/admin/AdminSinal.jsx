import { useCallback, useEffect, useRef, useState } from 'react'
import { BadgeCheck, Banknote, ChevronDown, CircleAlert, Clock, HandCoins, KeyRound, LoaderCircle, Lock, QrCode, ShieldCheck, Wallet } from 'lucide-react'
import AdminShell from '../../components/AdminShell'
import { useAuth } from '../../context/AuthContext'
import { useDialogo } from '../../context/DialogoContext'
import { supabase } from '../../lib/supabase'
import { chamar, formatCents, valorDoSinal, simularSinal, POLITICAS_DO_SALAO, SINAL_TERMO_VERSAO, NOME_PIX } from '../../lib/pagamento'
import '../../sinal-pix.css'

// Pix pelo app (5.105; nasceu como "Sinal por Pix" na 5.97.0, migração 402). EM TESTE: só aparece para o salão que a Plataforma liberou.
// A cliente paga o sinal pelo app; o Pix entra na conta da MIMO e vira saldo do salão (menos a tarifa do Pix e a taxa
// da MIMO). O salão pede o saque, um por dia, para a chave Pix dele (mesmo CPF/CNPJ do cadastro). Cancelou: a
// devolução é combinada entre o salão e a cliente; a MIMO não devolve.
// 5.98.0 (migração 403): o valor do sinal é livre (qualquer porcentagem ou valor fixo), existe a política "não devolvo",
// e a chave Pix do saque tem registro único: a titular informa, o banco mostra o titular, ela declara e registra.
// Registrou, travou: trocar é um pedido à MIMO, com o motivo.
const TIPOS = [['CPF', 'CPF'], ['CNPJ', 'CNPJ'], ['PHONE', 'Celular'], ['EMAIL', 'E-mail'], ['EVP', 'Chave aleatória']]
const EXEMPLO = { CPF: '000.000.000-00', CNPJ: '00.000.000/0000-00', PHONE: '(13) 99999-0000', EMAIL: 'voce@email.com', EVP: 'a chave aleatória, com os traços' }
const MODOS = [['obrigatorio', 'Só com Pix', 'O horário só fica guardado depois que o Pix cai.'], ['opcional', 'A cliente escolhe', 'Ela pode pagar pelo app ou acertar com você no atendimento.'], ['nao', 'Não cobrar agora', 'A cobrança fica pausada; o saldo e o saque continuam.']]
const SAQUE = { solicitado: ['Pedido', 'espera'], aguardando_aprovacao: ['Sendo enviado', 'espera'], pago: ['Enviado', 'ok'], falhou: ['Não saiu', 'erro'], recusado: ['Não enviado', 'erro'] }
const docBonito = (d) => (String(d ?? '').length === 14 ? String(d).replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : String(d ?? '').replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4'))
const quando = (v) => new Date(v).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
const quandoCompleto = (v) => new Date(v).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const chaveBonita = (tipo, chave) => (tipo === 'CPF' || tipo === 'CNPJ' ? docBonito(String(chave ?? '').replace(/\D/g, '')) : String(chave ?? ''))
const paraCents = (t) => Math.round(Number(String(t ?? '').replace(/\./g, '').replace(',', '.')) * 100)
const emReais = (c) => (Number(c ?? 0) / 100).toFixed(2).replace('.', ',')
const dia = (v) => (v ? new Date(String(v).slice(0, 10) + 'T12:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '')

export default function AdminSinal() {
  const { salao } = useAuth()
  const { confirmar } = useDialogo()
  const [d, setD] = useState(null)
  // 5.99.3: o erro aparece no quadro em que a pessoa está mexendo (antes saía só no topo da página, fora da vista)
  const [erro, setErro] = useState('')
  const [erroEm, setErroEm] = useState('topo')   // 'topo' | 'sinal' (Como cobrar) | 'saque'
  const [indo, setIndo] = useState('')
  const [li, setLi] = useState(false)

  const ler = useCallback(() => {
    if (!salao?.id) return
    supabase.rpc('sinal_painel', { salao: salao.id }).then(({ data, error }) => {
      if (error) { setD({ liberado: false }); return }
      setD(data ?? { liberado: false })
    })
  }, [salao?.id])
  useEffect(() => { ler() }, [ler])

  const fazer = async (nome, f) => { setIndo(nome); setErro(''); setErroEm(nome === 'sinal' || nome === 'saque' ? nome : 'topo'); try { await f() } catch (e) { setErro(e.message) } finally { setIndo('') } }
  const erroDoSinal = (m) => { setErroEm('sinal'); setErro(m) }
  const rpc = async (nome, args) => { const { data, error } = await supabase.rpc(nome, args); if (error) throw new Error(error.message); if (data?.liberado !== undefined) setD(data); return data }

  const aceitar = () => fazer('termo', () => rpc('sinal_termo_aceitar', { salao: salao.id, versao: SINAL_TERMO_VERSAO }))
  const ligar = (v) => fazer('ligar', () => rpc('sinal_ativar', { salao: salao.id, ligar: v }))
  // as regras do sinal passam pela função do banco (a tabela de salões não deixa gravar o valor fixo direto)
  const salvarSinal = (novo) => fazer('sinal', () => rpc('sinal_regras_salvar', { salao: salao.id, regras: novo }))
  const sacar = async () => {
    const liquido = d.saldo_cents - d.saque_tarifa_cents
    const ok = await confirmar({ titulo: `Sacar ${formatCents(d.saldo_cents)}?`, texto: `Vão ${formatCents(liquido)} por Pix para a sua chave (${d.chave.titular_nome || 'titular conferido'}). A tarifa do saque, ${formatCents(d.saque_tarifa_cents)}, é descontada. É um saque por dia, e o envio passa pela conferência da MIMO.`, ok: 'Pedir o saque' })
    if (!ok) return
    fazer('saque', () => rpc('sinal_saque_pedir', { salao: salao.id }))
  }

  if (!d) return <AdminShell><p className="carregando">Carregando…</p></AdminShell>
  if (!d.liberado) return <AdminShell><div className="sp"><header className="sp-cab"><h1>{NOME_PIX}</h1><p className="muted">Este recurso ainda não está disponível para o seu salão.</p></header></div></AdminShell>

  const s = d.sinal ?? {}
  const taxa = d.taxa?.modo === 'fixo' ? `${formatCents(d.taxa.fixo_cents)} por pagamento` : `${String(d.taxa?.pct ?? 0).replace('.', ',')}% de cada pagamento`
  const pol = POLITICAS_DO_SALAO[s.politica] ?? POLITICAS_DO_SALAO.moderada
  const pronto = Boolean(d.termo_aceito_em) && d.chave?.confere
  const cobrando = d.no_ar && s.pagamento_modo !== 'nao'
  return (
    <AdminShell>
      <div className="sp" data-teste="sinal-pix">
        <header className="sp-cab">
          <div><h1>{NOME_PIX} <span className="sp-teste">em teste</span></h1><p className="muted">Receba um <b>sinal</b> ou o <b>serviço inteiro</b> por Pix, na hora em que a cliente marca. O valor vira saldo aqui e você saca para a sua chave Pix.</p></div>
        </header>
        {erro && erroEm === 'topo' && <div className="alert alert-error" role="alert">{erro}</div>}

        <ComoUsar d={d} s={s} cobrando={cobrando} taxa={taxa} />

        <section className={'sp-estado' + (cobrando ? ' ligado' : '')} data-teste="sinal-estado">
          <span className="sp-icone"><QrCode size={20} /></span>
          <div className="sp-estado-texto">
            <strong>{cobrando ? 'Cobrando pelo app' : d.ativo && s.pagamento_modo === 'nao' ? 'Ligado, mas sem cobrar agora' : 'Desligado'}</strong>
            <small>{!d.termo_aceito_em ? 'Falta aceitar o termo, logo abaixo.' : !d.chave?.confere ? 'Falta registrar a chave Pix do saque.' : cobrando ? `Hoje: ${s.sinal_modo === 'fixo' && s.sinal_fixo_cents ? `${formatCents(s.sinal_fixo_cents)} por horário` : s.sinal_pct >= 100 ? 'o valor inteiro do serviço' : `${s.sinal_pct}% do serviço`}, ${s.pagamento_modo === 'obrigatorio' ? 'obrigatório' : 'opcional'}.` : 'Ligue para as clientes pagarem pelo app ao marcar.'}</small>
          </div>
          <label className="switch" title={d.ativo ? 'Desligar' : 'Ligar'}><input type="checkbox" checked={Boolean(d.ativo)} disabled={!!indo || (!d.ativo && !pronto)} onChange={(e) => ligar(e.target.checked)} aria-label="Cobrar por Pix pelo app" data-teste="sinal-chave-geral" /><span></span></label>
        </section>

        {!d.termo_aceito_em && (
          <section className="sp-cartao sp-termo" data-teste="sinal-termo">
            <h2><ShieldCheck size={18} /> Antes de ligar, o combinado</h2>
            <ol>
              <li>A MIMO <b>apenas intermedia</b> o pagamento entre a cliente e o seu salão. O serviço, a política de cancelamento e <b>qualquer devolução são responsabilidade do salão</b>.</li>
              <li>Se a cliente cancelar, <b>a devolução é combinada e feita por você, direto com ela</b>. A MIMO não devolve valores.</li>
              <li>De cada pagamento, seja sinal ou serviço inteiro, saem a <b>tarifa do Pix</b> e a <b>taxa da MIMO</b>, nos valores que estiverem valendo no momento do pagamento, mostrados nesta tela. Os valores podem mudar; os novos valem só para os pagamentos feitos depois da mudança.</li>
              <li>O saque é por Pix, <b>no máximo um por dia</b>, para a chave registrada. A chave é registrada <b>uma vez só</b>, pela titular da conta, e o titular dela tem de ter o <b>mesmo CPF ou CNPJ do cadastro do salão</b>. <b>Trocar a chave depende de pedido e análise da MIMO.</b> A tarifa do saque é descontada do valor sacado.</li>
              <li>Se um pagamento for contestado ou devolvido pelo banco, o valor sai do seu saldo; se o saldo não cobrir, você devolve a diferença à MIMO.</li>
              <li>Os tributos sobre o que você recebe são de sua responsabilidade.</li>
            </ol>
            <label className="sp-li"><input type="checkbox" checked={li} onChange={(e) => setLi(e.target.checked)} /> <span>Li e aceito. Sei que a devolução de qualquer valor pago é comigo, não com a MIMO.</span></label>
            <button type="button" className="btn btn-primary" disabled={!li || !!indo} onClick={aceitar} data-teste="sinal-aceitar">{indo === 'termo' ? <LoaderCircle size={15} className="girando" /> : null} Aceitar e continuar</button>
          </section>
        )}

        {d.termo_aceito_em && <ChaveDoSaque d={d} salao={salao} setD={setD} ler={ler} />}

        {pronto && (
          <section className="sp-cartao" data-teste="sinal-regras">
            <h2>Como cobrar</h2>
            {erro && erroEm === 'sinal' && <div className="alert alert-error" role="alert" data-teste="sinal-erro-regras">{erro}</div>}
            <div className="sp-opcoes">{MODOS.map(([k, r, ex]) => <button key={k} type="button" className={s.pagamento_modo === k ? 'on' : ''} disabled={!!indo} onClick={() => salvarSinal({ pagamento_modo: k })}><strong>{r}</strong><span>{ex}</span></button>)}</div>
            {s.pagamento_modo !== 'nao' && (
              <>
                <ValorDoSinal s={s} salvar={salvarSinal} indo={indo} setErro={erroDoSinal} />
                {d.pix_tarifa_cents != null && <SimuladorDoSinal d={d} />}
                <div className="sp-campo"><span>Sua política de devolução <small>(aparece para a cliente antes de ela pagar)</small></span>
                  <div className="sp-opcoes dois" data-teste="sinal-politicas">{Object.entries(POLITICAS_DO_SALAO).map(([k, p]) => <button key={k} type="button" className={(s.politica ?? 'moderada') === k ? 'on' : ''} disabled={!!indo} onClick={() => salvarSinal({ politica_cancelamento: k })}><strong>{p.rotulo}</strong><span>{p.explica}</span></button>)}</div>
                  <small className="muted">Valendo agora: <b>{pol.rotulo}</b>. {pol.horas == null ? 'A cliente lê, antes de pagar, que o valor não volta se ela cancelar ou faltar, e precisa aceitar.' : 'A devolução é feita por você, por fora do app.'} A MIMO só avisa as duas partes quando há cancelamento.</small>
                </div>
              </>
            )}
          </section>
        )}

        {d.termo_aceito_em && (
          <section className="sp-cartao sp-saldo" data-teste="sinal-saldo">
            <div className="sp-saldo-topo">
              <span className="sp-icone"><Wallet size={20} /></span>
              <div><small>Saldo para sacar</small><b>{formatCents(d.saldo_cents)}</b></div>
              <button type="button" className="btn btn-primary" disabled={!d.pode_sacar || !!indo} onClick={sacar} data-teste="sinal-sacar">{indo === 'saque' ? <LoaderCircle size={15} className="girando" /> : null} Pedir saque</button>
            </div>
            {erro && erroEm === 'saque' && <div className="alert alert-error" role="alert">{erro}</div>}
            {!d.pode_sacar && d.motivo_saque && <small className="muted">{d.motivo_saque}</small>}
            {d.composicao && <ComposicaoDoSaldo d={d} />}
            <ul className="sp-taxas">
              <li><span>Taxa da MIMO hoje</span><b>{taxa}</b></li>
              <li><span>Tarifa do Pix</span><b>{d.pix_tarifa_cents != null ? `${formatCents(d.pix_tarifa_cents)} por Pix recebido` : 'descontada de cada Pix'}</b></li>
              <li><span>Tarifa do saque</span><b>{formatCents(d.saque_tarifa_cents)} por saque</b></li>
              <li><span>Saques</span><b>um por dia, o saldo inteiro</b></li>
            </ul>
          </section>
        )}

        {(d.saques ?? []).length > 0 && (
          <section className="sp-cartao">
            <h2>Saques</h2>
            <ul className="sp-lista">{d.saques.map((q) => { const [rot, tom] = SAQUE[q.status] ?? [q.status, 'espera']; return (
              <li key={q.id}><div><strong>{formatCents(q.liquido_cents)} <small>de {formatCents(q.valor_cents)}, tarifa de {formatCents(q.tarifa_cents)}</small></strong><small className="muted">Pedido em {quando(q.solicitado_em)}{q.nota ? ` · ${q.nota}` : ''}{q.erro ? ` · ${q.erro}` : ''}</small></div><span className={'sp-tag ' + tom}>{rot}</span></li>
            ) })}</ul>
          </section>
        )}

        {d.termo_aceito_em && (
          <section className="sp-cartao">
            <h2>Pagamentos recebidos</h2>
            {(d.extrato ?? []).length === 0 ? <p className="muted">Nenhum pagamento recebido ainda.</p> : (
              <ul className="sp-lista">{d.extrato.map((m) => (
                <li key={m.id}>
                  <div><strong>{m.cliente} <small>{m.servico ? `· ${m.servico}` : ''}{m.dia ? ` · ${dia(m.dia)}${m.hora ? ' ' + String(m.hora).slice(0, 5) : ''}` : ''}</small></strong>
                    <small className="muted">Pagou {formatCents(m.valor_cents)} em {quando(m.quando)} · tarifa do Pix {formatCents(m.tarifa_pix_cents)} · taxa MIMO {formatCents(m.taxa_mimo_cents)}</small>
                    {m.cancelado && <small className="sp-cancelado">Horário cancelado: a devolução, se houver, é combinada por você direto com ela.</small>}
                    {m.status !== 'pago' && <small className="sp-cancelado">{m.status === 'estornado' ? 'Devolvido à cliente pela MIMO: saiu do seu saldo.' : 'Devolução em andamento: não conta no saldo.'}</small>}
                  </div>
                  <span className={'sp-valor' + (m.status !== 'pago' ? ' fora' : '')}>{formatCents(m.liquido_cents)}</span>
                </li>
              ))}</ul>
            )}
          </section>
        )}
      </div>
    </AdminShell>
  )
}

// 5.105: o quadro que ensina a usar. Quem ainda não cobra vê aberto; quem já cobra vê só o título e abre se quiser.
// Os dois jeitos (sinal e serviço inteiro) aparecem lado a lado, com o mesmo exemplo de R$ 100,00, e o que está valendo
// fica marcado. As tarifas são as de hoje, as mesmas do quadro do saldo.
function ComoUsar({ d, s, cobrando, taxa }) {
  const [aberto, setAberto] = useState(false)
  const mostra = !cobrando || aberto
  const inteiro = s.sinal_modo !== 'fixo' && Number(s.sinal_pct) >= 100
  const custos = [d.pix_tarifa_cents != null ? `${formatCents(d.pix_tarifa_cents)} por Pix recebido` : 'a tarifa do Pix', taxa, `${formatCents(d.saque_tarifa_cents)} por saque`]
  return (
    <section className={'sp-guia' + (mostra ? '' : ' fechado')} data-teste="pix-guia">
      <div className="sp-guia-topo">
        <div>
          <span className="sp-guia-selo">Como funciona</span>
          <h2>A cliente marca, paga por Pix e o horário já fica garantido</h2>
          {mostra && <p>Você escolhe quanto ela paga ao marcar: <b>só um sinal</b> ou <b>o serviço inteiro</b>. O dinheiro entra no seu saldo aqui na MIMO e você saca para a sua chave Pix.</p>}
        </div>
        {cobrando && <button type="button" className="sp-guia-abre" onClick={() => setAberto((v) => !v)} aria-expanded={mostra} data-teste="pix-guia-abre">{aberto ? 'Recolher' : 'Ver como funciona'} <ChevronDown size={15} /></button>}
      </div>
      {mostra && (
        <>
          <div className="sp-guia-jeitos">
            <article className={cobrando && !inteiro ? 'on' : ''} data-teste="pix-guia-sinal">
              <span className="sp-guia-icone"><HandCoins size={20} /></span>
              <h3>Só um sinal</h3>
              <p>Ela paga uma parte ao marcar e o resto no atendimento. Bom para serviço longo e para quem quer se proteger de falta.</p>
              <small><b>Exemplo:</b> serviço de R$ 100,00 com sinal de 30%. Ela paga R$ 30,00 no app e R$ 70,00 no salão.</small>
              {cobrando && !inteiro && <em>É o que você usa hoje</em>}
            </article>
            <article className={cobrando && inteiro ? 'on' : ''} data-teste="pix-guia-inteiro">
              <span className="sp-guia-icone"><Banknote size={20} /></span>
              <h3>O serviço inteiro</h3>
              <p>Ela paga tudo ao marcar. No dia é só atender: não sobra nada para cobrar no balcão.</p>
              <small><b>Exemplo:</b> serviço de R$ 100,00. Ela paga R$ 100,00 no app e nada no salão.</small>
              {cobrando && inteiro && <em>É o que você usa hoje</em>}
            </article>
          </div>
          <ol className="sp-guia-passos">
            <li><b>Você liga e escolhe</b><span>Sinal ou serviço inteiro, e a sua política de devolução.</span></li>
            <li><b>A cliente marca e paga</b><span>O Pix aparece no app na hora, e ela lê a sua política antes de pagar.</span></li>
            <li><b>O valor entra no seu saldo</b><span>Com as tarifas já descontadas, pagamento por pagamento.</span></li>
            <li><b>Você saca para a sua chave Pix</b><span>Um saque por dia, do saldo inteiro.</span></li>
          </ol>
          <ul className="sp-guia-saber">
            <li><b>Quanto custa:</b> {custos[0]}, {custos[1]} e {custos[2]}. Você só paga quando recebe; o simulador, em Como cobrar, mostra quanto fica com você.</li>
            <li><b>Devolução:</b> é combinada e feita por você, direto com a cliente. A MIMO não devolve valores.</li>
            <li><b>Quem prefere pagar no salão:</b> em “A cliente escolhe”, ela marca sem pagar pelo app e você não paga tarifa nenhuma nesse horário.</li>
          </ul>
        </>
      )}
    </section>
  )
}

// 5.99.4 (410): o saldo para sacar, discriminado. Cada sinal que forma o saldo de agora (de quem, quanto a cliente
// pagou, o que saiu de tarifa do Pix e de taxa da MIMO, o que sobrou), os totais, e quanto chega na conta depois da
// tarifa do saque. "Saldo anterior" é a diferença para o saldo: saque que voltou ou Pix devolvido.
function ComposicaoDoSaldo({ d }) {
  const c = d.composicao
  const [todos, setTodos] = useState(false)
  const anterior = d.saldo_cents - c.liquido_cents
  if (c.quantos === 0 && anterior === 0) return null
  const sinais = todos ? c.sinais : c.sinais.slice(0, 4)
  const chega = d.saldo_cents - d.saque_tarifa_cents
  return (
    <div className="sp-composicao" data-teste="sinal-composicao">
      <strong>De onde vem este saldo</strong>
      {c.quantos > 0 && (
        <ul className="sp-sinais-do-saldo">
          {sinais.map((m) => (
            <li key={m.id}>
              <div><b>{m.cliente}</b>{m.servico ? <small> · {m.servico}</small> : null}
                <small className="sp-desconto">pagou {formatCents(m.valor_cents)} <i>− {formatCents(m.tarifa_pix_cents)} do Pix</i> <i>− {formatCents(m.taxa_mimo_cents)} da MIMO</i></small></div>
              <span>{formatCents(m.liquido_cents)}</span>
            </li>
          ))}
          {c.sinais.length > 4 && !todos && <li className="mais"><button type="button" className="link-ver" onClick={() => setTodos(true)}>Ver os {c.quantos > c.sinais.length ? c.sinais.length : c.quantos} pagamentos</button></li>}
        </ul>
      )}
      <ul className="sp-conta">
        {c.quantos > 0 && <li><span>{c.quantos === 1 ? '1 pagamento recebido' : `${c.quantos} pagamentos recebidos`}{c.desde ? ' desde o último saque' : ''}</span><b>{formatCents(c.bruto_cents)}</b></li>}
        {c.quantos > 0 && <li><span>Tarifa do Pix <small>valor fixo por Pix recebido</small></span><b>− {formatCents(c.pix_cents)}</b></li>}
        {c.quantos > 0 && <li><span>Taxa da MIMO</span><b>− {formatCents(c.mimo_cents)}</b></li>}
        {anterior !== 0 && <li><span>Saldo anterior <small>{anterior > 0 ? 'saque que voltou para o saldo' : 'Pix devolvido à cliente depois de sacado'}</small></span><b>{anterior > 0 ? '' : '− '}{formatCents(Math.abs(anterior))}</b></li>}
        <li className="total"><span>Saldo para sacar</span><b data-teste="sinal-composicao-saldo">{formatCents(d.saldo_cents)}</b></li>
        {d.saldo_cents > 0 && <li><span>Tarifa do saque <small>uma vez por saque</small></span><b>− {formatCents(d.saque_tarifa_cents)}</b></li>}
        {d.saldo_cents > 0 && <li className={'total' + (chega <= 0 ? ' ruim' : '')}><span>Chega na sua conta</span><b data-teste="sinal-composicao-chega">{formatCents(Math.max(0, chega))}</b></li>}
      </ul>
    </div>
  )
}

// 5.99.0 (405): "de um sinal de R$ X, quanto fica comigo?". A dona digita o valor e vê a conta: a tarifa do Pix (da
// tarifa definida pela MIMO: 412), a taxa da MIMO e o que entra no saldo. Começa no sinal que está valendo.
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
  const fixoSalvo = s.sinal_modo === 'fixo' && s.sinal_fixo_cents > 0
  return (
    <div className="sp-campo sp-simulador" data-teste="sinal-simulador">
      <span>Simulador: quanto fica com você</span>
      <small className="muted">Digite quanto você quer cobrar pelo app (um sinal ou o serviço inteiro) e veja para onde vai cada parte. É só uma conta: nada aqui muda o que está valendo.</small>
      <div className="sp-sim-entrada">
        <label className="sp-num">Cobrando <span>R$</span> <input value={texto} inputMode="decimal" maxLength={9} onChange={(e) => { setMexeu(true); setTexto(e.target.value.replace(/[^0-9,]/g, '')) }} aria-label="Valor para simular" data-teste="sinal-simular-valor" /></label>
        <div className="sp-chips sp-atalhos">{[1000, 2000, 3000, 5000].map((c) => <button key={c} type="button" className={r.valor === c ? 'on' : ''} onClick={() => escolher(c)}>{formatCents(c).replace(',00', '')}</button>)}</div>
      </div>
      {!fixoSalvo && <small className="muted">{s.sinal_pct >= 100 ? `Hoje você cobra o serviço inteiro: num serviço de R$ 100,00 a cliente paga ${formatCents(padrao)} ao marcar.` : `Hoje o seu sinal é ${s.sinal_pct}% do serviço: um serviço de R$ 100,00 dá um sinal de ${formatCents(padrao)}.`}</small>}

      {r.valor >= 100 ? (
        <>
          <div className="sp-barra" role="img" aria-label={`De cada ${formatCents(r.valor)}: ${formatCents(Math.max(0, r.fica))} ficam com você, ${formatCents(r.pix)} vão para a tarifa do Pix e ${formatCents(r.mimo)} para a MIMO`} data-teste="sinal-simular-barra">
            {r.fica > 0 && <i className="voce" style={{ width: `${parte(r.fica)}%` }}></i>}
            <i className="pix" style={{ width: `${parte(r.pix)}%` }}></i>
            <i className="mimo" style={{ width: `${parte(r.mimo)}%` }}></i>
          </div>
          <ul className="sp-legenda"><li className="voce">Você</li><li className="pix">Tarifa do Pix</li><li className="mimo">MIMO</li></ul>

          <ol className="sp-passo-a-passo">
            <li><span className="n">1</span><div><b>A cliente paga pelo app</b><small>O Pix cai na hora e o horário fica confirmado.</small></div><strong>{formatCents(r.valor)}</strong></li>
            <li><span className="n">2</span><div><b>Sai a tarifa do Pix</b><small>Um valor fixo por Pix recebido, que cobre o custo de processar o Pix. É o mesmo em qualquer valor, pequeno ou grande.</small></div><strong className="menos">− {formatCents(r.pix)}</strong></li>
            <li><span className="n">3</span><div><b>Sai a taxa da MIMO{fixoMimo ? '' : ` (${pctMimo})`}</b><small>{fixoMimo ? 'Um valor fixo por Pix recebido' : `${pctMimo} do valor pago`}: é a parte da MIMO por cobrar, confirmar o pagamento e guardar o saldo para você.</small></div><strong className="menos">− {formatCents(r.mimo)}</strong></li>
            <li className={'fim' + (r.fica <= 0 ? ' ruim' : '')}><span className="n">=</span><div><b>Entra no seu saldo</b><small>{r.fica > 0 ? `Você fica com ${fica}% desse valor.` : 'Não sobra nada desse valor.'}</small></div><strong data-teste="sinal-simular-fica">{formatCents(r.fica)}</strong></li>
          </ol>

          {r.fica <= 0
            ? <p className="sp-aviso ruim"><CircleAlert size={16} /> <span><b>Com esse valor as tarifas levam tudo.</b> Cobre um valor maior.</span></p>
            : leva >= 25 ? <p className="sp-aviso"><CircleAlert size={16} /> <span><b>As tarifas levam {leva}% desse valor.</b> Como a tarifa do Pix é a mesma para qualquer valor, cobrar mais rende proporcionalmente mais.</span></p> : null}

          {r.fica > 0 && (
            <div className="sp-sim-saque" data-teste="sinal-simular-saque">
              <b>E na hora de sacar?</b>
              <small>O saque custa {formatCents(saque)} <b>por saque</b>, não por pagamento. Você saca quando quiser (um por dia), e quanto mais pagamentos junta antes, menos essa tarifa pesa. Com pagamentos deste valor:</small>
              <ul>{[1, 5, 10].map((n) => { const chega = n * r.fica - saque; return (
                <li key={n}><span>{n === 1 ? 'Sacando 1 pagamento' : `Juntando ${n} pagamentos`}</span><b className={chega <= 0 ? 'ruim' : ''}>{chega > 0 ? `chegam ${formatCents(chega)}` : 'não cobre a tarifa do saque'}</b></li>
              ) })}</ul>
            </div>
          )}
        </>
      ) : <small className="muted">Digite um valor a partir de R$ 1,00.</small>}
      <small className="muted">Horário marcado sem pagamento pelo app não paga nada. As tarifas usadas aqui são as que valem hoje; o desconto de cada pagamento aparece no seu saldo, pagamento por pagamento.</small>
    </div>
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
    <div className="sp-campo" data-teste="sinal-valor"><span>Quanto a cliente paga ao marcar</span>
      <div className="sp-seg tres" role="radiogroup" aria-label="Quanto a cliente paga ao marcar">
        <button type="button" role="radio" aria-checked={jeito === 'pct'} className={jeito === 'pct' ? 'on' : ''} onClick={() => setJeito('pct')} data-teste="sinal-jeito-pct">Porcentagem</button>
        <button type="button" role="radio" aria-checked={jeito === 'fixo'} className={jeito === 'fixo' ? 'on' : ''} onClick={() => setJeito('fixo')} data-teste="sinal-jeito-fixo">Valor fixo</button>
        <button type="button" role="radio" aria-checked={jeito === 'inteiro'} className={jeito === 'inteiro' ? 'on' : ''} onClick={() => setJeito('inteiro')} data-teste="sinal-jeito-inteiro">Serviço inteiro</button>
      </div>
      <form className="sp-valor-linha" onSubmit={(e) => { e.preventDefault(); gravar() }}>
        {jeito === 'pct' ? (
          <label className="sp-num"><input value={pct} inputMode="numeric" maxLength={3} onChange={(e) => setPct(e.target.value.replace(/\D/g, ''))} aria-label="Porcentagem do sinal" data-teste="sinal-pct-campo" /> <span>% do serviço, como sinal</span></label>
        ) : jeito === 'fixo' ? (
          <label className="sp-num"><span>R$</span> <input value={fixo} inputMode="decimal" placeholder="20,00" maxLength={9} onChange={(e) => setFixo(e.target.value.replace(/[^0-9,]/g, ''))} aria-label="Valor fixo do sinal" data-teste="sinal-fixo-campo" /> <span>de sinal, por horário</span></label>
        ) : (
          <p className="sp-inteiro" data-teste="sinal-inteiro-explica"><b>A cliente paga o serviço todo por Pix ao marcar.</b> Nada fica para acertar no atendimento. As tarifas e a sua política de devolução passam a valer sobre o valor inteiro do serviço.</p>
        )}
        <button className="btn btn-primary" disabled={!!indo || !mudou} data-teste="sinal-valor-salvar">{indo === 'sinal' ? <LoaderCircle size={15} className="girando" /> : null} Salvar</button>
      </form>
      {jeito === 'pct' && <div className="sp-chips sp-atalhos"><small className="muted">Atalhos:</small>{[20, 30, 50].map((p) => <button key={p} type="button" className={jeitoSalvo === 'pct' && s.sinal_pct === p ? 'on' : ''} disabled={!!indo} onClick={() => { setPct(String(p)); gravarPct(p) }}>{p}%</button>)}</div>}
      <small className="muted" data-teste="sinal-valendo">Valendo agora: <b>{fixoSalvo ? `sinal de ${formatCents(s.sinal_fixo_cents)} por horário` : inteiroSalvo ? 'o serviço inteiro' : `sinal de ${s.sinal_pct}% do serviço`}</b>. Num serviço de R$ 100,00, a cliente paga {formatCents(exemplo)} ao marcar{inteiroSalvo ? ' e nada no atendimento' : ''}.{fixoSalvo ? ' Se o serviço custar menos que o sinal, ela paga o valor do serviço.' : ''}{mudou ? ' O que você mudou acima ainda não foi salvo.' : ''}</small>
    </div>
  )
}

// A chave Pix do saque, com registro formal (403):
//   1. a titular informa a chave  2. o banco diz quem é o titular  3. ela declara que a chave é dela e registra.
// Registrou, travou. Trocar é um pedido à MIMO, com o motivo; liberado, vale para registrar uma chave nova.
function ChaveDoSaque({ d, salao, setD, ler }) {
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
    <section className={'sp-cartao sp-chave' + (ocupado ? ' ocupada' : '')} data-teste="sinal-chave" aria-busy={Boolean(ocupado)}>
      <h2><KeyRound size={18} /> Chave Pix do saque</h2>

      {registrada && (
        <div className="sp-chave-atual ok" data-teste="sinal-chave-registrada">
          <Lock size={20} />
          <div>
            <strong>{TIPOS.find(([k]) => k === registrada.tipo)?.[1]}: {chaveBonita(registrada.tipo, registrada.chave)}</strong>
            {registrada.banco && <small data-teste="sinal-chave-banco">Banco: <b>{registrada.banco}</b></small>}
            <small>Titular: {registrada.titular_nome || 'conferido pela MIMO'}{registrada.titular_doc ? ` · ${registrada.titular_doc}` : ''}</small>
            <small>Registrada{registrada.registrada_em ? ` em ${quandoCompleto(registrada.registrada_em)}` : ''}. Os saques só saem para esta chave, e só o suporte da MIMO altera.</small>
          </div>
        </div>
      )}

      {registrada && !d.troca_liberada && (
        <>
          {t?.status === 'pedido' && <p className="sp-aviso" data-teste="sinal-troca-pedida"><Clock size={16} /> <span><b>Troca pedida em {quando(t.pedido_em)}.</b> A MIMO está analisando. Até a resposta, os saques continuam indo para a chave acima.</span></p>}
          {t?.status === 'recusado' && <p className="sp-aviso ruim"><CircleAlert size={16} /> <span><b>A MIMO não liberou a troca pedida em {quando(t.pedido_em)}.</b> {t.nota}</span></p>}
          {!d.eh_titular ? <small className="muted">Só a titular da conta do salão pode pedir a troca da chave.</small> : d.pela_plataforma ? <small className="muted" data-teste="sinal-master-troca">Modo master: para mudar esta chave, use <b>Zerar a chave</b> em Plataforma › {NOME_PIX} e registre a nova aqui.</small> : t?.status === 'pedido' ? null : !pedindo ? (
            <div><button type="button" className="btn btn-ghost btn-mini" onClick={() => setPedindo(true)} data-teste="sinal-troca-abrir">Pedir a troca da chave</button></div>
          ) : (
            <form className="sp-chave-form" onSubmit={(e) => { e.preventDefault(); pedirTroca() }} data-teste="sinal-troca-form">
              <label className="sp-rotulo">Por que você precisa trocar a chave?
                <textarea value={motivo} maxLength={400} rows={3} placeholder="Ex.: mudei de banco e encerrei a conta antiga." onChange={(e) => setMotivo(e.target.value)} /></label>
              <small className="muted">A troca não é automática: o pedido passa pela análise da MIMO. Liberada, você registra a chave nova (do mesmo {d.documento_tipo ?? 'CPF ou CNPJ'} do cadastro), com a mesma conferência.</small>
              <div className="sp-acoes"><button className="btn btn-primary">Enviar o pedido</button><button type="button" className="btn btn-ghost" onClick={() => { setPedindo(false); setMotivo('') }}>Cancelar</button></div>
            </form>
          )}
        </>
      )}

      {registrada && d.troca_liberada && <p className="sp-aviso ok"><BadgeCheck size={16} /> <span><b>A MIMO liberou a troca.</b> Registre a chave nova abaixo. A chave acima continua valendo até a nova ser registrada.</span></p>}

      {(!registrada || d.troca_liberada) && (
        <>
          {d.chave_zerada && <p className="sp-aviso ruim" data-teste="sinal-chave-zerada"><CircleAlert size={16} /> <span><b>A MIMO retirou a chave Pix do saque em {quando(d.chave_zerada.em)}.</b> {d.chave_zerada.motivo} A cobrança pelo app fica desligada até você registrar outra chave e ligar de novo; o seu saldo não mudou.</span></p>}
          <p className="sp-regra"><CircleAlert size={16} /> <span>A chave tem de ser <b>do mesmo {d.documento_tipo ?? 'CPF ou CNPJ'} do cadastro do salão{d.documento ? `: ${docBonito(d.documento)}` : ''}</b>. Chave de outra pessoa ou de outra empresa não é aceita. O registro é feito <b>uma vez só</b>: depois, trocar depende de pedido e análise da MIMO.</span></p>
          {!d.documento && <div className="alert alert-error">O cadastro do salão está sem CPF ou CNPJ. Preencha em Ajustes › Dados do salão antes de registrar a chave.</div>}
          {!d.eh_titular ? <p className="muted">Só a titular da conta do salão registra a chave Pix do saque. Peça para ela entrar com a conta dela.</p> : (
            <>
              {d.pela_plataforma && <p className="sp-aviso" data-teste="sinal-master"><ShieldCheck size={16} /> <span><b>Você está no modo master.</b> O registro fica no histórico como feito pela equipe da MIMO, e a titular do salão recebe um aviso. A chave continua tendo de ser do {d.documento_tipo ?? 'CPF ou CNPJ'} do cadastro.</span></p>}
              <ol className="sp-passos" aria-label="Passos do registro">
                {['Informar a chave', 'Conferir o titular no banco', 'Declarar e registrar'].map((r, i) => <li key={r} className={passo === i + 1 ? 'agora' : passo > i + 1 ? 'feito' : ''}><span>{i + 1}</span> {r}</li>)}
              </ol>

              {p?.declarada_em ? (
                <div className="sp-titular" data-teste="sinal-chave-analise">
                  <strong><Clock size={16} /> Chave em conferência pela MIMO</strong>
                  <dl><div><dt>Chave</dt><dd>{TIPOS.find(([k]) => k === p.tipo)?.[1]}: {chaveBonita(p.tipo, p.chave)}</dd></div><div><dt>Enviada em</dt><dd>{quandoCompleto(p.declarada_em)}</dd></div></dl>
                  <small className="muted">O banco não mostrou o titular desta chave, então a equipe da MIMO confere antes de ela valer. Você recebe um aviso com a resposta.</small>
                  <div className="sp-acoes"><button type="button" className="btn btn-ghost btn-mini" onClick={desistir}>Cancelar e informar outra chave</button></div>
                </div>
              ) : p ? (
                <div className="sp-titular" data-teste="sinal-chave-proposta">
                  {p.situacao === 'conferida'
                    ? <strong className="ok"><BadgeCheck size={16} /> Encontramos a conta desta chave. Confira os dados.</strong>
                    : <strong><CircleAlert size={16} /> O banco não mostrou o titular desta chave</strong>}
                  <dl>
                    <div><dt>Chave</dt><dd>{TIPOS.find(([k]) => k === p.tipo)?.[1]}: {chaveBonita(p.tipo, p.chave)}</dd></div>
                    {p.situacao === 'conferida' && <><div><dt>Banco</dt><dd data-teste="sinal-proposta-banco">{p.banco || 'não informado pelo banco'}</dd></div><div><dt>Titular</dt><dd>{p.titular_nome || 'não informado'}</dd></div><div><dt>Documento do titular</dt><dd>{p.titular_doc || 'não informado'}</dd></div><div><dt>Cadastro do salão</dt><dd>{d.documento ? docBonito(d.documento) : ''} <b className="sp-ok">confere</b></dd></div></>}
                  </dl>
                  {p.situacao !== 'conferida' && <small className="muted">Por isso ela vai para a conferência da equipe da MIMO antes de valer. Se não for do mesmo {d.documento_tipo ?? 'CPF ou CNPJ'} do cadastro, não será aceita.</small>}
                  {p.situacao === 'conferida' && <p className="sp-regra" data-teste="sinal-confira"><CircleAlert size={16} /> <span><b>Confira o banco, o titular e a chave antes de registrar.</b> É para esta conta que os saques vão. Depois de registrada, a chave só é alterada pelo suporte da MIMO.</span></p>}
                  <label className="sp-li"><input type="checkbox" checked={declaro} onChange={(e) => setDeclaro(e.target.checked)} data-teste="sinal-declaro" /> <span>{d.pela_plataforma ? `Declaro, como equipe da MIMO, que conferi com a titular do salão que esta chave Pix é dela, no mesmo ${d.documento_tipo ?? 'CPF ou CNPJ'} do cadastro, e que os saques do Pix pelo app devem ir para ela.` : `Declaro que esta chave Pix é de minha titularidade, no mesmo ${d.documento_tipo ?? 'CPF ou CNPJ'} do cadastro do salão, e autorizo a MIMO a enviar para ela os saques do Pix pelo app. Sei que o registro é feito uma vez só e que a troca depende de pedido e análise da MIMO.`}</span></label>
                  <div className="sp-acoes">
                    <button type="button" className="btn btn-primary" disabled={!declaro || Boolean(ocupado)} onClick={registrar} data-teste="sinal-registrar">{p.situacao === 'conferida' ? 'Registrar esta chave' : 'Enviar para a conferência'}</button>
                    <button type="button" className="btn btn-ghost" onClick={desistir} disabled={Boolean(ocupado)}>Informar outra chave</button>
                  </div>
                </div>
              ) : (
                <form className="sp-chave-form" onSubmit={(e) => { e.preventDefault(); consultar() }}>
                  <div className="sp-chips">{TIPOS.map(([k, r]) => <button key={k} type="button" className={tipo === k ? 'on' : ''} onClick={() => { setTipo(k); setValor('') }}>{r}</button>)}</div>
                  <input value={valor} onChange={(e) => setValor(e.target.value)} placeholder={EXEMPLO[tipo]} inputMode={tipo === 'EMAIL' || tipo === 'EVP' ? 'text' : 'numeric'} aria-label="Chave Pix" data-teste="sinal-chave-valor" />
                  <div className="sp-acoes"><button className="btn btn-primary" disabled={Boolean(ocupado) || !valor.trim() || !d.documento || !podeInformar} data-teste="sinal-conferir">Consultar o titular</button></div>
                  <small className="muted">A consulta mostra o nome e o documento do titular. Nada é registrado antes de você conferir e declarar. São até 5 consultas por dia.</small>
                </form>
              )}
            </>
          )}
        </>
      )}

      {erro && <div className="alert alert-error sp-erro" role="alert" ref={erroRef} data-teste="sinal-erro-chave">{erro}</div>}

      {ocupado && (
        <div className="sp-espera" role="status" aria-live="polite" data-teste="sinal-espera">
          <LoaderCircle size={34} className="girando" />
          <strong>{ocupado.titulo}</strong>
          {ocupado.texto && <small>{ocupado.texto}</small>}
        </div>
      )}
    </section>
  )
}

