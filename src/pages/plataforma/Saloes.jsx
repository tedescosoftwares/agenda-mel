import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import Shell from '../../components/plataforma/Shell'
import { Cabecalho, Kpi, Painel, Pilula, Vazio, Iniciais } from '../../components/plataforma/Pecas'
import { supabase } from '../../lib/supabase'
import { useDialogo } from '../../context/DialogoContext'
import { PredioIcon, UsersIcon, TeamIcon, CalendarIcon, SearchIcon, PulsoIcon, SetaIcon } from '../../components/icons'
import { User, MapPin, Pencil, Check as CheckIcon, BookOpen, Trash2 } from 'lucide-react'
import Portal from '../../components/Portal'
import ApagarModal from '../../components/plataforma/ApagarModal'
import Mensalidades from '../../components/plataforma/Mensalidades'
import WhatsappDoSalao from '../../components/plataforma/WhatsappDoSalao'
import { formatarCnpj, formatarCpf } from '../../lib/cnpj'
import { linkDaProfissional } from '../../lib/endereco'
import { chamar } from '../../lib/pagamento'
import { situacaoDe, FORA_DO_AR, haQuanto } from '../../lib/instanciaWhats'
import NovoCadastro from '../../components/plataforma/NovoCadastro'
import { Scissors, Users as UsersLucide, Clock, Image as ImageIcon, Send, Copy, LogIn } from 'lucide-react'
import { urlDoAmbiente } from '../../lib/ambiente'
import { useInstalacoesPro, IndicadorInstalacao } from '../../components/plataforma/InstalacoesPro'
import { CLIENTES_NA_PLATAFORMA, acessoDaConta } from '../../lib/clientesNaPlataforma'
import '../../plataforma-clientes.css'
import SinalPixPlataforma from '../../components/plataforma/SinalPixPlataforma'
import { PlanoDoSalao, CobrarVencidos, AvisosAutomaticos, HistoricoDeCobrancas, VENCIDAS } from '../../components/plataforma/CobrancaDosSaloes'
import { useTravas, SeloTravado, BotaoDaTrava, TravaNaFicha } from '../../components/plataforma/TravaDoSalao'
import QuedasDeWhats from '../../components/plataforma/QuedasDeWhats'
import TrocarEndereco from '../../components/plataforma/TrocarEndereco'
import EquipeDoSalao from '../../components/plataforma/EquipeDoSalao'
import ConfiguracaoDoSalao from '../../components/plataforma/ConfiguracaoDoSalao'

