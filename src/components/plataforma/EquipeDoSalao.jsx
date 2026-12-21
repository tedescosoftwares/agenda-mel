import { useState } from 'react'
import { Check, ChevronDown, Minus } from 'lucide-react'
import { Iniciais, Pilula, Vazio, haQuanto } from './Pecas'
import { IndicadorInstalacao } from './InstalacoesPro'
import { PERMISSOES, vinculoPor, resumoDias } from '../../lib/equipe'
import '../../plataforma-salao.css'

// 5.119 (migração 426): a equipe do salão vista pela MIMO. Antes era "Ativa / Saiu" e "sem conta": não dava para
// separar a profissional que o salão só cadastrou, a que recebeu o convite e ainda não abriu, e a que já entrou e
// arrumou as coisas dela. Cada linha mostra a etapa (com o caminho até "usando o app") e, aberta, o acesso dela e
// o que já está configurado. Sem a migração a tela continua abrindo, só com o que o banco antigo devolve.

const PASSOS = ['Cadastrada', 'Configurada', 'Convidada', 'Entrou', 'App']
const diaHora = (v) => (v ? `${new Date(v).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' })} às ${new Date(v).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : '')

// em que pé ela está: n = quantos passos do caminho já foram dados
export function etapaDe(p, temApp) {
  if (p.excluida_em) return { k: 'inativa', rotulo: 'Perfil excluído', tom: 'cinza', n: 0, texto: 'O salão excluiu o perfil dela.' }
  if (p.situacao === 'inativa' || (p.situacao == null && !p.ativa)) return { k: 'inativa', rotulo: 'Inativa', tom: 'cinza', n: 0, texto: 'Não recebe horários nem aparece para as clientes.' }
  if (p.situacao === 'rascunho') return { k: 'rascunho', rotulo: 'Só nome e WhatsApp', tom: 'cinza', n: 1, texto: 'Ela mandou os dados pelo link da equipe. O salão ainda não configurou.' }
  // 5.120 (428): o salão escolheu "só eu cuido da agenda": ela não vai receber acesso, e isso não é pendência
  if (p.sem_app && !p.tem_conta) return { k: 'semapp', rotulo: 'Na agenda, sem app', tom: 'azul', n: 2, texto: 'O salão escolheu cuidar da agenda dela: ela não recebe acesso ao app, e os pedidos de horário dela vão para a casa.' }
  if (p.tem_conta) return temApp
    ? { k: 'app', rotulo: 'Usando, com o app', tom: 'menta', n: 5, texto: 'Criou a senha, entra na agenda e instalou o MIMO Pro.' }
    : { k: 'entrou', rotulo: 'Entrou, sem o app', tom: 'menta', n: 4, texto: 'Criou a senha e entra na agenda. Ainda não instalou o MIMO Pro.' }
  if (p.convite?.enviado_em) return { k: 'convidada', rotulo: 'Convite enviado', tom: 'ambar', n: 3, texto: 'Recebeu o acesso e ainda não criou a senha.' }
  return { k: 'configurada', rotulo: 'Na agenda, sem convite', tom: 'ambar', n: 2, texto: 'O salão configurou e ela já recebe horários, mas o acesso ao app não foi enviado.' }
}

const ORDEM = ['app', 'entrou', 'convidada', 'configurada', 'semapp', 'rascunho', 'inativa']
const NOME_DA_ETAPA = { app: 'usando com o app', entrou: 'entraram, sem o app', convidada: 'com convite enviado', configurada: 'sem convite', semapp: 'sem app, por escolha do salão', rascunho: 'só nome e WhatsApp', inativa: 'inativas' }

function Fato({ ok, rotulo, children }) {
  return (
    <li className={ok == null ? '' : ok ? 'ok' : 'falta'}>
      <i aria-hidden="true">{ok == null ? null : ok ? <Check size={12} strokeWidth={3} /> : <Minus size={12} strokeWidth={3} />}</i>
      <span><b>{rotulo}</b>{children}</span>
    </li>
  )
}

function Linha({ p, sistemas, erroApps, aberta, onAbrir, foco }) {
  const temApp = Array.isArray(sistemas) ? sistemas.length > 0 : Boolean(sistemas)
  const e = etapaDe(p, temApp)
  const novo = p.situacao !== undefined   // o banco já tem a 426
  const dias = p.usa_horario_salao ? 'o horário do salão' : resumoDias((p.dias ?? []).map((d) => ({ weekday: d, open: true })))
  const temDias = p.usa_horario_salao || (p.dias ?? []).length > 0
  const perm = p.permissoes ?? {}
  const liga = (id) => (id === 'propria_agenda' ? true : id === 'proprias' ? (perm.clientes ?? 'salao') !== 'salao' : id === 'salao' ? (perm.clientes ?? 'salao') === 'salao' : perm[id] ?? true)
  const pode = PERMISSOES.flatMap((g) => g.itens).filter((i) => !i.fixa && liga(i.id)).map((i) => i.nome)
  const feitos = [p.tem_foto, Number(p.servicos) > 0, temDias, p.avisos_ligados].filter(Boolean).length
  return (
    <article className={'pse-linha' + (aberta ? ' aberta' : '') + (e.k === 'inativa' ? ' inativa' : '') + (foco ? ' foco' : '')} id={'equipe-' + p.id} data-teste="plat-equipe-linha">
      <button type="button" className="pse-topo" onClick={onAbrir} aria-expanded={aberta}>
        <span className="pse-quem">
          <Iniciais nome={p.nome} />
          <span>
            <strong>{p.nome}{p.dona && <em>dona</em>}</strong>
            <small className="muted">{[p.especialidade, p.telefone || (p.sem_app ? null : 'sem telefone')].filter(Boolean).join(' · ') || 'sem contato'}</small>
          </span>
        </span>
        <span className="pse-etapa">
          <Pilula tom={e.tom}>{e.rotulo}</Pilula>
          <span className="pse-trilha" aria-label={`Passo ${e.n} de ${PASSOS.length}`}>
            {PASSOS.map((nome, i) => <i key={nome} className={i < e.n ? 'on' : ''} title={nome} />)}
          </span>
        </span>
        <span className="pse-num"><b>{p.trouxe ?? 0}</b><small>trouxe</small></span>
        <span className="pse-num"><b>{p.atendimentos ?? 0}</b><small>atendimentos</small></span>
        <ChevronDown size={18} className="pse-seta" aria-hidden="true" />
      </button>
      {aberta && (
        <div className="pse-corpo" data-teste="plat-equipe-detalhe">
          <p className="pse-resumo">{e.texto}</p>
          <div className="pse-colunas">
            <section>
              <h4>Acesso ao app</h4>
              <ul className="pse-fatos">
                {novo && <Fato ok={Boolean(p.convite?.enviado_em || p.convite?.usado_em || p.tem_conta)} rotulo="Convite">
                  {p.convite?.usado_em ? `usado em ${diaHora(p.convite.usado_em)}`
                    : p.convite?.enviado_em ? `enviado em ${diaHora(p.convite.enviado_em)}, ainda não aberto`
                    : p.convite?.criado_em ? `link criado em ${diaHora(p.convite.criado_em)}, envio não registrado`
                    : p.tem_conta ? 'entrou sem convite pendente' : p.sem_app ? 'o salão escolheu não dar acesso' : 'ainda não enviado'}
                </Fato>}
                <Fato ok={Boolean(p.tem_conta)} rotulo="Conta">
                  {p.tem_conta ? (p.ativada_em ? `entrou em ${diaHora(p.ativada_em)}` : 'tem conta') : p.sem_app ? 'não vai ter (fica só na agenda)' : 'ainda não criou a senha'}
                </Fato>
                {novo && p.tem_conta && <Fato ok={Boolean(p.ultimo_acesso)} rotulo="Último acesso">{p.ultimo_acesso ? `${diaHora(p.ultimo_acesso)} (${haQuanto(p.ultimo_acesso)})` : 'sem registro'}</Fato>}
                <Fato ok={temApp} rotulo="MIMO Pro instalado"><span className="pse-app"><IndicadorInstalacao sistemas={sistemas} erro={erroApps} /></span></Fato>
                {novo && <Fato ok={Boolean(p.avisos_ligados)} rotulo="Avisos no celular">{p.avisos_ligados ? 'ligados' : p.tem_conta ? 'desligados' : 'só depois de entrar'}</Fato>}
                {novo && <Fato rotulo="E-mail">{p.email || 'sem e-mail'}</Fato>}
                <Fato rotulo="Código">{p.codigo}</Fato>
              </ul>
            </section>
            {novo && (
              <section>
                <h4>O que já está configurado <span>{feitos} de 4</span></h4>
                <ul className="pse-fatos">
                  <Fato ok={Number(p.servicos) > 0} rotulo="Serviços">{Number(p.servicos) > 0 ? `${p.servicos}: ${(p.servicos_nomes ?? []).join(', ')}${Number(p.servicos) > (p.servicos_nomes ?? []).length ? '…' : ''}` : 'nenhum serviço ligado a ela'}</Fato>
                  <Fato ok={temDias} rotulo="Dias de atendimento">{temDias ? dias : 'sem dias marcados'}</Fato>
                  <Fato ok={Boolean(p.tem_foto)} rotulo="Foto">{p.tem_foto ? 'tem' : 'sem foto'}</Fato>
                  <Fato ok={Boolean(p.tem_bio)} rotulo="Apresentação">{p.tem_bio ? 'escrita' : 'em branco'}</Fato>
                  <Fato rotulo="Pedidos de horário">{p.aceite_manual ? `ela confirma em até ${p.minutos_para_aceitar ?? 60} min; sem resposta, ${p.ao_expirar === 'cancela' ? 'cancela' : 'confirma'}` : 'entram confirmados na agenda dela'}</Fato>
                  <Fato rotulo="Pode">{pode.length ? pode.map((x) => x.charAt(0).toLowerCase() + x.slice(1)).join('; ') : 'só ver a própria agenda'}</Fato>
                  {p.vinculo && <Fato rotulo="Vínculo">{vinculoPor(p.vinculo)?.nome ?? p.vinculo}</Fato>}
                  <Fato rotulo="Cadastrada em">{diaHora(p.criada_em) || 'sem registro'}{p.configurada_em ? ` · configurada em ${diaHora(p.configurada_em)}` : ''}</Fato>
                </ul>
              </section>
            )}
          </div>
          {!novo && <p className="muted pse-nota">Para ver o convite, o último acesso e o que ela já configurou, o banco precisa da atualização 426 (opção B do .bat).</p>}
        </div>
      )}
    </article>
  )
}

export default function EquipeDoSalao({ equipe, apps, erroApps, foco }) {
  const [aberta, setAberta] = useState(foco ?? null)
  const lista = equipe ?? []
  if (lista.length === 0) return <Vazio>Nenhuma profissional ainda.</Vazio>
  const sistemasDe = (p) => apps?.equipe?.[p.id]
  const tem = (p) => { const s = sistemasDe(p); return Array.isArray(s) ? s.length > 0 : Boolean(s) }
  const conta = {}
  for (const p of lista) { const k = etapaDe(p, tem(p)).k; conta[k] = (conta[k] ?? 0) + 1 }
  return (
    <div className="pse" data-teste="plat-equipe">
      <div className="pse-contagem">
        {ORDEM.filter((k) => conta[k]).map((k) => <span key={k} className={'pse-conta ' + k}><b>{conta[k]}</b> {NOME_DA_ETAPA[k]}</span>)}
      </div>
      <div className="pse-legenda" aria-hidden="true">O caminho de cada uma: {PASSOS.map((n, i) => <span key={n}>{i > 0 && <i>›</i>}{n}</span>)}</div>
      {lista.map((p) => <Linha key={p.id} p={p} sistemas={sistemasDe(p)} erroApps={erroApps} aberta={aberta === p.id} foco={foco === p.id} onAbrir={() => setAberta((a) => (a === p.id ? null : p.id))} />)}
    </div>
  )
}
