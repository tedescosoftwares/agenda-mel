import { useMemo, useState } from 'react'
import { Painel, Vazio } from '../Pecas'
import { linhaDoTempo, hora } from '../../../lib/clientesNaPlataforma'
import { CalendarPlus, CalendarCheck, UserX, Ban, Send, SendHorizontal, MessageSquareText, Star, QrCode, BadgeCheck, Undo2, RefreshCw, Hourglass, UserRound, ShieldCheck } from 'lucide-react'

const ICONE = { marcou: CalendarPlus, veio: CalendarCheck, faltou: UserX, cancelou: Ban, recebeu: Send, falhou: SendHorizontal, escreveu: MessageSquareText, avaliou: Star, 'avaliou-mal': Star,
  pix: QrCode, pagou: BadgeCheck, estorno: Undo2, retorno: RefreshCw, fila: Hourglass, cadastro: UserRound, equipe: ShieldCheck }
const GRUPOS = [['tudo', 'Tudo'], ['horarios', 'Horários', ['marcou', 'veio', 'faltou', 'cancelou', 'retorno', 'fila']], ['mensagens', 'Mensagens', ['recebeu', 'falhou', 'escreveu']],
  ['dinheiro', 'Pagamentos', ['pix', 'pagou', 'estorno']], ['equipe', 'Equipe MIMO', ['equipe']]]
const LIMITE = 120
const diaCheio = (iso) => new Date(iso).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })

// Linha do tempo: tudo o que aconteceu com ela, em ordem, do mais recente para o mais antigo.
export default function AbaLinhaDoTempo({ d }) {
  const [grupo, setGrupo] = useState('tudo')
  const [tudo, setTudo] = useState(false)
  const todos = useMemo(() => linhaDoTempo(d), [d])
  const tipos = GRUPOS.find(([k]) => k === grupo)?.[2]
  const vis = tipos ? todos.filter((e) => tipos.includes(e.tipo)) : todos
  const mostra = tudo ? vis : vis.slice(0, LIMITE)
  const dias = []
  for (const e of mostra) { const k = e.quando.slice(0, 10); const ult = dias[dias.length - 1]; if (ult && ult.k === k) ult.itens.push(e); else dias.push({ k, quando: e.quando, itens: [e] }) }
  return (
    <Painel titulo="Linha do tempo" sub={todos.length ? `${todos.length} ${todos.length === 1 ? 'acontecimento' : 'acontecimentos'}, do mais recente para o mais antigo.` : 'Nada aconteceu ainda.'}>
      <div className="plat-chips plat-cli-chips">
        {GRUPOS.map(([k, r, ts]) => { const n = ts ? todos.filter((e) => ts.includes(e.tipo)).length : todos.length; return <button key={k} className={'plat-chip' + (grupo === k ? ' ativo' : '')} onClick={() => setGrupo(k)}>{r} {n}</button> })}
      </div>
      {vis.length === 0 ? <Vazio>Nada por aqui.</Vazio> : <ol className="plat-cli-tempo">
        {dias.map((g) => <li key={g.k}>
          <h4>{diaCheio(g.quando)}</h4>
          <ul>{g.itens.map((e, i) => { const I = ICONE[e.tipo] ?? UserRound; return (
            <li key={i} className={'t-' + e.tipo}>
              <span className="plat-cli-tempo-ico"><I size={15} /></span>
              <time>{hora(e.quando)}</time>
              <div><strong>{e.titulo}</strong>{e.texto && <small className="muted">{e.texto}</small>}</div>
            </li>
          ) })}</ul>
        </li>)}
      </ol>}
      {vis.length > mostra.length && <button type="button" className="plat-link plat-cli-mais" onClick={() => setTudo(true)}>Mostrar os outros {vis.length - mostra.length}</button>}
      {(d.agendamentos_total > d.agendamentos.length || d.mensagens_total > d.mensagens.length) && <p className="muted plat-cli-corte">A linha do tempo usa os registros mais recentes de cada tipo. Histórico muito antigo pode não aparecer.</p>}
    </Painel>
  )
}