// Salões e autônomas: a lista de unidades com tamanho e ações, o
// checklist de implantação de quem ainda não começou, e o ranking do
// mês. "Implantação" é um salão que ainda não terminou de configurar (5.96.1).
export default function Saloes() {
  const navigate = useNavigate()
  const [q, setQ] = useSearchParams()
  const { confirmar, avisar } = useDialogo()
  const [lista, setLista] = useState(null)
  const instalacoes = useInstalacoesPro()
  const [busca, setBusca] = useState('')
  const [tipo, setTipo] = useState('todos')
  const [soAtivos, setSoAtivos] = useState(true)
  const [semAtendimento, setSemAtendimento] = useState(false)   // 3.84: os testes costumam ser os sem atendimento
  const [sel, setSel] = useState(() => new Set())
  const [apagar, setApagar] = useState(null)   // ids para a janela de apagar
  const [erro, setErro] = useState('')
  const [novo, setNovo] = useState(null)   // o cadastro curto, só a unidade (sem dona): para teste
  const [cadastro, setCadastro] = useState(q.get('novo') === '1')   // 4.61: o cadastro completo, a pedido da cliente
  const fecharCadastro = () => { setCadastro(false); if (q.get('novo')) { q.delete('novo'); setQ(q, { replace: true }) } }
  const [salvando, setSalvando] = useState(false)

  // 5.92.0 (migração 397): a situação do plano de cada salão (teste, em dia, vencido...) e o último aviso de cobrança.
  // Sem a migração a chamada falha e a lista segue como antes, sem as etiquetas do plano.
  const [cob, setCob] = useState(null)   // { [salon_id]: { fase, ate, mensalidade_cents, pix, ultimo_aviso, ... } }
  const [plano, setPlano] = useState('todos')   // todos | vencidos | teste | em_dia
  const [cobrar, setCobrar] = useState(null)   // os salões da janela de cobrar
  const [historico, setHistorico] = useState(null)   // 5.94.0: null = fechado; { salao, nome } (salao nulo = de todos)
  const carregarCob = () => supabase.rpc('plataforma_saloes_cobranca').then(({ data, error }) => setCob(error ? null : data ?? {}), () => setCob(null))
  // do mais recente para o mais antigo (a função do banco devolve na ordem do cadastro)
  const carregar = () => { carregarCob(); return supabase.rpc('plataforma_saloes').then(({ data, error }) => { if (error) setErro(error.message); setLista((data ?? []).map((x, i) => [x, i]).sort((a, b) => (String(b[0].desde ?? '') > String(a[0].desde ?? '') ? 1 : String(b[0].desde ?? '') < String(a[0].desde ?? '') ? -1 : b[1] - a[1])).map((x) => x[0])) }) }
  useEffect(() => { carregar() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // 4.12: o WhatsApp de cada salão, ao vivo (a Evolution responde por todos de uma vez). Se ela não responder, a lista
  // segue sem a etiqueta: é informação a mais, não trava a tela.
  const [whats, setWhats] = useState(null)   // { [salon_id]: { situacao, numero, caiu_em } }
  const [soCaidos, setSoCaidos] = useState(false)
  // 5.132.0 (migração 443): quem do salão está logada. Sem a migração fica nulo e nada aparece.
  const [acesso, setAcesso] = useState(null)
  const [semLogin, setSemLogin] = useState(false)
  useEffect(() => { supabase.rpc('plataforma_saloes_acesso').then(({ data, error }) => setAcesso(error ? null : data ?? {}), () => setAcesso(null)) }, [])
  const ninguem = (s) => Boolean(acesso) && !(acesso[s.id]?.logadas > 0)
  const { travas, recarregar: recarregarTravas } = useTravas()   // 5.136.0: os salões com o acesso bloqueado
  const [casa, setCasa] = useState(undefined)   // 5.93.0: o número da casa ({ estado }); undefined = ainda consultando
  useEffect(() => {
    chamar('assistente', { acao: 'instancias' }).then((r) => { setCasa(r?.casa ?? null); setWhats(Object.fromEntries((r?.saloes ?? []).map((x) => [x.salon_id, x]))) }).catch(() => { setCasa(null); setWhats({}) })
  }, [])
  const situacaoDo = (s) => (whats ? whats[s.id]?.situacao ?? 'sem_canal' : null)

  const faseDe = (s) => cob?.[s.id]?.fase ?? null
  const noPlano = (s) => plano === 'todos' || (plano === 'vencidos' ? VENCIDAS.has(faseDe(s)) : faseDe(s) === plano)
  const t = busca.trim().toLowerCase()
  const vis = useMemo(() => (lista ?? []).filter((s) => (!soAtivos || s.ativo) && noPlano(s) && (!semAtendimento || s.atendimentos === 0) && (!soCaidos || FORA_DO_AR.has(whats?.[s.id]?.situacao)) && (!semLogin || ninguem(s)) && (tipo === 'todos' || s.tipo === tipo) && (!t || s.nome.toLowerCase().includes(t) || (s.dona || '').toLowerCase().includes(t) || (s.cidade || '').toLowerCase().includes(t) || (s.codigo || '').toLowerCase() === t)), [lista, t, tipo, soAtivos, semAtendimento, soCaidos, whats, plano, cob, semLogin, acesso])
  const alternar = (id) => setSel((x) => { const n = new Set(x); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const todosVis = vis.length > 0 && vis.every((s) => sel.has(s.id))
  const ativos = (lista ?? []).filter((s) => s.ativo)
  // 5.96.1: "Implantação" é o salão que ainda não terminou de configurar (falta serviço, horário ou equipe). Antes era
  // todo salão sem atendimento concluído, e quem já tinha terminado continuava com a etiqueta até atender a primeira vez.
  const implantacao = ativos.filter((s) => !configurado(s))
  const caidos = ativos.filter((s) => FORA_DO_AR.has(whats?.[s.id]?.situacao))
  const vencidos = ativos.filter((s) => VENCIDAS.has(faseDe(s)))
  const emTeste = ativos.filter((s) => faseDe(s) === 'teste')
  const emDia = ativos.filter((s) => faseDe(s) === 'em_dia')
  const selVencidos = (lista ?? []).filter((s) => sel.has(s.id) && VENCIDAS.has(faseDe(s)))
  const top = [...ativos].sort((a, b) => b.atendimentos_mes - a.atendimentos_mes).slice(0, 3)
  const maxMes = Math.max(1, ...top.map((s) => s.atendimentos_mes))

  async function criar() {
    if (!novo.nome.trim()) return
    setSalvando(true); setErro('')
    const { data, error } = await supabase.rpc('plataforma_criar_salao', { nome: novo.nome.trim(), cidade: novo.cidade.trim() || null, tipo: novo.tipo, email_dona: novo.email.trim() || null })
    setSalvando(false)
    if (error) { setErro(error.message); return }
    setNovo(null); q.delete('novo'); setQ(q, { replace: true })
    await carregar()
    if (data?.id) navigate(`/plataforma/saloes/${data.id}`)
  }

  // 3.67: o caminho inverso do guia (migração 212): o salão da MIMO ganha a sua página no guia, ligada a ele,
  // na fila de revisão (gerar o texto, revisar, aprovar). Quem conclui o onboarding entra sozinho; este botão
  // é para os que já existiam e para o teste.
  async function noGuia(s) {
    if (!s.cidade) { await avisar({ titulo: 'Sem cidade', texto: `${s.nome} ainda não tem cidade no cadastro. O guia é por cidade: preencha a cidade do salão primeiro.` }); return }
    if (!(await confirmar({ titulo: 'Pôr no guia de salões', texto: `${s.nome} ganha uma página no guia de ${s.cidade}, ligada a este salão (as clientes seguem e agendam por ele no app). Ela entra na fila de revisão: gerar o texto, revisar e aprovar antes de ir ao ar.`, ok: 'Pôr no guia' }))) return
    const { data, error } = await supabase.rpc('guia_espelhar_salao', { salao_: s.id })
    const r = error ? { ok: false, motivo: error.message } : (data ?? { ok: false, motivo: 'Sem resposta.' })
    if (!r.ok) { setErro(r.motivo || 'Não deu para pôr no guia.'); return }
    await avisar(r.ja_estava ? `${s.nome} já estava no guia.` : `${s.nome} entrou no guia (${r.cidade_slug}/${r.slug}), na fila de revisão do Guia de salões.`)
  }
  async function ativar(s, ligar) {
    const ok = await confirmar({ titulo: ligar ? `Reativar ${s.nome}?` : `Desativar ${s.nome}?`, texto: ligar ? 'Volta a aparecer e a aceitar horários.' : 'Some da vitrine e das agendas das clientes. Nada é apagado.', ok: ligar ? 'Reativar' : 'Desativar', perigo: !ligar })
    if (!ok) return
    const { error } = await supabase.rpc('plataforma_ativar_salao', { salao: s.id, ligar })
    if (error) setErro(error.message); else carregar()
  }

  return (
    <Shell acao={{ rotulo: 'Novo cadastro', onClick: () => setCadastro(true) }}>
      <Cabecalho titulo="Salões e autônomas" sub="Gerencie operações ativas, donos e status de cada unidade." direita={<button type="button" className="plat-link" onClick={() => setNovo({ nome: '', cidade: '', tipo: 'salao', email: '' })}>Criar só a unidade, sem dona</button>} />
      {erro && <div className="alert alert-error">{erro}</div>}

      {instalacoes.erro && <div className="alert alert-error">Não foi possível consultar as instalações do MIMO Pro.</div>}
      <div className="plat-duas-colunas">
        <div>
          <div className="plat-filtros">
            <div className="plat-busca-local"><SearchIcon /><input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por nome, dono, cidade ou código…" /></div>
            <div className="plat-chips">
              {[['todos', 'Todos'], ['salao', 'Salões'], ['autonoma', 'Autônomas']].map(([k, r]) => <button key={k} className={'plat-chip' + (tipo === k ? ' ativo' : '')} onClick={() => setTipo(k)}>{r}</button>)}
              <button className={'plat-chip' + (soAtivos ? ' ativo' : '')} onClick={() => setSoAtivos((v) => !v)}>● {soAtivos ? 'Ativos' : 'Todos os status'}</button>
              <button className={'plat-chip' + (semAtendimento ? ' ativo' : '')} onClick={() => setSemAtendimento((v) => !v)}>Sem atendimento</button>
              {cob && <>
                <button className={'plat-chip plat-chip-alerta' + (plano === 'vencidos' ? ' ativo' : '')} onClick={() => setPlano((v) => (v === 'vencidos' ? 'todos' : 'vencidos'))} data-teste="filtro-vencidos">Vencidos ({vencidos.length})</button>
                <button className={'plat-chip' + (plano === 'teste' ? ' ativo' : '')} onClick={() => setPlano((v) => (v === 'teste' ? 'todos' : 'teste'))}>Em teste ({emTeste.length})</button>
                <button className={'plat-chip' + (plano === 'em_dia' ? ' ativo' : '')} onClick={() => setPlano((v) => (v === 'em_dia' ? 'todos' : 'em_dia'))}>Em dia ({emDia.length})</button>
              </>}
              {(caidos.length > 0 || soCaidos) && <button className={'plat-chip plat-chip-alerta' + (soCaidos ? ' ativo' : '')} onClick={() => setSoCaidos((v) => !v)}>WhatsApp caído ({caidos.length})</button>}
              {acesso && <button className={'plat-chip' + (semLogin ? ' ativo' : '')} onClick={() => setSemLogin((v) => !v)} title="Salões em que nem a dona nem a equipe estão com a conta aberta em algum aparelho">Ninguém logado ({(lista ?? []).filter(ninguem).length})</button>}
            </div>
          </div>

          <div className="plat-grade-4 compacta">
            <Kpi Icon={PredioIcon} cor="rosa" n={ativos.filter((s) => s.tipo === 'salao').length} rotulo="salões" sub={`${(lista ?? []).filter((s) => s.tipo === 'salao' && !s.ativo).length} desativados`} />
            <Kpi Icon={UsersIcon} cor="roxo" n={ativos.filter((s) => s.tipo === 'autonoma').length} rotulo="autônomas" sub="agendas de uma pessoa" />
            <Kpi Icon={TeamIcon} cor="rosa" n={ativos.reduce((a, s) => a + s.profissionais, 0)} rotulo="agendas de profissionais" sub="com ou sem login; inclui a dona" />
            <Kpi Icon={UsersIcon} cor="roxo" n={ativos.reduce((a, s) => a + s.clientes, 0)} rotulo="clientes" sub="vinculadas" />
          </div>

          <Painel titulo="Unidades cadastradas" sub={`${vis.length} ${vis.length === 1 ? 'no total' : 'no total'}`} direita={<label className="plat-sel-todos"><input type="checkbox" checked={todosVis} onChange={() => setSel(todosVis ? new Set() : new Set(vis.map((s) => s.id)))} /> Selecionar {todosVis ? 'nenhum' : `os ${vis.length}`}</label>}>
            {sel.size > 0 && (
              <div className="plat-sel-barra">
                <strong>{sel.size} {sel.size === 1 ? 'selecionado' : 'selecionados'}</strong>
                {selVencidos.length > 0 && <button className="btn btn-ghost btn-mini pc-cobrar-btn" onClick={() => setCobrar(selVencidos)} data-teste="cobrar-selecionados"><Send size={13} /> Cobrar {selVencidos.length === 1 ? 'o vencido' : `os ${selVencidos.length} vencidos`}</button>}
                <button className="btn btn-perigo btn-mini" onClick={() => setApagar([...sel])}><Trash2 size={13} /> Apagar</button>
                <button className="plat-link" onClick={() => setSel(new Set())}>Limpar seleção</button>
              </div>
            )}
            {!lista ? <Vazio>Carregando…</Vazio> : vis.length === 0 ? <Vazio>Nenhuma unidade com esse filtro.</Vazio> : (
              <ul className="plat-unidades">
                {vis.map((s) => (
                  <li key={s.id} className={(s.ativo ? '' : 'apagado') + (sel.has(s.id) ? ' selecionado' : '')}>
                    <input type="checkbox" className="plat-sel" checked={sel.has(s.id)} onChange={() => alternar(s.id)} aria-label={`Selecionar ${s.nome}`} />
                    <span className={'plat-logo ' + (s.tipo === 'autonoma' ? 'roxo' : 'rosa')}>{s.tipo === 'autonoma' ? <UsersIcon /> : <PredioIcon />}</span>
                    <div className="plat-unidade-info">
                      <div className="plat-unidade-nome"><Link to={`/plataforma/saloes/${s.id}`}><strong>{s.nome}</strong></Link><Pilula>{s.tipo === 'autonoma' ? 'Autônoma' : 'Salão'}</Pilula>{!s.ativo ? <Pilula>Desativado</Pilula> : !configurado(s) ? <Pilula>Implantação</Pilula> : s.atendimentos === 0 ? <Pilula tom="azul">Pronto · sem atendimento</Pilula> : <Pilula>{s.tipo === 'autonoma' ? 'Ativa' : 'Ativo'}</Pilula>}</div>
                      <span className="muted"><User size={13} /> {s.dona || 'sem dona ainda'}{s.dona_email ? ` · ${s.dona_email}` : ''}</span>
                      {acesso?.[s.id] && (() => { const x = acesso[s.id], a = acessoDaConta(x.dona); return <span className="plat-salao-acesso">{a && <span className={'plat-cli-acesso ' + a.estado}><i />dona {a.rotulo}{a.detalhe ? <span className="muted"> · {a.detalhe}</span> : null}</span>}{x.com_login > 1 && <span className="muted">equipe com login: {x.logadas} de {x.com_login} logadas</span>}</span> })()}
                      <span className="muted"><MapPin size={13} /> {s.cidade || 'sem cidade'}</span>
                      <span className="muted">▦ Código: {s.codigo} · cadastro em {diaBr(s.desde)} · {s.ultimo_atendimento ? `último atendimento ${diaBr(s.ultimo_atendimento)}` : 'ainda sem atendimento'}</span>
                      <PlanoDoSalao c={cob?.[s.id]} onHistorico={() => setHistorico({ salao: s.id, nome: s.nome })} />
                      {travas?.[s.id] && <span className="pc-plano" data-teste="salao-travado"><SeloTravado trava={travas[s.id]} /> <small className="muted">vê tudo, não altera nada</small></span>}
                      <WhatsDoSalao id={s.id} situacao={situacaoDo(s)} dado={whats?.[s.id]} />
                      {instalacoes.dados?.[s.id] && <span className="muted">MIMO Pro: dona <IndicadorInstalacao sistemas={instalacoes.dados[s.id].dona} /> · equipe {instalacoes.dados[s.id].instaladas}/{instalacoes.dados[s.id].total}</span>}
                    </div>
                    <div className="plat-unidade-nums">
                      <span><strong>{s.profissionais}</strong><small>{s.profissionais === 1 ? 'profissional' : 'profissionais'}</small></span>
                      <span><strong>{s.clientes}</strong><small>clientes</small></span>
                      <span><strong>{s.atendimentos_mes}</strong><small>atendimentos no mês</small></span>
                    </div>
                    <div className="plat-unidade-acoes">
                      <Link to={`/plataforma/saloes/${s.id}`} className="btn btn-primary">Ver detalhes <SetaIcon /></Link>
                      {travas && (travas[s.id] || VENCIDAS.has(faseDe(s))) && <BotaoDaTrava salao={{ id: s.id, nome: s.nome }} trava={travas[s.id]} aoMudar={recarregarTravas} />}
                      {VENCIDAS.has(faseDe(s)) && <button type="button" className="btn btn-ghost pc-cobrar-btn" onClick={() => setCobrar([s])} data-teste="cobrar-salao"><Send size={14} /> Cobrar</button>}
                      <div>
                        <Link to={`/plataforma/saloes/${s.id}`} className="plat-btn-ico" title="Editar"><Pencil size={15} /></Link>
                        <Link to={`/plataforma/saloes/${s.id}?aba=equipe`} className="plat-btn-ico" title="Equipe"><TeamIcon /></Link>
                        <button className="plat-btn-ico" title="Pôr no guia de salões" aria-label={`Pôr ${s.nome} no guia de salões`} onClick={() => noGuia(s)}><BookOpen size={15} /></button>
                        <button className="plat-btn-ico" title={s.ativo ? 'Desativar' : 'Reativar'} onClick={() => ativar(s, !s.ativo)}>{s.ativo ? '⏻' : '↺'}</button>
                        <button className="plat-btn-ico perigo" title="Apagar" aria-label={`Apagar ${s.nome}`} onClick={() => setApagar([s.id])}><Trash2 size={15} /></button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Painel>
        </div>

        <aside className="plat-lado">
          <Painel titulo="Pix aguardando" sub="Mensalidades abertas da MIMO · dá para dar baixa à mão">
            <Mensalidades abertas onMudou={carregar} />
          </Painel>
          {cob && <Painel titulo="Avisos no WhatsApp" sub="Os avisos automáticos de mensalidade, pelo número da MIMO">
            <AvisosAutomaticos casa={casa} onHistorico={() => setHistorico({ salao: null, nome: null })} />
          </Painel>}
          {/* 5.123.0 (430): o WhatsApp dos salões que desconectou e o aviso à dona; sem a migração o quadro não desenha nada */}
          <QuedasDeWhats />
          {/* 5.97.0: em teste; sem a migração 402 o quadro não desenha nada */}
          <SinalPixPlataforma />
          <Painel Icon={PulsoIcon} titulo="Implantação" sub={`${implantacao.length} em implantação`}>
            {implantacao.length === 0 ? <Vazio>Todas as unidades terminaram de configurar.</Vazio> : implantacao.slice(0, 2).map((s) => (
              <div key={s.id} className="plat-implantacao">
                <div className="plat-implantacao-cab"><span className={'plat-logo ' + (s.tipo === 'autonoma' ? 'roxo' : 'rosa')}><PredioIcon /></span><div><strong>{s.nome}</strong><span className="muted">{s.dona || 'sem dona'}{s.cidade ? ` · ${s.cidade}` : ''}</span></div></div>
                <ul className="plat-checklist">
                  <Check ok titulo="Cadastro da unidade" />
                  <Check ok={Boolean(s.dona)} titulo="Dados da dona" />
                  <Check ok={s.servicos > 0 && s.tem_horario} titulo="Configurações iniciais" />
                  <Check ok={s.profissionais > 0} titulo="Convite de profissionais" />
                  <Check ok={s.atendimentos > 0} titulo="Primeiros atendimentos" />
                </ul>
                <Link to={`/plataforma/saloes/${s.id}`} className="btn btn-ghost btn-block plat-btn-suave">Ver detalhes da implantação <SetaIcon /></Link>
              </div>
            ))}
          </Painel>
          <Painel Icon={CalendarIcon} titulo="Top unidades por movimento" sub="Por atendimentos no mês">
            {top.length === 0 ? <Vazio>Sem atendimentos neste mês.</Vazio> : (
              <ul className="plat-ranking">
                {top.map((s, i) => (
                  <li key={s.id}><span className={'plat-rank' + (i === 0 ? ' primeiro' : '')}>{i + 1}</span><div><Link to={`/plataforma/saloes/${s.id}`}><strong>{s.nome}</strong></Link><i className="plat-barra"><b style={{ width: `${Math.round((s.atendimentos_mes / maxMes) * 100)}%` }} /></i></div><em><strong>{s.atendimentos_mes}</strong><small className="muted">atendimentos</small></em></li>
                ))}
              </ul>
            )}
          </Painel>
        </aside>
      </div>

      {historico && <HistoricoDeCobrancas salao={historico.salao} nome={historico.nome} onFechar={() => setHistorico(null)} />}
      {cobrar && <CobrarVencidos saloes={cobrar} cob={cob} onFechar={() => setCobrar(null)} onFeito={carregarCob} />}
      {apagar && <ApagarModal tipo="salao" ids={apagar} onFechar={() => setApagar(null)} onApagado={() => { setSel(new Set()); carregar() }} />}
      {cadastro && <NovoCadastro onFechar={fecharCadastro} onCriado={(r) => { fecharCadastro(); navigate(`/plataforma/saloes/${r.salao_id}/montar/servicos`) }} />}
      {novo && (
        <Portal><div className="modal-fundo plat-modal-fundo" onClick={() => setNovo(null)}>
          <div className="modal-caixa plat-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Só a unidade, sem dona</h3>
            <p className="muted">Para teste. O cadastro de uma cliente de verdade é pelo botão Novo cadastro. Cria a unidade já com código. Se a dona já tem conta no MIMO, coloca o e-mail dela e ela vira admin na hora; senão, deixa em branco e troca a dona depois.</p>
            <div className="form">
              <div className="plat-chips">
                <button className={'plat-chip' + (novo.tipo === 'salao' ? ' ativo' : '')} onClick={() => setNovo({ ...novo, tipo: 'salao' })}>Salão</button>
                <button className={'plat-chip' + (novo.tipo === 'autonoma' ? ' ativo' : '')} onClick={() => setNovo({ ...novo, tipo: 'autonoma' })}>Autônoma</button>
              </div>
              <label>{novo.tipo === 'salao' ? 'Nome do salão' : 'Nome da agenda (o nome dela)'}<input value={novo.nome} onChange={(e) => setNovo({ ...novo, nome: e.target.value })} /></label>
              <label>Cidade<input value={novo.cidade} onChange={(e) => setNovo({ ...novo, cidade: e.target.value })} /></label>
              <label>E-mail da dona (opcional)<input type="email" value={novo.email} onChange={(e) => setNovo({ ...novo, email: e.target.value })} placeholder="ela@email.com" /></label>
            </div>
            <div className="modal-acoes">
              <button className="btn btn-ghost" onClick={() => setNovo(null)}>Cancelar</button>
              <button className="btn btn-primary" onClick={criar} disabled={salvando || !novo.nome.trim()}>{salvando ? 'Criando…' : 'Criar'}</button>
            </div>
          </div>
        </div></Portal>
      )}
    </Shell>
  )
}

const configurado = (s) => Number(s.servicos) > 0 && s.tem_horario === true && Number(s.profissionais) > 0
const diaBr = (d) => (d ? new Date(String(d).slice(0, 10) + 'T12:00').toLocaleDateString('pt-BR') : '?')

// 4.12: a etiqueta do WhatsApp na linha do salão; leva para a aba WhatsApp dele
function WhatsDoSalao({ id, situacao, dado }) {
  if (!situacao) return null
  const sit = situacaoDe(situacao)
  const caiu = FORA_DO_AR.has(situacao) ? haQuanto(dado?.caiu_em) : null
  return (
    <Link to={`/plataforma/saloes/${id}?aba=whatsapp`} className={'plat-whats plat-whats-' + sit.tom} title={sit.frase}>
      <i aria-hidden="true" /> {sit.lista}{caiu ? ` · ${caiu}` : ''}
    </Link>
  )
}

function Check({ ok, titulo }) {
  return <li className={ok ? 'ok' : ''}><span className="plat-check">{ok ? <CheckIcon size={12} /> : ''}</span><span>{titulo}</span><Pilula tom={ok ? 'menta' : 'cinza'}>{ok ? 'Concluído' : 'Pendente'}</Pilula></li>
}

// o salão de perto
export function Salao() {
  const { id } = useParams()
  const [q] = useSearchParams()
  const { confirmar } = useDialogo()
  const [d, setD] = useState(null)
  const instalacoes = useInstalacoesPro()
  const apps = instalacoes.dados?.[id]
  const [erro, setErro] = useState('')
  const navigate = useNavigate()
  const [aba, setAba] = useState(q.get('aba') || 'cadastro')
  const [novaDona, setNovaDona] = useState('')
  const [erroDona, setErroDona] = useState('')
  // 5.66.0: corrigir o e-mail de acesso da dona (a mesma conta, outro endereço) e mandar a confirmação
  const [emailNovo, setEmailNovo] = useState('')
  const [trocaEmail, setTrocaEmail] = useState(null)   // { indo } | { erro } | a resposta da troca
  const [copiouLink, setCopiouLink] = useState(false)
  const [apagar, setApagar] = useState(false)
  const [entrega, setEntrega] = useState(null)   // 4.61: a janela de entregar a agenda para a cliente

  const carregar = () => supabase.rpc('plataforma_salao', { salao: id }).then(({ data, error }) => { if (error) setErro(error.message); setD(data) })
  useEffect(() => { carregar() }, [id]) // eslint-disable-line react-hooks/exhaustive-deps

  async function ativar(ligar) {
    const ok = await confirmar({ titulo: ligar ? 'Reativar este salão?' : 'Desativar este salão?', texto: ligar ? 'Volta a aparecer e a aceitar horários.' : 'Some da vitrine e das agendas das clientes. Nada é apagado.', ok: ligar ? 'Reativar' : 'Desativar', perigo: !ligar })
    if (!ok) return
    const { error } = await supabase.rpc('plataforma_ativar_salao', { salao: id, ligar })
    if (error) setErro(error.message); else carregar()
  }
  async function trocarDona() {
    if (!novaDona.trim()) return
    if (!(await confirmar({ titulo: 'Trocar a dona?', texto: `${novaDona} passa a administrar esta unidade.`, ok: 'Trocar' }))) return
    setErroDona('')
    const { error } = await supabase.rpc('plataforma_trocar_dona', { salao: id, email_: novaDona.trim() })
    if (!error) { setNovaDona(''); carregar(); return }
    // 5.66.0: o erro aparece ao lado do campo (antes ia para o topo da página, fora da vista)
    setErroDona(/não existe conta/i.test(error.message) ? 'Não existe conta na MIMO com esse e-mail. Para só trocar o e-mail desta dona, use "E-mail de acesso", logo acima.' : error.message)
  }
  async function trocarEmail(reenviar = false) {
    const atual = d?.dona?.email ?? ''
    const alvo = reenviar ? atual : emailNovo.trim().toLowerCase()
    if (!alvo) return
    if (!reenviar && !(await confirmar({ titulo: 'Trocar o e-mail de acesso?', texto: `${d?.dona?.nome || 'A dona'} passa a entrar com ${alvo}${atual ? ` no lugar de ${atual}` : ''}. Ela recebe nesse endereço o e-mail de confirmação.`, ok: 'Trocar e avisar' }))) return
    setTrocaEmail({ indo: true }); setCopiouLink(false)
    try {
      const x = await chamar('plataforma-cadastrar', { acao: 'trocar_email', salao: id, email: alvo, base: window.location.origin })
      if (!x?.ok) { setTrocaEmail({ erro: x?.motivo ?? 'Não deu para trocar o e-mail.' }); if (x?.trocado) carregar(); return }
      setTrocaEmail(x); setEmailNovo(''); carregar()
    } catch (e) { setTrocaEmail({ erro: e?.message ?? 'Não deu para trocar o e-mail.' }) }
  }
  async function copiarLink(link) {
    try { await navigator.clipboard.writeText(link); setCopiouLink(true); setTimeout(() => setCopiouLink(false), 1800) } catch { setTrocaEmail((t) => ({ ...t, aviso: 'Não deu para copiar. Selecione o link e copie à mão.' })) }
  }

  const foco = q.get('profissional')
  useEffect(() => {
    if (aba === 'equipe' && foco && d) document.getElementById('equipe-' + foco)?.scrollIntoView({ block: 'center' })
  }, [aba, foco, d])
  const s = d?.salao ?? {}
  return (
    <Shell>
      <Cabecalho titulo={s.name ?? 'Salão'} sub={d ? `${s.tipo === 'autonoma' ? 'Agenda autônoma' : 'Salão'} · código ${s.codigo}${s.city ? ` · ${s.city}` : ''}` : ''} direita={<span className="plat-ficha-topo"><a href={urlDoAmbiente('pro', `/admin?mestre=${id}`)} target="_blank" rel="noopener" className="btn btn-secondary" data-teste="ficha-mestre" title="Abre numa aba nova o painel deste salão, igual ao que a dona vê"><LogIn size={15} aria-hidden="true" /> Entrar no painel</a><Link to={`/plataforma/saloes/${id}/montar/dados`} className="btn btn-primary" data-teste="ficha-montar"><Pencil size={15} aria-hidden="true" /> {s.cadastro_plataforma && !s.cadastro_plataforma.entregue_em ? 'Continuar o cadastro' : 'Editar cadastro e agenda'}</Link><Link to="/plataforma/saloes" className="plat-link">← Todas as unidades</Link></span>} />
      {erro && <div className="alert alert-error">{erro}</div>}
      {d && <TravaNaFicha salaoId={id} nome={s.name ?? 'este salão'} />}
      {!d ? <Vazio>Carregando…</Vazio> : (
        <div className="plat-duas-colunas">
          <div>
            <div className="plat-grade-4 compacta">
              <Kpi Icon={TeamIcon} cor="rosa" n={(d.equipe ?? []).filter((p) => p.ativa).length} rotulo="profissionais ativas" sub={`${(d.equipe ?? []).length} no total`} />
              <Kpi Icon={UsersIcon} cor="roxo" n={(d.clientes ?? []).length} rotulo="clientes vinculadas" sub="com vínculo aberto" />
              <Kpi Icon={CalendarIcon} cor="rosa" n={(d.equipe ?? []).reduce((a, p) => a + Number(p.atendimentos || 0), 0)} rotulo="atendimentos" sub="concluídos, desde sempre" />
              <Kpi Icon={PulsoIcon} cor={s.active ? 'menta' : 'carmim'} n={s.active ? 'Ativo' : 'Off'} rotulo="status" sub={s.active ? 'aparece na vitrine' : 'desativado pela plataforma'} />
            </div>
            <div className="abas plat-abas">
              {[['cadastro', 'Cadastro'], ['configuracao', 'Configuração'], ['mensalidades', 'Mensalidades'], ['equipe', `Equipe (${d.equipe?.length ?? 0})`], ['clientes', `Clientes (${d.clientes?.length ?? 0})`], ['ultimos', 'Últimos horários'], ['whatsapp', 'WhatsApp']].map(([k, r]) => <button key={k} className={aba === k ? 'aba active' : 'aba'} onClick={() => setAba(k)}>{r}</button>)}
            </div>
            <Painel titulo={aba === 'cadastro' ? 'Ficha cadastral' : aba === 'configuracao' ? 'O que o salão já configurou' : aba === 'mensalidades' ? 'Mensalidades da MIMO' : aba === 'equipe' ? 'Equipe' : aba === 'clientes' ? 'Clientes vinculadas' : aba === 'whatsapp' ? 'WhatsApp do salão' : 'Últimos 30 horários'}>
              {aba === 'cadastro' && <FichaCadastral s={s} dona={d.dona} onMudou={carregar} />}
              {aba === 'configuracao' && <ConfiguracaoDoSalao s={s} d={d} apps={apps} />}
              {aba === 'whatsapp' && <WhatsappDoSalao salaoId={id} />}
              {aba === 'mensalidades' && <Mensalidades salao={id} onMudou={carregar} />}
              {aba === 'equipe' && <EquipeDoSalao equipe={d.equipe} apps={apps} erroApps={instalacoes.erro} foco={foco} />}
              {aba === 'clientes' && (
                <table className="plat-tabela"><thead><tr><th>Cliente</th><th>Contato</th><th>Entrou</th><th>Canal</th><th>Trazida por</th></tr></thead><tbody>
                  {(d.clientes ?? []).map((c, i) => <tr key={i}><td><div className="plat-pessoa"><Iniciais nome={c.nome} /><strong>{c.nome || 'sem nome'}</strong></div></td><td className="muted">{c.telefone || '—'}</td><td className="muted">{new Date(c.entrou_em).toLocaleDateString('pt-BR')}</td><td><Pilula tom="roxo">{c.como}</Pilula></td><td>{c.trazida_por || <span className="muted">o salão</span>}</td></tr>)}
                  {(d.clientes ?? []).length === 0 && <tr><td colSpan={5}><Vazio>Nenhuma cliente vinculada ainda.</Vazio></td></tr>}
                </tbody></table>
              )}
              {aba === 'clientes' && CLIENTES_NA_PLATAFORMA && <p className="muted plat-cli-atalho">Aqui estão só as que entraram na agenda pelo app. <Link className="plat-link" to={'/plataforma/clientes?salao=' + id}>Ver todas as clientes deste salão, com as fichas sem conta</Link></p>}
              {aba === 'ultimos' && (
                <table className="plat-tabela"><thead><tr><th>Quando</th><th>Serviço</th><th>Cliente</th><th>Profissional</th><th>Status</th></tr></thead><tbody>
                  {(d.ultimos ?? []).map((a, i) => <tr key={i}><td className="muted">{new Date(a.data + 'T12:00').toLocaleDateString('pt-BR')} {a.hora}</td><td>{a.servico || 'Atendimento'}</td><td>{a.cliente || 'sem nome'}</td><td>{a.profissional}</td><td><Pilula>{a.status}</Pilula></td></tr>)}
                  {(d.ultimos ?? []).length === 0 && <tr><td colSpan={5}><Vazio>Nenhum horário ainda.</Vazio></td></tr>}
                </tbody></table>
              )}
            </Painel>
          </div>
          <aside className="plat-lado">
            <Painel titulo="Montar a agenda por ela" sub={s.cadastro_plataforma?.entregue_em ? `Entregue em ${dataBr(s.cadastro_plataforma.entregue_em)}` : s.cadastro_plataforma ? 'Cadastro feito pela Plataforma · ainda não entregue' : 'Com as mesmas telas do painel dela'}>
              <div className="plat-montar-atalhos" data-teste="montar-atalhos">
                <Link to={`/plataforma/saloes/${id}/montar/dados`} className="largo"><Pencil size={15} aria-hidden="true" /> Dados do cadastro</Link>
                <Link to={`/plataforma/saloes/${id}/montar/servicos`}><Scissors size={15} aria-hidden="true" /> Serviços</Link>
                <Link to={`/plataforma/saloes/${id}/montar/equipe`}><UsersLucide size={15} aria-hidden="true" /> Equipe</Link>
                <Link to={`/plataforma/saloes/${id}/montar/horarios`}><Clock size={15} aria-hidden="true" /> Horários</Link>
                <Link to={`/plataforma/saloes/${id}/montar/pagina`}><ImageIcon size={15} aria-hidden="true" /> Página e fotos</Link>
              </div>
              {s.cadastro_plataforma && s.cadastro_plataforma.email_conferido === false && <small className="muted plat-apagar-dica">O e-mail não foi confirmado por código: ele só fica provado quando ela abrir o link de criar a senha.</small>}
              <button className="btn btn-primary btn-block" style={{ marginTop: '0.8rem' }} onClick={() => setEntrega({})} disabled={!d.dona?.email} data-teste="entregar-abrir"><Send size={15} aria-hidden="true" /> {s.cadastro_plataforma?.entregue_em ? 'Mandar o link de acesso de novo' : 'Entregar para a cliente'}</button>
              <small className="muted plat-apagar-dica">{d.dona?.email ? 'Ela recebe por e-mail o link de criar a senha. O teste grátis começa a contar quando houver serviço e equipe.' : 'Defina a dona antes de entregar.'}</small>
            </Painel>
            <Painel Icon={UsersIcon} titulo="Dona">
              <div style={{ marginBottom: '0.6rem' }}><IndicadorInstalacao sistemas={apps?.dona} erro={instalacoes.erro} /></div>
              <div className="plat-pessoa grande"><Iniciais nome={d.dona?.nome || '?'} /><div><strong>{d.dona?.nome || 'sem dona ainda'}</strong><small className="muted">{d.dona?.email || ''}{d.dona?.telefone ? ` · ${d.dona.telefone}` : ''}</small></div></div>
              {d.dona?.email && (
                <div className="form plat-dona-email" style={{ marginTop: '0.8rem' }} data-teste="dona-email">
                  <label>E-mail de acesso (trocar por outro)<input type="email" value={emailNovo} onChange={(e) => { setEmailNovo(e.target.value); if (trocaEmail?.erro) setTrocaEmail(null) }} placeholder={d.dona.email} data-teste="dona-email-novo" /></label>
                  <small className="muted plat-apagar-dica">A conta continua a mesma, com tudo o que já tem. Ela recebe no e-mail novo o link para confirmar.</small>
                  <div className="plat-dona-email-acoes">
                    <button className="btn btn-primary" onClick={() => trocarEmail(false)} disabled={!emailNovo.trim() || trocaEmail?.indo} data-teste="dona-email-trocar"><Send size={14} aria-hidden="true" /> {trocaEmail?.indo ? 'Trocando…' : 'Trocar e mandar a confirmação'}</button>
                    <button className="btn btn-ghost" onClick={() => trocarEmail(true)} disabled={trocaEmail?.indo} title={`Manda de novo o e-mail de confirmação para ${d.dona.email}`} data-teste="dona-email-reenviar">Mandar a confirmação de novo</button>
                  </div>
                  {trocaEmail?.erro && <div className="alert alert-error" data-teste="dona-email-erro">{trocaEmail.erro}</div>}
                  {trocaEmail?.ok && (
                    <div className="plat-dona-email-ok" data-teste="dona-email-ok">
                      <p>{trocaEmail.trocado ? <>E-mail de acesso trocado para <b>{trocaEmail.email}</b>. </> : null}{trocaEmail.enviado ? <>Confirmação enviada para <b>{trocaEmail.email}</b>.</> : 'O e-mail de confirmação não entrou na fila: mande o link pelo WhatsApp.'}{trocaEmail.outros_saloes > 0 ? ` Vale também para ${trocaEmail.outros_saloes === 1 ? 'o outro salão' : `os outros ${trocaEmail.outros_saloes} salões`} dela.` : ''}</p>
                      {trocaEmail.aviso && <p className="muted">{trocaEmail.aviso}</p>}
                      {trocaEmail.link && <button className="btn btn-ghost" onClick={() => copiarLink(trocaEmail.link)}><Copy size={14} aria-hidden="true" /> {copiouLink ? 'Copiado' : 'Copiar o link de confirmação'}</button>}
                    </div>
                  )}
                </div>
              )}
              <div className="form" style={{ marginTop: '0.8rem' }}>
                <label>Passar para outra conta (e-mail de quem já tem conta na MIMO)<input type="email" value={novaDona} onChange={(e) => { setNovaDona(e.target.value); setErroDona('') }} placeholder="outra@email.com" /></label>
                <button className="btn btn-ghost" onClick={trocarDona} disabled={!novaDona.trim()}>Trocar dona</button>
                {erroDona && <div className="alert alert-error" data-teste="dona-erro">{erroDona}</div>}
              </div>
            </Painel>
            <Painel Icon={PredioIcon} titulo="Unidade">
              <div className="dado-linha"><span className="muted">Código</span><strong className="mono">{s.codigo}</strong></div>
              <div className="dado-linha"><span className="muted">Vitrine</span><strong>{d.equipe?.[0]?.slug ? <a className="plat-link" href={linkDaProfissional(d.equipe[0], s)} target="_blank" rel="noreferrer">{linkDaProfissional(d.equipe[0], s).replace(/^https?:\/\//, '').replace(/[?&]endereco=.*$/, '')}</a> : '—'}</strong></div>
              <div className="dado-linha"><span className="muted">Desde</span><strong>{s.created_at ? new Date(s.created_at).toLocaleDateString('pt-BR') : '—'}</strong></div>
              {s.active
                ? <button className="btn btn-ghost btn-block btn-perigo-borda" style={{ marginTop: '0.8rem' }} onClick={() => ativar(false)}>Desativar unidade</button>
                : <button className="btn btn-primary btn-block" style={{ marginTop: '0.8rem' }} onClick={() => ativar(true)}>Reativar unidade</button>}
              <button className="btn btn-ghost btn-block btn-perigo-borda" style={{ marginTop: '0.5rem' }} onClick={() => setApagar(true)}><Trash2 size={15} /> Apagar de vez</button>
              <small className="muted plat-apagar-dica">Desativar esconde e guarda tudo. Apagar tira o salão, a agenda e o histórico do banco (para testes e pedidos de exclusão).</small>
            </Painel>
          </aside>
        </div>
      )}
      {entrega && <Entrega salaoId={id} nome={s.name} dona={d.dona} onFechar={() => { setEntrega(null); carregar() }} />}
      {apagar && <ApagarModal tipo="salao" ids={[id]} onFechar={() => setApagar(false)} onApagado={(r) => { if (Number(r?.apagados) > 0) setTimeout(() => navigate('/plataforma/saloes'), 1200) }} />}
    </Shell>
  )
}

// 4.61: a entrega da agenda montada pela Plataforma. Conclui o cadastro, arma o teste grátis e manda o link de criar
// a senha por e-mail; o texto para o WhatsApp volta pronto para copiar (ou vai pelo número da MIMO, se marcado).
function Entrega({ salaoId, nome, dona, onFechar }) {
  const [pelaMimo, setPelaMimo] = useState(false)
  const [indo, setIndo] = useState(false)
  const [r, setR] = useState(null)
  const [erro, setErro] = useState('')
  const [copiado, setCopiado] = useState('')
  async function entregar() {
    setIndo(true); setErro('')
    try {
      const x = await chamar('plataforma-cadastrar', { acao: 'entregar', salao: salaoId, enviar_whats: pelaMimo, base: window.location.origin })
      if (!x?.ok) setErro(x?.motivo ?? 'Não deu para entregar.'); else setR(x)
    } catch (e) { setErro(e?.message ?? 'Não deu para entregar.') } finally { setIndo(false) }
  }
  async function copiar(texto, qual) {
    try { await navigator.clipboard.writeText(texto); setCopiado(qual); setTimeout(() => setCopiado(''), 1800) } catch { setErro('Não deu para copiar. Selecione o texto e copie à mão.') }
  }
  return (
    <Portal><div className="modal-fundo plat-modal-fundo" onClick={() => !indo && onFechar()}>
      <div className="modal-caixa plat-modal plat-entrega" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" data-teste="entrega">
        <h3>Entregar a agenda de {nome}</h3>
        {!r ? (
          <>
            <p className="muted">{dona?.nome || 'A cliente'} recebe em <b>{dona?.email}</b> o link para criar a senha. O cadastro conta como concluído e o teste grátis de 7 dias começa quando a agenda tiver serviço e equipe.</p>
            <label className="plat-entrega-check"><input type="checkbox" checked={pelaMimo} onChange={(e) => setPelaMimo(e.target.checked)} /> <span>Mandar também pelo WhatsApp da MIMO (se você já está falando com ela pelo seu número, deixe desmarcado e cole o texto na conversa)</span></label>
            {erro && <div className="alert alert-error">{erro}</div>}
            <div className="modal-acoes">
              <button className="btn btn-ghost" onClick={onFechar} disabled={indo}>Cancelar</button>
              <button className="btn btn-primary" onClick={entregar} disabled={indo} data-teste="entregar">{indo ? 'Entregando…' : 'Entregar'}</button>
            </div>
          </>
        ) : (
          <>
            <p className="plat-entrega-ok">{r.email?.enviado ? `E-mail enviado para ${r.email.para}.` : 'O e-mail não entrou na fila: mande o link pelo WhatsApp.'}{r.whats?.enviado ? ' WhatsApp enviado pela MIMO.' : r.whats?.erro && pelaMimo ? ` O WhatsApp não foi: ${r.whats.erro}.` : ''}</p>
            {r.aviso && <div className="alert alert-error">{r.aviso}</div>}
            {Number(r.servicos) === 0 || Number(r.profissionais) === 0 ? <p className="muted">Atenção: a agenda está sem {Number(r.servicos) === 0 ? 'serviços' : 'equipe'}. O teste grátis só começa a contar quando houver os dois.</p> : null}
            {r.whats?.texto && <>
              <label className="plat-entrega-rotulo">Mensagem para colar no WhatsApp</label>
              <textarea readOnly value={r.whats.texto} rows={5} data-teste="entrega-texto" />
              <button className="btn btn-ghost" onClick={() => copiar(r.whats.texto, 'texto')}><Copy size={14} aria-hidden="true" /> {copiado === 'texto' ? 'Copiado' : 'Copiar a mensagem'}</button>
            </>}
            {r.link_senha && <button className="btn btn-ghost" onClick={() => copiar(r.link_senha, 'link')}><Copy size={14} aria-hidden="true" /> {copiado === 'link' ? 'Copiado' : 'Copiar só o link de criar a senha'}</button>}
            <small className="muted">O link serve uma vez e vence em algumas horas. Se vencer, é só mandar de novo por aqui.</small>
            {erro && <div className="alert alert-error">{erro}</div>}
            <div className="modal-acoes"><button className="btn btn-primary" onClick={onFechar}>Fechar</button></div>
          </>
        )}
      </div>
    </div></Portal>
  )
}

// 3.84: a ficha cadastral inteira, como está no banco: quem é, documento, contatos, endereços, plano e datas
const dataBr = (v) => (v ? new Date(v).toLocaleDateString('pt-BR') : '—')
// 5.118.1: na ficha, o dia e a hora (a hora do aparelho de quem está olhando)
const dataHoraBr = (v) => (v ? `${new Date(v).toLocaleDateString('pt-BR')} às ${new Date(v).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : '')
const enderecoTexto = (e) => (e && typeof e === 'object' ? [e.address ?? e.logradouro, e.bairro, [e.city ?? e.cidade, e.uf].filter(Boolean).join('/'), e.cep].filter(Boolean).join(' · ') : '')
function FichaCadastral({ s, dona, onMudou }) {
  const [trocando, setTrocando] = useState(false)
  const doc = s.documento_tipo === 'cpf' || (!s.cnpj && s.responsavel_cpf)
    ? (s.responsavel_cpf ? `CPF ${formatarCpf(s.responsavel_cpf)}` : '—')
    : (s.cnpj ? `CNPJ ${formatarCnpj(s.cnpj)}` : '—')
  const contatos = Array.isArray(s.contatos) ? s.contatos : []
  const redes = s.redes && typeof s.redes === 'object' ? Object.entries(s.redes).filter(([, v]) => v) : []
  const linhas = [
    ['Tipo', s.tipo === 'autonoma' ? 'Autônoma' : 'Salão'],
    ['Nome para as clientes', s.name],
    ['Nome fantasia', s.nome_fantasia],
    ['Razão social', s.razao_social],
    ['Documento', doc],
    ['Responsável', [s.responsavel_nome, s.responsavel_cpf && s.cnpj ? `CPF ${formatarCpf(s.responsavel_cpf)}` : null, s.responsavel_nascimento ? `nasc. ${dataBr(s.responsavel_nascimento + 'T12:00')}` : null, s.responsavel_rg ? `RG ${s.responsavel_rg}` : null].filter(Boolean).join(' · ')],
    ['Dona (conta)', dona?.nome ? `${dona.nome}${dona.email ? ` · ${dona.email}` : ''}${dona.telefone ? ` · ${dona.telefone}` : ''}` : 'sem dona ainda'],
    ['E-mail do negócio', s.email],
    ['Telefone / WhatsApp', [s.phone, s.whatsapp && s.whatsapp !== s.phone ? `WhatsApp ${s.whatsapp}` : null].filter(Boolean).join(' · ')],
    ['Outros contatos', contatos.map((c) => [c.rotulo ?? c.tipo, c.valor ?? c.numero ?? c.email].filter(Boolean).join(': ')).filter(Boolean).join(' · ')],
    ['Instagram e redes', [s.instagram ? `@${String(s.instagram).replace(/^@/, '')}` : null, ...redes.map(([k, v]) => `${k}: ${v}`)].filter(Boolean).join(' · ')],
    ['Endereço do salão', [s.address, s.bairro, [s.city, s.uf].filter(Boolean).join('/'), s.cep].filter(Boolean).join(' · ')],
    ['Endereço fiscal', s.endereco_igual ? 'o mesmo do salão' : enderecoTexto(s.endereco_fiscal)],
    ['Ramo', s.ramo],
    ['Endereço próprio', s.tipo === 'autonoma' ? null : (
      <span className="plat-ficha-endereco">
        {s.subdominio ? `${s.subdominio}.mimo.com.vc` : <span className="muted">sem endereço</span>}
        <button type="button" className="btn btn-ghost btn-mini" onClick={() => setTrocando(true)} data-teste="ficha-trocar-endereco"><Pencil size={13} aria-hidden="true" /> {s.subdominio ? 'Trocar' : 'Escolher'}</button>
      </span>
    )],
    ['Código (clientes) · equipe', [s.codigo, s.codigo_equipe].filter(Boolean).join(' · ')],
    ['Plano · agendas previstas', [{ autonoma: 'Autônoma', pro: 'Pro', promais: 'Pro+' }[s.plano] ?? s.plano, s.equipe_prevista ? `${s.equipe_prevista} ${Number(s.equipe_prevista) === 1 ? 'agenda' : 'agendas'}` : null].filter(Boolean).join(' · ')],
    ['A dona também atende', s.dona_atende ? 'sim' : 'não'],
    ['Aceite dos pedidos', { automatico: 'automático', casa: 'a casa confirma', profissional: 'a profissional confirma' }[s.aceite_modo] ?? s.aceite_modo],
    ['Pagamento pelo app', s.pagamento_modo && s.pagamento_modo !== 'nao' ? `${s.pagamento_modo === 'obrigatorio' ? 'obrigatório' : 'opcional'}${s.sinal_pct ? ` · sinal de ${s.sinal_pct}%` : ''}` : 'não'],
    ['Cadastrado em', dataHoraBr(s.created_at)],
    ['Cadastro concluído em', dataHoraBr(s.onboarding_concluido_em)],
    ['Ativado em', dataHoraBr(s.ativado_em)],
    ['No guia de salões', s.aberto_no_guia ? 'sim' : 'não'],
  ]
  return (
    <>
      <dl className="plat-ficha">
        {linhas.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || <span className="muted">—</span>}</dd></div>)}
      </dl>
      {trocando && <TrocarEndereco salao={s} onFechar={() => setTrocando(false)} onTrocou={() => { setTrocando(false); onMudou?.() }} />}
    </>
  )
}
