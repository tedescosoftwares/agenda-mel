import { useCallback, useEffect, useState } from 'react'
import { BadgeCheck, CircleAlert, KeyRound, LoaderCircle, QrCode, ShieldCheck, Wallet } from 'lucide-react'
import AdminShell from '../../components/AdminShell'
import { useAuth } from '../../context/AuthContext'
import { useDialogo } from '../../context/DialogoContext'
import { supabase, isDemo } from '../../lib/supabase'
import { chamar, formatCents, POLITICAS_DO_SALAO, SINAL_TERMO_VERSAO } from '../../lib/pagamento'
import '../../sinal-pix.css'

// Sinal por Pix (5.97.0, migração 402). EM TESTE: só aparece para o salão que a Plataforma liberou.
// A cliente paga o sinal pelo app; o Pix entra na conta da MIMO e vira saldo do salão (menos a tarifa do Pix e a taxa
// da MIMO). O salão pede o saque, um por dia, para a chave Pix dele (mesmo CPF/CNPJ do cadastro). Cancelou: a
// devolução é combinada entre o salão e a cliente; a MIMO não devolve.
const TIPOS = [['CPF', 'CPF'], ['CNPJ', 'CNPJ'], ['PHONE', 'Celular'], ['EMAIL', 'E-mail'], ['EVP', 'Chave aleatória']]
const EXEMPLO = { CPF: '000.000.000-00', CNPJ: '00.000.000/0000-00', PHONE: '(13) 99999-0000', EMAIL: 'voce@email.com', EVP: 'a chave aleatória, com os traços' }
const MODOS = [['obrigatorio', 'Só com sinal', 'O horário só fica guardado depois que o Pix cai.'], ['opcional', 'A cliente escolhe', 'Ela pode pagar pelo app ou acertar com você no atendimento.'], ['nao', 'Não cobrar agora', 'O sinal fica pausado; o saldo e o saque continuam.']]
const SAQUE = { solicitado: ['Pedido', 'espera'], aguardando_aprovacao: ['Sendo enviado', 'espera'], pago: ['Enviado', 'ok'], falhou: ['Não saiu', 'erro'], recusado: ['Não enviado', 'erro'] }
const docBonito = (d) => (String(d ?? '').length === 14 ? String(d).replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : String(d ?? '').replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4'))
const quando = (v) => new Date(v).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
const dia = (v) => (v ? new Date(String(v).slice(0, 10) + 'T12:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '')

export default function AdminSinal() {
  const { salao } = useAuth()
  const { confirmar, avisar } = useDialogo()
  const [d, setD] = useState(null)
  const [erro, setErro] = useState('')
  const [indo, setIndo] = useState('')
  const [li, setLi] = useState(false)
  const [chave, setChave] = useState({ tipo: 'CPF', valor: '' })
  const [trocando, setTrocando] = useState(false)
  const [fixo, setFixo] = useState('')

  const ler = useCallback(() => {
    if (!salao?.id) return
    supabase.rpc('sinal_painel', { salao: salao.id }).then(({ data, error }) => {
      if (error) { setD({ liberado: false }); return }
      setD(data ?? { liberado: false })
      if (data?.sinal?.sinal_fixo_cents) setFixo(String(data.sinal.sinal_fixo_cents / 100).replace('.', ','))
    })
  }, [salao?.id])
  useEffect(() => { ler() }, [ler])

  const fazer = async (nome, f) => { setIndo(nome); setErro(''); try { await f() } catch (e) { setErro(e.message) } finally { setIndo('') } }
  const rpc = async (nome, args) => { const { data, error } = await supabase.rpc(nome, args); if (error) throw new Error(error.message); if (data?.liberado !== undefined) setD(data); return data }

  const aceitar = () => fazer('termo', () => rpc('sinal_termo_aceitar', { salao: salao.id, versao: SINAL_TERMO_VERSAO }))
  const ligar = (v) => fazer('ligar', () => rpc('sinal_ativar', { salao: salao.id, ligar: v }))
  const conferir = () => fazer('chave', async () => {
    const r = await chamar('sinal-pix', { acao: 'chave_conferir', salao: salao.id, tipo: chave.tipo, chave: chave.valor })
    setTrocando(false); setChave((c) => ({ ...c, valor: '' }))
    await ler()
    if (r?.confere === false) await avisar({ titulo: 'Essa chave é de outro CPF ou CNPJ', texto: `O titular é ${r.titular_nome || 'outra pessoa'} (${r.titular_doc || 'documento não informado'}). O saque só sai para uma chave do mesmo CPF ou CNPJ do cadastro do salão.` })
  })
  const salvarSinal = (novo) => fazer('sinal', async () => {
    const { error } = await supabase.from('salons').update(novo).eq('id', salao.id)
    if (error) throw new Error(error.message)
    if (isDemo) globalThis.__demoSinalRegras?.(novo)   // no demo a tabela de salões é de mentira: o estado do sinal mora no demo.js
    ler()
  })
  const sacar = async () => {
    const liquido = d.saldo_cents - d.saque_tarifa_cents
    const ok = await confirmar({ titulo: `Sacar ${formatCents(d.saldo_cents)}?`, texto: `Vão ${formatCents(liquido)} por Pix para a sua chave (${d.chave.titular_nome || 'titular conferido'}). A tarifa do saque, ${formatCents(d.saque_tarifa_cents)}, é descontada. É um saque por dia, e o envio passa pela conferência da MIMO.`, ok: 'Pedir o saque' })
    if (!ok) return
    fazer('saque', () => rpc('sinal_saque_pedir', { salao: salao.id }))
  }

  if (!d) return <AdminShell><p className="carregando">Carregando…</p></AdminShell>
  if (!d.liberado) return <AdminShell><div className="sp"><header className="sp-cab"><h1>Sinal por Pix</h1><p className="muted">Este recurso ainda não está disponível para o seu salão.</p></header></div></AdminShell>

  const s = d.sinal ?? {}
  const taxa = d.taxa?.modo === 'fixo' ? `${formatCents(d.taxa.fixo_cents)} por sinal` : `${String(d.taxa?.pct ?? 0).replace('.', ',')}% de cada sinal`
  const pol = POLITICAS_DO_SALAO[s.politica] ?? POLITICAS_DO_SALAO.moderada
  const pronto = Boolean(d.termo_aceito_em) && d.chave?.confere
  const cobrando = d.no_ar && s.pagamento_modo !== 'nao'
  return (
    <AdminShell>
      <div className="sp" data-teste="sinal-pix">
        <header className="sp-cab">
          <div><h1>Sinal por Pix <span className="sp-teste">em teste</span></h1><p className="muted">A cliente paga o sinal pelo app na hora de marcar. O valor vira saldo aqui e você saca para a sua chave Pix.</p></div>
        </header>
        {erro && <div className="alert alert-error">{erro}</div>}

        <section className={'sp-estado' + (cobrando ? ' ligado' : '')} data-teste="sinal-estado">
          <span className="sp-icone"><QrCode size={20} /></span>
          <div className="sp-estado-texto">
            <strong>{cobrando ? 'O sinal está sendo cobrado' : d.ativo && s.pagamento_modo === 'nao' ? 'Ligado, mas sem cobrar agora' : 'Desligado'}</strong>
            <small>{!d.termo_aceito_em ? 'Falta aceitar o termo, logo abaixo.' : !d.chave?.confere ? 'Falta cadastrar a chave Pix para o saque.' : cobrando ? `Hoje: ${s.sinal_modo === 'fixo' && s.sinal_fixo_cents ? formatCents(s.sinal_fixo_cents) : `${s.sinal_pct}% do serviço`}, ${s.pagamento_modo === 'obrigatorio' ? 'obrigatório' : 'opcional'}.` : 'Ligue para as clientes verem o sinal ao marcar.'}</small>
          </div>
          <label className="switch" title={d.ativo ? 'Desligar' : 'Ligar'}><input type="checkbox" checked={Boolean(d.ativo)} disabled={!!indo || (!d.ativo && !pronto)} onChange={(e) => ligar(e.target.checked)} aria-label="Cobrar sinal por Pix" data-teste="sinal-chave-geral" /><span></span></label>
        </section>

        {!d.termo_aceito_em && (
          <section className="sp-cartao sp-termo" data-teste="sinal-termo">
            <h2><ShieldCheck size={18} /> Antes de ligar, o combinado</h2>
            <ol>
              <li>A MIMO <b>apenas intermedia</b> o pagamento entre a cliente e o seu salão. O serviço, a política de cancelamento e <b>qualquer devolução são responsabilidade do salão</b>.</li>
              <li>Se a cliente cancelar, <b>a devolução é combinada e feita por você, direto com ela</b>. A MIMO não devolve valores.</li>
              <li>De cada sinal saem a <b>tarifa do Pix</b> (cobrada pela instituição de pagamento) e a <b>taxa da MIMO que estiver valendo no momento do pagamento</b>, mostrada nesta tela. A taxa pode mudar; a nova vale só para os pagamentos feitos depois da mudança.</li>
              <li>O saque é por Pix, <b>no máximo um por dia</b>, para uma chave cujo titular tenha o <b>mesmo CPF ou CNPJ do cadastro do salão</b>. A tarifa do saque é descontada do valor sacado.</li>
              <li>Se um pagamento for contestado ou devolvido pelo banco, o valor sai do seu saldo; se o saldo não cobrir, você devolve a diferença à MIMO.</li>
              <li>Os tributos sobre o que você recebe são de sua responsabilidade.</li>
            </ol>
            <label className="sp-li"><input type="checkbox" checked={li} onChange={(e) => setLi(e.target.checked)} /> <span>Li e aceito. Sei que a devolução de sinal é comigo, não com a MIMO.</span></label>
            <button type="button" className="btn btn-primary" disabled={!li || !!indo} onClick={aceitar} data-teste="sinal-aceitar">{indo === 'termo' ? <LoaderCircle size={15} className="girando" /> : null} Aceitar e continuar</button>
          </section>
        )}

        {d.termo_aceito_em && (
          <section className="sp-cartao" data-teste="sinal-chave">
            <h2><KeyRound size={18} /> Chave Pix do saque</h2>
            <p className="sp-regra"><CircleAlert size={16} /> <span>A chave tem de ser <b>do mesmo {d.documento_tipo ?? 'CPF ou CNPJ'} do cadastro do salão{d.documento ? `: ${docBonito(d.documento)}` : ''}</b>. Chave de outra pessoa ou de outra empresa não é aceita, e o saque não sai.</span></p>
            {!d.documento && <div className="alert alert-error">O cadastro do salão está sem CPF ou CNPJ. Preencha em Ajustes › Dados do salão antes de cadastrar a chave.</div>}
            {d.chave && !trocando ? (
              <div className={'sp-chave-atual' + (d.chave.confere ? ' ok' : ' ruim')}>
                {d.chave.confere ? <BadgeCheck size={20} /> : <CircleAlert size={20} />}
                <div>
                  <strong>{TIPOS.find(([k]) => k === d.chave.tipo)?.[1]}: {d.chave.tipo === 'CPF' || d.chave.tipo === 'CNPJ' ? docBonito(String(d.chave.chave).replace(/\D/g, '')) : d.chave.chave}</strong>
                  <small>Titular: {d.chave.titular_nome || 'não informado'}{d.chave.titular_doc ? ` · ${d.chave.titular_doc}` : ''}</small>
                  <small>{d.chave.confere ? 'Conferida: é do mesmo CPF/CNPJ do cadastro.' : 'Não confere com o CPF/CNPJ do cadastro. Cadastre outra chave.'}</small>
                </div>
                <button type="button" className="btn btn-ghost btn-mini" onClick={() => setTrocando(true)} disabled={!!indo}>Trocar</button>
              </div>
            ) : (
              <form className="sp-chave-form" onSubmit={(e) => { e.preventDefault(); conferir() }}>
                <div className="sp-chips">{TIPOS.map(([k, r]) => <button key={k} type="button" className={chave.tipo === k ? 'on' : ''} onClick={() => setChave({ tipo: k, valor: '' })}>{r}</button>)}</div>
                <input value={chave.valor} onChange={(e) => setChave((c) => ({ ...c, valor: e.target.value }))} placeholder={EXEMPLO[chave.tipo]} inputMode={chave.tipo === 'EMAIL' || chave.tipo === 'EVP' ? 'text' : 'numeric'} aria-label="Chave Pix" data-teste="sinal-chave-valor" />
                <div className="sp-acoes">
                  <button className="btn btn-primary" disabled={!!indo || !chave.valor.trim() || !d.documento} data-teste="sinal-conferir">{indo === 'chave' ? <LoaderCircle size={15} className="girando" /> : null} Conferir a chave</button>
                  {trocando && <button type="button" className="btn btn-ghost" onClick={() => setTrocando(false)}>Cancelar</button>}
                </div>
                <small className="muted">A gente consulta o titular da chave no banco e mostra aqui antes de valer. São até 5 conferências por dia.</small>
              </form>
            )}
          </section>
        )}

        {pronto && (
          <section className="sp-cartao" data-teste="sinal-regras">
            <h2>Como cobrar</h2>
            <div className="sp-opcoes">{MODOS.map(([k, r, ex]) => <button key={k} type="button" className={s.pagamento_modo === k ? 'on' : ''} disabled={!!indo} onClick={() => salvarSinal({ pagamento_modo: k })}><strong>{r}</strong><span>{ex}</span></button>)}</div>
            {s.pagamento_modo !== 'nao' && (
              <>
                <div className="sp-campo"><span>Valor do sinal</span>
                  <div className="sp-chips">
                    {[30, 50, 100].map((p) => <button key={p} type="button" className={s.sinal_modo !== 'fixo' && s.sinal_pct === p ? 'on' : ''} disabled={!!indo} onClick={() => salvarSinal({ sinal_modo: 'pct', sinal_pct: p })}>{p === 100 ? 'O valor inteiro' : `${p}% do serviço`}</button>)}
                    <button type="button" className={s.sinal_modo === 'fixo' ? 'on' : ''} disabled={!!indo} onClick={() => { const c = Math.round(Number(String(fixo).replace(',', '.')) * 100); if (c >= 100) salvarSinal({ sinal_modo: 'fixo', sinal_fixo_cents: c }); else setErro('Diga o valor fixo do sinal (a partir de R$ 1,00).') }}>Valor fixo</button>
                    <label className="sp-fixo">R$ <input value={fixo} inputMode="decimal" placeholder="20,00" onChange={(e) => setFixo(e.target.value.replace(/[^0-9,.]/g, ''))} aria-label="Valor fixo do sinal" /></label>
                  </div>
                </div>
                <div className="sp-campo"><span>Sua política de devolução <small>(aparece para a cliente antes de ela pagar)</small></span>
                  <div className="sp-opcoes">{Object.entries(POLITICAS_DO_SALAO).map(([k, p]) => <button key={k} type="button" className={(s.politica ?? 'moderada') === k ? 'on' : ''} disabled={!!indo} onClick={() => salvarSinal({ politica_cancelamento: k })}><strong>{p.rotulo}</strong><span>{p.explica}</span></button>)}</div>
                  <small className="muted">Hoje: {pol.explica} A devolução é feita por você, por fora do app; a MIMO só avisa as duas partes quando há cancelamento.</small>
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
            {!d.pode_sacar && d.motivo_saque && <small className="muted">{d.motivo_saque}</small>}
            <ul className="sp-taxas">
              <li><span>Taxa da MIMO hoje</span><b>{taxa}</b></li>
              <li><span>Tarifa do Pix</span><b>descontada de cada sinal</b></li>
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
            <h2>Sinais recebidos</h2>
            {(d.extrato ?? []).length === 0 ? <p className="muted">Nenhum sinal recebido ainda.</p> : (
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
