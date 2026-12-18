import { useEffect, useRef, useState } from 'react'
import { Share, SquarePlus, Check, EllipsisVertical, Ellipsis, Menu, Download, Copy, X, BellRing, Zap, Smartphone, ChevronRight, CircleCheck, MonitorDown, AppWindow, Pin, Monitor, TriangleAlert, Play } from 'lucide-react'
import { ehPro } from '../lib/ambiente'
import { aparelho, estaInstalado, podeInstalarDireto, instalarDireto, ouvirInstalacao, cartaoDispensado, dispensarCartao } from '../lib/instalar'
import Portal from './Portal'
import { prepararPasse } from '../lib/passe'
import { urlDoVideo } from '../lib/videos'
import '../instalar-app.css'

// 3.90: ensinar a instalar a MIMO (PWA), com o passo a passo do aparelho de quem está usando.
// Não tem app na loja para isso: o site instalado abre num toque, em tela cheia, e (no iPhone) só
// assim recebe notificação. Três peças: o cartão do topo, a linha da conta e a folha com o guia.
// 3.93: também no computador (Chrome, Edge e Safari do Mac), e para o salão, não só para a equipe.
// `para`: 'equipe' (profissional de um salão), 'salao' (painel do salão), 'pro' (autônoma) ou 'cliente' (4.74).

const NOME_APP = ehPro ? 'MIMO Pro' : 'MIMO'
const ICONE_APP = ehPro ? '/pro-192.png' : '/pwa-192.png'

const AVISOS = {
  equipe: 'os recados do salão chegam na hora',
  salao: 'pedidos, cancelamentos e avisos chegam na hora',
  pro: 'pedidos, cancelamentos e avisos chegam na hora',
  cliente: 'a confirmação e o lembrete do seu horário chegam na hora',
}
const avisosDe = (para) => AVISOS[para] ?? AVISOS.pro

function useInstalacao() {
  const [, setVez] = useState(0)
  useEffect(() => ouvirInstalacao(() => setVez((v) => v + 1)), [])
  return { instalado: estaInstalado(), direto: podeInstalarDireto() }
}

// O cartão no topo (agenda da profissional, Início do salão). Some no app instalado e por uma semana no "Agora não".
export function CartaoInstalar({ para = 'pro' }) {
  const { instalado, direto } = useInstalacao()
  const [fora, setFora] = useState(() => cartaoDispensado())
  const [guia, setGuia] = useState(false)
  if (instalado || fora) return null
  const pc = !aparelho().celular
  const disp = () => { dispensarCartao(); setFora(true) }
  return (
    <>
      <div className="card ia-cartao">
        <img src={ICONE_APP} alt="" className="ia-cartao-icone" width="48" height="48" />
        <div className="ia-cartao-texto">
          <strong>{pc ? 'Instale a MIMO no computador' : 'Coloque a MIMO na tela de início'}</strong>
          <span>{pc ? `Abre numa janela própria, com atalho na área de trabalho, e ${avisosDe(para)}.` : `Abre num toque, como um app, e ${avisosDe(para)}.`}</span>
          <div className="ia-cartao-botoes">
            {direto
              ? <button type="button" className="btn btn-primary btn-mini" onClick={() => instalarDireto()}><Download size={15} /> Instalar</button>
              : <button type="button" className="btn btn-primary btn-mini" onClick={() => setGuia(true)}>Ver como fazer</button>}
            {direto && <button type="button" className="btn btn-ghost btn-mini" onClick={() => setGuia(true)}>Ver passo a passo</button>}
            <button type="button" className="btn btn-ghost btn-mini" onClick={disp}>Agora não</button>
          </div>
        </div>
        <button type="button" className="ia-cartao-fechar" onClick={disp} aria-label="Agora não"><X size={16} /></button>
      </div>
      {guia && <GuiaInstalar para={para} fechar={() => setGuia(false)} />}
    </>
  )
}

