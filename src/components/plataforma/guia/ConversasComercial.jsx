// Comercial › Conversas (5.59): uma caixa de entrada só.
// Antes eram três telas embaixo de um seletor (Abordagem, Chamaram o comercial, Criando a conta), cada uma com a sua
// lista e o seu jeito de abrir a conversa. Agora todas as conversas ficam numa lista, filtradas pelo que a equipe precisa
// fazer (Para responder, Aguardando retorno, Com a assistente, Encerradas); a origem é uma etiqueta em cada conversa.
// A conversa abre sempre no mesmo lugar: o Copiloto (com a Inteligência comercial, o Treinamento e o Exportar) para as
// conversas que a equipe abriu; a conversa do número comercial para quem chamou; o cadastro, só para leitura.
// Os números do período (funis) continuam em "ver números".
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Search, X, Plus, ArrowLeft, BarChart3, LoaderCircle, MessagesSquare, Send, Play, Pause, Undo2, Smartphone, ExternalLink, Handshake, Bot, RefreshCw, GraduationCap, SlidersHorizontal, History } from 'lucide-react'
import { supabase, isDemo } from '../../../lib/supabase'
import { chamar } from '../../../lib/pagamento'
import { disparo } from '../../../lib/disparo'
import { faltam, ateQuando } from '../../../lib/restricao'
import { haQuanto } from '../Pecas'
import { tel, quando } from '../../../lib/guiaWa'
import { pegarRecado, deixarRecado } from '../../../lib/guiaPontes'
import { BALDES, ORIGENS, ORIGENS_ANTIGAS, juntarConversas, filtrarConversas, contarPorBalde, comEquipe, iniciais, doAtendente, atendentesDe } from '../../../lib/caixaComercial'
import { useAuth } from '../../../context/AuthContext'
import { useCopilotoAvisos } from './useCopilotoAvisos'
import CopilotoAbordagem from './CopilotoAbordagem'
import NovaConversaCopiloto from './NovaConversaCopiloto'
import TreinamentoCopiloto from './TreinamentoCopiloto'
import ComercialGuia, { SITUACAO } from './ComercialGuia'
import OnboardingGuia from './OnboardingGuia'
import '../../../guia-conversas.css'

const CHAVE_BALDE = 'mimo-comercial-conversas-balde'
const CHAVE_ATENDENTE = 'mimo-comercial-conversas-atendente'
const lerBalde = () => { try { const v = localStorage.getItem(CHAVE_BALDE); return BALDES.some(([id]) => id === v) ? v : 'responder' } catch { return 'responder' } }
const hora = (iso) => (iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '')

// na demonstração o aviso de recusa só aparece quando pedido (sessionStorage), para não poluir as outras telas
const DEMO_RECUSANDO = () => { try { return sessionStorage.getItem('demo-chip-recusando') === '1' ? [{ instancia: 'mimo-disparo', rotulo: 'Chip 1', recusando: true, restrito_ate: new Date(Date.now() + 133 * 60000).toISOString() }] : [] } catch { return [] } }

