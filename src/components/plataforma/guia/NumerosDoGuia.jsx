// 5.28 (353): os números de WhatsApp do guia. Cada contato fala sempre com o mesmo número; as conversas novas vão
// para o menos carregado. Aqui a equipe acrescenta números, vê quem está de pé e conecta todos de uma vez.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Plus, Plug, Unplug, RefreshCw, Trash2, Pause, Play, LoaderCircle, TriangleAlert } from 'lucide-react'
import { chamar } from '../../../lib/pagamento'
import { isDemo } from '../../../lib/supabase'
import { tel, telValido } from '../../../lib/guiaWa'
import FotoDoChip, { usePerfisDosChips } from './FotoDoChip'

const ESTADO = { open: ['Conectado', 'verde'], connecting: ['Aguardando leitura', 'ambar'], close: ['Desconectado', 'carmim'], caiu: ['Caiu', 'carmim'], nao_existe: ['Nunca conectado', 'cinza'], erro: ['Sem resposta', 'carmim'] }
const DEMO = [
  { instancia: 'mimo-guia', numero: '5513999990000', principal: true, ativo: true, limite_dia: 30, estado: 'open', novas_hoje: 22, recebidas_hoje: 41, contatos: 318 },
  { instancia: 'mimo-guia-2', numero: '5513999990002', principal: false, ativo: true, limite_dia: 30, estado: 'close', novas_hoje: 9, recebidas_hoje: 12, contatos: 57 },
]

