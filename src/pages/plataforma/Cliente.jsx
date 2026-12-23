import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import Shell from '../../components/plataforma/Shell'
import { Kpi, Pilula, Vazio, Iniciais } from '../../components/plataforma/Pecas'
import { supabase } from '../../lib/supabase'
import { useDialogo } from '../../context/DialogoContext'
import { linkDaCliente, tipoDaMensagem, dia, reaisRedondo, nota1, appDaCliente, acessoDaConta } from '../../lib/clientesNaPlataforma'
import AbaCadastro from '../../components/plataforma/cliente/AbaCadastro'
import AbaLinhaDoTempo from '../../components/plataforma/cliente/AbaLinhaDoTempo'
import AbaAgendamentos from '../../components/plataforma/cliente/AbaAgendamentos'
import AbaMensagens from '../../components/plataforma/cliente/AbaMensagens'
import AbaPagamentos from '../../components/plataforma/cliente/AbaPagamentos'
import AbaAvaliacoes from '../../components/plataforma/cliente/AbaAvaliacoes'
import AbaSaloes from '../../components/plataforma/cliente/AbaSaloes'
import CorrigirDados from '../../components/plataforma/cliente/CorrigirDados'
import { ArrowLeft, Phone, Mail, Store, CalendarCheck, CalendarClock, UserX, Ban, Wallet, Smartphone, NotebookPen, MessageCircle, Star, UserCheck } from 'lucide-react'
import '../../plataforma-clientes.css'

const SEM_BANCO = 'Não deu certo. Se as migrações 438 a 440 ainda não foram aplicadas, rode a opção B.'

// A ficha completa da cliente na Plataforma. 5.128.0 (436): cadastro, agendamentos, mensagens e salões.
// 5.129.0 (437): avaliações. 5.130.0 (438 a 440): linha do tempo, pagamentos, a conversa inteira, retornos e
// fila de espera, ações de suporte (corrigir, juntar cadastros, avisos, reenviar) e o registro de quem consultou.
// Vale para quem tem conta no app (tipo "conta") e para quem o salão cadastrou sem conta (tipo "ficha").
export default function Cliente() {
  const { tipo, id } = useParams()
  return <Ficha key={tipo + id} tipo={tipo} id={id} />   // trocar de cliente recomeça a tela do zero
}

