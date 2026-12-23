import { Link } from 'react-router-dom'
import { Painel, haQuanto } from '../Pecas'
import { linkDaCliente, dia, acaoDaEquipe, nomeDoAparelho, acessoDaConta, haQuantoTempo } from '../../../lib/clientesNaPlataforma'
import { SimNao } from './Pecinhas'
import { Users, Eye, Combine } from 'lucide-react'


// Cadastro: os dados dela, os avisos (que a equipe desliga a pedido dela), os cadastros com o mesmo telefone
// (com o botão de juntar) e quem da equipe consultou ou mexeu nesta ficha.
export default function AbaCadastro({ d, acoes }) {
  const c = d.cadastro, conta = c.tipo === 'conta'
  const pode = Array.isArray(d.acessos)   // banco com a 438 em diante: as ações existem
  return (
    <div className="plat-cli-colunas">
      <Painel titulo="Dados do cadastro" sub={conta ? 'O que ela informou no app.' : 'O que o salão anotou na ficha.'} direita={pode ? <button className="btn btn-ghost btn-mini" onClick={acoes.corrigir} data-teste="cli-plat-corrigir">Corrigir nome ou telefone</button> : <span />}>
        <dl className="plat-ficha">
          <div><dt>Nome</dt><dd>{c.nome}</dd></div>
          <div><dt>Telefone</dt><dd>{c.telefone || '—'}{conta && c.telefone && <small className={'plat-cli-conf ' + (c.telefone_verificado ? 'sim' : 'nao')}>{c.telefone_verificado ? 'confirmado por código' : 'não confirmado'}</small>}{c.sem_whatsapp && <small className="plat-cli-conf nao">sem WhatsApp</small>}</dd></div>
          <div><dt>E-mail</dt><dd>{c.email || '—'}</dd></div>
          <div><dt>Nascimento</dt><dd>{c.nascimento ? dia(c.nascimento) : '—'}</dd></div>
          {conta ? <>
            <div><dt>Conta criada em</dt><dd>{dia(c.desde)}</dd></div>
            <div><dt>Acesso</dt><dd>{(() => { const a = acessoDaConta({ logada: c.logada, aparelhos: c.aparelhos, vista_em: c.vista_em, ultimo_login: c.ultimo_acesso })
              if (!a) return c.ultimo_acesso ? `último login em ${dia(c.ultimo_acesso)} (${haQuanto(c.ultimo_acesso)})` : 'nunca entrou'
              return <><strong className={'plat-cli-acesso-d ' + a.estado}>{a.estado === 'logada' ? (c.aparelhos > 1 ? `Logada em ${c.aparelhos} aparelhos` : 'Logada') : a.estado === 'deslogada' ? 'Deslogada' : 'Nunca entrou'}</strong>
                {a.estado === 'logada' && <small className="muted">vista por último {haQuantoTempo(c.vista_em)}; conta aberta, não quer dizer app aberto agora</small>}
                {c.ultimo_acesso && <small className="muted">último login em {dia(c.ultimo_acesso)}</small>}</> })()}</dd></div>
            <div><dt>App</dt><dd>
              {!c.app?.length && !c.app_loja?.length ? 'não identificado' : null}
              {(c.app_loja ?? []).map((a, i) => <span key={i} className="plat-cli-app">App da loja no {nomeDoAparelho(a.plataforma)}{a.aparelho ? <small className="muted">{a.aparelho}</small> : null}{a.visto ? <small className="muted">visto em {dia(a.visto)}</small> : null}</span>)}
              {c.app?.length ? <span className="plat-cli-app">Instalado pelo navegador no {c.app.map(nomeDoAparelho).join(' e no ')}</span> : null}
              {(c.app?.length || c.app_loja?.length) ? <small className="plat-cli-conf nao">visto em algum momento; pode já ter sido desinstalado</small> : <small className="muted">ela entra pelo navegador, ou ainda não abriu o app</small>}
            </dd></div>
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
        {conta ? <Painel titulo="Avisos que ela recebe" sub={pode ? 'Desligue quando ela pedir. Fica registrado.' : 'O que ela deixou ligado no app.'}>
          <ul className="plat-cli-avisos">
            <li><span>Lembretes e avisos do horário</span>{pode ? <button type="button" className={'switch' + (c.aceita_lembretes ? ' on' : '')} role="switch" aria-checked={c.aceita_lembretes} aria-label="Lembretes e avisos do horário" onClick={() => acoes.avisos('lembretes', !c.aceita_lembretes)} data-teste="cli-plat-lembretes" /> : <SimNao v={c.aceita_lembretes} sim="recebe" nao="pediu para não receber" />}</li>
            <li><span>E-mails</span>{pode ? <button type="button" className={'switch' + (c.aceita_email ? ' on' : '')} role="switch" aria-checked={c.aceita_email} aria-label="E-mails" onClick={() => acoes.avisos('emails', !c.aceita_email)} /> : <SimNao v={c.aceita_email} sim="recebe" nao="não recebe" />}</li>
            <li><span>Ofertas e novidades<small className="muted">Aceitar é com ela, no app.</small></span>{pode && c.aceita_ofertas ? <button type="button" className="btn btn-ghost btn-mini" onClick={() => acoes.avisos('ofertas', false)}>Desligar</button> : <SimNao v={c.aceita_ofertas} sim="aceitou" nao="não aceitou" />}</li>
          </ul>
        </Painel> : <Painel titulo="Avisos" sub="Sem conta, ela não escolhe avisos no app.">
          <ul className="plat-cli-avisos">
            <li><span>WhatsApp do salão para este telefone<small className="muted">{c.telefone ? 'Confirmação, lembrete e convite de retorno.' : 'A ficha está sem telefone.'}</small></span>{pode && c.telefone ? <button type="button" className={'switch' + (!c.sem_whatsapp ? ' on' : '')} role="switch" aria-checked={!c.sem_whatsapp} aria-label="WhatsApp do salão para este telefone" onClick={() => acoes.avisos('whatsapp', c.sem_whatsapp)} /> : <SimNao v={!c.sem_whatsapp && Boolean(c.telefone)} sim="recebe" nao="não recebe" />}</li>
          </ul>
        </Painel>}

        {d.mesmo_telefone.length > 0 && <Painel Icon={Users} titulo="Mesmo telefone em outro cadastro" sub="Pode ser a mesma pessoa. Juntar leva o histórico da ficha para a conta.">
          <ul className="plat-cli-mesmo">
            {d.mesmo_telefone.map((m) => { const junta = pode && (conta ? m.tipo === 'ficha' : m.tipo === 'conta'); return (
              <li key={m.tipo + m.id}>
                <div><Link className="plat-link" to={linkDaCliente(m.tipo, m.id)}><strong>{m.nome}</strong></Link><small className="muted">{m.tipo === 'conta' ? 'conta no app' : `ficha em ${m.salao}`}</small></div>
                {junta && <button type="button" className="btn btn-ghost btn-mini" onClick={() => acoes.juntar(m)} data-teste="cli-plat-juntar"><Combine size={14} /> Juntar</button>}
              </li>
            ) })}
          </ul>
        </Painel>}

        {pode && <Painel Icon={Eye} titulo="Quem consultou esta ficha" sub="A equipe MIMO, do mais recente para o mais antigo.">
          {d.acessos.length === 0 ? <p className="muted plat-cli-sem">Ninguém ainda.</p> : <ul className="plat-cli-acessos">
            {d.acessos.slice(0, 8).map((a) => <li key={a.id} className={a.acao === 'abriu' ? '' : 'mexeu'}>
              <span><strong>{a.por}</strong> {acaoDaEquipe(a.acao)}{a.acao === 'corrigiu' && a.detalhe?.antes ? <small className="muted">antes: {a.detalhe.antes.nome}{a.detalhe.antes.telefone ? ` · ${a.detalhe.antes.telefone}` : ''}</small> : null}{(a.acao === 'juntou' || a.acao === 'separou') && a.detalhe?.ficha_nome ? <small className="muted">{a.detalhe.ficha_nome} · {a.detalhe.salao}</small> : null}</span>
              <small className="muted">{haQuanto(a.em)}</small>
            </li>)}
          </ul>}
        </Painel>}
      </div>
    </div>
  )
}