export default function NumerosDoGuia() {
  const [numeros, setNumeros] = useState(null)
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState('')
  const [novo, setNovo] = useState('')
  const [abrir, setAbrir] = useState(false)
  const [pares, setPares] = useState({})   // instancia -> { qr, pairingCode, erro }
  const vivo = useRef(true)
  useEffect(() => { vivo.current = true; return () => { vivo.current = false } }, [])

  const ler = useCallback(async () => {
    if (isDemo) { setNumeros(DEMO); return }
    try { const r = await chamar('guia-whats', { acao: 'numeros' }); if (vivo.current) { setNumeros(r.numeros ?? []); setErro('') } }
    catch (e) { if (vivo.current) { setErro(e.message); setNumeros((n) => n ?? []) } }
  }, [])
  useEffect(() => { ler() }, [ler])
  // 5.57: a foto de perfil de cada número conectado
  const { perfis, trocou } = usePerfisDosChips((numeros ?? []).filter((n) => n.estado === 'open').map((n) => n.instancia))
  // enquanto houver um QR na tela, confere de tempos em tempos se o número já entrou
  const pareando = Object.keys(pares).length > 0
  useEffect(() => { if (!pareando) return; const t = setInterval(ler, 6000); return () => clearInterval(t) }, [pareando, ler])
  useEffect(() => { if (!numeros) return; setPares((p) => { const q = { ...p }; let mudou = false; for (const n of numeros) if (n.estado === 'open' && q[n.instancia]) { delete q[n.instancia]; mudou = true } return mudou ? q : p }) }, [numeros])

  async function agir(nome, corpo, depois) {
    setOcupado(nome); setErro('')
    try { const r = isDemo ? {} : await chamar('guia-whats', corpo); depois?.(r); await ler() } catch (e) { setErro(e.message) } finally { if (vivo.current) setOcupado('') }
  }
  const conectar = (n) => agir('c:' + n.instancia, { acao: 'conectar', instancia: n.instancia, novo: !!pares[n.instancia] }, (r) => { if (r?.estado !== 'open') setPares((p) => ({ ...p, [n.instancia]: r })) })
  async function conectarTodos() {
    setOcupado('todos'); setErro('')
    const fora = (numeros ?? []).filter((n) => n.estado !== 'open' && n.ativo)
    const r = await Promise.all(fora.map(async (n) => { try { return [n.instancia, isDemo ? { pairingCode: 'ABCD-1234' } : await chamar('guia-whats', { acao: 'conectar', instancia: n.instancia })] } catch (e) { return [n.instancia, { erro: e.message }] } }))
    if (!vivo.current) return
    setPares((p) => ({ ...p, ...Object.fromEntries(r.filter(([, x]) => x?.estado !== 'open')) })); setOcupado(''); ler()
  }
  const adicionar = (e) => { e.preventDefault(); agir('novo', { acao: 'numero_salvar', numero: { numero: novo.replace(/\D/g, '') } }, () => { setNovo(''); setAbrir(false) }) }

  if (!numeros) return null
  const fora = numeros.filter((n) => n.estado !== 'open' && n.ativo).length
  return (
    <section className="pg-nums" data-teste="wa-numeros-do-guia">
      <header className="pg-nums-topo">
        <div>
          <b>Números do guia</b>
          <small>Cada cliente e cada salão fala sempre com o mesmo número. As conversas novas vão para o que abriu menos conversas hoje.</small>
        </div>
        <div className="pg-nums-acoes">
          {fora > 0 && numeros.length > 1 && <button type="button" className="btn btn-primary pg-nums-btn" onClick={conectarTodos} disabled={!!ocupado} data-teste="wa-conectar-todos">{ocupado === 'todos' ? <LoaderCircle size={14} className="girando" /> : <Plug size={14} />} Conectar todos ({fora})</button>}
          <button type="button" className="btn btn-ghost btn-mini" onClick={() => setAbrir((v) => !v)} disabled={!!ocupado}><Plus size={14} /> Adicionar número</button>
          <button type="button" className="plat-link" onClick={ler}><RefreshCw size={13} /> Conferir</button>
        </div>
      </header>
      {erro && <p className="pg-nums-erro"><TriangleAlert size={14} /> {erro}</p>}
      {abrir && (
        <form className="pg-nums-novo" onSubmit={adicionar}>
          <label>WhatsApp do novo número, com DDI e DDD
            <input inputMode="numeric" placeholder="55 13 99999-0000" value={novo} onChange={(e) => setNovo(e.target.value)} autoFocus />
          </label>
          <button className="btn btn-primary pg-nums-btn" disabled={!!ocupado || !telValido(novo.replace(/\D/g, ''))}>Adicionar</button>
          <small>Depois de adicionar, conecte o número lendo o QR code com o celular do chip.</small>
        </form>
      )}
      <div className="pg-nums-lista">
        {numeros.map((n) => {
          const [rotulo, cor] = !n.ativo ? ['Pausado', 'cinza'] : ESTADO[n.estado] ?? ['Não conferido', 'cinza']
          const par = pares[n.instancia]
          const cheio = n.novas_hoje >= n.limite_dia
          return (
            <article key={n.instancia} className={'pg-num' + (n.ativo ? '' : ' pausado')} data-teste="wa-numero">
              <div className="pg-num-topo">
                <FotoDoChip instancia={n.instancia} perfil={perfis[n.instancia]} conectado={n.estado === 'open'} nome={n.numero ? tel(n.numero) : 'este número'} onTrocou={trocou} />
                <span className={'pg-wa-luz ' + cor} aria-hidden="true" />
                <div className="pg-num-quem"><b>{n.numero ? tel(n.numero) : 'sem número'}</b><small>{rotulo}{n.principal ? ' · principal' : ''}</small>{perfis[n.instancia]?.nome && <small className="pg-num-perfil">no WhatsApp: {perfis[n.instancia].nome}</small>}</div>
              </div>
              <div className="pg-num-uso">
                <div className="pg-num-barra" role="img" aria-label={`${n.novas_hoje} de ${n.limite_dia} conversas novas hoje`}><i style={{ width: Math.min(100, Math.round((n.novas_hoje / n.limite_dia) * 100)) + '%' }} className={cheio ? 'cheio' : ''} /></div>
                <small><b>{n.novas_hoje}</b> de <input className="pg-num-teto" type="number" min={1} max={500} defaultValue={n.limite_dia} aria-label="Teto de conversas novas por dia" disabled={!!ocupado}
                  onBlur={(e) => { const v = Number(e.target.value); if (v && v !== n.limite_dia) agir('t:' + n.instancia, { acao: 'numero_salvar', numero: { instancia: n.instancia, limite_dia: v } }) }} /> conversas novas hoje{cheio ? ' · no teto' : ''}</small>
                <small className="muted">{n.recebidas_hoje} pessoas escreveram hoje · {n.contatos} contatos no total</small>
              </div>
              <div className="pg-num-botoes">
                {n.estado !== 'open'
                  ? <button type="button" className="btn btn-primary pg-nums-btn" onClick={() => conectar(n)} disabled={!!ocupado || !n.numero}>{ocupado === 'c:' + n.instancia ? <LoaderCircle size={14} className="girando" /> : <Plug size={14} />} Conectar</button>
                  : <button type="button" className="btn btn-ghost btn-mini" onClick={() => agir('d:' + n.instancia, { acao: 'desconectar', instancia: n.instancia })} disabled={!!ocupado}><Unplug size={14} /> Desconectar</button>}
                <button type="button" className="btn btn-ghost btn-mini" onClick={() => agir('a:' + n.instancia, { acao: 'numero_salvar', numero: { instancia: n.instancia, ativo: !n.ativo } })} disabled={!!ocupado} title={n.ativo ? 'Para de receber conversas novas; as que já são dele continuam' : 'Volta a receber conversas novas'}>{n.ativo ? <><Pause size={14} /> Pausar</> : <><Play size={14} /> Retomar</>}</button>
                {!n.principal && <button type="button" className="btn btn-ghost btn-mini pg-num-remover" onClick={() => { if (window.confirm('Remover este número? Os contatos dele passam para os outros números na próxima mensagem.')) agir('r:' + n.instancia, { acao: 'numero_remover', instancia: n.instancia }) }} disabled={!!ocupado} aria-label="Remover número"><Trash2 size={14} /></button>}
              </div>
              {par && n.estado !== 'open' && (
                <div className="pg-num-par">
                  {par.qr && <img src={par.qr} alt={'QR code do número ' + tel(n.numero)} width={180} height={180} />}
                  {par.pairingCode && <p>Ou, no celular do chip: Aparelhos conectados → Conectar com número de telefone → <code>{par.pairingCode}</code></p>}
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
