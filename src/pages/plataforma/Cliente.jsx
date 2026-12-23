import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import Shell from '../../components/plataforma/Shell'
import { Kpi, Painel, Pilula, Vazio, Iniciais, haQuanto } from '../../components/plataforma/Pecas'
import { supabase } from '../../lib/supabase'
import { linkDaCliente, tipoDaMensagem, situacaoDoHorario, tomDoHorario, envioDaMensagem, dia, diaCurto, reais, reaisRedondo } from '../../lib/clientesNaPlataforma'
import { ArrowLeft, Phone, Mail, Store, CalendarCheck, CalendarClock, UserX, Ban, Wallet, Smartphone, NotebookPen, Check, X, MessageCircle, Users, ChevronDown, Star } from 'lucide-react'
import '../../plataforma-clientes.css'

const SISTEMA = { android: 'Android', ios: 'iPhone', web: 'Navegador' }
const COMO = { qr: 'QR code', link: 'link do salão', codigo: 'código do salão', cadastro: 'cadastro', guia: 'guia de salões' }
const nota1 = (n) => Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
function Estrelas({ nota, tamanho = 15 }) {
  return <span className="plat-cli-estrelas" role="img" aria-label={`${nota} de 5 estrelas`}>{[1, 2, 3, 4, 5].map((i) => <Star key={i} size={tamanho} className={i <= Math.round(nota) ? 'cheia' : ''} />)}</span>
}
const simNao = (v, sim, nao) => <span className={'plat-cli-simnao ' + (v ? 'sim' : 'nao')}>{v ? <Check size={14} /> : <X size={14} />} {v ? sim : nao}</span>

// A ficha completa da cliente na Plataforma (5.128.0, migração 436): cadastro, agendamentos de todos os salões,
// as mensagens que a MIMO mandou para ela e os salões que ela frequenta. Vale para quem tem conta no app
// (tipo "conta") e para quem o salão cadastrou só com nome e telefone (tipo "ficha").
export default function Cliente() {
  const { tipo, id } = useParams()
  return <Ficha key={tipo + id} tipo={tipo} id={id} />   // trocar de cliente recomeça a tela do zero
}