export default function ConversasComercial({ g, periodo }) {
  const avisos = useCopilotoAvisos()
  const dias = periodo ?? 30
  // quem vem de uma solicitação respondida chega com a conversa certa aberta; quem vem de um pedido do guia, com o número
  const [recado] = useState(() => pegarRecado('conversas'))
  const [com, setCom] = useState(null)       // comercial_painel
  const [cad, setCad] = useState(null)       // guia_onboarding_painel
  const [erro, setErro] = useState('')
  const vivo = useRef(true)
  useEffect(() => { vivo.current = true; return () => { vivo.current = false } }, [])
  const ler = useCallback(async () => {
    // 5.60: a assistente comercial antiga e o cadastro antigo saíram da tela; sem eles, a caixa só lê as conversas do Copiloto
    if (!ORIGENS_ANTIGAS) { setCom({}); setCad({}); return }
    const [a, b] = await Promise.allSettled([supabase.rpc('comercial_painel', { dias_: dias }), supabase.rpc('guia_onboarding_painel', { dias_: dias })])
    if (!vivo.current) return
    const falhas = []
    if (a.status === 'fulfilled' && !a.value.error) setCom(a.value.data ?? {}); else { falhas.push('as conversas do número comercial'); setCom((v) => v ?? {}) }
    if (b.status === 'fulfilled' && !b.value.error) setCad(b.value.data ?? {}); else { falhas.push('os cadastros pelo WhatsApp'); setCad((v) => v ?? {}) }
    setErro(falhas.length ? `Não deu para ler ${falhas.join(' nem ')} agora. O resto está na tela.` : '')
  }, [dias])
  useEffect(() => { ler(); const t = setInterval(() => { if (document.visibilityState === 'visible') ler() }, 20000); return () => clearInterval(t) }, [ler])

  const linhasTodas = useMemo(() => juntarConversas({ abordagem: avisos.lista, comercial: com?.conversas, cadastro: cad?.leads, novas: avisos.novas }), [avisos.lista, avisos.novas, com, cad])
  // 5.69.0 (381): as conversas separadas por atendente. Fica lembrado neste navegador; os contadores acompanham.
  const { user } = useAuth()
  const eu = user?.id ?? null
  const [atendente, setAtendenteJa] = useState(() => { try { return localStorage.getItem(CHAVE_ATENDENTE) || 'todos' } catch { return 'todos' } })
  const atendentes = useMemo(() => atendentesDe(linhasTodas), [linhasTodas])
  // o atendente lembrado que não existe mais (ou é de outra conta neste navegador) volta para todos
  const atendenteValido = atendente === 'todos' || atendente === 'ninguem' || atendente === eu || atendentes.some((a) => a.id === atendente) ? atendente : 'todos'
  const linhas = useMemo(() => doAtendente(linhasTodas, atendenteValido), [linhasTodas, atendenteValido])
  const contagem = useMemo(() => contarPorBalde(linhas), [linhas])
  const [balde, setBaldeJa] = useState(() => (recado?.conversa || recado?.novo ? 'retorno' : lerBalde()))
  const setBalde = (v) => { setBaldeJa(v); try { localStorage.setItem(CHAVE_BALDE, v) } catch { /* sem armazenamento: só não lembra */ } }
  const [origem, setOrigem] = useState('todas')
  const [busca, setBusca] = useState('')
  const [sel, setSel] = useState(recado?.conversa ? 'a:' + recado.conversa : null)
  const [nova, setNova] = useState(!!recado?.novo)
  const [novaInicial, setNovaInicial] = useState(recado?.novo ?? null)   // o número já preenchido em "Nova conversa"
  const [aviso, setAviso] = useState('')
  const [numeros, setNumeros] = useState(false)
  const [treino, setTreino] = useState(false)       // o Treinamento do Copiloto (com o simulador e a base de conhecimento)
  const [prefs, setPrefs] = useState(false)         // o quadro de preferências aberto
  // 5.60.8: confere o histórico do número de vendas e devolve às conversas as respostas que não chegaram ao painel
  // 5.62.0 (373): o WhatsApp está recusando as mensagens de algum número de vendas? (conta restrita nos aparelhos conectados)
  const [recusando, setRecusando] = useState([])
  useEffect(() => {
    let vivo2 = true
    const ler2 = async () => {
      if (document.hidden) return
      if (isDemo) { setRecusando(DEMO_RECUSANDO()); return }
      const { data, error } = await supabase.rpc('abordagem_chips_situacao')
      if (vivo2 && !error && Array.isArray(data)) setRecusando(data.filter((x) => x.recusando || x.restrito_ate))
    }
    ler2(); const t = setInterval(ler2, 60000)
    return () => { vivo2 = false; clearInterval(t) }
  }, [])
  const [buscando, setBuscando] = useState(false)
  const [achado, setAchado] = useState('')          // o resultado da busca, logo abaixo dos botões (aparece também no celular)
  const buscarPerdidas = async () => {
    if (buscando) return
    setBuscando(true); setAchado('')
    try {
      // 5.71.0 (383): além das respostas perdidas, traz o que foi conversado por fora da MIMO (WhatsApp Web ou celular)
      const r = await disparo('copiloto_sincronizar')
      const n = Number(r?.mensagens ?? 0), c = Number(r?.contatos ?? 0), novas = Number(r?.criadas ?? 0), sem = Number(r?.sem_numero ?? 0)
      // 5.71.1: o que foi lido de cada número (todos entram na leitura; o que não respondeu aparece com o motivo)
      const cada = (r?.por_numero ?? []).map((x) => (x.erro ? `${x.rotulo}: não foi lido (${x.erro})` : `${x.rotulo}: ${x.lidas} lidas, ${x.mensagens} trazidas${x.sem_numero ? `, ${x.sem_numero} sem número` : ''}`)).join(' · ')
      const resto = (sem > 0 ? ` ${sem} ${sem === 1 ? 'contato ficou' : 'contatos ficaram'} de fora porque o WhatsApp não informou o número.` : '') + (r?.parcial ? ' Ainda há histórico para ler: toque de novo para continuar.' : '') + (cada ? ` Por número: ${cada}.` : '')
      setAchado((n > 0
        ? `${n} ${n === 1 ? 'mensagem trazida' : 'mensagens trazidas'} em ${c} ${c === 1 ? 'conversa' : 'conversas'}${novas > 0 ? ` (${novas} ${novas === 1 ? 'conversa nova' : 'conversas novas'})` : ''}. Entram com a hora em que aconteceram.`
        : `Nada novo: conferi ${Number(r?.lidas ?? 0)} mensagens dos últimos 30 dias e todas já estão aqui.`) + resto)
      await avisos.lerLista()
    } catch (e) { setAchado(`Não deu para sincronizar agora: ${e?.message || 'tente de novo'}`) }
    finally { if (vivo.current) setBuscando(false) }
  }
  const [digitacao, setDigitacaoJa] = useState(() => { try { return localStorage.getItem('mimo-copiloto-digitacao') === '1' } catch { return false } })
  const setDigitacao = (v) => { setDigitacaoJa(v); try { localStorage.setItem('mimo-copiloto-digitacao', v ? '1' : '0') } catch { /* sem armazenamento */ } }
  // da conversa para a ficha do salão, na aba Salões (na cidade dele)
  const abrirSalao = g?.irPara ? (it) => { deixarRecado('abordagem', { busca: it.nome }); if (it.cidade_slug && it.cidade_slug !== g.cidade) g.escolherCidade?.(it.cidade_slug); g.irPara('abordagem') } : null
  const [celularAberto, setCelularAberto] = useState(!!recado?.conversa || !!recado?.novo)

  // com busca, procura em todos os baldes (a pessoa quer achar a conversa, esteja onde estiver)
  const visiveis = useMemo(() => filtrarConversas(linhas, { balde: busca.trim() ? null : balde, origem, busca }), [linhas, balde, origem, busca])
  const pronto = com !== null && cad !== null
  // a conversa aberta: só a que a pessoa escolheu (mesmo que tenha mudado de balde). 5.60.1: nenhuma abre sozinha, porque
  // abrir marca a conversa como vista e, com "Preparar a resposta sozinho" ligado, faz a IA escrever
  const atual = (sel && linhasTodas.find((l) => l.chave === sel)) || (sel?.startsWith('a:') ? { chave: sel, origem: 'abordagem', id: sel.slice(2), titulo: '' } : null) || null
  const abrir = (l) => { setSel(l.chave); setNova(false); setCelularAberto(true) }
  // 5.65.1: quem chega de outra tela com a conversa já escolhida (depois de abordar, ou pela ficha do salão) cai na
  // lista em que ela está, uma vez só; assim a conversa aberta aparece marcada na lista ao lado.
  const acertouBalde = useRef(!recado?.conversa)
  useEffect(() => {
    if (acertouBalde.current) return
    const l = linhasTodas.find((x) => x.chave === 'a:' + recado.conversa)
    if (!l) return
    acertouBalde.current = true
    setBaldeJa(l.balde)
    // a conversa pedida é de outro atendente que o do filtro lembrado: mostra todos, senão ela não aparece na lista
    setAtendenteJa((a) => (a === 'todos' || (a === 'ninguem' ? !l.atendenteId : l.atendenteId === a) ? a : 'todos'))
  }, [linhasTodas, recado])
  const mudarBalde = (id) => { setBalde(id); setSel(null); setNova(false) }

  // a caixa vai até o fim da tela
  const caixaRef = useRef(null)
  const [altura, setAltura] = useState(null)
  useEffect(() => {
    if (numeros || treino) return
    const medir = () => { const el = caixaRef.current; if (!el) return; const topo = el.getBoundingClientRect().top; if (topo < 40) return; setAltura(Math.max(540, Math.round(window.innerHeight - topo - 16))) }
    medir(); const t1 = setTimeout(medir, 120), t2 = setTimeout(medir, 600)
    window.addEventListener('resize', medir)
    return () => { clearTimeout(t1); clearTimeout(t2); window.removeEventListener('resize', medir) }
  }, [numeros, treino, erro])

  const totais = com?.totais ?? {}
  if (numeros) return <NumerosDoPeriodo g={g} periodo={periodo} onVoltar={() => setNumeros(false)} />
  if (treino) return (
    <div className="cx cx-treino-tela" data-teste="cx-treino-tela">
      <div className="cx-topo"><button type="button" className="cx-voltar-numeros" onClick={() => setTreino(false)}><ArrowLeft size={15} /> Voltar às conversas</button></div>
      <div className="pa-copiloto cx-treino"><TreinamentoCopiloto onFechar={() => setTreino(false)} /></div>
    </div>
  )
  return (
    <div className="cx" data-teste="comercial-conversas">
      <div className="cx-topo">
        <div className="cx-baldes" role="tablist" aria-label="O que precisa ser feito">
          {BALDES.map(([id, rotulo, cor, dica]) => (
            <button key={id} type="button" role="tab" aria-selected={balde === id && !busca.trim()} className={'cx-balde ' + cor + (balde === id && !busca.trim() ? ' ativo' : '')} onClick={() => mudarBalde(id)} title={dica} data-teste={'cx-balde-' + id}>
              <i aria-hidden="true" />{rotulo} <b>{pronto ? contagem[id] : '…'}</b>
            </button>
          ))}
        </div>
        <div className="cx-acoes">
          {ORIGENS_ANTIGAS && (
            <button type="button" className="cx-numeros" onClick={() => setNumeros(true)} data-teste="cx-ver-numeros">
              <BarChart3 size={15} aria-hidden="true" />
              <span><b>{linhas.length}</b> {linhas.length === 1 ? 'conversa' : 'conversas'} {dias === 1 ? 'hoje' : `em ${dias} dias`}{Number(totais.quer_comecar ?? 0) > 0 ? <> · <b>{totais.quer_comecar}</b> {Number(totais.quer_comecar) === 1 ? 'quer' : 'querem'} começar</> : null}</span>
              <em>ver números</em>
            </button>
          )}
          <button type="button" className="cx-acao" onClick={() => setTreino(true)} title="O que a IA sabe e como ela conduz: a Academia, a base de conhecimento e o simulador de conversas" data-teste="cx-treino"><GraduationCap size={15} aria-hidden="true" /> Treinamento e simulador</button>
          <button type="button" className="cx-acao" onClick={buscarPerdidas} disabled={buscando} title="Confere o histórico dos números de vendas (30 dias) e traz as conversas e respostas que não estão aqui, inclusive o que foi escrito pelo WhatsApp Web ou pelo celular. Não envia nada." data-teste="cx-perdidas">{buscando ? <LoaderCircle size={15} className="pg-gira" aria-hidden="true" /> : <History size={15} aria-hidden="true" />} {buscando ? 'Sincronizando…' : 'Sincronizar conversas'}</button>
          <div className="cx-prefs">
            <button type="button" className={'cx-acao' + (prefs ? ' ativo' : '')} onClick={() => setPrefs((v) => !v)} aria-expanded={prefs} data-teste="cx-prefs"><SlidersHorizontal size={15} aria-hidden="true" /> Preferências</button>
            {prefs && (<>
              <button type="button" className="cx-prefs-fundo" aria-label="Fechar as preferências" onClick={() => setPrefs(false)} />
              <div className="cx-prefs-caixa" role="dialog" aria-label="Preferências das conversas" data-teste="cx-prefs-caixa">
                <Chave ligado={avisos.som} onMudar={avisos.mudarSom} titulo="Som quando chega mensagem" texto={avisos.som && !avisos.audioPronto ? 'Clique em qualquer lugar da tela para liberar o áudio.' : 'Toca um aviso quando um salão responde.'} />
                <Chave ligado={avisos.automatico} onMudar={avisos.mudarAuto} titulo="Preparar a resposta sozinho" texto="A IA escreve o rascunho da conversa aberta assim que o salão responde. O envio é sempre seu." />
                <Chave ligado={digitacao} onMudar={setDigitacao} titulo="Mostrar “digitando…” antes de enviar" texto="O salão vê o digitando por alguns segundos antes de a mensagem chegar." />
              </div>
            </>)}
          </div>
        </div>
      </div>
      {recusando.length > 0 && <p className="cx-recusando" role="alert" data-teste="cx-recusando">{recusando.map((x) => <b key={x.instancia}>{x.restrito_ate ? `O ${x.rotulo} está restrito pelo WhatsApp até ${ateQuando(x.restrito_ate)} (faltam ${faltam(x.restrito_ate)}). ` : `O WhatsApp está recusando as mensagens do ${x.rotulo} (conta restrita nos aparelhos conectados). `}</b>)}Enquanto isso, abordagens novas por {recusando.length === 1 ? 'esse número' : 'esses números'} ficam pausadas. Quem escreveu há pouco pode ser respondido; para os outros, use o WhatsApp do celular do chip.{recusando.some((x) => !x.restrito_ate) ? ' Para ver a contagem aqui, marque o prazo em Números.' : ''}</p>}
      {achado && <p className="cx-aviso cx-achado" role="status" data-teste="cx-achado">{achado} <button type="button" onClick={() => setAchado('')} aria-label="Fechar aviso"><X size={13} /></button></p>}
      {(erro || avisos.erro) && <div className="alert alert-error cx-erro">{erro || avisos.erro} <button type="button" className="plat-link" onClick={() => { ler(); avisos.lerLista() }}><RefreshCw size={13} /> Tentar de novo</button></div>}

      <div className={'cx-caixa' + (celularAberto ? ' aberta' : '')} ref={caixaRef} style={altura ? { height: altura } : undefined}>
        <aside className="cx-col cx-lista-col">
          <div className="cx-busca">
            <label><Search size={15} aria-hidden="true" /><input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Salão, pessoa ou telefone" aria-label="Buscar conversa" data-teste="cx-busca" />{busca && <button type="button" onClick={() => setBusca('')} aria-label="Limpar"><X size={13} /></button>}</label>
            <button type="button" className="cx-nova" onClick={() => { setAviso(''); setNovaInicial(null); setNova(true); setCelularAberto(true) }} data-teste="cx-nova" title="Abrir uma conversa por número, pelo chip de vendas"><Plus size={15} /> Nova</button>
          </div>
          <div className="cx-sub">
            <span>{busca.trim() ? `${visiveis.length} ${visiveis.length === 1 ? 'achada' : 'achadas'} em todas` : `${visiveis.length} ${visiveis.length === 1 ? 'conversa' : 'conversas'}`}</span>
            {ORIGENS_ANTIGAS ? (
              <select value={origem} onChange={(e) => { setOrigem(e.target.value); setSel(null) }} aria-label="De onde veio a conversa" data-teste="cx-origem">
                <option value="todas">Todas as origens</option>
                {Object.entries(ORIGENS).map(([id, [rotulo]]) => <option key={id} value={id}>{rotulo}</option>)}
              </select>
            ) : (
              <select value={atendenteValido} onChange={(e) => { setAtendenteJa(e.target.value); setSel(null); try { localStorage.setItem(CHAVE_ATENDENTE, e.target.value) } catch { /* sem armazenamento: só não lembra */ } }} aria-label="De qual atendente" title="O atendente de uma conversa é quem mandou a última mensagem da equipe" data-teste="cx-atendente">
                <option value="todos">Todos os atendentes</option>
                {eu && <option value={eu}>Minhas conversas</option>}
                {atendentes.filter((a) => a.id !== eu).map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}
                <option value="ninguem">Sem atendente</option>
              </select>
            )}
          </div>
          <ul className="cx-lista" data-teste="cx-lista">
            {!pronto && linhas.length === 0 && <li className="cx-vazio"><LoaderCircle className="pg-gira" size={18} /> Abrindo as conversas…</li>}
            {pronto && visiveis.length === 0 && <li className="cx-vazio">{busca.trim() ? 'Nenhuma conversa com essa busca.' : VAZIO[balde]}</li>}
            {visiveis.map((l) => <Item key={l.chave} l={l} ativo={atual?.chave === l.chave && !nova} onAbrir={() => abrir(l)} />)}
          </ul>
        </aside>

        <section className="cx-conversa" data-teste="cx-conversa">
          <button type="button" className="cx-voltar" onClick={() => setCelularAberto(false)}><ArrowLeft size={15} /> Conversas</button>
          {aviso && <p className="cx-aviso">{aviso} <button type="button" onClick={() => setAviso('')} aria-label="Fechar aviso"><X size={13} /></button></p>}
          {nova ? (
            <div className="cx-meio cx-nova-caixa" data-teste="cx-nova-caixa">
              <header className="cx-cab"><span className="cx-av">+</span><div><b>Nova conversa</b><small>Pelo chip de vendas, para um número que ainda não está na lista</small></div></header>
              <div className="cx-nova-form">
                <NovaConversaCopiloto key={novaInicial?.telefone ?? 'vazia'} inicial={novaInicial} digitacao={digitacao} onFechar={() => setNova(false)}
                  aoAbrir={async (conversa, existente) => { setNova(false); setAviso(existente ? 'Esse número já tinha uma conversa aqui. Abri a que existe; nada foi enviado.' : ''); await avisos.lerLista(); setBaldeJa('retorno'); setSel('a:' + conversa) }} />
              </div>
            </div>
          ) : !atual ? (
            <div className="cx-nada"><MessagesSquare size={30} aria-hidden="true" /><b>{visiveis.length ? 'Escolha uma conversa' : 'Nenhuma conversa aqui'}</b><span>{!pronto ? 'Abrindo as conversas…' : visiveis.length ? 'Toque numa conversa da lista para abrir.' : VAZIO[balde]}</span></div>
          ) : atual.origem === 'abordagem' ? (
            <CopilotoAbordagem key={atual.id} embutido avisos={avisos} inicial={atual.id} dias={dias} onFechar={() => {}} digitacaoFora={digitacao} aoAbrirSalao={abrirSalao} />
          ) : atual.origem === 'comercial' ? (
            <ConversaComercial key={atual.id} linha={atual} cfg={com?.config} g={g} onMudou={ler} onAviso={setAviso} />
          ) : (
            <ConversaCadastro key={atual.id} linha={atual} onChamar={(novo) => { setAviso(''); setNovaInicial(novo); setNova(true) }} />
          )}
        </section>
      </div>
    </div>
  )
}
const VAZIO = {
  responder: 'Ninguém esperando resposta da equipe agora.',
  retorno: 'Nenhuma conversa aguardando o salão voltar.',
  assistente: ORIGENS_ANTIGAS ? 'A assistente não está conversando com ninguém agora.' : 'Ninguém em implantação agora. A implantação começa numa conversa, em Mais opções › Ativar assistente de implantação.',
  encerradas: ORIGENS_ANTIGAS ? 'Nenhuma conversa encerrada no período.' : 'Nenhuma conta criada pela implantação ainda.',
}
const QUEM = { salao: '', equipe: 'Equipe: ', assistente: 'Assistente: ' }

