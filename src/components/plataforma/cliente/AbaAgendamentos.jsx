import { Link } from 'react-router-dom'
import { Painel, Pilula, Vazio } from '../Pecas'
import { situacaoDoHorario, tomDoHorario, dia, diaCurto, reais, tipoDoRetorno, situacaoDaFila } from '../../../lib/clientesNaPlataforma'
import { Hourglass, RefreshCw } from 'lucide-react'

function Tabela({ lista }) {
  return (
    <div className="plat-tabela-wrap"><table className="plat-tabela plat-cli-horarios">
      <thead><tr><th>Quando</th><th>Serviço</th><th>Profissional</th><th>Salão</th><th>Valor</th><th>Situação</th></tr></thead>
      <tbody>{lista.map((a) => (
        <tr key={a.id}>
          <td><strong>{diaCurto(a.data)}</strong><small className="muted">{a.hora} às {a.fim}</small></td>
          <td>{a.servico || 'Atendimento'}{a.remarcado && <small className="muted">foi remarcado</small>}</td>
          <td>{a.profissional || <span className="muted">—</span>}</td>
          <td><Link className="plat-link" to={'/plataforma/saloes/' + a.salao_id}>{a.salao}</Link></td>
          <td>{a.preco_cents ? reais(a.preco_cents) : <span className="muted">—</span>}</td>
          <td><Pilula tom={tomDoHorario(a.status)}>{situacaoDoHorario(a.status)}</Pilula>{a.status === 'cancelado' && (a.cancelado_por || a.motivo) && <small className="muted">{a.cancelado_por === 'cliente' ? 'pela cliente' : a.cancelado_por ? 'pelo salão' : ''}{a.motivo ? `${a.cancelado_por ? ' · ' : ''}${a.motivo}` : ''}</small>}</td>
        </tr>
      ))}</tbody>
    </table></div>
  )
}

// Agendamentos: o que está marcado, a fila de espera, o histórico e os convites de retorno.
export default function AbaAgendamentos({ d }) {
  const r = d.resumo ?? {}
  const futuros = d.agendamentos.filter((a) => a.futuro).reverse()
  const passados = d.agendamentos.filter((a) => !a.futuro)
  const fila = d.fila ?? [], retornos = d.retornos ?? []
  const esperando = fila.filter((f) => f.status === 'aguardando').length
  return <>
    <Painel titulo="Para a frente" sub={futuros.length ? `${futuros.length} ${futuros.length === 1 ? 'horário marcado' : 'horários marcados'}` : 'Nada marcado.'}>
      {futuros.length ? <Tabela lista={futuros} /> : <Vazio>Ela não tem horário marcado para a frente.</Vazio>}
    </Painel>
    {fila.length > 0 && <Painel Icon={Hourglass} titulo="Fila de espera" sub={esperando ? `Esperando vaga em ${esperando} ${esperando === 1 ? 'pedido' : 'pedidos'}.` : 'Nenhum pedido em aberto.'}>
      <ul className="plat-cli-linhas">{fila.map((f) => { const [rot, tom] = situacaoDaFila(f.status); return (
        <li key={f.id}><div><strong>{f.servico || 'Qualquer serviço'}{f.profissional ? ` com ${f.profissional}` : ''}</strong><small className="muted">{f.salao ? `${f.salao} · ` : ''}de {dia(f.de)} a {dia(f.ate)}, das {f.das} às {f.as_} · pediu em {dia(f.criada_em)}</small></div><Pilula tom={tom}>{rot}</Pilula></li>
      ) })}</ul>
    </Painel>}
    <Painel titulo="Histórico" sub={passados.length ? `${passados.length} ${passados.length === 1 ? 'horário' : 'horários'}${r.primeiro ? ` · primeira vez em ${dia(r.primeiro)}` : ''}` : 'Ainda sem histórico.'}>
      {passados.length ? <Tabela lista={passados} /> : <Vazio>Nenhum horário no histórico.</Vazio>}
      {d.agendamentos_total > d.agendamentos.length && <p className="muted plat-cli-corte">Mostrando os {d.agendamentos.length} mais recentes de {d.agendamentos_total}.</p>}
    </Painel>
    {retornos.length > 0 && <Painel Icon={RefreshCw} titulo="Retornos" sub="Quando ela foi chamada para voltar e quando marcou.">
      <ul className="plat-cli-linhas">{retornos.map((x) => (
        <li key={x.id}><div><strong>{tipoDoRetorno(x.tipo)}</strong><small className="muted">{[x.servico, x.salao].filter(Boolean).join(' · ')}</small></div><span className="muted">{dia(x.quando)}</span>{x.tipo === 'marcou' ? <Pilula tom="menta">voltou</Pilula> : <Pilula tom="cinza">convite</Pilula>}</li>
      ))}</ul>
    </Painel>}
  </>
}