function Ficha({ tipo, id }) {
  const navigate = useNavigate()
  const { confirmar, avisar } = useDialogo()
  const [d, setD] = useState(undefined)
  const [erro, setErro] = useState(false)
  const [aba, setAba] = useState('cadastro')
  const [corrigindo, setCorrigindo] = useState(false)
  const [feito, setFeito] = useState('')

  const carregar = useCallback(() => supabase.rpc('plataforma_cliente', { tipo_: tipo, id_: id })
    .then(({ data, error }) => { setErro(Boolean(error)); setD(error ? null : data) }, () => { setErro(true); setD(null) }), [tipo, id])
  useEffect(() => { carregar() }, [carregar])
  useEffect(() => { if (!feito) return undefined; const t = setTimeout(() => setFeito(''), 5000); return () => clearTimeout(t) }, [feito])

  const voltar = <Link className="plat-link plat-cli-voltar" to="/plataforma/clientes"><ArrowLeft size={15} /> Todas as clientes</Link>
  if (!d) return <Shell>{voltar}<Vazio>{d === undefined ? 'Carregando a ficha…' : erro ? 'Não foi possível abrir a ficha. Se a migração 436 ainda não foi aplicada, rode a opção B.' : 'Cliente não encontrada. Pode ter sido apagada.'}</Vazio></Shell>

  const c = d.cadastro, r = d.resumo ?? {}, conta = c.tipo === 'conta'
  const futuros = d.agendamentos.filter((a) => a.futuro).reverse()
  const falhas = d.mensagens.filter((m) => m.status === 'falhou').length
  const avs = Array.isArray(d.avaliacoes) ? d.avaliacoes : null
  const baixas = (avs ?? []).filter((a) => a.nota <= 2).length
  const pix = Array.isArray(d.pagamentos) ? d.pagamentos : null
  const pixParado = pix ? (d.pagamentos_resumo?.estorno_pendente ?? 0) : 0
  const conversa = d.mensagens_total + (d.recebidas_total ?? 0)
  const acesso = conta ? acessoDaConta({ logada: c.logada, aparelhos: c.aparelhos, vista_em: c.vista_em, ultimo_login: c.ultimo_acesso }) : null   // 443
  const app = conta && Array.isArray(c.app_loja) ? appDaCliente(c.app_loja.map((a) => a.plataforma), c.app) : null   // 442
  const zap = c.telefone && !c.sem_whatsapp ? 'https://wa.me/' + (String(c.telefone).replace(/\D/g, '').length <= 11 ? '55' : '') + String(c.telefone).replace(/\D/g, '') : null

  // uma ação: chama o banco, mostra o motivo quando ele recusa, e recarrega a ficha quando dá certo
  async function agir(rpc, args, ok) {
    const { data, error } = await supabase.rpc(rpc, args)
    if (error) { await avisar({ titulo: 'Não deu certo', texto: SEM_BANCO }); return null }
    if (data && data.ok === false) { await avisar({ titulo: 'Não foi feito', texto: data.motivo || 'O banco recusou.' }); return null }
    if (ok) setFeito(ok)
    await carregar()
    return data ?? {}
  }
  const acoes = {
    corrigir: () => setCorrigindo(true),
    avisos: async (qual, liga) => {
      const NOME = { lembretes: 'os lembretes e avisos do horário', emails: 'os e-mails', ofertas: 'as ofertas e novidades', whatsapp: 'o WhatsApp do salão para este telefone' }
      const sim = await confirmar({ titulo: `${liga ? 'Ligar' : 'Desligar'} ${NOME[qual]}?`, ok: liga ? 'Ligar' : 'Desligar', perigo: !liga,
        texto: liga ? 'Só ligue se ela pediu para voltar a receber. Fica registrado na ficha.' : qual === 'lembretes' ? 'Ela deixa de receber confirmação, lembrete de véspera e convite de retorno de todos os salões. Faça isso só a pedido dela. Fica registrado na ficha.' : qual === 'whatsapp' ? 'O salão deixa de mandar confirmação, lembrete e convite de retorno para ela. Fica registrado na ficha.' : 'Faça isso só a pedido dela. Fica registrado na ficha.' })
      if (sim) await agir('plataforma_cliente_avisos', { tipo_: c.tipo, id_: c.id, [qual]: liga }, liga ? 'Aviso ligado.' : 'Aviso desligado.')
    },
    juntar: async (m) => {
      const ficha = conta ? m : { id: c.id, nome: c.nome, salao: c.salao }, dona = conta ? { id: c.id, nome: c.nome } : m
      const sim = await confirmar({ titulo: 'Juntar os dois cadastros?', ok: 'Juntar',
        texto: `A ficha "${ficha.nome}", de ${ficha.salao}, passa a fazer parte da conta de ${dona.nome}: os horários marcados pelo salão aparecem no histórico da conta. Nada é apagado e dá para separar depois, na aba Salões. Só junte se tiver certeza de que é a mesma pessoa: o mesmo telefone pode ser de mãe e filha.` })
      if (!sim) return
      const ok = await agir('plataforma_cliente_juntar', { ficha_: ficha.id, conta_: dona.id }, 'Cadastros juntados.')
      if (ok && !conta) navigate(linkDaCliente('conta', dona.id), { replace: true })
    },
    separar: async (s) => {
      const sim = await confirmar({ titulo: 'Separar a ficha da conta?', ok: 'Separar', perigo: true,
        texto: `A ficha que ${s.nome} tem dela deixa de fazer parte desta conta e volta a aparecer sozinha em Clientes, como "sem conta". Os horários marcados pelo salão saem do histórico da conta. Nada é apagado.` })
      if (sim) await agir('plataforma_cliente_separar', { ficha_: s.ficha_id }, 'Ficha separada da conta.')
    },
    reenviar: async (m) => {
      const sim = await confirmar({ titulo: 'Reenviar esta mensagem?', ok: 'Reenviar',
        texto: `"${tipoDaMensagem(m.tipo)}" volta para a fila e sai de novo pelo WhatsApp de ${m.salao || 'MIMO'} em até um minuto. Se o motivo da falha continuar, ela falha de novo.` })
      if (sim) await agir('plataforma_mensagem_reenviar', { mensagem_: m.id, tipo_: c.tipo, id_: c.id }, 'Mensagem de volta na fila.')
    },
  }

  const ABAS = [['cadastro', 'Cadastro'], ['tempo', 'Linha do tempo'], ['agendamentos', `Agendamentos (${d.agendamentos_total})`], ['mensagens', `Mensagens (${conversa})`, falhas > 0 && `${falhas} não saíram`],
    ...(pix ? [['pagamentos', `Pagamentos (${pix.length})`, pixParado > 0 && 'estorno em andamento']] : []),
    ...(avs ? [['avaliacoes', `Avaliações (${d.avaliacoes_total})`, baixas > 0 && `${baixas} com nota baixa`]] : []), ['saloes', `Salões (${d.saloes.length})`]]

  return (
    <Shell>
      {voltar}
      <header className="plat-cli-topo" data-teste="cli-plat-ficha">
        <Iniciais nome={c.nome} />
        <div className="plat-cli-quem">
          <h1>{c.nome}</h1>
          <div className="plat-cli-selos">
            {conta ? <Pilula tom="menta"><UserCheck size={12} /> Com conta</Pilula> : <Pilula tom="roxo"><NotebookPen size={12} /> Sem conta · cadastrada pelo salão</Pilula>}
            {conta && app && <span title={app.tem ? 'Identificado em algum momento; não comprova que continua instalado.' : 'Ela entra pelo navegador, ou o app ainda não foi identificado.'}><Pilula tom={app.tem ? 'azul' : 'cinza'}><Smartphone size={12} /> {app.tem ? app.longo : 'Sem app identificado'}</Pilula></span>}
            {acesso && <span title={acesso.estado === 'logada' ? 'Com a conta aberta em algum aparelho. Não quer dizer que o app está aberto agora.' : ''}><Pilula tom={acesso.tom}>{acesso.rotulo.replace(/^./, (x) => x.toUpperCase())}{acesso.estado === 'logada' ? ` · ${acesso.detalhe}` : ''}</Pilula></span>}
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

      {feito && <p className="plat-cli-feito" role="status">{feito}</p>}
      {!conta && <p className="plat-cli-nota"><NotebookPen size={15} aria-hidden="true" /><span>Ela não tem conta no app: foi cadastrada pelo salão. Por isso aqui aparece só o que é de <strong>{c.salao}</strong>.</span></p>}

      <div className="plat-cli-numeros">
        <Kpi Icon={CalendarCheck} cor="menta" n={r.concluidos ?? 0} rotulo="atendimentos" sub={r.ultimo ? `último em ${dia(r.ultimo)}` : 'nenhum concluído'} />
        <Kpi Icon={CalendarClock} cor="rosa" n={r.proximos ?? 0} rotulo={r.proximos === 1 ? 'agendado' : 'agendados'} sub={futuros[0] ? `próximo em ${dia(futuros[0].data)}` : 'nada para a frente'} />
        <Kpi Icon={UserX} cor="carmim" n={r.faltas ?? 0} rotulo={r.faltas === 1 ? 'falta' : 'faltas'} sub="não apareceu" />
        <Kpi Icon={Ban} cor="ambar" n={r.cancelados ?? 0} rotulo={r.cancelados === 1 ? 'cancelamento' : 'cancelamentos'} sub="dela ou do salão" />
        <Kpi Icon={Wallet} cor="roxo" n={reaisRedondo(r.gasto_cents)} rotulo="em serviços" sub="soma dos concluídos" />
      </div>

      <div className="abas plat-abas plat-cli-abas">
        {ABAS.map(([k, rot, alerta]) => <button key={k} className={aba === k ? 'aba active' : 'aba'} onClick={() => setAba(k)} data-teste={'cli-plat-aba-' + k}>{rot}{alerta && <i className="plat-cli-alerta" title={alerta} />}</button>)}
      </div>

      {aba === 'cadastro' && <AbaCadastro d={d} acoes={acoes} />}
      {aba === 'tempo' && <AbaLinhaDoTempo d={d} />}
      {aba === 'agendamentos' && <AbaAgendamentos d={d} />}
      {aba === 'mensagens' && <AbaMensagens d={d} acoes={Array.isArray(d.acessos) ? acoes : null} />}
      {aba === 'pagamentos' && pix && <AbaPagamentos d={d} />}
      {aba === 'avaliacoes' && avs && <AbaAvaliacoes d={d} />}
      {aba === 'saloes' && <AbaSaloes d={d} acoes={acoes} />}
      {corrigindo && <CorrigirDados cadastro={c} onFechar={() => setCorrigindo(false)} onSalvo={() => { setCorrigindo(false); setFeito('Cadastro corrigido.'); carregar() }} />}
    </Shell>
  )
}