// uma preferência de ligar e desligar, com o nome e o que ela faz
function Chave({ ligado, onMudar, titulo, texto }) {
  return (
    <label className="cx-chave">
      <input type="checkbox" role="switch" checked={!!ligado} onChange={(e) => onMudar(e.target.checked)} />
      <i aria-hidden="true" />
      <span><b>{titulo}</b><small>{texto}</small></span>
    </label>
  )
}

function Item({ l, ativo, onAbrir }) {
  const [rotOrigem, corOrigem] = ORIGENS[l.origem]
  return (
    <li>
      <button type="button" className={'cx-item' + (ativo ? ' ativo' : '') + (l.nova ? ' nova' : '')} onClick={onAbrir} data-teste="cx-item" data-origem={l.origem}>
        <span className={'cx-av ' + l.origem} aria-hidden="true">{iniciais(l.titulo)}</span>
        <span className="cx-item-meio">
          <b>{l.titulo}</b>
          <span className="cx-item-msg">{l.pessoa && l.ultimaDe === 'salao' ? l.pessoa.split(' ')[0] + ': ' : l.ultimaPor ? l.ultimaPor + ': ' : QUEM[l.ultimaDe] ?? ''}{l.ultima || 'sem mensagens'}</span>
          <span className="cx-tags">{ORIGENS_ANTIGAS && <span className={'cx-tag ' + corOrigem}>{rotOrigem}</span>}{l.etapa && <span className={'cx-tag ' + (l.etapa[1] || '')}>{l.etapa[0]}</span>}<small>{[l.cidade, ORIGENS_ANTIGAS ? null : l.chip].filter(Boolean).join(' · ')}</small></span>
        </span>
        <span className="cx-item-fim"><time title={l.em ? quando(l.em) : undefined}>{haQuanto(l.em)}</time>{l.nova && <i aria-label="mensagem nova" />}</span>
      </button>
    </li>
  )
}

