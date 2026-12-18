import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowDownToLine, Banknote, Check, CircleDollarSign, Copy, History, KeyRound, LoaderCircle, QrCode, RefreshCw, Send, SlidersHorizontal, Store, Wallet } from 'lucide-react'
import Shell from '../../components/plataforma/Shell'
import { Cabecalho, Kpi, Painel, Pilula, Vazio, haQuanto } from '../../components/plataforma/Pecas'
import { SearchIcon } from '../../components/icons'
import { supabase } from '../../lib/supabase'
import { chamar } from '../../lib/pagamento'
import { useDialogo } from '../../context/DialogoContext'
import '../../cobranca-plataforma.css'
import '../../sinal-plataforma.css'

// 5.100.0 (migração 411): o Sinal por Pix na Plataforma, em tela própria. Antes era um quadro lateral de Salões com uma
// janela; como o recurso vai para todos os salões, ganhou números no topo e abas:
//   Saques    a fila do que falta pagar, com os três passos do envio manual (enviar, aprovar no app do Asaas, conferir)
//   Chaves    pedidos de troca e chaves que o banco não deixou conferir
//   Salões    quem está liberado, a chave de cada um, o saldo; liberar, tirar, zerar a chave
//   Taxas     a taxa da MIMO, a tarifa do saque e a tarifa do Pix de referência
//   Histórico tudo o que aconteceu com as chaves
const reais = (c) => (Number(c ?? 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const paraCents = (t) => Math.round(Number(String(t ?? '').replace(/[^0-9,.]/g, '').replace(',', '.')) * 100)
const TIPO = { CPF: 'CPF', CNPJ: 'CNPJ', PHONE: 'Celular', EMAIL: 'E-mail', EVP: 'Aleatória' }
const SAQUE = { solicitado: ['Falta enviar', 'ambar'], aguardando_aprovacao: ['Aprove no app do Asaas', 'roxo'], pago: ['Pago', 'menta'], falhou: ['Falhou', 'carmim'], recusado: ['Recusado', 'cinza'] }
const EVENTO = { registrada: ['Registrada', 'menta'], recusada: ['Recusada: outro titular', 'carmim'], em_analise: ['Enviada para conferência', 'ambar'], analise_recusada: ['Não confirmada', 'carmim'],
  troca_pedida: ['Troca pedida', 'ambar'], troca_liberada: ['Troca liberada', 'roxo'], troca_recusada: ['Troca recusada', 'cinza'], retirada: ['Retirada', 'cinza'], zerada: ['Zerada pela MIMO', 'carmim'] }
const docBonito = (d) => (String(d ?? '').length === 14 ? String(d).replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : String(d ?? '').replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4'))
const diaBr = (v) => (v ? new Date(v).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '')
const quando = (v) => (v ? new Date(v).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '')
const situacaoDoSalao = (s) => (!s.liberado ? ['Não liberado', 'cinza'] : s.no_ar ? ['Cobrando sinal', 'menta'] : !s.termo_aceito_em ? ['Falta aceitar o termo', 'ambar']
  : !s.chave_confere ? (s.analise ? ['Chave para você conferir', 'ambar'] : ['Falta registrar a chave', 'ambar']) : ['Pronto, sem cobrar agora', 'roxo'])
// 5.117 (425): a apresentação do Pix pelo app (o passo a passo que abre na primeira vez): quem do salão já viu
function ApresentacaoVista({ s }) {
  const a = s.apresentacao
  if (!s.liberado && !a) return <small className="muted">—</small>
  if (!a?.vista_em) return <small className="muted">Ainda não viu</small>
  const quem = [a.quem ? String(a.quem).split(' ')[0] : null, Number(a.pessoas) > 1 ? `+${Number(a.pessoas) - 1}` : null].filter(Boolean).join(' ')
  return (
    <div className="sps-chave">
      <Pilula tom={a.concluida_em ? 'menta' : 'ambar'}>{a.concluida_em ? 'Viu até o fim' : 'Abriu, não terminou'}</Pilula>
      <small className="muted">{diaBr(a.concluida_em ?? a.vista_em)}{quem ? ` · ${quem}` : ''}</small>
    </div>
  )
}

const ABAS = [['saques', 'Saques', ArrowDownToLine], ['chaves', 'Chaves Pix', KeyRound], ['saloes', 'Salões', Store], ['taxas', 'Taxas', SlidersHorizontal], ['historico', 'Histórico', History]]

export default function Sinal() {
  const { confirmar } = useDialogo()
  const [q, setQ] = useSearchParams()
  const [d, setD] = useState(undefined)   // undefined = carregando; null = sem a migração
  const [erro, setErro] = useState('')
  const [indo, setIndo] = useState('')
  const [copiado, setCopiado] = useState('')
  const ler = () => supabase.rpc('plataforma_sinal').then(({ data, error }) => setD(error ? null : data ?? null), () => setD(null))
  useEffect(() => { ler() }, [])

  const esperando = useMemo(() => (d?.saques ?? []).filter((x) => x.status === 'solicitado' || x.status === 'aguardando_aprovacao'), [d])
  const resolvidos = useMemo(() => (d?.saques ?? []).filter((x) => x.status !== 'solicitado' && x.status !== 'aguardando_aprovacao'), [d])
  const analises = useMemo(() => (d?.saloes ?? []).filter((x) => x.analise), [d])
  const nChaves = (d?.trocas ?? []).length + analises.length
  const aba = ABAS.some(([k]) => k === q.get('aba')) ? q.get('aba') : 'saques'
  const irPara = (k) => { setErro(''); setQ(k === 'saques' ? {} : { aba: k }, { replace: true }) }

  const fazer = async (nome, f) => { setIndo(nome); setErro(''); try { await f() } catch (e) { setErro(e.message) } finally { setIndo('') } }
  const rpc = async (nome, args) => { const { data, error } = await supabase.rpc(nome, args); if (error) throw new Error(error.message); if (data?.config) setD(data); return data }
  const copiar = async (id, texto) => { try { await navigator.clipboard.writeText(texto); setCopiado(id); setTimeout(() => setCopiado((v) => (v === id ? '' : v)), 2000) } catch { /* a chave está na tela */ } }

  if (d === undefined) return <Shell><Cabecalho titulo="Pix pelo app" direita={<span />} /><p className="carregando">Carregando…</p></Shell>
  if (d === null) return <Shell><Cabecalho titulo="Pix pelo app" direita={<span />} /><Vazio>O Pix pelo app ainda não está disponível neste banco.</Vazio></Shell>

  const r = d.resumo ?? {}
  const aEnviar = esperando.reduce((t, x) => t + Number(x.liquido_cents ?? 0), 0)
  const liberados = (d.saloes ?? []).filter((x) => x.liberado)
  const cobrando = liberados.filter((x) => x.no_ar)
  const contagem = { saques: esperando.length, chaves: nChaves }
  const ajuda = { erro, setErro, indo, fazer, rpc, ler, confirmar, copiar, copiado }

  return (
    <Shell>
      <Cabecalho titulo={<>Pix pelo app <Pilula tom="ambar">Em teste</Pilula></>} direita={<span />}
        sub="A cliente paga o sinal pelo app, o Pix entra na conta da MIMO e vira saldo do salão. Aqui você libera os salões, cuida das chaves e paga os saques." />

      <div className="plat-grade-4" data-teste="sinal-numeros">
        <Kpi Icon={ArrowDownToLine} cor={esperando.length ? 'ambar' : 'menta'} n={esperando.length} rotulo="Saques esperando você" sub={esperando.length ? `${reais(aEnviar)} a enviar` : 'nenhum na fila'} />
        <Kpi Icon={KeyRound} cor={nChaves ? 'ambar' : 'menta'} n={nChaves} rotulo="Chaves esperando você" sub={nChaves ? 'trocas e conferências' : 'nenhuma pendência'} />
        <Kpi Icon={Wallet} cor="roxo" n={reais(d.saldo_total_cents)} rotulo="Saldo dos salões" sub={`a pagar quando pedirem · ${cobrando.length} de ${liberados.length} cobrando`} />
        {/* 5.110 (421): a parte da MIMO soma a taxa de cada pagamento e a tarifa dos saques concluídos */}
        <Kpi Icon={CircleDollarSign} cor="rosa" n={reais(Number(r.mimo_cents ?? 0) + Number(r.saques_tarifa_cents ?? 0))} rotulo="Parte da MIMO em 30 dias"
          sub={r.saques_tarifa_cents != null
            ? `${reais(r.mimo_cents)} de taxa (${r.sinais ?? 0} ${Number(r.sinais) === 1 ? 'pagamento' : 'pagamentos'}) + ${reais(r.saques_tarifa_cents)} de ${r.saques_pagos ?? 0} ${Number(r.saques_pagos) === 1 ? 'saque' : 'saques'}`
            : `${r.sinais ?? 0} ${Number(r.sinais) === 1 ? 'sinal' : 'sinais'} · ${reais(r.bruto_cents)} recebidos`} />
      </div>

      <div className="abas plat-abas-linha sps-abas" role="tablist">
        {ABAS.map(([k, rot, I]) => (
          <button key={k} role="tab" aria-selected={aba === k} className={aba === k ? 'ativo' : ''} onClick={() => irPara(k)} data-teste={'sinal-aba-' + k}><I size={16} /> {rot}{contagem[k] ? <span className="sps-conta">{contagem[k]}</span> : null}</button>
        ))}
      </div>
      {erro && <div className="alert alert-error" role="alert" data-teste="sinal-erro">{erro}</div>}

      {aba === 'saques' && <Saques esperando={esperando} resolvidos={resolvidos} {...ajuda} />}
      {aba === 'chaves' && <Chaves d={d} analises={analises} {...ajuda} />}
      {aba === 'saloes' && <Saloes d={d} {...ajuda} />}
      {aba === 'taxas' && <Taxas d={d} {...ajuda} />}
      {aba === 'historico' && <Historico d={d} />}
    </Shell>
  )
}

function Copiar({ id, texto, copiar, copiado }) {
  return <button type="button" className="btn btn-ghost btn-mini" onClick={() => copiar(id, texto)}>{copiado === id ? <><Check size={13} /> Copiado</> : <><Copy size={13} /> Copiar</>}</button>
}

// ---------------------------------------------------------------------------------------------------------- Saques
function Saques({ esperando, resolvidos, indo, fazer, rpc, ler, confirmar, copiar, copiado }) {
  const [recusando, setRecusando] = useState(null)   // { id, motivo }: o motivo aparece para o salão
  const enviar = (x) => fazer('env:' + x.id, async () => {
    if (!(await confirmar({ titulo: `Enviar ${reais(x.liquido_cents)} para ${x.salao}?`, texto: `A transferência Pix é criada no Asaas para a chave ${x.chave}${x.chave_banco ? `, ${x.chave_banco}` : ''} (${x.titular_nome || 'titular não informado'}). Ela só sai depois que você aprovar no app do Asaas.`, ok: 'Criar a transferência' }))) return
    await chamar('sinal-pix', { acao: 'saque_enviar', saque: x.id }); await ler()
  })
  const conferir = (x) => fazer('conf:' + x.id, async () => { await chamar('sinal-pix', { acao: 'saque_conferir', saque: x.id }); await ler() })
  const recusar = (x) => fazer('rec:' + x.id, async () => { await rpc('sinal_saque_resolver', { saque: x.id, novo_status: 'recusado', nota_: recusando?.motivo?.trim() || null }); setRecusando(null); await ler() })

  return (
    <div className="sps-coluna" data-teste="sinal-saques">
      <Painel Icon={Banknote} titulo="Como pagar um saque" sub="O envio é manual por enquanto: você autoriza aqui e confirma no app do Asaas.">
        <ol className="sps-como">
          <li><span>1</span><div><b>Enviar pelo Asaas</b><small>Cria a transferência Pix para a chave registrada do salão, no valor já sem a tarifa do saque.</small></div></li>
          <li><span>2</span><div><b>Aprovar no app do Asaas</b><small>Com o código de segurança. Enquanto você não aprovar lá, o dinheiro não sai.</small></div></li>
          <li><span>3</span><div><b>Conferir se já saiu</b><small>O saque só vira Pago quando o Asaas confirma que a transferência saiu. Aí o salão vê "Saque concluído" e recebe o aviso.</small></div></li>
        </ol>
      </Painel>

      <Painel Icon={ArrowDownToLine} titulo="Esperando você" sub={esperando.length === 0 ? 'Nenhum saque na fila.' : esperando.length === 1 ? 'Um saque para pagar.' : `${esperando.length} saques para pagar.`}>
        {esperando.length === 0 ? <Vazio>Quando um salão pedir saque, ele aparece aqui e você recebe um aviso.</Vazio> : (
          <ul className="sps-fila">{esperando.map((x) => { const noAsaas = x.status === 'aguardando_aprovacao'; return (
            <li key={x.id} data-teste="sinal-saque">
              <header>
                <div><b>{x.salao}</b><time className="muted">pedido {haQuanto(x.solicitado_em)}</time></div>
                <div className="sps-valor"><strong>{reais(x.liquido_cents)}</strong><small className="muted">a enviar · saque de {reais(x.valor_cents)} menos {reais(x.tarifa_cents)} de tarifa</small></div>
              </header>
              <ol className="sps-etapas" aria-label="Andamento do saque">
                <li className="feito">Pedido pelo salão</li>
                <li className={noAsaas ? 'agora' : ''}>{noAsaas ? 'No Asaas: falta aprovar no app' : 'Transferência no Asaas'}</li>
                <li>Pago</li>
              </ol>
              <div className="sps-destino">
                <small className="muted">Vai para</small>
                <div><code>{x.chave}</code><Copiar id={x.id} texto={x.chave} copiar={copiar} copiado={copiado} /></div>
                <small>Chave {TIPO[x.chave_tipo] ?? x.chave_tipo}{x.chave_banco ? <> · <b>{x.chave_banco}</b></> : null} · titular {x.titular_nome || 'não informado'}</small>
              </div>
              {x.erro && <p className="pc-hist-erro" data-teste="sinal-saque-erro">O Asaas respondeu: {x.erro}</p>}
              <div className="pc-sinal-acoes">
                {!noAsaas && <button type="button" className="btn btn-primary" onClick={() => enviar(x)} disabled={!!indo} data-teste="saque-enviar">{indo === 'env:' + x.id ? <LoaderCircle size={15} className="girando" /> : <Send size={15} />} Enviar pelo Asaas</button>}
                {noAsaas && <button type="button" className="btn btn-primary" onClick={() => conferir(x)} disabled={!!indo} data-teste="saque-conferir">{indo === 'conf:' + x.id ? <LoaderCircle size={15} className="girando" /> : <RefreshCw size={15} />} Conferir se já saiu</button>}
                <button type="button" className="plat-link" onClick={() => setRecusando({ id: x.id, motivo: '' })} disabled={!!indo}>Recusar</button>
              </div>
              {recusando?.id === x.id && <div className="pc-sinal-recusa">
                <input value={recusando.motivo} maxLength={200} autoFocus placeholder="Motivo (aparece para o salão)" onChange={(e) => setRecusando((v) => ({ ...v, motivo: e.target.value }))} />
                <button type="button" className="btn btn-perigo btn-mini" onClick={() => recusar(x)} disabled={!!indo}>Recusar: o valor volta ao saldo</button>
                <button type="button" className="plat-link" onClick={() => setRecusando(null)}>Cancelar</button>
              </div>}
            </li>
          ) })}</ul>
        )}
      </Painel>

      <Painel Icon={History} titulo="Já resolvidos" sub="Os últimos saques pagos, recusados ou que falharam.">
        {resolvidos.length === 0 ? <Vazio>Nenhum saque resolvido ainda.</Vazio> : (
          <div className="sps-rolagem"><table className="plat-tabela sps-tabela" data-teste="sinal-saques-resolvidos">
            <thead><tr><th>Salão</th><th>Enviado</th><th>Chave</th><th>Situação</th><th>Quando</th></tr></thead>
            <tbody>{resolvidos.map((x) => { const [rot, tom] = SAQUE[x.status] ?? [x.status, 'cinza']; return (
              <tr key={x.id}>
                <td><b>{x.salao}</b></td>
                <td>{reais(x.liquido_cents)}<small className="muted"> de {reais(x.valor_cents)}</small></td>
                <td><small>{TIPO[x.chave_tipo] ?? x.chave_tipo} {x.chave}{x.chave_banco ? ` · ${x.chave_banco}` : ''}</small></td>
                <td><Pilula tom={tom}>{rot}</Pilula>{(x.nota || x.erro) && <small className="muted sps-nota">{x.nota || x.erro}</small>}</td>
                <td><small className="muted">{quando(x.resolvido_em ?? x.solicitado_em)}</small></td>
              </tr>
            ) })}</tbody>
          </table></div>
        )}
      </Painel>
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------- Chaves
function Chaves({ d, analises, indo, fazer, rpc, confirmar, copiar, copiado }) {
  const [negando, setNegando] = useState(null)   // { id, motivo }: a recusa da troca, com o motivo que a titular lê
  const conferirChave = async (s, confere) => {
    const ok = await confirmar(confere
      ? { titulo: `Confirmar a chave de ${s.nome}?`, texto: `Use só se você viu, por fora, que o titular da chave ${s.analise.chave} tem o mesmo CPF/CNPJ do cadastro do salão (${docBonito(s.documento)}). Confirmada, ela vira a chave do saque e fica travada.`, ok: 'Confirmar a chave' }
      : { titulo: `Não confirmar a chave de ${s.nome}?`, texto: 'A titular é avisada de que a chave não foi aceita e pode informar outra.', ok: 'Não confirmar', perigo: true })
    if (ok) fazer('ch:' + s.id, () => rpc('plataforma_sinal_chave_confirmar', { salao: s.id, confere }))
  }
  const liberarTroca = async (t) => {
    if (await confirmar({ titulo: `Liberar a troca de chave de ${t.salao}?`, texto: 'A titular poderá registrar UMA chave nova, do mesmo CPF/CNPJ do cadastro, com a mesma conferência. A chave atual continua valendo até lá. Confirme antes, por telefone, que foi ela mesma quem pediu.', ok: 'Liberar a troca' })) fazer('tr:' + t.id, () => rpc('plataforma_sinal_troca_resolver', { troca: t.id, liberar: true }))
  }
  const negarTroca = (t) => fazer('tr:' + t.id, async () => {
    if (!negando?.motivo?.trim()) throw new Error('Diga o motivo da recusa: ele aparece para o salão.')
    await rpc('plataforma_sinal_troca_resolver', { troca: t.id, liberar: false, nota_: negando.motivo.trim() }); setNegando(null)
  })
  const nada = (d.trocas ?? []).length === 0 && analises.length === 0
  return (
    <div className="sps-coluna" data-teste="sinal-chaves">
      <Painel Icon={KeyRound} titulo="Esperando você" sub="Cada salão registra a chave uma vez só, depois de o banco mostrar que o titular tem o CPF/CNPJ do cadastro. Trocar é um pedido que chega aqui.">
        {nada ? <Vazio>Nenhuma chave esperando você.</Vazio> : (
          <ul className="sps-fila">
            {(d.trocas ?? []).map((t) => (
              <li key={t.id} data-teste="sinal-troca">
                <header><div><b>{t.salao}</b><time className="muted">pedido {haQuanto(t.pedido_em)}, por {t.pedido_por}</time></div><Pilula tom="ambar">Troca de chave: decidir</Pilula></header>
                <p className="pc-sinal-motivo">“{t.motivo}”</p>
                <div className="sps-destino"><small className="muted">Chave atual</small><div><code>{t.chave}</code></div>
                  <small>Chave {TIPO[t.chave_tipo] ?? t.chave_tipo}{t.chave_banco ? <> · <b>{t.chave_banco}</b></> : null} · titular {t.titular_nome || 'não informado'}{t.chave_registrada_em ? ` · registrada em ${diaBr(t.chave_registrada_em)}` : ''}</small></div>
                <div className="pc-sinal-acoes">
                  <button type="button" className="btn btn-primary" onClick={() => liberarTroca(t)} disabled={!!indo} data-teste="troca-liberar">{indo === 'tr:' + t.id ? <LoaderCircle size={15} className="girando" /> : null} Liberar a troca</button>
                  <button type="button" className="btn btn-ghost" onClick={() => setNegando({ id: t.id, motivo: '' })} disabled={!!indo}>Recusar</button>
                </div>
                {negando?.id === t.id && <div className="pc-sinal-recusa">
                  <input value={negando.motivo} maxLength={200} autoFocus placeholder="Motivo (aparece para o salão)" onChange={(e) => setNegando((v) => ({ ...v, motivo: e.target.value }))} />
                  <button type="button" className="btn btn-perigo btn-mini" onClick={() => negarTroca(t)} disabled={!!indo}>Recusar a troca</button>
                  <button type="button" className="plat-link" onClick={() => setNegando(null)}>Cancelar</button>
                </div>}
              </li>
            ))}
            {analises.map((x) => (
              <li key={'an' + x.id} data-teste="sinal-analise">
                <header><div><b>{x.nome}</b><time className="muted">enviada {haQuanto(x.analise.declarada_em)}</time></div><Pilula tom="ambar">Chave para conferir</Pilula></header>
                <div className="sps-destino"><small className="muted">O banco não mostrou o titular desta chave</small><div><code>{x.analise.chave}</code><Copiar id={'an' + x.id} texto={x.analise.chave} copiar={copiar} copiado={copiado} /></div>
                  <small>Chave {TIPO[x.analise.tipo] ?? x.analise.tipo} · o cadastro do salão é <b>{docBonito(x.documento)}</b></small></div>
                <small className="muted">Confira por fora: no app do seu banco, comece um Pix para essa chave e veja o nome e o documento do titular, sem concluir.</small>
                <div className="pc-sinal-acoes">
                  <button type="button" className="btn btn-primary" onClick={() => conferirChave(x, true)} disabled={!!indo}>{indo === 'ch:' + x.id ? <LoaderCircle size={15} className="girando" /> : null} Confirmar: é do cadastro</button>
                  <button type="button" className="btn btn-ghost" onClick={() => conferirChave(x, false)} disabled={!!indo}>Não confirmar</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Painel>
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------- Salões
function Saloes({ d, indo, fazer, rpc, confirmar, setErro }) {
  const [busca, setBusca] = useState('')
  const [filtro, setFiltro] = useState('todos')
  const [zerando, setZerando] = useState(null)   // { id, motivo }
  const liberar = async (s, ligar) => {
    const ok = await confirmar(ligar
      ? { titulo: `Liberar o Pix pelo app para ${s.nome}?`, texto: 'O item "Pix pelo app" passa a aparecer no painel desse salão. Ele ainda precisa aceitar o termo, registrar a chave e ligar. Os outros salões continuam sem ver nada.', ok: 'Liberar' }
      : { titulo: `Tirar o Pix pelo app de ${s.nome}?`, texto: 'A tela some do painel dele e nenhum pagamento novo é cobrado. O saldo que ele tem continua lá.', ok: 'Tirar', perigo: true })
    if (ok) fazer('lib:' + s.id, () => rpc('plataforma_sinal_liberar', { salao: s.id, ligar }))
  }
  const zerar = (x) => fazer('zr:' + x.id, async () => {
    const motivo = zerando?.motivo?.trim() ?? ''
    if (motivo.length < 5) throw new Error('Diga o motivo: ele aparece para o salão.')
    if (!(await confirmar({ titulo: `Zerar a chave Pix de ${x.nome}?`, texto: 'A chave sai do cadastro e o sinal desse salão desliga até a titular registrar outra chave e ligar de novo. O saldo dele não muda. A titular é avisada, com o motivo.', ok: 'Zerar a chave', perigo: true }))) return
    await rpc('plataforma_sinal_chave_zerar', { salao: x.id, motivo_: motivo }); setZerando(null)
  })
  const todos = d.saloes ?? []
  const n = { liberados: todos.filter((x) => x.liberado).length, cobrando: todos.filter((x) => x.no_ar).length }
  const lista = todos.filter((x) => (filtro === 'liberados' ? x.liberado : filtro === 'cobrando' ? x.no_ar : filtro === 'fora' ? !x.liberado : true)
    && (!busca.trim() || String(x.nome ?? '').toLowerCase().includes(busca.trim().toLowerCase())))
  return (
    <Painel Icon={Store} titulo="Salões" sub="Só o salão liberado enxerga o Pix pelo app. As clientes só veem a cobrança depois que ele aceita o termo, registra a chave e liga.">
      <div className="plat-filtros dentro" data-teste="sinal-saloes-filtros">
        <div className="plat-busca-local"><SearchIcon /><input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar salão pelo nome…" aria-label="Buscar salão" /></div>
        <div className="plat-chips">
          {[['todos', `Todos (${todos.length})`], ['liberados', `Liberados (${n.liberados})`], ['cobrando', `Cobrando (${n.cobrando})`], ['fora', 'Não liberados']].map(([k, rot]) => <button key={k} type="button" className={'plat-chip' + (filtro === k ? ' ativo' : '')} onClick={() => { setFiltro(k); setErro('') }}>{rot}</button>)}
        </div>
      </div>
      {lista.length === 0 ? <Vazio>Nenhum salão nesse filtro.</Vazio> : (
        <div className="sps-rolagem"><table className="plat-tabela sps-tabela" data-teste="sinal-saloes">
          <thead><tr><th>Salão</th><th>Situação</th><th>Apresentação</th><th>Chave Pix do saque</th><th className="num">Saldo</th><th>Liberado</th></tr></thead>
          <tbody>{lista.map((s) => { const [rot, tom] = situacaoDoSalao(s); return (
            <tr key={s.id} data-teste="sinal-salao">
              <td><b>{s.nome}</b></td>
              <td><Pilula tom={tom}>{rot}</Pilula>{s.troca_liberada && <small className="muted sps-nota">troca de chave liberada</small>}</td>
              <td data-teste="sinal-salao-apresentacao"><ApresentacaoVista s={s} /></td>
              <td>{s.chave_confere ? (
                <div className="sps-chave"><small><b>{TIPO[s.chave_tipo] ?? s.chave_tipo}</b> {s.chave}</small><small className="muted">{s.chave_banco ? `${s.chave_banco} · ` : ''}{s.titular_nome || 'titular conferido'}{s.chave_registrada_em ? ` · desde ${diaBr(s.chave_registrada_em)}` : ''}</small>
                  {zerando?.id !== s.id && <button type="button" className="plat-link" onClick={() => setZerando({ id: s.id, motivo: '' })} disabled={!!indo} data-teste="chave-zerar">Zerar a chave</button>}</div>
              ) : s.analise ? <div className="sps-chave"><small className="muted">em conferência (aba Chaves Pix)</small>{zerando?.id !== s.id && <button type="button" className="plat-link" onClick={() => setZerando({ id: s.id, motivo: '' })} disabled={!!indo} data-teste="chave-zerar">Zerar a chave</button>}</div> : <small className="muted">sem chave</small>}
                {zerando?.id === s.id && <div className="pc-sinal-recusa sps-zerar" data-teste="chave-zerar-form">
                  <input value={zerando.motivo} maxLength={200} autoFocus placeholder="Motivo (aparece para o salão)" onChange={(e) => setZerando((z) => ({ ...z, motivo: e.target.value }))} />
                  <button type="button" className="btn btn-perigo btn-mini" onClick={() => zerar(s)} disabled={!!indo}>{indo === 'zr:' + s.id ? <LoaderCircle size={13} className="girando" /> : null} Zerar a chave</button>
                  <button type="button" className="plat-link" onClick={() => setZerando(null)}>Cancelar</button>
                </div>}
              </td>
              <td className="num">{Number(s.saldo_cents) !== 0 ? <b>{reais(s.saldo_cents)}</b> : <small className="muted">R$ 0,00</small>}</td>
              <td><label className="switch" title={s.liberado ? 'Tirar' : 'Liberar'}><input type="checkbox" checked={Boolean(s.liberado)} disabled={!!indo} onChange={(e) => liberar(s, e.target.checked)} aria-label={`Liberar o Sinal por Pix para ${s.nome}`} /><span></span></label></td>
            </tr>
          ) })}</tbody>
        </table></div>
      )}
    </Painel>
  )
}

// ---------------------------------------------------------------------------------------------------------- Taxas
function Taxas({ d, indo, fazer, rpc }) {
  const c = d.config ?? {}
  const txt = (v) => String((v ?? 0) / 100).replace('.', ',')
  const [cfg, setCfg] = useState({ taxa_modo: c.taxa_modo ?? 'pct', taxa_pct: String(c.taxa_pct ?? 0).replace('.', ','), fixo: txt(c.taxa_fixo_cents), saque: txt(c.saque_tarifa_cents), pix: c.pix_tarifa_cents != null ? txt(c.pix_tarifa_cents) : '' })
  const [salvo, setSalvo] = useState(false)
  const salvar = () => fazer('cfg', async () => {
    const pct = Number(cfg.taxa_pct.replace(',', '.'))
    if (!(pct >= 0 && pct <= 50)) throw new Error('A porcentagem vai de 0 a 50.')
    await rpc('plataforma_sinal_config_salvar', { cfg: { taxa_modo: cfg.taxa_modo, taxa_pct: pct, taxa_fixo_cents: paraCents(cfg.fixo), saque_tarifa_cents: paraCents(cfg.saque), ...(cfg.pix !== '' ? { pix_tarifa_cents: paraCents(cfg.pix) } : {}) } })
    setSalvo(true); setTimeout(() => setSalvo(false), 2500)
  })
  const exemplo = 3000
  const mimo = cfg.taxa_modo === 'fixo' ? Math.min(exemplo, paraCents(cfg.fixo) || 0) : Math.round(exemplo * (Number(cfg.taxa_pct.replace(',', '.')) || 0) / 100)
  const pix = cfg.pix !== '' ? paraCents(cfg.pix) || 0 : 0
  return (
    <div className="sps-coluna" data-teste="sinal-taxas">
      <Painel Icon={CircleDollarSign} titulo="Taxa da MIMO" sub="O que a MIMO fica de cada sinal recebido. Vale para os sinais pagos a partir da mudança; os anteriores ficam com a taxa da época.">
        <div className="pc-modos" role="radiogroup" aria-label="Como a MIMO cobra">
          <button type="button" role="radio" aria-checked={cfg.taxa_modo === 'pct'} className={cfg.taxa_modo === 'pct' ? 'ativo' : ''} onClick={() => setCfg((x) => ({ ...x, taxa_modo: 'pct' }))}><span><b>Porcentagem</b><small>Uma parte de cada sinal</small></span></button>
          <button type="button" role="radio" aria-checked={cfg.taxa_modo === 'fixo'} className={cfg.taxa_modo === 'fixo' ? 'ativo' : ''} onClick={() => setCfg((x) => ({ ...x, taxa_modo: 'fixo' }))}><span><b>Valor fixo</b><small>O mesmo valor em todo sinal</small></span></button>
        </div>
        <div className="sps-campos">
          <label className={cfg.taxa_modo === 'pct' ? '' : 'apagado'}>Porcentagem (%)<input value={cfg.taxa_pct} inputMode="decimal" onChange={(e) => setCfg((x) => ({ ...x, taxa_pct: e.target.value }))} data-teste="sinal-pct" /><small>{cfg.taxa_modo === 'pct' ? 'valendo' : 'guardado, sem uso agora'}</small></label>
          <label className={cfg.taxa_modo === 'fixo' ? '' : 'apagado'}>Valor fixo (R$)<input value={cfg.fixo} inputMode="decimal" onChange={(e) => setCfg((x) => ({ ...x, fixo: e.target.value }))} /><small>{cfg.taxa_modo === 'fixo' ? 'valendo' : 'guardado, sem uso agora'}</small></label>
        </div>
      </Painel>
      <Painel Icon={Banknote} titulo="Tarifas descontadas do salão" sub="A MIMO não absorve tarifa: as duas saem da parte do salão.">
        <div className="sps-campos">
          <label>Tarifa do saque (R$)<input value={cfg.saque} inputMode="decimal" onChange={(e) => setCfg((x) => ({ ...x, saque: e.target.value }))} /><small>uma vez por saque, descontada do valor sacado</small></label>
          {c.pix_tarifa_cents != null && <label>Tarifa do Pix (R$)<input value={cfg.pix} inputMode="decimal" onChange={(e) => setCfg((x) => ({ ...x, pix: e.target.value }))} data-teste="sinal-pix-tarifa" /><small>descontada do salão em cada sinal recebido, não importa quanto o Asaas cobrar; vale para os sinais gerados a partir da mudança</small></label>}
        </div>
      </Painel>
      {d.resumo?.pix_asaas_cents != null && Number(d.resumo.sinais) > 0 && (
        <Painel Icon={Wallet} titulo="Tarifa do Pix: o descontado e o que o Asaas cobrou" sub="Últimos 30 dias. O salão paga a tarifa que você define; o Asaas cobra a dele da conta da MIMO.">
          <ul className="sps-exemplo" data-teste="sinal-pix-comparacao">
            <li><span>Descontado dos salões</span><b>{reais(d.resumo.pix_cents)}</b></li>
            <li><span>Cobrado pelo Asaas</span><b>− {reais(d.resumo.pix_asaas_cents)}</b></li>
            <li className={'total' + (d.resumo.pix_cents < d.resumo.pix_asaas_cents ? ' ruim' : '')}><span>{d.resumo.pix_cents < d.resumo.pix_asaas_cents ? 'Saiu da MIMO' : 'Ficou com a MIMO'}</span><b>{reais(Math.abs(d.resumo.pix_cents - d.resumo.pix_asaas_cents))}</b></li>
          </ul>
          {d.resumo.pix_cents < d.resumo.pix_asaas_cents && <p className="pc-nota aviso">O Asaas cobrou mais do que você descontou dos salões. Ajuste a "Tarifa do Pix" acima para não pagar a diferença.</p>}
        </Painel>
      )}
      <Painel Icon={QrCode} titulo="Como fica para o salão" sub="Com o que está digitado acima, num sinal de R$ 30,00.">
        <ul className="sps-exemplo" data-teste="sinal-taxas-exemplo">
          <li><span>A cliente paga</span><b>{reais(exemplo)}</b></li>
          <li><span>Tarifa do Pix</span><b>− {reais(pix)}</b></li>
          <li><span>Taxa da MIMO</span><b>− {reais(mimo)}</b></li>
          <li className="total"><span>Entra no saldo do salão</span><b>{reais(exemplo - pix - mimo)}</b></li>
        </ul>
        <div className="pc-sinal-acoes">
          <button type="button" className="btn btn-primary" onClick={salvar} disabled={!!indo} data-teste="sinal-salvar-taxa">{indo === 'cfg' ? <LoaderCircle size={15} className="girando" /> : null} Salvar as taxas</button>
          {salvo && <span className="sps-salvo" role="status"><Check size={15} /> Salvo</span>}
        </div>
      </Painel>
    </div>
  )
}

// ---------------------------------------------------------------------------------------------------------- Histórico
function Historico({ d }) {
  const es = d.eventos ?? []
  return (
    <Painel Icon={History} titulo="Histórico das chaves" sub="Cada tentativa, registro, pedido e decisão sobre a chave Pix de um salão (os 40 mais recentes).">
      {es.length === 0 ? <Vazio>Nada aconteceu com as chaves ainda.</Vazio> : (
        <ul className="sps-historico" data-teste="sinal-historico">{es.map((e) => { const [rot, tom] = EVENTO[e.evento] ?? [e.evento, 'cinza']; return (
          <li key={e.id}><div><b>{e.salao}</b> <Pilula tom={tom}>{rot}</Pilula> <time className="muted">{quando(e.em)}</time></div>
            <small className="muted">{e.chave ? `${TIPO[e.chave_tipo] ?? e.chave_tipo} ${e.chave}` : ''}{e.banco ? ` · ${e.banco}` : ''}{e.titular_nome ? ` · titular ${e.titular_nome}${e.titular_doc ? ` (${e.titular_doc})` : ''}` : ''}{e.detalhe ? `${e.chave ? ' · ' : ''}${e.detalhe}` : ''}</small></li>
        ) })}</ul>
      )}
    </Painel>
  )
}