// 4.79: o segundo convite da cliente, na tela de "horário marcado": o motivo certo na hora certa. Não olha o "Agora não"
// da semana (é outro momento); some no app instalado.
// 5.111: o lembrete aparece em mais lugares (Início, depois de pagar, no horário marcado, nos Avisos), cada um com o
// seu texto. `lembrar` guarda o "Agora não" por 7 dias naquele lugar; sem ele, some só até a tela ser aberta de novo.
const SEMANA = 7 * 86400e3
const adiado = (chave) => { try { const t = Number(localStorage.getItem('mimo-instalar-' + chave) || 0); return t > 0 && Date.now() - t < SEMANA } catch { return false } }
export function LembreteInstalar({ titulo = 'Instale a MIMO para não perder este horário', texto = null, lembrar = null }) {
  const { instalado, direto } = useInstalacao()
  const [guia, setGuia] = useState(false)
  const [fora, setFora] = useState(() => (lembrar ? adiado(lembrar) : false))
  if (instalado || fora) return null
  const ap = aparelho()
  const fechar = () => { if (lembrar) { try { localStorage.setItem('mimo-instalar-' + lembrar, String(Date.now())) } catch { /* sem armazenamento */ } } setFora(true) }
  return (
    <>
      <div className="card ia-cartao ia-lembrete" data-teste="ia-lembrete">
        <img src={ICONE_APP} alt="" className="ia-cartao-icone" width="48" height="48" />
        <div className="ia-cartao-texto">
          <strong>{titulo}</strong>
          <span>{texto ?? (ap.ios ? 'No iPhone, o lembrete só chega pelo app instalado. ' : 'Instalada, ela te lembra antes do horário e avisa quando o salão confirmar. ')}{texto ? '' : 'Leva 30 segundos e não baixa nada da loja.'}</span>
          <div className="ia-cartao-botoes">
            {direto
              ? <button type="button" className="btn btn-primary btn-mini" onClick={() => instalarDireto()}><Download size={15} /> Instalar</button>
              : <button type="button" className="btn btn-primary btn-mini" onClick={() => setGuia(true)}>Ver como instalar</button>}
            <button type="button" className="btn btn-ghost btn-mini" onClick={fechar}>Agora não</button>
          </div>
        </div>
      </div>
      {guia && <GuiaInstalar para="cliente" fechar={() => setGuia(false)} />}
    </>
  )
}