// as bolhas, iguais para todas as origens: branco = salão, lilás = assistente (robô), rosa = equipe
function Bolhas({ mensagens, quemE = 'Salão' }) {
  const ref = useRef(null)
  const n = mensagens?.length ?? 0
  useEffect(() => { ref.current?.scrollTo({ top: ref.current.scrollHeight }) }, [n])
  return (
    <div className="cx-msgs" ref={ref} data-teste="cx-msgs">
      {n === 0 && <p className="cx-msgs-vazio">Sem mensagens ainda.</p>}
      {(mensagens ?? []).map((m, i) => {
        const tipo = m.q === 'lead' || m.q === 'cliente' ? 'salao' : m.q === 'equipe' ? 'equipe' : m.q === 'sistema' ? 'sistema' : 'ia'
        if (tipo === 'sistema') return <div key={i} className="cx-sistema">{m.t}</div>
        return <div key={i} className={'cx-b ' + tipo}>{m.t}<small>{tipo === 'salao' ? quemE : tipo === 'equipe' ? 'equipe' : 'assistente'}{m.em || m.h ? ' · ' + hora(m.em || m.h) : ''}</small></div>
      })}
    </div>
  )
}

// ---- o salão chamou o número comercial: a assistente atende e a equipe pode assumir ----
function ConversaComercial({ linha, cfg, g, onMudou, onAviso }) {
  const [c, setC] = useState(null)
  const [erro, setErro] = useState('')
  const [texto, setTexto] = useState('')
  const [ocupado, setOcupado] = useState('')
  const vivo = useRef(true)
  useEffect(() => { vivo.current = true; return () => { vivo.current = false } }, [])
  const ler = useCallback(async () => {
    const { data, error } = await supabase.rpc('comercial_conversa', { id_: linha.id })
    if (!vivo.current) return
    if (error) setErro(error.message); else { setErro(''); setC(data) }
  }, [linha.id])
  useEffect(() => { ler(); const t = setInterval(() => { if (document.visibilityState === 'visible') ler() }, 8000); return () => clearInterval(t) }, [ler])
  const acao = async (nome, fn) => {
    setOcupado(nome)
    try { await fn(); await ler(); onMudou?.() } catch (e) { onAviso?.(e.message) } finally { if (vivo.current) setOcupado('') }
  }
  const rpc = (nome, args) => supabase.rpc(nome, args).then(({ error }) => { if (error) throw new Error(error.message) })
  const responder = (e) => { e.preventDefault(); const t = texto.trim(); if (!t) return; acao('enviar', async () => { await chamar('comercial', { acao: 'enviar', conversa: linha.id, texto: t }); setTexto('') }) }
  if (!c) return <div className="cx-nada">{erro ? <span>{erro}</span> : <><LoaderCircle className="pg-gira" size={22} /><span>Abrindo a conversa…</span></>}</div>
  const d = c.dados ?? {}
  const nossa = comEquipe(c)
  const assistente = cfg?.nome || 'a assistente'
  const nome = d.nome || c.nome_perfil || ''
  const titulo = c.lugar?.nome || d.salao || nome || 'Sem nome ainda'
  const fatos = [
    d.cidade && ['Cidade', d.cidade + (d.cidade_coberta === false ? ' (fora do guia)' : '')], d.salao && ['Salão', d.salao],
    d.autonoma != null && ['Como atende', d.autonoma === true ? 'Autônoma' : 'Salão com equipe'], d.email && ['E-mail', d.email], d.interesse && ['Interesse', d.interesse],
    d.fotos_pedidas && ['Fotos', 'Pediu as fotos (e-mail enviado)'], d.incluir_guia && ['Guia', 'Quer entrar no guia'],
  ].filter(Boolean)
  return (<>
    <div className="cx-meio" data-teste="cx-conversa-comercial">
      <header className="cx-cab">
        <span className="cx-av comercial" aria-hidden="true">{iniciais(titulo)}</span>
        <div><b>{titulo}</b><small>{[nome && nome !== titulo ? nome : null, tel(c.telefone), d.cidade || c.lugar?.cidade].filter(Boolean).join(' · ')}</small></div>
        <select className="cx-etapa" value={c.situacao} disabled={!!ocupado} onChange={(e) => acao('situacao', () => rpc('comercial_situacao', { id_: c.id, situacao_: e.target.value }))} aria-label="Em que pé está" data-teste="cx-situacao">
          {Object.entries(SITUACAO).map(([k, [r]]) => <option key={k} value={k}>{r.replace(' 💗', '')}</option>)}
        </select>
      </header>
      <div className={'cx-quem ' + (c.pausada ? 'cinza' : nossa ? 'ambar' : 'roxo')} data-teste="cx-quem">
        <Bot size={15} aria-hidden="true" />
        <span>{c.pausada ? 'Pausada: a assistente não responde aqui.' : nossa ? `A equipe assumiu até ${hora(c.humano_ate)}: a assistente está calada.` : `Quem está respondendo é ${assistente} (robô).`}</span>
        {(nossa || c.pausada) && <button type="button" disabled={!!ocupado} onClick={() => acao('reativar', () => rpc('comercial_reativar', { id_: c.id }))} data-teste="cx-devolver"><Play size={13} /> Devolver para a assistente</button>}
        {!nossa && !c.pausada && <button type="button" disabled={!!ocupado} onClick={() => acao('intervir', () => rpc('comercial_intervir', { id_: c.id }))} data-teste="cx-assumir"><Undo2 size={13} /> Assumir por {cfg?.silencio_min ?? 30} min</button>}
      </div>
      <Bolhas mensagens={c.mensagens} quemE={nome ? nome.split(' ')[0] : 'Salão'} />
      {!c.teste && (
        <form className="cx-comp" onSubmit={responder}>
          <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={2} maxLength={4000} placeholder="Escreva a resposta…" aria-label="Resposta da equipe" data-teste="cx-resposta" />
          <div className="cx-comp-linha">
            <small>Sai pelo <b>número comercial</b>. Ao enviar, a assistente cala por {cfg?.silencio_min ?? 30} min.</small>
            <button type="submit" className="cx-enviar" disabled={!!ocupado || !texto.trim()} data-teste="cx-enviar">{ocupado === 'enviar' ? <LoaderCircle className="pg-gira" size={15} /> : <Send size={15} />} Enviar</button>
          </div>
        </form>
      )}
    </div>
    <aside className="cx-lado" data-teste="cx-lado">
      <div><h4>Em que pé está</h4><p><b>{(SITUACAO[c.situacao]?.[0] ?? c.situacao).replace(' 💗', '')}</b></p><small>{c.mensagens?.length ?? 0} mensagens · começou {haQuanto(c.criado_em)}</small></div>
      <div><h4>O que a assistente anotou</h4>
        {fatos.length === 0 ? <small>Nada anotado ainda.</small> : <dl className="cx-fatos">{fatos.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      </div>
      {c.lugar && (
        <div><h4>O salão no guia</h4>
          <p><b>{c.lugar.nome}</b>{c.lugar.na_mimo ? ' · já na MIMO' : ''}</p>
          <a className="cx-link" href={`/saloes/${c.lugar.cidade_slug}/${c.lugar.slug}`} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} /> Ver a página do salão</a>
          {g?.irPara && <button type="button" className="cx-link" onClick={() => g.irPara('abordagem', { busca: c.lugar.nome })}><Handshake size={13} /> Abrir a ficha em Salões</button>}
        </div>
      )}
      <div><h4>Mais</h4>
        {!c.pausada && <button type="button" className="cx-link" disabled={!!ocupado} onClick={() => acao('pausar', () => rpc('comercial_pausar', { id_: c.id, pausar_: true }))} data-teste="cx-pausar"><Pause size={13} /> Pausar a assistente de vez nesta conversa</button>}
        <a className="cx-link" href={`https://wa.me/${String(c.telefone).replace(/\D/g, '')}`} target="_blank" rel="noopener noreferrer"><Smartphone size={13} /> Abrir no celular</a>
      </div>
    </aside>
  </>)
}

// ---- criando a conta pelo WhatsApp: quem conversa é a assistente de cadastro; a equipe lê e pode chamar pelo chip ----
const PASSO = { tipo: 'tipo de conta', documento: 'CNPJ/CPF', endereco: 'endereço', nome: 'nome do negócio', profissionais: 'profissionais', servicos: 'serviços', horarios: 'horários', email: 'e-mail', telefone: 'WhatsApp do salão', explicacoes: 'explicações', resumo: 'resumo', link: 'link' }
function ConversaCadastro({ linha, onChamar }) {
  const [l, setL] = useState(null)
  const [erro, setErro] = useState('')
  useEffect(() => {
    let vivo = true
    const ler = async () => { const { data, error } = await supabase.rpc('guia_onboarding_lead', { id_: linha.id }); if (!vivo) return; if (error) setErro(error.message); else { setErro(''); setL(data) } }
    ler(); const t = setInterval(() => { if (document.visibilityState === 'visible') ler() }, 10000)
    return () => { vivo = false; clearInterval(t) }
  }, [linha.id])
  if (!l) return <div className="cx-nada">{erro ? <span>{erro}</span> : <><LoaderCircle className="pg-gira" size={22} /><span>Abrindo a conversa…</span></>}</div>
  const d = l.dados ?? {}
  const titulo = d.nome || linha.titulo
  const onde = l.concluido_em ? 'Conta criada' : l.token_expira ? (l.aberto_em ? 'Abriu o link; falta criar a senha' : 'Link enviado; ainda não abriu') : l.estado === 'encerrada' ? `Parou em: ${PASSO[d.passo] ?? d.passo ?? 'início'}` : l.estado === 'coletando' ? `Está em: ${PASSO[d.passo] ?? d.passo}` : 'A assistente perguntou se é profissional'
  const fatos = [
    d.tipo && ['Tipo de conta', d.tipo === 'autonoma' ? 'Autônoma' : d.tipo === 'salao' ? 'Salão' : d.tipo], d.cnpj && ['CNPJ', d.cnpj], d.email && ['E-mail', d.email], d.endereco?.cidade && ['Cidade', d.endereco.cidade],
    d.profissionais && ['Profissionais', String(d.profissionais)], l.salao && ['Conta criada', l.salao],
  ].filter(Boolean)
  const aberta = !['concluido', 'encerrada'].includes(l.estado)
  return (<>
    <div className="cx-meio" data-teste="cx-conversa-cadastro">
      <header className="cx-cab">
        <span className="cx-av cadastro" aria-hidden="true">{iniciais(titulo)}</span>
        <div><b>{titulo}</b><small>{[tel(l.telefone), d.endereco?.cidade].filter(Boolean).join(' · ')}</small></div>
        <span className="cx-tag roxo">{linha.etapa?.[0] ?? l.estado}</span>
      </header>
      <div className="cx-quem roxo"><Bot size={15} aria-hidden="true" /><span>{aberta ? 'Quem conversa aqui é a assistente de cadastro (robô). A equipe só lê.' : 'Cadastro terminado. A equipe só lê.'}</span>
        <button type="button" onClick={() => onChamar({ telefone: String(l.telefone ?? '').replace(/\D/g, ''), nome: d.nome || '' })} data-teste="cx-chamar"><Handshake size={13} /> Chamar pelo chip de vendas</button>
      </div>
      <Bolhas mensagens={l.mensagens} quemE={d.nome ? String(d.nome).split(' ')[0] : 'Pessoa'} />
    </div>
    <aside className="cx-lado" data-teste="cx-lado">
      <div><h4>Em que pé está</h4><p><b>{onde}</b></p><small>{l.mensagens?.length ?? 0} mensagens · entrou {haQuanto(l.criado_em)}</small></div>
      <div><h4>O que já informou</h4>{fatos.length === 0 ? <small>Nada ainda.</small> : <dl className="cx-fatos">{fatos.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}</div>
      <div><h4>Mais</h4><a className="cx-link" href={`https://wa.me/${String(l.telefone).replace(/\D/g, '')}`} target="_blank" rel="noopener noreferrer"><Smartphone size={13} /> Abrir no celular</a></div>
    </aside>
  </>)
}

// ---- os números do período: os dois funis de antes, sem tirar nada ----
function NumerosDoPeriodo({ g, periodo, onVoltar }) {
  const [qual, setQual] = useState('comercial')
  return (
    <div className="cx cx-numeros-tela" data-teste="cx-numeros-tela">
      <div className="cx-topo">
        <button type="button" className="cx-voltar-numeros" onClick={onVoltar}><ArrowLeft size={15} /> Voltar às conversas</button>
        <div className="cx-baldes" role="tablist" aria-label="Quais números">
          <button type="button" role="tab" aria-selected={qual === 'comercial'} className={'cx-balde' + (qual === 'comercial' ? ' ativo' : '')} onClick={() => setQual('comercial')}>O salão chamou (número comercial)</button>
          <button type="button" role="tab" aria-selected={qual === 'cadastro'} className={'cx-balde' + (qual === 'cadastro' ? ' ativo' : '')} onClick={() => setQual('cadastro')}>Criando a conta (cadastro pelo WhatsApp)</button>
        </div>
      </div>
      {qual === 'comercial' ? <ComercialGuia g={g} modo="conversas" periodo={periodo} /> : <OnboardingGuia modo="conversas" periodo={periodo} />}
    </div>
  )
}
