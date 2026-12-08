// Comercial › Números (5.33): os chips de venda no mesmo lugar dos números do guia. São os chips da abordagem
// (os que o Copiloto usa para falar com os salões) e o chip da assistente comercial. Aqui só se vê o estado e se
// conecta ou desconecta; cadastrar um chip novo e a configuração de cada um continuam onde já estavam.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Plug, Unplug, RefreshCw, LoaderCircle, TriangleAlert } from 'lucide-react'
import { chamar } from '../../../lib/pagamento'
import { disparo, ESTADO_NUMERO } from '../../../lib/disparo'
import { isDemo } from '../../../lib/supabase'
import { tel } from '../../../lib/guiaWa'

const DEMO = [
  { id: 'mimo-disparo', tipo: 'abordagem', nome: 'Chip 1', papel: 'Abordagem (Copiloto)', numero: '5513990000001', estado: 'open' },
  { id: 'mimo-disparo-2', tipo: 'abordagem', nome: 'Chip 2', papel: 'Abordagem (Copiloto)', numero: '5513990000002', estado: 'close' },
  { id: 'comercial', tipo: 'comercial', nome: 'Assistente comercial', papel: 'Atende quem chama o comercial', numero: '5513990000003', estado: 'open' },
]

export default function NumerosDeVendas() {
  const [chips, setChips] = useState(null)
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState('')
  const [pares, setPares] = useState({})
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
    setErro(falhas.join(' · ')); setChips(lista)
  }, [])
  useEffect(() => { ler() }, [ler])
  const pareando = Object.keys(pares).length > 0
  useEffect(() => { if (!pareando) return; const t = setInterval(ler, 6000); return () => clearInterval(t) }, [pareando, ler])
  useEffect(() => { if (!chips) return; setPares((p) => { const q = { ...p }; let mudou = false; for (const n of chips) if (n.estado === 'open' && q[n.id]) { delete q[n.id]; mudou = true } return mudou ? q : p }) }, [chips])

  const pedirConexao = (n) => (isDemo ? Promise.resolve({ pairingCode: 'ABCD-1234' })
    : n.tipo === 'comercial' ? chamar('comercial', { acao: 'conectar' })
      : disparo('conectar', { instancia: n.id, rotulo: n.nome, numero: n.numero ?? '' }))
  async function conectar(lista, marca) {
    setOcupado(marca); setErro('')
    const r = await Promise.all(lista.map(async (n) => { try { return [n.id, await pedirConexao(n)] } catch (e) { return [n.id, { erro: e.message }] } }))
    if (!vivo.current) return
    setPares((p) => ({ ...p, ...Object.fromEntries(r.filter(([, x]) => x?.estado !== 'open')) })); setOcupado(''); ler()
  }
  async function desconectar(n) {
    if (!window.confirm(`Desconectar o ${n.nome}? Ele para de mandar e receber por aqui até conectar de novo.`)) return
    setOcupado('d:' + n.id); setErro('')
    try { if (!isDemo) await (n.tipo === 'comercial' ? chamar('comercial', { acao: 'desconectar' }) : disparo('desconectar', { instancia: n.id })); await ler() }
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
          <button type="button" className="plat-link" onClick={ler}><RefreshCw size={13} /> Conferir</button>
        </div>
      </header>
      {erro && <p className="pg-nums-erro"><TriangleAlert size={14} /> {erro}</p>}
      {chips.length === 0 && !erro && <p className="pg-nums-vazio">Nenhum chip de vendas cadastrado ainda.</p>}
      <div className="pg-nums-lista">
        {chips.map((n) => {
          const [rotulo, cor] = ESTADO_NUMERO[n.estado] ?? ESTADO_NUMERO.desconhecido
          const par = pares[n.id]
          return (
            <article key={n.id} className="pg-num" data-teste="chip-de-vendas">
              <div className="pg-num-topo">
                <span className={'pg-wa-luz ' + cor} aria-hidden="true" />
                <div className="pg-num-quem"><b>{n.nome}</b><small>{n.numero ? tel(n.numero) : 'sem número salvo'} · {rotulo}</small></div>
              </div>
              <div className="pg-num-uso"><small className="muted">{n.papel}</small></div>
              <div className="pg-num-botoes">
                {n.estado !== 'open'
                  ? <button type="button" className="btn btn-primary pg-nums-btn" onClick={() => conectar([n], 'c:' + n.id)} disabled={!!ocupado || (n.tipo === 'abordagem' && !n.numero)}>{ocupado === 'c:' + n.id ? <LoaderCircle size={14} className="girando" /> : <Plug size={14} />} Conectar</button>
                  : <button type="button" className="btn btn-ghost btn-mini" onClick={() => desconectar(n)} disabled={!!ocupado}><Unplug size={14} /> Desconectar</button>}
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