// 4.33: o convite que abre a cada entrada no painel enquanto a MIMO estiver só no navegador.
// Uma vez por abertura (a aba guarda que já mostrou); "Agora não" fecha só desta vez.
const CHAVE_CONVITE = 'mimo-convite-instalar-visto'
const conviteVisto = () => { try { return sessionStorage.getItem(CHAVE_CONVITE) === '1' } catch { return false } }
// 4.85: para a cliente o convite passou a ser firme. Abre a cada entrada (uma vez por abertura do app, e de novo depois de
// sair da conta e entrar), sem o "Agora não" de uma semana; não fecha tocando fora. Na primeira vez explica as vantagens e
// o "continuar sem instalar" demora alguns segundos para aparecer. `momento="agendou"`: o mesmo convite ao fim de cada
// agendamento, com o motivo do lembrete. No app instalado não aparece nunca.
const CHAVE_JA_PEDI = 'mimo-instalar-ja-pedi'
const jaPedi = () => { try { return localStorage.getItem(CHAVE_JA_PEDI) === '1' } catch { return true } }
export function ConviteInstalar({ para = 'salao', esperaTour = false, momento = 'entrada' }) {
  const { instalado, direto } = useInstalacao()
  const [aberto, setAberto] = useState(false)
  const [guia, setGuia] = useState(false)
  // espera a tela assentar; não disputa com o tour do primeiro dia
  // 4.74: para a cliente o convite é mais leve: "Agora não" vale por uma semana, e não a cada abertura
  const cliente = para === 'cliente'
  const agendou = momento === 'agendou'
  const [primeira] = useState(() => cliente && !agendou && !jaPedi())
  const [podePular, setPodePular] = useState(!primeira)
  // 4.91: no iPhone, o convite aberto já deixa o passe pronto para a instalação levar a sessão junto
  useEffect(() => { if (cliente && (aberto || guia)) prepararPasse() }, [cliente, aberto, guia])
  useEffect(() => {
    if (!aberto || podePular) return
    const t = setTimeout(() => setPodePular(true), 4000)
    return () => clearTimeout(t)
  }, [aberto, podePular])
  useEffect(() => {
    if (!agendou && conviteVisto()) return
    let tour = false
    if (esperaTour) { try { tour = localStorage.getItem('mimo-tour-painel-concluido') !== '1' } catch { /* segue */ } }
    if (tour) return
    const t = setTimeout(() => setAberto(true), 900)
    return () => clearTimeout(t)
  }, [esperaTour, agendou])
  if (instalado) return null
  const ap = aparelho()
  const pc = !ap.celular
  const fechar = () => { try { sessionStorage.setItem(CHAVE_CONVITE, '1') } catch { /* sem armazenamento */ } if (cliente) { try { localStorage.setItem(CHAVE_JA_PEDI, '1') } catch { /* sem armazenamento */ } } setAberto(false) }
  async function instalar() {
    if (direto) { if (await instalarDireto()) fechar(); return }
    fechar(); setGuia(true)
  }
  if (guia) return <GuiaInstalar para={para} fechar={() => setGuia(false)} />
  if (!aberto) return null
  // 4.85: o convite da cliente: capa colorida, as vantagens e o passo a passo do aparelho dela já na mesma tela
  if (cliente) {
    const onde = ap.ios ? 'iPhone' : ap.android ? 'Android' : 'computador'
    const passos = (ap.ios ? passosIphone(ap) : ap.android ? passosAndroid(ap) : passosPc(ap.navegadorPc === 'edge' || ap.navegadorPc === 'safari' ? ap.navegadorPc : 'chrome')).slice(0, 3)
    return (
      <Portal>
        <div className="ia-fundo" data-teste="ia-convite">
          <div className="ia-folha ia-cv" role="dialog" aria-modal="true" aria-labelledby="ia-convite-titulo">
            <div className="ia-cv-capa">
              <img src={ICONE_APP} alt="" width="76" height="76" />
              <h3 id="ia-convite-titulo">{agendou ? 'Horário marcado! Agora instale a MIMO' : primeira ? 'Falta um passo: instale a MIMO' : 'Instale a MIMO no seu ' + (pc ? 'computador' : 'celular')}</h3>
              <p>{agendou
                ? (ap.ios ? 'No iPhone, o lembrete deste horário só chega pelo app instalado.' : 'Instalada, ela te lembra antes deste horário e avisa se o salão mudar alguma coisa.')
                : (ap.ios ? 'No iPhone, o lembrete do seu horário só chega pelo app instalado.' : 'É de graça, leva 30 segundos e não baixa nada da loja.')}</p>
            </div>
            <ul className="ia-cv-vantagens">
              <li><BellRing size={18} /><strong>Lembrete do seu horário</strong></li>
              <li><Zap size={18} /><strong>{pc ? 'Abre num clique' : 'Abre num toque'}</strong></li>
              <li>{pc ? <Monitor size={18} /> : <Smartphone size={18} />}<strong>De graça, sem loja</strong></li>
            </ul>
            {ap.embutido && (
              <div className="ia-aviso atencao"><Share size={18} /><span>Você abriu por dentro de outro app (Instagram ou Facebook). Para instalar, toque nos três pontinhos e escolha <strong>Abrir no navegador</strong>.</span></div>
            )}
            {direto ? (
              <>
                <button type="button" className="btn btn-primary btn-block ia-convite-ir" onClick={instalar} data-teste="ia-convite-instalar"><Download size={18} /> Instalar agora</button>
                <p className="ia-cv-dica">Um toque aqui e depois em <strong>Instalar</strong> na janelinha que o {onde === 'computador' ? 'navegador' : 'celular'} abrir. O ícone da MIMO aparece {pc ? 'no seu computador' : 'na tela inicial'}.</p>
              </>
            ) : (
              <div className="ia-cv-como" data-teste="ia-convite-passos">
                <strong className="ia-cv-como-titulo">Como instalar no seu {onde}</strong>
                <ol className="ia-passos">
                  {passos.map((p, i) => (
                    <li key={i} className="ia-passo">
                      <span className="ia-passo-n">{i + 1}</span>
                      <span className="ia-passo-texto"><strong>{p.titulo}</strong>{i === 0 && <span>{ap.ios ? (ap.iosOutroNavegador ? 'no alto, ao lado do endereço' : 'o quadradinho com a seta, na barra do Safari') : ap.android ? (ap.samsung ? 'as três linhas, na barra de baixo' : 'no canto de cima do navegador') : 'no fim da barra de endereço'}</span>}</span>
                      <span className="ia-passo-botao" aria-hidden="true">{p.botao}</span>
                    </li>
                  ))}
                </ol>
                <p className="ia-cv-dica">Pronto: o ícone da MIMO aparece {pc ? 'no seu computador' : 'na tela de início'}. <button type="button" className="ia-cv-mais" onClick={() => { fechar(); setGuia(true) }}>Ver com mais detalhe</button></p>
              </div>
            )}
            {podePular
              ? <button type="button" className="ia-convite-depois" onClick={fechar} data-teste="ia-convite-depois">Continuar sem instalar</button>
              : <span className="ia-convite-depois ia-convite-espera" aria-hidden="true">&nbsp;</span>}
          </div>
        </div>
      </Portal>
    )
  }
  return (
    <Portal>
      <div className="ia-fundo" onClick={fechar} data-teste="ia-convite">
        <div className="ia-folha ia-convite" role="dialog" aria-modal="true" aria-labelledby="ia-convite-titulo" onClick={(e) => e.stopPropagation()}>
          <span className="ia-pegador" aria-hidden="true" />
          <div className="ia-convite-topo">
            <span className="ia-convite-sino"><BellRing size={15} /></span>
            <img src={ICONE_APP} alt="" width="72" height="72" />
          </div>
          <h3 id="ia-convite-titulo">{agendou ? 'Horário marcado. Agora instale a MIMO' : primeira ? 'Antes de continuar, instale a MIMO' : cliente ? (pc ? 'Instale a MIMO no computador' : 'Instale a MIMO no seu celular') : 'Você está usando a MIMO pelo navegador'}</h3>
          <p className="ia-convite-sub">
            {agendou
              ? (ap.ios ? 'No iPhone, o lembrete deste horário só chega pelo app instalado. Sem instalar, você depende de lembrar sozinha.' : 'Instalada, ela te lembra antes deste horário e avisa quando o salão confirmar ou precisar mudar alguma coisa.')
              : cliente
              ? (ap.ios
                ? 'No iPhone, o lembrete do seu horário só chega pelo app instalado. E ela abre num toque, sem procurar o link do salão.'
                : 'Instalada, ela avisa quando o salão confirma e lembra do seu horário, e abre num toque, sem procurar o link do salão.')
              : ap.ios
              ? 'No iPhone, a notificação só chega pelo app instalado. Sem instalar, um pedido novo ou um cancelamento só aparece quando você abrir o site.'
              : 'Assim é fácil perder um pedido novo ou um cancelamento: fechou a aba, o aviso depende do navegador. Instalada, ela avisa na hora e abre num toque.'}
          </p>
          <ul className="ia-convite-lista">
            <li><BellRing size={17} /> <span><strong>Avisos na hora</strong>{avisosDe(para).replace(' chegam na hora', '')}</span></li>
            <li><Zap size={17} /> <span><strong>{pc ? 'Abre num clique' : 'Abre num toque'}</strong>{pc ? 'atalho no computador, sem procurar a aba' : 'ícone na tela de início, sem procurar o link'}</span></li>
            <li>{pc ? <Monitor size={17} /> : <Smartphone size={17} />} <span><strong>Leva 30 segundos</strong>não baixa nada da loja nem ocupa espaço</span></li>
          </ul>
          <button type="button" className="btn btn-primary btn-block ia-convite-ir" onClick={instalar}><Download size={18} /> {direto ? 'Instalar agora' : 'Instalar: ver como fazer'}</button>
          {podePular
            ? <button type="button" className="ia-convite-depois" onClick={fechar} data-teste="ia-convite-depois">{cliente ? 'Continuar sem instalar' : 'Agora não, continuar no navegador'}</button>
            : <span className="ia-convite-depois ia-convite-espera" aria-hidden="true">&nbsp;</span>}
        </div>
      </div>
    </Portal>
  )
}