function Ficha({ tipo, id }) {
  const [d, setD] = useState(undefined)
  const [erro, setErro] = useState(false)
  const [aba, setAba] = useState('cadastro')
  const [aberta, setAberta] = useState(null)

  useEffect(() => {
    let vivo = true
    supabase.rpc('plataforma_cliente', { tipo_: tipo, id_: id })
      .then(({ data, error }) => { if (!vivo) return; setErro(Boolean(error)); setD(error ? null : data) }, () => { if (vivo) { setErro(true); setD(null) } })
    return () => { vivo = false }
  }, [tipo, id])

  const voltar = <Link className="plat-link plat-cli-voltar" to="/plataforma/clientes"><ArrowLeft size={15} /> Todas as clientes</Link>
  if (!d) return <Shell>{voltar}<Vazio>{d === undefined ? 'Carregando a ficha…' : erro ? 'Não foi possível abrir a ficha. Se a migração 436 ainda não foi aplicada, rode a opção B.' : 'Cliente não encontrada. Pode ter sido apagada.'}</Vazio></Shell>

  const c = d.cadastro, r = d.resumo ?? {}, conta = c.tipo === 'conta'
  const futuros = d.agendamentos.filter((a) => a.futuro).reverse()
  const passados = d.agendamentos.filter((a) => !a.futuro)
  const falhas = d.mensagens.filter((m) => m.status === 'falhou').length
  // 5.129.0 (migração 437): as avaliações que ela deu. Banco sem a 437 = a aba não aparece
  const avs = Array.isArray(d.avaliacoes) ? d.avaliacoes : null
  const baixas = (avs ?? []).filter((a) => a.nota <= 2).length
  const zap = c.telefone && !c.sem_whatsapp ? 'https://wa.me/' + (String(c.telefone).replace(/\D/g, '').length <= 11 ? '55' : '') + String(c.telefone).replace(/\D/g, '') : null

  const tabela = (lista) => (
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

  return (
    <Shell>
      {voltar}
      <header className="plat-cli-topo" data-teste="cli-plat-ficha">
        <Iniciais nome={c.nome} />
        <div className="plat-cli-quem">
          <h1>{c.nome}</h1>
          <div className="plat-cli-selos">
            {conta ? <Pilula tom="menta"><Smartphone size={12} /> Com conta no app</Pilula> : <Pilula tom="roxo"><NotebookPen size={12} /> Sem conta · cadastrada pelo salão</Pilula>}
            {c.de_teste && <Pilula tom="ambar">Conta de teste</Pilula>}
            {conta && c.papel !== 'cliente' && <Pilula>{c.papel}</Pilula>}
            {avs && d.avaliacoes_total > 0 && <button type="button" className="plat-cli-nota-topo" onClick={() => setAba('avaliacoes')} title="Ver as avaliações dela"><Star size={13} className="cheia" /> {nota1(d.nota_media)} · {d.avaliacoes_total} {d.avaliacoes_total === 1 ? 'avaliação' : 'avaliações'}</button>}
            <span className="muted">desde {dia(c.desde)}</span>
          </div>
          <div className="plat-cli-contatos">
            <span><Phone size={14} /> {c.telefone || 'sem telefone'}{c.sem_whatsapp && <em> · sem WhatsApp</em>}</span>
            {c.email && <span><Mail size={14} /> {c.email}</span>}
            {!conta && <span><Store size={14} /> <Link className="plat-link" to={'/plataforma/saloes/' + c.salao_id}>{c.salao}</Link></span>}
          </div>
        </div>
        {zap && <a className="btn btn-ghost plat-cli-zap" href={zap} target="_blank" rel="noreferrer"><MessageCircle size={16} /> Abrir no WhatsApp</a>}
      </header>

      {!conta && <p className="plat-cli-nota"><NotebookPen size={15} aria-hidden="true" /><span>Ela não tem conta no app: foi cadastrada pelo salão. Por isso aqui aparece só o que é de <strong>{c.salao}</strong>.</span></p>}

      <div className="plat-cli-numeros">
        <Kpi Icon={CalendarCheck} cor="menta" n={r.concluidos ?? 0} rotulo="atendimentos" sub={r.ultimo ? `último em ${dia(r.ultimo)}` : 'nenhum concluído'} />
        <Kpi Icon={CalendarClock} cor="rosa" n={r.proximos ?? 0} rotulo={r.proximos === 1 ? 'agendado' : 'agendados'} sub={futuros[0] ? `próximo em ${dia(futuros[0].data)}` : 'nada para a frente'} />
        <Kpi Icon={UserX} cor="carmim" n={r.faltas ?? 0} rotulo={r.faltas === 1 ? 'falta' : 'faltas'} sub="não apareceu" />
        <Kpi Icon={Ban} cor="ambar" n={r.cancelados ?? 0} rotulo={r.cancelados === 1 ? 'cancelamento' : 'cancelamentos'} sub="dela ou do salão" />
        <Kpi Icon={Wallet} cor="roxo" n={reaisRedondo(r.gasto_cents)} rotulo="em serviços" sub="soma dos concluídos" />
      </div>

      <div className="abas plat-abas plat-cli-abas">
        {[['cadastro', 'Cadastro'], ['agendamentos', `Agendamentos (${d.agendamentos_total})`], ['mensagens', `Mensagens (${d.mensagens_total})`], ...(avs ? [['avaliacoes', `Avaliações (${d.avaliacoes_total})`]] : []), ['saloes', `Salões (${d.saloes.length})`]].map(([k, rot]) => (
          <button key={k} className={aba === k ? 'aba active' : 'aba'} onClick={() => setAba(k)} data-teste={'cli-plat-aba-' + k}>{rot}{k === 'mensagens' && falhas > 0 && <i className="plat-cli-alerta" title={`${falhas} não saíram`} />}{k === 'avaliacoes' && baixas > 0 && <i className="plat-cli-alerta" title={`${baixas} com nota baixa`} />}</button>
        ))}
      </div>

      {aba === 'cadastro' && <div className="plat-cli-colunas">
        <Painel titulo="Dados do cadastro" sub={conta ? 'O que ela informou no app.' : 'O que o salão anotou na ficha.'}>
          <dl className="plat-ficha">
            <div><dt>Nome</dt><dd>{c.nome}</dd></div>
            <div><dt>Telefone</dt><dd>{c.telefone || '—'}{conta && c.telefone && <small className={'plat-cli-conf ' + (c.telefone_verificado ? 'sim' : 'nao')}>{c.telefone_verificado ? 'confirmado por código' : 'não confirmado'}</small>}{c.sem_whatsapp && <small className="plat-cli-conf nao">sem WhatsApp</small>}</dd></div>
            <div><dt>E-mail</dt><dd>{c.email || '—'}</dd></div>
            <div><dt>Nascimento</dt><dd>{c.nascimento ? dia(c.nascimento) : '—'}</dd></div>
            {conta ? <>
              <div><dt>Conta criada em</dt><dd>{dia(c.desde)}</dd></div>
              <div><dt>Último acesso</dt><dd>{c.ultimo_acesso ? `${dia(c.ultimo_acesso)} (${haQuanto(c.ultimo_acesso)})` : 'nunca entrou'}</dd></div>
              <div><dt>App instalado</dt><dd>{c.app?.length ? c.app.map((s) => SISTEMA[s] ?? s).join(' e ') : 'não identificado'}</dd></div>
              <div><dt>CPF</dt><dd>{c.cpf_informado ? 'informado (não é mostrado aqui)' : 'não informado'}</dd></div>
              <div><dt>Termos de uso</dt><dd>{c.termos_em ? `aceitos em ${dia(c.termos_em)}${c.termos_versao ? ` · versão ${c.termos_versao}` : ''}` : 'ainda não aceitou'}</dd></div>
            </> : <>
              <div><dt>Cidade</dt><dd>{c.cidade || '—'}</dd></div>
              <div><dt>Ficha criada em</dt><dd>{dia(c.desde)}</dd></div>
              <div><dt>Cadastrada por</dt><dd>{c.cadastrada_por || 'o salão'}</dd></div>
              <div><dt>Salão</dt><dd><Link className="plat-link" to={'/plataforma/saloes/' + c.salao_id}>{c.salao}</Link></dd></div>
            </>}
          </dl>
        </Painel>
        <div className="plat-cli-lado">
          {conta && <Painel titulo="Avisos que ela aceita" sub="O que ela deixou ligado no app.">
            <ul className="plat-cli-avisos">
              <li><span>Lembretes e avisos do horário</span>{simNao(c.aceita_lembretes, 'recebe', 'pediu para não receber')}</li>
              <li><span>E-mails</span>{simNao(c.aceita_email, 'recebe', 'não recebe')}</li>
              <li><span>Ofertas e novidades</span>{simNao(c.aceita_ofertas, 'aceitou', 'não aceitou')}</li>
            </ul>
          </Painel>}
          {d.mesmo_telefone.length > 0 && <Painel Icon={Users} titulo="Mesmo telefone em outro cadastro" sub="Pode ser a mesma pessoa.">
            <ul className="plat-cli-mesmo">
              {d.mesmo_telefone.map((m) => <li key={m.tipo + m.id}><Link className="plat-link" to={linkDaCliente(m.tipo, m.id)}><strong>{m.nome}</strong></Link><small className="muted">{m.tipo === 'conta' ? 'conta no app' : `ficha em ${m.salao}`}</small></li>)}
            </ul>
          </Painel>}
          {!conta && d.mesmo_telefone.length === 0 && <Painel titulo="Avisos" sub="Sem conta, ela não escolhe avisos no app."><p className="muted plat-cli-sem">Os avisos do horário vão pelo WhatsApp do salão{c.sem_whatsapp ? ', mas a ficha está marcada como sem WhatsApp: nada é enviado.' : ' para o telefone da ficha.'}</p></Painel>}
        </div>
      </div>}

      {aba === 'agendamentos' && <>
        <Painel titulo="Para a frente" sub={futuros.length ? `${futuros.length} ${futuros.length === 1 ? 'horário marcado' : 'horários marcados'}` : 'Nada marcado.'}>
          {futuros.length ? tabela(futuros) : <Vazio>Ela não tem horário marcado para a frente.</Vazio>}
        </Painel>
        <Painel titulo="Histórico" sub={passados.length ? `${passados.length} ${passados.length === 1 ? 'horário' : 'horários'}${r.primeiro ? ` · primeira vez em ${dia(r.primeiro)}` : ''}` : 'Ainda sem histórico.'}>
          {passados.length ? tabela(passados) : <Vazio>Nenhum horário no histórico.</Vazio>}
          {d.agendamentos_total > d.agendamentos.length && <p className="muted plat-cli-corte">Mostrando os {d.agendamentos.length} mais recentes de {d.agendamentos_total}.</p>}
        </Painel>
      </>}

      {aba === 'mensagens' && <Painel titulo="Mensagens que a MIMO mandou" sub={d.mensagens_total ? `${d.mensagens_total} no WhatsApp${falhas ? ` · ${falhas} não ${falhas === 1 ? 'saiu' : 'saíram'}` : ''}` : 'Nenhuma mensagem para ela.'}>
        {d.mensagens.length === 0 ? <Vazio>Nenhuma mensagem saiu para ela ainda.</Vazio> : <ul className="plat-cli-msgs">
          {d.mensagens.map((m) => { const [rot, tom] = envioDaMensagem(m.status); const ab = aberta === m.id; return (
            <li key={m.id} className={m.status === 'falhou' ? 'falhou' : ''}>
              <button type="button" onClick={() => setAberta(ab ? null : m.id)} aria-expanded={ab}>
                <span className="plat-cli-msg-quando"><strong>{dia(m.quando)}</strong><small className="muted">{new Date(m.quando).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</small></span>
                <span className="plat-cli-msg-o-que"><strong>{tipoDaMensagem(m.tipo)}</strong><small className="muted">{m.salao || 'MIMO'}</small></span>
                <Pilula tom={tom}>{rot}</Pilula>
                <ChevronDown size={16} className={'plat-cli-seta' + (ab ? ' aberta' : '')} />
              </button>
              {m.status === 'falhou' && m.erro && <p className="plat-cli-msg-erro">Motivo: {m.erro}</p>}
              {ab && <pre className="plat-cli-msg-corpo">{m.corpo}</pre>}
            </li>
          ) })}
        </ul>}
        {d.mensagens_total > d.mensagens.length && <p className="muted plat-cli-corte">Mostrando as {d.mensagens.length} mais recentes de {d.mensagens_total}.</p>}
      </Painel>}

      {aba === 'avaliacoes' && avs && (!conta ? <Painel titulo="Avaliações" sub="Só quem tem conta no app avalia."><Vazio>Ela não tem conta no app, então não recebe o convite para avaliar. O salão continua vendo as avaliações das outras clientes no painel dele.</Vazio></Painel> : <div className="plat-cli-colunas plat-cli-av">
        <Painel titulo="O que ela achou dos atendimentos" sub={d.avaliacoes_total ? `${d.avaliacoes_total} ${d.avaliacoes_total === 1 ? 'avaliação' : 'avaliações'}${baixas ? ` · ${baixas} com nota baixa` : ''}` : 'Ela ainda não avaliou nenhum atendimento.'}>
          {avs.length === 0 ? <Vazio>{d.avaliacoes_a_fazer > 0 ? `Ela foi convidada a avaliar ${d.avaliacoes_a_fazer} ${d.avaliacoes_a_fazer === 1 ? 'atendimento' : 'atendimentos'} e ainda não respondeu.` : 'Nenhuma avaliação por aqui ainda.'}</Vazio> : <ul className="plat-cli-avs">
            {avs.map((a) => (
              <li key={a.id} className={a.nota <= 2 ? 'baixa' : ''}>
                <div className="plat-cli-av-topo"><Estrelas nota={a.nota} /><strong>{a.nota === 5 ? 'Amou' : a.nota === 4 ? 'Gostou' : a.nota === 3 ? 'Achou regular' : a.nota === 2 ? 'Não gostou' : 'Detestou'}</strong><span className="muted">{dia(a.quando)}</span></div>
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
      </div>)}

      {aba === 'saloes' && <Painel titulo="Salões que ela frequenta" sub={d.saloes.length ? '' : 'Nenhum salão ainda.'}>
        {d.saloes.length === 0 ? <Vazio>Ela ainda não entrou na agenda de nenhum salão.</Vazio> : <ul className="plat-cli-saloes">
          {d.saloes.map((s) => (
            <li key={s.salao_id}>
              <div className="plat-cli-salao-nome"><Store size={16} /><Link className="plat-link" to={'/plataforma/saloes/' + s.salao_id}><strong>{s.nome}</strong></Link>
                {s.saiu_em ? <Pilula tom="cinza">saiu em {dia(s.saiu_em)}</Pilula> : s.vinculo_em ? <Pilula tom="menta">na agenda pelo app</Pilula> : <Pilula tom="roxo">só na ficha do salão</Pilula>}
              </div>
              <dl>
                <div><dt>Entrou</dt><dd>{s.vinculo_em ? `${dia(s.vinculo_em)}${s.como ? ` · ${COMO[s.como] ?? s.como}` : ''}` : s.ficha_id ? 'cadastrada pelo salão' : '—'}</dd></div>
                <div><dt>Atendimentos</dt><dd>{s.atendimentos}</dd></div>
                <div><dt>Último</dt><dd>{s.ultimo ? dia(s.ultimo) : '—'}</dd></div>
                <div><dt>Próximo</dt><dd>{s.proximo ? dia(s.proximo) : '—'}</dd></div>
              </dl>
            </li>
          ))}
        </ul>}
      </Painel>}
    </Shell>
  )
}
