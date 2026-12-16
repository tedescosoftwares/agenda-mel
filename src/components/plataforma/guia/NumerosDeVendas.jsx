// Comercial › Números (5.33): os chips de venda no mesmo lugar dos números do guia. São os chips da abordagem
// (os que o Copiloto usa para falar com os salões) e o chip da assistente comercial. Aqui só se vê o estado e se
// conecta ou desconecta; cadastrar um chip novo e a configuração de cada um continuam onde já estavam.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Plug, Unplug, RefreshCw, LoaderCircle, TriangleAlert, Plus, Trash2, SlidersHorizontal } from 'lucide-react'
import { chamar } from '../../../lib/pagamento'
import { disparo, ESTADO_NUMERO } from '../../../lib/disparo'
import { supabase, isDemo } from '../../../lib/supabase'
import { haQuanto } from '../Pecas'
import { tel, telValido } from '../../../lib/guiaWa'
import FotoDoChip, { usePerfisDosChips } from './FotoDoChip'

const DEMO = [
  { id: 'mimo-disparo', tipo: 'abordagem', nome: 'Chip 1', papel: 'Abordagem (Copiloto)', numero: '5513990000001', estado: 'open' },
  { id: 'mimo-disparo-2', tipo: 'abordagem', nome: 'Chip 2', papel: 'Abordagem (Copiloto)', numero: '5513990000002', estado: 'close' },
  { id: 'comercial', tipo: 'comercial', nome: 'Assistente comercial', papel: 'Atende quem chama o comercial', numero: '5513990000003', estado: 'open' },
]

const DEMO_USO = { 'mimo-disparo': { enviadas: 84, recebidas: 31, hoje_enviadas: 12, hoje_recebidas: 5, conversas: 46, novas: 22, disparos: 0, ultima: new Date(Date.now() - 6 * 60000).toISOString() }, 'mimo-disparo-2': { enviadas: 9, recebidas: 2, hoje_enviadas: 0, hoje_recebidas: 0, conversas: 7, novas: 4, disparos: 0, ultima: new Date(Date.now() - 26 * 3600000).toISOString() }, comercial: { enviadas: 37, recebidas: 29, hoje_enviadas: 6, hoje_recebidas: 5, conversas: 11, novas: 4, disparos: 0, ultima: new Date(Date.now() - 40 * 60000).toISOString() } }
// 5.62.0 (373): o freio de cada número (abordagens novas hoje, teto do dia e se o WhatsApp está recusando)
const DEMO_FREIO = { 'mimo-disparo': { novas_hoje: 12, teto: 30, teto_automatico: true, dias: 9, recusando: false }, 'mimo-disparo-2': { novas_hoje: 10, teto: 10, teto_automatico: true, dias: 2, recusando: true, ultima_recusa_em: new Date(Date.now() - 14 * 60000).toISOString() } }
import { faltam, ateQuando, prazoDaRestricao } from '../../../lib/restricao'
const n0 = (v) => Number(v ?? 0)
const nf = (v) => n0(v).toLocaleString('pt-BR')

