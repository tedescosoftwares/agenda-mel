import { Link } from 'react-router-dom'
import { Painel, Vazio } from '../Pecas'
import { dia, nota1 } from '../../../lib/clientesNaPlataforma'
import { Estrelas } from './Pecinhas'
import { Star } from 'lucide-react'

const ACHOU = { 5: 'Amou', 4: 'Gostou', 3: 'Achou regular', 2: 'Não gostou', 1: 'Detestou' }

// Avaliações (5.129.0): o que ela achou de cada atendimento, a média e o que ficou sem resposta.
export default function AbaAvaliacoes({ d }) {
  const avs = d.avaliacoes ?? [], conta = d.cadastro.tipo === 'conta'
  const baixas = avs.filter((a) => a.nota <= 2).length
  if (!conta) return <Painel titulo="Avaliações" sub="Só quem tem conta no app avalia."><Vazio>Ela não tem conta no app, então não recebe o convite para avaliar. O salão continua vendo as avaliações das outras clientes no painel dele.</Vazio></Painel>
  return (
    <div className="plat-cli-colunas plat-cli-av">
      <Painel titulo="O que ela achou dos atendimentos" sub={d.avaliacoes_total ? `${d.avaliacoes_total} ${d.avaliacoes_total === 1 ? 'avaliação' : 'avaliações'}${baixas ? ` · ${baixas} com nota baixa` : ''}` : 'Ela ainda não avaliou nenhum atendimento.'}>
        {avs.length === 0 ? <Vazio>{d.avaliacoes_a_fazer > 0 ? `Ela foi convidada a avaliar ${d.avaliacoes_a_fazer} ${d.avaliacoes_a_fazer === 1 ? 'atendimento' : 'atendimentos'} e ainda não respondeu.` : 'Nenhuma avaliação por aqui ainda.'}</Vazio> : <ul className="plat-cli-avs">
          {avs.map((a) => (
            <li key={a.id} className={a.nota <= 2 ? 'baixa' : ''}>
              <div className="plat-cli-av-topo"><Estrelas nota={a.nota} /><strong>{ACHOU[a.nota]}</strong><span className="muted">{dia(a.quando)}</span></div>
              {a.comentario ? <blockquote>{a.comentario}</blockquote> : <p className="muted plat-cli-av-sem">Só a nota, sem comentário.</p>}
              <p className="plat-cli-av-de">{a.servico || 'Atendimento'}{a.profissional ? ` com ${a.profissional}` : ''}{a.atendimento ? ` em ${dia(a.atendimento)}` : ''} · {a.salao_id ? <Link className="plat-link" to={'/plataforma/saloes/' + a.salao_id}>{a.salao}</Link> : 'salão apagado'}</p>
            </li>
          ))}
        </ul>}
        {d.avaliacoes_total > avs.length && <p className="muted plat-cli-corte">Mostrando as {avs.length} mais recentes de {d.avaliacoes_total}.</p>}
      </Painel>
      <div className="plat-cli-lado">
        <Painel titulo="Resumo" sub="Todas as notas que ela já deu.">
          {d.avaliacoes_total > 0 ? <>
            <div className="plat-cli-av-media"><strong>{nota1(d.nota_media)}</strong><div><Estrelas nota={d.nota_media} tamanho={18} /><small className="muted">média de {d.avaliacoes_total} {d.avaliacoes_total === 1 ? 'avaliação' : 'avaliações'}</small></div></div>
            <ul className="plat-cli-av-barras">{[5, 4, 3, 2, 1].map((n) => { const q = Number(d.avaliacoes_por_nota?.[n] ?? 0); return <li key={n}><span>{n} <Star size={12} className="cheia" /></span><i><b className={n <= 2 ? 'baixa' : ''} style={{ width: `${Math.round((q / d.avaliacoes_total) * 100)}%` }} /></i><small className="muted">{q}</small></li> })}</ul>
          </> : <p className="muted plat-cli-sem">Sem notas ainda.</p>}
          {d.avaliacoes_a_fazer > 0 && d.avaliacoes_total > 0 && <p className="plat-cli-av-devendo">Foi convidada a avaliar mais {d.avaliacoes_a_fazer} {d.avaliacoes_a_fazer === 1 ? 'atendimento' : 'atendimentos'} e não respondeu.</p>}
        </Painel>
      </div>
    </div>
  )
}
