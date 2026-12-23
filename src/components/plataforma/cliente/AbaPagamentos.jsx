import { Link } from 'react-router-dom'
import { Painel, Pilula, Vazio } from '../Pecas'
import { situacaoDoPix, dia, reais, hora } from '../../../lib/clientesNaPlataforma'

// Pagamentos: o sinal pelo Pix do app. O que ela pagou, o que voltou e o que está parado.
export default function AbaPagamentos({ d }) {
  const r = d.pagamentos_resumo ?? {}, lista = d.pagamentos ?? []
  return (
    <Painel titulo="Pix pelo app" sub={lista.length ? 'O sinal que ela pagou para garantir o horário.' : 'Ela nunca pagou sinal pelo Pix do app.'}>
      {lista.length === 0 ? <Vazio>Nenhum pagamento pelo app. O que ela paga direto no salão (dinheiro, cartão, Pix do salão) não passa pela MIMO e não aparece aqui.</Vazio> : <>
        <div className="plat-cli-pix-resumo">
          <div><small className="muted">Pagou</small><strong>{reais(r.pago_cents)}</strong></div>
          <div><small className="muted">Voltou para ela</small><strong>{reais(r.estornado_cents)}</strong></div>
          <div className={r.aguardando ? 'atencao' : ''}><small className="muted">Aguardando pagamento</small><strong>{r.aguardando ?? 0}</strong></div>
          <div className={r.estorno_pendente ? 'atencao' : ''}><small className="muted">Estorno em andamento</small><strong>{r.estorno_pendente ?? 0}</strong></div>
        </div>
        <div className="plat-tabela-wrap"><table className="plat-tabela plat-cli-horarios">
          <thead><tr><th>Gerado em</th><th>Referente a</th><th>Sinal</th><th>Situação</th></tr></thead>
          <tbody>{lista.map((p) => { const [rot, tom] = situacaoDoPix(p.status); return (
            <tr key={p.id}>
              <td><strong>{dia(p.criado_em)}</strong><small className="muted">{hora(p.criado_em)}</small></td>
              <td>{p.servico || 'Atendimento'}{p.atendimento && <small className="muted">horário de {dia(p.atendimento)}{p.hora ? ` às ${p.hora}` : ''}</small>}{p.salao && <small>{p.salao_id ? <Link className="plat-link" to={'/plataforma/saloes/' + p.salao_id}>{p.salao}</Link> : p.salao}</small>}</td>
              <td><strong>{reais(p.valor_cents)}</strong>{p.total_cents ? <small className="muted">de {reais(p.total_cents)}</small> : null}</td>
              <td><Pilula tom={tom}>{rot}</Pilula>
                {p.pago_em && <small className="muted">pago em {dia(p.pago_em)} às {hora(p.pago_em)}</small>}
                {p.estornado_em && <small className="muted">devolvido {reais(p.estorno_cents)} em {dia(p.estornado_em)}{p.motivo_estorno ? ` · ${p.motivo_estorno}` : ''}</small>}
                {p.status === 'aguardando' && p.expira_em && <small className="muted">vale até {dia(p.expira_em)} às {hora(p.expira_em)}</small>}
                {p.status === 'credito' && p.credito_ate && <small className="muted">crédito vale até {dia(p.credito_ate)}</small>}
                {p.erro && <small className="plat-cli-erro">{p.erro}</small>}
              </td>
            </tr>
          ) })}</tbody>
        </table></div>
      </>}
    </Painel>
  )
}