// A linha em Conta / Ajustes / Configurações: mostra se já está instalado e abre o guia.
export function LinhaInstalar({ para = 'pro' }) {
  const { instalado } = useInstalacao()
  const [guia, setGuia] = useState(false)
  if (instalado) {
    return (
      <div className="card ia-linha ia-linha-ok">
        <span className="ia-linha-icone ok"><CircleCheck size={20} /></span>
        <span className="ia-linha-texto"><strong>App instalado</strong><span>Você está usando a MIMO instalada neste aparelho.</span></span>
      </div>
    )
  }
  return (
    <>
      <button type="button" className="card ia-linha" onClick={() => setGuia(true)}>
        <img src={ICONE_APP} alt="" className="ia-linha-app" width="40" height="40" />
        <span className="ia-linha-texto"><strong>Instalar a MIMO</strong><span>Passo a passo para iPhone, Android e computador</span></span>
        <ChevronRight size={18} className="ia-linha-seta" />
      </button>
      {guia && <GuiaInstalar para={para} fechar={() => setGuia(false)} />}
    </>
  )
}

// No menu lateral do computador (painel do salão e área da profissional). Some quando já está instalada.
export function InstalarNoMenu({ para = 'pro' }) {
  const { instalado, direto } = useInstalacao()
  const [guia, setGuia] = useState(false)
  if (instalado) return null
  // 4.33: quando o navegador deixa (Chrome e Edge), o clique já abre a janela de instalar; o guia fica de reserva
  const clicar = async () => { if (direto) { await instalarDireto(); return } setGuia(true) }
  return (
    <>
      <button type="button" className="ia-menu" onClick={clicar}>
        <span className="ia-menu-icone"><Download size={16} /></span>
        <span><strong>Instalar a MIMO</strong><small>No computador e no celular</small></span>
      </button>
      {guia && <GuiaInstalar para={para} fechar={() => setGuia(false)} />}
    </>
  )
}