export default function NumerosDeVendas({ onConfigurar, periodo = 7 }) {
  const [chips, setChips] = useState(null)
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState('')
  const [pares, setPares] = useState({})
  // 5.44 (358): o movimento de cada chip no período escolhido no topo
  const [uso, setUso] = useState(null)
  const [semUso, setSemUso] = useState(false)
  const lerUso = useCallback(async () => {
    if (isDemo) { setUso(DEMO_USO); return }
    const { data, error } = await supabase.rpc('comercial_numeros_uso', { dias_: periodo })
    if (!vivo.current) return
    if (error) { setSemUso(true); return }
    const chips = { ...(data?.chips ?? {}) }
    if (data?.instancia_comercial && chips[data.instancia_comercial]) chips.comercial = chips[data.instancia_comercial]
    setSemUso(false); setUso(chips)
  }, [periodo])
  useEffect(() => { lerUso(); const t = setInterval(() => { if (document.visibilityState === 'visible') lerUso() }, 30000); return () => clearInterval(t) }, [lerUso])
  const [freio, setFreio] = useState(null)
  const lerFreio = useCallback(async () => {
    if (isDemo) { setFreio(DEMO_FREIO); return }
    const { data, error } = await supabase.rpc('abordagem_chips_situacao')
    if (!vivo.current || error || !Array.isArray(data)) return   // banco sem a 373: o cartão fica como era
    setFreio(Object.fromEntries(data.map((x) => [x.instancia, x])))
  }, [])
  useEffect(() => { lerFreio(); const t = setInterval(() => { if (document.visibilityState === 'visible') lerFreio() }, 30000); return () => clearInterval(t) }, [lerFreio])
  // 5.63.0 (374): "restrito até": o prazo que aparece no aviso do WhatsApp do chip, copiado por quem viu
  const [marcando, setMarcando] = useState(null)   // { id, dias, horas, min }
  const marcarRestricao = async (n, ate) => {
    if (isDemo) { setFreio((f) => ({ ...f, [n.id]: { ...f[n.id], restrito_ate: ate } })); setMarcando(null); return }
    const { error } = await supabase.rpc('disparo_numero_restrito', { instancia_: n.id, ate_: ate })
    if (error) setErro(/disparo_numero_restrito|schema cache/i.test(error.message ?? '') ? 'Marcar a restrição precisa da migração 374: rode o bat B.' : `Não deu para marcar: ${error.message}`)
    else { setErro(''); setMarcando(null); lerFreio() }
  }
  const mudarTeto = async (n, valor) => {
    const v = String(valor ?? '').trim() === '' ? null : Number(valor)
    if (v !== null && (!Number.isInteger(v) || v < 1 || v > 500)) { setErro('O teto vai de 1 a 500 abordagens novas por dia.'); return }
    if (isDemo) return
    const { error } = await supabase.rpc('disparo_numero_teto', { instancia_: n.id, teto_: v })
    if (error) setErro(`Não deu para mudar o teto: ${error.message}`); else { setErro(''); lerFreio() }
  }
  // 5.44: cadastrar um chip de abordagem novo daqui (antes só dava para conectar os que já existiam)
  const [abrir, setAbrir] = useState(false)
  const [novo, setNovo] = useState({ rotulo: '', numero: '' })
  const vivo = useRef(true)
  useEffect(() => { vivo.current = true; return () => { vivo.current = false } }, [])

  const ler = useCallback(async () => {
    if (isDemo) { setChips(DEMO); return }
    const [a, c] = await Promise.allSettled([disparo('estado'), chamar('comercial', { acao: 'estado' })])
    if (!vivo.current) return
    const lista = []
    if (a.status === 'fulfilled') for (const n of a.value?.numeros ?? []) if (n.tipo === 'chip') lista.push({ id: n.instancia, tipo: 'abordagem', nome: n.rotulo || n.instancia, papel: 'Abordagem (Copiloto)', numero: n.numero, estado: n.estado })
    if (c.status === 'fulfilled') lista.push({ id: 'comercial', tipo: 'comercial', nome: 'Assistente comercial', papel: 'Atende quem chama o comercial', numero: c.value?.numero ?? null, estado: c.value?.estado ?? 'desconhecido' })
    const falhas = [a, c].filter((x) => x.status === 'rejected').map((x) => x.reason?.message).filter(Boolean)
    if (falhas.length) setErro(`Não deu para conferir os chips agora: ${falhas.join(' · ')}`)
    // 5.45: se uma das leituras falhou (banco lento), os chips dela que já estavam na tela continuam
    setChips((antes) => { const veio = new Set(lista.map((n) => n.tipo)); return [...lista, ...(antes ?? []).filter((n) => !veio.has(n.tipo) && ((n.tipo === 'abordagem' && a.status === 'rejected') || (n.tipo === 'comercial' && c.status === 'rejected')))] })
  }, [])
  useEffect(() => { ler() }, [ler])
  // 5.57: a foto de perfil de cada chip conectado
  const { perfis, trocou } = usePerfisDosChips((chips ?? []).filter((n) => n.estado === 'open').map((n) => n.id))
  const pareando = Object.keys(pares).length > 0
  useEffect(() => { if (!pareando) return; const t = setInterval(ler, 6000); return () => clearInterval(t) }, [pareando, ler])
  useEffect(() => { if (!chips) return; setPares((p) => { const q = { ...p }; let mudou = false; for (const n of chips) if (n.estado === 'open' && q[n.id]) { delete q[n.id]; mudou = true } return mudou ? q : p }) }, [chips])

  // 5.90.3: "Conectar" com um código ainda na tela = o código não pareou: o servidor apaga a conexão e cria outra
  const pedirConexao = (n) => (isDemo ? Promise.resolve({ pairingCode: 'ABCD-1234' })
    : n.tipo === 'comercial' ? chamar('comercial', { acao: 'conectar', novo: !!pares[n.id] })
      : disparo('conectar', { instancia: n.id, rotulo: n.nome, numero: n.numero ?? '', novo: !!pares[n.id] }))
  async function conectar(lista, marca) {
    setOcupado(marca); setErro('')
    const r = await Promise.all(lista.map(async (n) => { try { return [n.id, await pedirConexao(n)] } catch (e) { return [n.id, { erro: e.message }] } }))
    if (!vivo.current) return
    setPares((p) => ({ ...p, ...Object.fromEntries(r.filter(([, x]) => x?.estado !== 'open')) })); setOcupado('')
    const falhou = r.filter(([, x]) => x?.erro && !x.qr && !x.pairingCode).map(([id, x]) => `${lista.find((n) => n.id === id)?.nome ?? id}: ${x.erro}`)
    if (falhou.length) setErro(`Não deu para conectar. ${falhou.join(' · ')}`)
    ler()
  }
  async function desconectar(n) {
    if (!window.confirm(`Desconectar o ${n.nome}? Ele para de mandar e receber por aqui até conectar de novo.`)) return
    setOcupado('d:' + n.id); setErro('')
    try { if (!isDemo) await (n.tipo === 'comercial' ? chamar('comercial', { acao: 'desconectar' }) : disparo('desconectar', { instancia: n.id })); await ler() }
    catch (e) { setErro(e.message) } finally { if (vivo.current) setOcupado('') }
  }

  async function adicionar(e) {
    e.preventDefault()
    const numero = novo.numero.replace(/\D/g, '')
    if (!telValido(numero)) return
    setOcupado('novo'); setErro('')
    try {
      const r = isDemo ? { instancia: 'mimo-disparo-9', pairingCode: 'ABCD-1234' } : await disparo('conectar', { rotulo: novo.rotulo.trim() || `Chip ${(chips ?? []).filter((n) => n.tipo === 'abordagem').length + 1}`, numero })
      if (!vivo.current) return
      if (r?.instancia && r.estado !== 'open') setPares((p) => ({ ...p, [r.instancia]: r }))
      setNovo({ rotulo: '', numero: '' }); setAbrir(false); await ler()
    } catch (e2) { if (vivo.current) setErro(`Não deu para adicionar o chip: ${e2.message}`) } finally { if (vivo.current) setOcupado('') }
  }
  async function remover(n) {
    if (!window.confirm(`Remover o ${n.nome}? O WhatsApp dele é desconectado daqui e o chip sai da lista. As conversas que já existem continuam guardadas.`)) return
    setOcupado('r:' + n.id); setErro('')
    try { if (!isDemo) await disparo('remover', { instancia: n.id }); await ler() }
    catch (e) { setErro(e.message) } finally { if (vivo.current) setOcupado('') }
  }

  if (!chips) return null
  const fora = chips.filter((n) => n.estado !== 'open' && n.numero)
  return (
    <section className="pg-nums" data-teste="numeros-de-vendas">
      <header className="pg-nums-topo">
        <div>
          <b>Números de vendas</b>
          <small>Os chips que a equipe usa para falar com os salões: os da abordagem (Copiloto) e o da assistente comercial.</small>
        </div>
        <div className="pg-nums-acoes">
          {fora.length > 1 && <button type="button" className="btn btn-primary pg-nums-btn" onClick={() => conectar(fora, 'todos')} disabled={!!ocupado}>{ocupado === 'todos' ? <LoaderCircle size={14} className="girando" /> : <Plug size={14} />} Conectar todos ({fora.length})</button>}
          <button type="button" className="btn btn-ghost btn-mini" onClick={() => setAbrir((v) => !v)} disabled={!!ocupado} data-teste="vendas-adicionar"><Plus size={14} /> Adicionar chip</button>
          <button type="button" className="plat-link" onClick={ler}><RefreshCw size={13} /> Conferir</button>
        </div>
      </header>
      {erro && <p className="pg-nums-erro"><TriangleAlert size={14} /> {erro}</p>}
      {abrir && (
        <form className="pg-nums-novo pg-nums-novo-2" onSubmit={adicionar} data-teste="vendas-novo">
          <label>Nome do chip <input value={novo.rotulo} maxLength={40} onChange={(e) => setNovo((v) => ({ ...v, rotulo: e.target.value }))} placeholder="Ex.: Chip da Maria" autoFocus /></label>
          <label>WhatsApp do chip, com DDI e DDD <input inputMode="numeric" value={novo.numero} onChange={(e) => setNovo((v) => ({ ...v, numero: e.target.value }))} placeholder="55 13 99999-0000" /></label>
          <button className="btn btn-primary pg-nums-btn" disabled={!!ocupado || !telValido(novo.numero.replace(/\D/g, ''))}>{ocupado === 'novo' ? <LoaderCircle size={14} className="girando" /> : <Plus size={14} />} Adicionar e conectar</button>
          <small>Este é um chip de abordagem (o que o Copiloto usa para falar com os salões). Ao adicionar, aparece o código para parear com o celular do chip. O número da assistente comercial se define em Configurar.</small>
        </form>
      )}
      {Object.entries(pares).filter(([id]) => !chips.some((n) => n.id === id)).map(([id, par]) => (
        <div key={id} className="pg-num-par pg-num-par-solto" data-teste="pareamento-solto">
          <b>Pareie o chip novo</b>
          {par.qr && <img src={par.qr} alt="QR code do chip novo" width={180} height={180} />}
          {par.pairingCode && <p>No celular do chip: WhatsApp → Aparelhos conectados → Conectar aparelho → Conectar com número de telefone → <code>{par.pairingCode}</code></p>}
          {!par.qr && !par.pairingCode && <p className="pg-nums-erro">{par.erro || 'A Evolution não devolveu QR nem código. Toque em Conferir e depois em Conectar no cartão do chip.'}</p>}
        </div>
      ))}
      {semUso && <p className="pg-nums-vazio">O movimento de cada chip (mensagens enviadas e recebidas) aparece depois da migração 358: rode o bat B.</p>}
      {chips.length === 0 && !erro && <p className="pg-nums-vazio">Nenhum chip de vendas cadastrado ainda.</p>}
      <div className="pg-nums-lista">
        {chips.map((n) => {
          const [rotulo, cor] = ESTADO_NUMERO[n.estado] ?? ESTADO_NUMERO.desconhecido
          const par = pares[n.id]
          return (
            <article key={n.id} className="pg-num" data-teste="chip-de-vendas">
              <div className="pg-num-topo">
                <FotoDoChip instancia={n.id} perfil={perfis[n.id]} conectado={n.estado === 'open'} nome={n.nome} onTrocou={trocou} />
                <span className={'pg-wa-luz ' + cor} aria-hidden="true" />
                <div className="pg-num-quem"><b>{n.nome}</b><small>{n.numero ? tel(n.numero) : 'sem número salvo'} · {rotulo}</small>{perfis[n.id]?.nome && <small className="pg-num-perfil">no WhatsApp: {perfis[n.id].nome}</small>}</div>
              </div>
              {n.tipo === 'abordagem' && freio?.[n.id] && (() => { const f = freio[n.id]; const cheio = n0(f.novas_hoje) >= n0(f.teto); return (
                <div className="pg-num-freio" data-teste="chip-freio">
                  <div className="pg-num-barra" role="img" aria-label={`${f.novas_hoje} de ${f.teto} abordagens novas hoje`}><i style={{ width: Math.min(100, Math.round((n0(f.novas_hoje) / Math.max(1, n0(f.teto))) * 100)) + '%' }} className={cheio ? 'cheio' : ''} /></div>
                  <small><b>{nf(f.novas_hoje)}</b> de <input className="pg-num-teto" type="number" min={1} max={500} key={n.id + ':' + f.teto + ':' + f.teto_automatico} defaultValue={f.teto_automatico ? '' : f.teto} placeholder={String(f.teto)} aria-label="Teto de abordagens novas por dia (vazio = automático)" disabled={!!ocupado}
                    onBlur={(e) => { const v = e.target.value.trim(); if ((v === '' && !f.teto_automatico) || (v !== '' && Number(v) !== f.teto)) mudarTeto(n, v) }} /> abordagens novas hoje{cheio ? ' · no teto' : ''}</small>
                  <small className="muted">{f.teto_automatico ? `Teto automático: número no dia ${f.dias} de uso (sobe aos poucos até 40). Digite um valor para fixar.` : 'Teto fixado por você. Apague o valor para voltar ao automático.'}</small>
                  {f.restrito_ate
                    ? <small className="pg-num-recusa" role="alert" data-teste="chip-restrito"><b>Restrito pelo WhatsApp até {ateQuando(f.restrito_ate)}</b> (faltam {faltam(f.restrito_ate)}). Abordagens novas por este número ficam pausadas até lá; quem já está em conversa pode ser respondido. <button type="button" className="pa-link" onClick={() => marcarRestricao(n, null)} disabled={!!ocupado}>Já liberou: tirar a marca</button></small>
                    : marcando?.id === n.id
                      ? <form className="pg-num-marcar" onSubmit={(e) => { e.preventDefault(); const ate = prazoDaRestricao(marcando); if (!ate) { setErro('Diga quanto falta para a restrição acabar (até 30 dias).'); return } marcarRestricao(n, ate) }} data-teste="chip-marcar-form">
                          <small>Quanto falta, como aparece no aviso do WhatsApp do chip:</small>
                          <span><input type="number" min={0} max={30} placeholder="0" aria-label="Dias que faltam" value={marcando.dias} onChange={(e) => setMarcando((m) => ({ ...m, dias: e.target.value }))} /> d <input type="number" min={0} max={23} placeholder="0" aria-label="Horas que faltam" value={marcando.horas} onChange={(e) => setMarcando((m) => ({ ...m, horas: e.target.value }))} autoFocus /> h <input type="number" min={0} max={59} placeholder="0" aria-label="Minutos que faltam" value={marcando.min} onChange={(e) => setMarcando((m) => ({ ...m, min: e.target.value }))} /> min</span>
                          <span><button type="submit" className="btn btn-primary btn-mini" disabled={!!ocupado}>Marcar</button> <button type="button" className="btn btn-ghost btn-mini" onClick={() => setMarcando(null)}>Cancelar</button></span>
                        </form>
                      : <button type="button" className="pa-link pg-num-marcar-abrir" onClick={() => setMarcando({ id: n.id, dias: '', horas: '', min: '' })} data-teste="chip-marcar">O WhatsApp restringiu este número? Marcar até quando</button>}
                  {f.recusando && !f.restrito_ate && <small className="pg-num-recusa" role="alert" data-teste="chip-recusando">O WhatsApp recusou mensagens deste número {f.ultima_recusa_em ? haQuanto(f.ultima_recusa_em) : 'há pouco'}: conta restrita nos aparelhos conectados. Abordagens novas por ele ficam pausadas por 1 hora desde a última recusa. Veja o prazo no WhatsApp do chip.</small>}
                </div>
              ) })()}
              <div className="pg-num-uso">
                <small className="muted">{n.papel}</small>
                {(() => { const u = uso?.[n.id]; if (semUso) return null; return (
                  <div className="pg-num-movimento" data-teste="chip-uso">
                    <span><b>{nf(u?.enviadas)}</b> enviadas</span>
                    <span><b>{nf(u?.recebidas)}</b> recebidas</span>
                    <span><b>{nf(u?.conversas)}</b> {n0(u?.conversas) === 1 ? 'conversa' : 'conversas'}</span>
                    <small>{periodo === 1 ? 'hoje' : `em ${periodo} dias`}{n0(u?.novas) ? ` · ${nf(u.novas)} ${n0(u.novas) === 1 ? 'conversa nova' : 'conversas novas'}` : ''}{n0(u?.disparos) ? ` · ${nf(u.disparos)} disparos` : ''}</small>
                    {periodo !== 1 && <small>hoje: {nf(u?.hoje_enviadas)} enviadas · {nf(u?.hoje_recebidas)} recebidas</small>}
                    <small>{u?.ultima ? `última mensagem ${haQuanto(u.ultima)}` : 'sem mensagens no período'}</small>
                  </div>
                ) })()}
              </div>
              <div className="pg-num-botoes">
                {n.estado !== 'open'
                  ? <button type="button" className="btn btn-primary pg-nums-btn" onClick={() => conectar([n], 'c:' + n.id)} disabled={!!ocupado || !n.numero} title={n.numero ? undefined : 'Defina o número antes de conectar'}>{ocupado === 'c:' + n.id ? <LoaderCircle size={14} className="girando" /> : <Plug size={14} />} Conectar</button>
                  : <button type="button" className="btn btn-ghost btn-mini" onClick={() => desconectar(n)} disabled={!!ocupado}><Unplug size={14} /> Desconectar</button>}
                {n.tipo === 'abordagem' && <button type="button" className="btn btn-ghost btn-mini pg-num-remover" onClick={() => remover(n)} disabled={!!ocupado} aria-label={`Remover o ${n.nome}`} title="Remover este chip"><Trash2 size={14} /></button>}
                {n.tipo === 'comercial' && onConfigurar && <button type="button" className="btn btn-ghost btn-mini" onClick={onConfigurar} title="O número e as regras da assistente ficam em Configurar"><SlidersHorizontal size={14} /> {n.numero ? 'Configurar' : 'Definir o número'}</button>}
              </div>
              {par && n.estado !== 'open' && (
                <div className="pg-num-par">
                  {par.qr && <img src={par.qr} alt={'QR code do ' + n.nome} width={180} height={180} />}
                  {par.pairingCode && <p>No celular do chip: Aparelhos conectados → Conectar com número de telefone → <code>{par.pairingCode}</code></p>}
                  {!par.qr && !par.pairingCode && <p className="pg-nums-erro">{par.erro || 'A Evolution não devolveu QR nem código.'}</p>}
                </div>
              )}
            </article>
          )
        })}
      </div>
    </section>
  )
}