// A folha com o guia. Abre no aparelho de quem usa; dá para trocar entre iPhone, Android e Computador.
// 5.19: os vídeos de instalação (os mesmos do guia do salão), um por aba da folha
const VIDEOS_DE_INSTALAR = {
  iphone: { video: '/videos/instalar-iphone.mp4', capa: '/videos/instalar-iphone.jpg' },
  android: { video: '/videos/instalar-android.mp4', capa: '/videos/instalar-android.jpg' },
  computador: { video: '/videos/instalar-computador.mp4', capa: '/videos/instalar-computador.jpg', deitado: true },
}

export function GuiaInstalar({ fechar, para = 'pro' }) {
  const [videoDe, setVideoDe] = useState(null)   // a aba cujo vídeo está aberto
  const ap = aparelho()
  const { instalado, direto } = useInstalacao()
  const [qual, setQual] = useState(ap.ios ? 'iphone' : ap.android ? 'android' : 'computador')
  const [nav, setNav] = useState(ap.navegadorPc === 'edge' || ap.navegadorPc === 'safari' ? ap.navegadorPc : 'chrome')
  const [copiado, setCopiado] = useState(false)
  const endereco = typeof window === 'undefined' ? '' : window.location.origin
  const enderecoCurto = endereco.replace(/^https?:\/\//, '')

  // o fechar muda a cada desenho de quem abriu: guardo num ref para o efeito rodar uma vez só
  // (senão o "antes" do overflow viraria 'hidden' e a página ficaria travada depois de fechar)
  const fecharRef = useRef(fechar)
  useEffect(() => { fecharRef.current = fechar })
  useEffect(() => {
    const tecla = (e) => { if (e.key === 'Escape') fecharRef.current() }
    document.addEventListener('keydown', tecla)
    const antes = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', tecla); document.body.style.overflow = antes }
  }, [])

  async function copiar() {
    try { await navigator.clipboard.writeText(endereco); setCopiado(true); setTimeout(() => setCopiado(false), 2500) } catch { /* sem área de transferência */ }
  }
  async function direto2() { if (await instalarDireto()) fechar() }

  const noPc = qual === 'computador'
  const passos = qual === 'iphone' ? passosIphone(ap) : qual === 'android' ? passosAndroid(ap) : passosPc(nav)
  // o botão "Instalar agora" do próprio navegador: Chrome do Android e Chrome/Edge do computador
  const mostraDireto = direto && ((qual === 'android' && ap.android) || (noPc && !ap.celular))

  return (
    <Portal>
    <div className="ia-fundo" onClick={fechar}>
      <div className="ia-folha" role="dialog" aria-modal="true" aria-labelledby="ia-titulo" onClick={(e) => e.stopPropagation()}>
        <span className="ia-pegador" aria-hidden="true" />
        <button type="button" className="ia-fechar" onClick={fechar} aria-label="Fechar"><X size={18} /></button>

        <div className="ia-topo">
          <img src={ICONE_APP} alt="" className="ia-topo-icone" width="56" height="56" />
          <h3 id="ia-titulo">{noPc ? 'Instale a MIMO no computador' : 'Coloque a MIMO na tela de início'}</h3>
          <p>{noPc ? 'Sem baixar nada: em 30 segundos ela vira um app no seu computador, com janela própria.' : 'Sem baixar nada da loja: em 30 segundos ela vira um ícone no seu celular.'}</p>
        </div>

        {instalado ? (
          <div className="ia-aviso ok"><CircleCheck size={18} /><span>Pronto: você já está usando a MIMO instalada.</span></div>
        ) : (
          <>
            <ul className="ia-vantagens">
              <li><Zap size={16} /> {noPc ? 'Abre num clique, pelo atalho, sem procurar a aba' : 'Abre num toque, sem procurar o link'}</li>
              <li><BellRing size={16} /> {avisosDe(para).charAt(0).toUpperCase() + avisosDe(para).slice(1)}</li>
              <li>{noPc ? <Monitor size={16} /> : <Smartphone size={16} />} {noPc ? 'Janela própria, fora do navegador' : 'Tela cheia, igual a um app'}</li>
            </ul>

            {ap.embutido && (
              <div className="ia-aviso atencao">
                <Share size={18} />
                <span>Você abriu por dentro de outro app (Instagram ou Facebook). Para instalar, toque nos três pontinhos e escolha <strong>Abrir no navegador</strong>.</span>
              </div>
            )}

            <div className="ia-abas ia-abas-3" role="tablist" aria-label="Onde instalar">
              <button type="button" role="tab" aria-selected={qual === 'iphone'} className={qual === 'iphone' ? 'ia-aba ativa' : 'ia-aba'} onClick={() => setQual('iphone')}>
                <MacaIcone /> iPhone
              </button>
              <button type="button" role="tab" aria-selected={qual === 'android'} className={qual === 'android' ? 'ia-aba ativa' : 'ia-aba'} onClick={() => setQual('android')}>
                <RoboIcone /> Android
              </button>
              <button type="button" role="tab" aria-selected={noPc} className={noPc ? 'ia-aba ativa' : 'ia-aba'} onClick={() => setQual('computador')}>
                <Monitor size={15} /> Computador
              </button>
            </div>

            {noPc && (
              <div className="ia-navegadores" role="group" aria-label="Seu navegador">
                {[['chrome', 'Chrome'], ['edge', 'Edge'], ['safari', 'Safari (Mac)']].map(([id, rotulo]) => (
                  <button key={id} type="button" className={nav === id ? 'ia-nav ativo' : 'ia-nav'} aria-pressed={nav === id} onClick={() => setNav(id)}>{rotulo}</button>
                ))}
              </div>
            )}
            {noPc && ap.navegadorPc === 'firefox' && (
              <div className="ia-aviso atencao">
                <TriangleAlert size={18} />
                <span>O Firefox não instala sites como app no computador. Abra <strong>{enderecoCurto}</strong> no Chrome ou no Edge e siga os passos.</span>
              </div>
            )}

            {mostraDireto && (
              <button type="button" className="btn btn-primary btn-block ia-direto" onClick={direto2}><Download size={17} /> Instalar agora</button>
            )}
            {mostraDireto && <p className="ia-ou">ou pelo navegador:</p>}

            <ol className="ia-passos">
              {passos.map((p, i) => (
                <li key={i} className="ia-passo">
                  <span className="ia-passo-n">{i + 1}</span>
                  <span className="ia-passo-texto">
                    <strong>{p.titulo}</strong>
                    {p.texto && <span>{p.texto}</span>}
                  </span>
                  <span className="ia-passo-botao" aria-hidden="true">{p.botao}</span>
                </li>
              ))}
            </ol>

            {/* 5.19: o vídeo do passo a passo, um por aparelho (os mesmos do guia do salão). Só no app de quem trabalha:
                os vídeos mostram a MIMO Pro */}
            {para !== 'cliente' && VIDEOS_DE_INSTALAR[qual] && (
              <div className="ia-video" data-teste="ia-video">
                {videoDe === qual ? (
                  <video className={VIDEOS_DE_INSTALAR[qual].deitado ? 'deitado' : ''} src={urlDoVideo(VIDEOS_DE_INSTALAR[qual].video)} poster={urlDoVideo(VIDEOS_DE_INSTALAR[qual].capa)} controls playsInline preload="metadata" autoPlay />
                ) : (
                  <button type="button" className="ia-video-abrir" onClick={() => setVideoDe(qual)} data-teste="ia-video-abrir">
                    <span className="ia-video-play"><Play size={18} fill="currentColor" /></span>
                    <span><strong>Prefere ver em vídeo?</strong><small>O passo a passo no {qual === 'iphone' ? 'iPhone' : qual === 'android' ? 'Android' : 'computador'}, em 1 minuto e meio</small></span>
                  </button>
                )}
              </div>
            )}

            {qual === 'iphone' && (
              <p className="ia-nota"><BellRing size={14} /><span>No iPhone, a MIMO só consegue mandar notificação pelo app da tela de início. Abra por lá, entre com seu e-mail e senha uma vez e toque em <strong>Ligar avisos</strong>.</span></p>
            )}
            {qual === 'android' && (
              <p className="ia-nota"><BellRing size={14} /><span>Depois, abra pelo ícone {NOME_APP} e toque em <strong>Ligar avisos</strong> para que {avisosDe(para).replace(' chegam na hora', '')} cheguem na hora.</span></p>
            )}
            {noPc && (
              <p className="ia-nota"><BellRing size={14} /><span>No computador, os avisos aparecem como notificação do sistema. Abra a MIMO instalada e clique em <strong>Ligar avisos</strong>. Para ter no celular também, abra <strong>{enderecoCurto}</strong> no navegador do celular e veja a aba iPhone ou Android.</span></p>
            )}

            {(ap.iosOutroNavegador || ap.embutido || (noPc && ap.navegadorPc === 'firefox') || (!noPc && !ap.celular)) && (
              <button type="button" className="btn btn-ghost btn-block ia-copiar" onClick={copiar}>
                {copiado ? <><Check size={16} /> Endereço copiado</> : <><Copy size={16} /> Copiar o endereço</>}
              </button>
            )}
          </>
        )}

        <button type="button" className="btn btn-ghost btn-block ia-entendi" onClick={fechar}>{instalado ? 'Fechar' : 'Entendi'}</button>
      </div>
    </div>
    </Portal>
  )
}

const iconeApp = <img src={ICONE_APP} alt="" width="26" height="26" className="ia-mini-icone" />

function passosIphone(ap) {
  const compartilhar = ap.iosOutroNavegador
    ? { titulo: <>Toque em <b>Compartilhar</b></>, texto: 'No Chrome do iPhone, fica no alto, ao lado do endereço. Se não tiver, copie o endereço e abra no Safari.' }
    : { titulo: <>Toque em <b>Compartilhar</b></>, texto: 'O quadradinho com a seta para cima, na barra do Safari. Não achou? Toque antes nos três pontinhos (•••).' }
  return [
    { ...compartilhar, botao: <Share size={18} /> },
    { titulo: <>Escolha <b>Adicionar à Tela de Início</b></>, texto: 'Se não aparecer de cara, role a lista para baixo ou toque em "Ver mais".', botao: <SquarePlus size={18} /> },
    { titulo: <>Toque em <b>Adicionar</b></>, texto: `Deixe o nome ${NOME_APP}. Se aparecer "Abrir como App Web", deixe ligado.`, botao: <span className="ia-botao-txt">Adicionar</span> },
    { titulo: <>Abra pelo ícone <b>{NOME_APP}</b></>, texto: 'Ele aparece na tela de início, junto dos seus apps.', botao: iconeApp },
  ]
}

function passosAndroid(ap) {
  if (ap.samsung) {
    return [
      { titulo: <>Toque no <b>menu</b></>, texto: 'As três linhas na barra de baixo do Samsung Internet.', botao: <Menu size={18} /> },
      { titulo: <>Escolha <b>Adicionar página a</b> › <b>Tela inicial</b></>, texto: 'Em algumas versões aparece "Instalar" direto no menu.', botao: <SquarePlus size={18} /> },
      { titulo: <>Confirme em <b>Adicionar</b></>, texto: `O ícone ${NOME_APP} vai para a tela inicial.`, botao: <span className="ia-botao-txt">Adicionar</span> },
      { titulo: <>Abra pelo ícone <b>{NOME_APP}</b></>, texto: 'Fica na tela inicial ou na gaveta de apps.', botao: iconeApp },
    ]
  }
  return [
    { titulo: <>Toque nos <b>três pontinhos</b></>, texto: 'No canto de cima do Chrome, ao lado do endereço.', botao: <EllipsisVertical size={18} /> },
    { titulo: <>Escolha <b>Instalar app</b></>, texto: 'Em alguns celulares o nome é "Adicionar à tela inicial".', botao: <Download size={18} /> },
    { titulo: <>Confirme em <b>Instalar</b></>, texto: `O ícone ${NOME_APP} vai para a tela inicial.`, botao: <span className="ia-botao-txt">Instalar</span> },
    { titulo: <>Abra pelo ícone <b>{NOME_APP}</b></>, texto: 'Fica na tela inicial ou na gaveta de apps.', botao: iconeApp },
  ]
}

function passosPc(nav) {
  if (nav === 'edge') {
    return [
      { titulo: <>Clique em <b>App disponível</b></>, texto: 'O ícone de quadradinhos no fim da barra de endereço, à direita.', botao: <AppWindow size={18} /> },
      { titulo: <>Não apareceu? Menu <b>…</b> › <b>Aplicativos</b></>, texto: 'E escolha "Instalar este site como um aplicativo".', botao: <Ellipsis size={18} /> },
      { titulo: <>Clique em <b>Instalar</b></>, texto: 'O Edge pergunta se quer fixar na barra de tarefas e na área de trabalho: marque as duas.', botao: <span className="ia-botao-txt">Instalar</span> },
      { titulo: <>Abra pelo atalho <b>{NOME_APP}</b></>, texto: 'Ela abre numa janela própria, fora do navegador.', botao: iconeApp },
    ]
  }
  if (nav === 'safari') {
    return [
      { titulo: <>Menu <b>Arquivo</b> › <b>Adicionar ao Dock</b></>, texto: 'Ou pelo botão Compartilhar da barra do Safari. Precisa do macOS Sonoma (14) ou mais novo.', botao: <Share size={18} /> },
      { titulo: <>Clique em <b>Adicionar</b></>, texto: `Deixe o nome ${NOME_APP}.`, botao: <span className="ia-botao-txt">Adicionar</span> },
      { titulo: <>Abra pelo <b>Dock</b></>, texto: 'A MIMO fica no Dock e no Launchpad, com janela própria.', botao: iconeApp },
    ]
  }
  return [
    { titulo: <>Clique no ícone de <b>instalar</b></>, texto: 'Um monitor com uma setinha, no fim da barra de endereço, à direita.', botao: <MonitorDown size={18} /> },
    { titulo: <>Não apareceu? Menu <b>⋮</b> › <b>Transmitir, salvar e compartilhar</b></>, texto: `E escolha "Instalar ${NOME_APP}" (ou "Instalar página como app").`, botao: <EllipsisVertical size={18} /> },
    { titulo: <>Confirme em <b>Instalar</b></>, texto: 'A MIMO abre numa janela própria e ganha atalho no computador.', botao: <span className="ia-botao-txt">Instalar</span> },
    { titulo: <>Fixe na <b>barra de tarefas</b></>, texto: 'No Windows: clique com o botão direito no ícone da MIMO na barra de tarefas › Fixar. No Mac, ela já fica no Dock.', botao: <Pin size={18} /> },
  ]
}

// marcas desenhadas à mão, só a silhueta (o lucide não tem as duas)
function MacaIcone() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
      <path d="M16.4 12.6c0-2.4 2-3.6 2.1-3.7-1.2-1.7-3-1.9-3.6-2-1.5-.2-3 .9-3.8.9-.8 0-2-.9-3.3-.9-1.7 0-3.3 1-4.2 2.5-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.2 2.6 1.3-.1 1.8-.8 3.3-.8s2 .8 3.3.8c1.4 0 2.3-1.3 3.1-2.5 1-1.4 1.4-2.8 1.4-2.9 0 0-2.8-1.1-2.8-4.2ZM14 5.4c.7-.8 1.2-2 1-3.1-1 0-2.2.7-2.9 1.5-.6.7-1.2 1.9-1 3 1.1.1 2.2-.6 2.9-1.4Z" />
    </svg>
  )
}
function RoboIcone() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
      <path d="M17.6 9.5 19.3 6.6a.5.5 0 0 0-.9-.5l-1.7 3A10.6 10.6 0 0 0 12 8c-1.7 0-3.3.4-4.7 1.1l-1.7-3a.5.5 0 1 0-.9.5l1.7 2.9A9.6 9.6 0 0 0 1.5 17h21a9.6 9.6 0 0 0-4.9-7.5ZM7 14.2a1.1 1.1 0 1 1 0-2.2 1.1 1.1 0 0 1 0 2.2Zm10 0a1.1 1.1 0 1 1 0-2.2 1.1 1.1 0 0 1 0 2.2Z" />
    </svg>
  )
}
