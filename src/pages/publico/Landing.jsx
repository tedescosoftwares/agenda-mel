import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  CalendarDays, Users, Heart, MessageCircle, Wallet, Check, ArrowRight, ChevronDown,
  Scissors, LayoutGrid, UserRound, PauseCircle, Receipt, Store,
} from 'lucide-react'
import { useSeo } from '../../lib/seo'
import { NavSite, PeSite, Foto, Coracao, Cabeca, useRevelar, comecarEm, useQuemLogada } from '../../components/site/Pecas'
import { PalcoCelular, MockDesktop, MockRetorno, MockEspera, MockQr, MockAssistente, MockGuia } from '../../components/site/Mocks'
import { Simulador, CapturaLead, Confianca } from '../../components/site/Secoes'
import '../../landing.css'
import { FaixaWhats } from '../../components/site/Whats'
import { TITULO, DESCRICAO, CONTEUDO, jsonLdDaHome } from '../../conteudo/home'
import { seoDaRota } from '../../lib/conteudoPublico'
import { linhas, pares } from '../../lib/paginas'
import { REGRAS } from '../../lib/acesso'

// A porta da rua: mimo.com.vc para quem ainda não é de casa. Fala com a
// dona do salão e com quem atende nele; a cliente entra pelo
// código de quem a chamou (o "Entrar" leva lá). Os botões de começar
// apontam para o ambiente pro, onde o cadastro vive.
//
// 5.80: a home enxuta. Treze blocos no lugar de vinte e quatro, na ordem
// em que a dona decide: o que atende por ela (assistente) → a agenda e a
// equipe → por onde a cliente chega (página, QR, guia) → quem volta →
// preço → detalhe → ação. Só entra o que está ligado hoje; o que está
// para chegar (sinal por Pix) aparece marcado como "em breve".
// O logo vem de public/mimo-pro-logo.svg (5.80: o traço da arte da marca): trocou o arquivo, trocou em tudo.

// title, description, FAQ e dados estruturados da home: src/conteudo/home.js

// [nome, "em breve"]: o que ainda não está ligado aparece marcado, nunca como pronto
const GRUPOS = [
  { Icone: CalendarDays, nome: 'Agenda', rota: '/agenda-para-salao-de-beleza', itens: ['Agenda geral', 'Agenda por profissional', 'Bloqueios e pausas', 'Encaixes', 'Múltiplos serviços', 'Lista de espera'] },
  { Icone: MessageCircle, nome: 'WhatsApp', rota: '/confirmacao-de-agendamento-whatsapp', itens: ['Assistente que marca sozinha', 'Confirmação', 'Lembrete', 'Reagendamento', 'Pós-atendimento', 'Avisos no celular'] },
  { Icone: Store, nome: 'Vitrine', rota: '/agendamento-online', itens: ['Página própria do salão', 'QR e link', 'Guia de salões', 'Promoções', 'Avaliações'] },
  { Icone: Heart, nome: 'Clientes', rota: '/controle-de-clientes-para-salao', itens: ['Histórico', 'Origem', 'Retorno', 'Preferências'] },
  { Icone: Users, nome: 'Equipe', rota: '/agenda-multi-profissional', itens: ['Vínculos', 'Serviços', 'Horários', 'Permissões', 'App da profissional'] },
  { Icone: Wallet, nome: 'Financeiro', rota: '/sistema-de-comissao-para-salao', itens: ['Comanda', 'Fechar o dia', 'Comissões e repasses', 'Projeção da semana', ['Sinal por Pix', 'em breve']] },
]

const ARTIGOS = [
  ['Agenda', 'Como organizar a agenda de um salão de beleza', 'Caderno, WhatsApp, planilha ou sistema: como escolher sem complicar a operação.', 'como-organizar-agenda-salao-de-beleza'],
  ['Gestão', 'Como reduzir horários vagos no salão', 'Cancelamento, lista de espera, retorno e ocupação: onde o salão perde agenda sem perceber.', 'como-reduzir-horarios-vagos-salao'],
  ['Clientes', 'Como fazer clientes voltarem ao salão', 'Retorno, manutenção e relacionamento sem depender da memória da profissional.', 'como-fazer-clientes-voltarem-salao'],
]

// coração de pincel, como nos cartazes da marca
export default function Landing() {
  const raiz = useRevelar()
  const comecar = comecarEm
  const logada = useQuemLogada()
  // o miolo da home (herói e perguntas) e as metas: do código, com o banco (Plataforma) por cima
  const [home, setHome] = useState({ seo_title: TITULO, meta_description: DESCRICAO, ...CONTEUDO })
  useEffect(() => {
    let vivo = true
    seoDaRota('/').then((s) => { if (vivo && s) setHome({ seo_title: s.seo_title || TITULO, meta_description: s.meta_description || DESCRICAO, ...CONTEUDO, ...(s.conteudo || {}) }) })
    return () => { vivo = false }
  }, [])
  const h1 = linhas(home.h1), provas = linhas(home.provas), faq = pares(home.faq)
  useSeo({ titulo: home.seo_title, descricao: home.meta_description, caminho: '/', jsonLd: jsonLdDaHome(faq) })

  return (
    <div className="ld" ref={raiz}>
      <NavSite />

      <main id="topo">
        {/* ---------- HERÓI ---------- */}
        <section className="ld-hero">
          <div className="ld-wrap ld-hero-grade">
            <div className="ld-hero-texto">
              <span className="ld-kicker">{home.kicker}</span>
              <h1>{h1[0]}{h1.slice(1).map((l) => <span key={l}>{l}</span>)}</h1>
              <Coracao className="ld-hero-coracao" />
              <p className="ld-lead">{home.lead}</p>
              {home.lead2 && <p className="ld-lead ld-lead-2">{home.lead2}</p>}
              <div className="ld-hero-cta">
                {logada ? (logada.externo ? <a className="ld-btn ld-primario ld-grande" href={logada.destino}>{logada.acao} <ArrowRight size={18} /></a> : <Link className="ld-btn ld-primario ld-grande" to={logada.destino}>{logada.acao} <ArrowRight size={18} /></Link>) : <a className="ld-btn ld-primario ld-grande" href={comecar()}>Começar agora <ArrowRight size={18} /></a>}
                <a className="ld-btn ld-fantasma ld-grande" href="#assistente">Ver como funciona</a>
                <span className="ld-bilhete ld-bilhete-hero">sua cliente marca sozinha <i>♥</i></span>
              </div>
              <ul className="ld-prova">
                {provas.map((p) => <li key={p}><i><Check size={12} /></i> {p}</li>)}
              </ul>
            </div>
            <PalcoCelular />
          </div>
        </section>

        <div className="ld-fita" aria-hidden="true">
          <div className="ld-fita-trilho">
            {[0, 1].map((k) => (
              <span key={k}>agenda <i>♥</i> assistente de whatsapp <i>♥</i> clientes <i>♥</i> equipe <i>♥</i> retorno <i>♥</i> lista de espera <i>♥</i> página própria <i>♥</i> comanda <i>♥</i></span>
            ))}
          </div>
        </div>

        {/* ---------- A ASSISTENTE ---------- */}
        <section id="assistente">
          <div className="ld-wrap ld-duas" id="como-funciona">
            <div>
              <Cabeca kicker="Assistente de WhatsApp" titulo={['Ela atende o WhatsApp', 'enquanto você atende a cliente.']}>
                A assistente da MIMO responde no número do próprio salão, olha a agenda de verdade e marca o horário. Você escolhe o nome, o jeito de falar e o que ela pode fazer sozinha.
              </Cabeca>
              <ul className="ld-checks ld-rv"><li>Só oferece horário que está livre na agenda</li><li>Marca, remarca e cancela: você liga cada um</li><li>Entra sempre, só fora do horário ou quando a equipe demora</li><li>Chama a equipe quando o assunto foge do combinado</li><li>Dá para testar antes de ligar, sem marcar nada</li></ul>
              <p className="ld-sub ld-rv">A confirmação e o lembrete também saem sozinhos, ligados ao horário. <Link className="ld-link" to="/confirmacao-de-agendamento-whatsapp">Como funciona a confirmação →</Link></p>
            </div>
            <div className="ld-rv"><MockAssistente /></div>
          </div>
        </section>

        {/* ---------- AGENDA E EQUIPE ---------- */}
        <section id="saloes" className="ld-alt">
          <div className="ld-wrap">
            <Cabeca kicker="Agenda e equipe" titulo={['O salão vê a operação inteira.', 'Cada profissional vê o que precisa.']}>
              O salão configura equipe, serviços, horários, vínculos e permissões. Cada profissional tem a própria agenda no celular, e a dona enxerga todas numa tela só.
             {' '}<Link className="ld-link" to="/sistema-para-salao-de-beleza">Conhecer o sistema para salão →</Link></Cabeca>
            <div className="ld-rv"><MockDesktop /></div>
            <div className="ld-quatro">
              {[[LayoutGrid, 'Agenda geral', 'O salão inteiro em uma tela, por profissional.'], [UserRound, 'App da profissional', 'Cada uma vê os próprios horários no celular.'], [PauseCircle, 'Bloqueios e encaixes', 'Feche um horário ou encaixe um serviço direto na agenda.'], [Receipt, 'Comanda e repasse', 'Feche a comanda, o dia e o repasse de cada uma.']].map(([Ic, t, d], i) => (
                <article className="ld-mini ld-rv" key={t} style={{ transitionDelay: `${i * 60}ms` }}><Ic size={20} /><h3>{t}</h3><p>{d}</p></article>
              ))}
            </div>
          </div>
        </section>

        {/* ---------- A PÁGINA E O QR ---------- */}
        <section>
          <div className="ld-wrap ld-duas ld-duas-inv">
            <div className="ld-rv"><MockQr /></div>
            <div>
              <Cabeca kicker="Sua página e seu QR" titulo={['A cliente marca sozinha,', 'no endereço do seu salão.']}>
                Todo salão ganha uma página própria, com serviços, equipe, promoções e avaliações. A cliente chega pelo link da bio ou pelo QR do balcão, escolhe entre os horários livres e marca. Sem baixar aplicativo.
               {' '}<Link className="ld-link" to="/agendamento-online">Como funciona o agendamento online →</Link></Cabeca>
              <ul className="ld-checks ld-rv"><li>Endereço próprio: seusalao.mimo.com.vc</li><li>Serviços com preço e duração</li><li>Promoções e avaliações na página</li><li>QR para o balcão, o espelho e o cartão</li></ul>
            </div>
          </div>
        </section>

        {/* ---------- QUEM VOLTA E QUEM ENTRA NA VAGA ---------- */}
        <section className="ld-alt">
          <div className="ld-wrap">
            <Cabeca kicker="Cadeira cheia" titulo={['Cancelou? Sumiu?', 'A MIMO mostra quem chamar.']} centro />
            <div className="ld-par">
              <article className="ld-par-carta ld-rv">
                <h3>Lista de espera</h3>
                <p>Quando um horário fica livre, a MIMO mostra quem da lista combina com aquele serviço, profissional e período.</p>
                <MockEspera />
                {' '}<Link className="ld-link" to="/lista-de-espera-para-salao">A lista de espera em detalhes →</Link>
              </article>
              <article className="ld-par-carta ld-rv" style={{ transitionDelay: '80ms' }}>
                <h3>Retorno de clientes</h3>
                <p>Quem passou do prazo de voltar aparece numa lista, com o último serviço e a profissional. Você chama pelo WhatsApp com um toque.</p>
                <MockRetorno />
                {' '}<Link className="ld-link" to="/controle-de-clientes-para-salao">Como funciona o controle de clientes →</Link>
              </article>
            </div>
          </div>
        </section>

        {/* ---------- O GUIA ---------- */}
        <section>
          <div className="ld-wrap ld-duas">
            <div>
              <Cabeca kicker="Guia de salões" titulo={['Tem gente procurando', 'salão na sua cidade.']}>
                A MIMO mantém um guia público de salões, por cidade e por serviço. Quem usa a MIMO aparece lá com fotos, serviços e o botão de agendar: a pessoa acha o salão e já marca.
               {' '}<Link className="ld-link" to="/saloes">Ver o guia de salões →</Link></Cabeca>
              <ul className="ld-checks ld-rv"><li>Sua página no guia, com fotos e serviços</li><li>Botão “Agendar pela MIMO” direto na página</li><li>Cliente nova chegando sem você anunciar</li></ul>
            </div>
            <div className="ld-rv"><MockGuia /></div>
          </div>
        </section>

        {/* ---------- DIFERENCIAL DE RELACIONAMENTO ---------- */}
        <section className="ld-manifesto">
          <div className="ld-wrap ld-manifesto-grade">
            <div className="ld-rv">
              <span className="ld-kicker">O que a MIMO acredita</span>
              <h2>A MIMO não quer tomar sua cliente. Quer ajudar você a cuidar melhor da relação.</h2>
              <p>Clientes não são propriedade de uma plataforma. Por isso a MIMO separa identidade, vínculo e origem.</p>
              <div className="ld-nota">Se uma cliente chegou pelo salão, por uma profissional ou por uma campanha, essa informação continua registrada no contexto correto.</div>
            </div>
            <div className="ld-grafo ld-grafo-escuro ld-rv">
              <div className="ld-no ld-no-cliente"><i><UserRound size={22} /></i><strong>Cliente</strong><span>uma conta, vários negócios</span></div>
              <span className="ld-seta" aria-hidden="true"><ArrowRight size={22} /></span>
              <div className="ld-no ld-no-salao"><i><LayoutGrid size={22} /></i><strong>Salão</strong><span>vínculo por QR, link, convite</span></div>
              <span className="ld-seta" aria-hidden="true"><ArrowRight size={22} /></span>
              <div className="ld-no ld-no-prof"><i><Scissors size={22} /></i><strong>Profissional</strong><span>quem atendeu fica no histórico</span></div>
              <div className="ld-grafo-tags"><span>origem registrada</span><span>vínculo preservado</span><span>histórico separado</span></div>
            </div>
          </div>
        </section>

        {/* ---------- PLANOS E SIMULADOR ---------- */}
        <section id="planos" className="ld-alt">
          <div className="ld-wrap">
            <Cabeca kicker="Planos" titulo={['Preço que o salão entende', 'sem pedir orçamento.']} centro>Você paga pelas agendas profissionais que realmente utiliza. Recepção e administração não contam. Os primeiros {REGRAS.testeDias} dias são grátis, sem cartão.</Cabeca>
            <div className="ld-planos">
              <article className="ld-plano ld-quente ld-rv">
                <span className="ld-etiqueta">feito para crescer</span>
                <span className="ld-pilula">Salão até 10 agendas</span>
                <h3>MIMO Pro</h3>
                <div className="ld-preco">R$ 49,90 <small>/mês</small></div>
                <p>Até 3 profissionais inclusas. Da 4ª à 10ª, + R$ 9,90 por profissional ativa na agenda.</p>
                <ul className="ld-checks"><li>Equipe e várias agendas</li><li>Assistente de WhatsApp</li><li>Página própria, QR e guia de salões</li><li>Lista de espera e retorno</li><li>Comanda, repasses e projeção da semana</li></ul>
                <a className="ld-btn ld-primario" href={comecar('salao')}>Criar meu salão</a>
              </article>
              <article className="ld-plano ld-rv">
                <span className="ld-pilula">Salão com 11 ou mais</span>
                <h3>MIMO Pro+</h3>
                <div className="ld-preco">R$ 149,90 <small>/mês</small></div>
                <p>Até 11 profissionais inclusas. Da 12ª em diante, + R$ 7,90 por profissional, sem limite.</p>
                <ul className="ld-checks"><li>Tudo do MIMO Pro</li><li>Profissionais sem limite</li><li>Permissões por profissional</li><li>Comissões e relatórios</li><li>Operação mais estruturada</li></ul>
                <a className="ld-btn ld-fantasma" href={comecar('salao')}>Criar meu salão</a>
              </article>
            </div>
            <div className="ld-simulador-dentro" id="simulador">
              <h3 className="ld-rv">Veja quanto ficaria para o seu salão</h3>
              <Simulador />
            </div>
            <FaixaWhats chamada="planos" />
          </div>
        </section>

        {/* ---------- FUNCIONALIDADES ---------- */}
        <section id="funcionalidades">
          <div className="ld-wrap">
            <Cabeca kicker="Funcionalidades" titulo={['Tudo o que a rotina pede,', 'agrupado do jeito que ela acontece.']} centro />
            <div className="ld-grupos ld-grupos-6">
              {GRUPOS.map(({ Icone, nome, itens, rota }, i) => (
                <article className="ld-grupo ld-rv" key={nome} style={{ transitionDelay: `${i * 50}ms` }}>
                  <div className="ld-grupo-topo"><div className="ld-ico"><Icone size={20} /></div><h3>{rota ? <Link to={rota}>{nome}</Link> : nome}</h3></div>
                  <ul>{itens.map((it) => (Array.isArray(it) ? <li key={it[0]}>{it[0]}<em>{it[1]}</em></li> : <li key={it}>{it}</li>))}</ul>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* ---------- MIMO ENSINA ---------- */}
        <section id="conteudos" className="ld-alt">
          <div className="ld-wrap">
            <Cabeca kicker="MIMO ensina" titulo={['Rotina de salão,', 'sem enrolação.']}>Guias curtos, ligados à rotina. Úteis mesmo para quem ainda não usa a MIMO.</Cabeca>
            <div className="ld-artigos">
              {ARTIGOS.map(([tag, t, d, slug], i) => (
                <Link className="ld-artigo ld-rv" to={`/blog/${slug}`} key={slug} style={{ transitionDelay: `${i * 60}ms` }}><small>{tag}</small><h3>{t}</h3><p>{d}</p><span className="ld-embreve">Ler o guia →</span></Link>
              ))}
            </div>
            <div className="ld-centro-botao ld-rv"><Link className="ld-btn ld-fantasma" to="/blog">Ver todos os conteúdos <ArrowRight size={16} /></Link></div>
          </div>
        </section>

        {/* ---------- FAQ ---------- */}
        <section id="duvidas">
          <div className="ld-wrap">
            <Cabeca kicker="Perguntas frequentes" titulo={['Dúvidas sobre a MIMO']} centro />
            <div className="ld-faq">
              {faq.map(([q, a], i) => (
                <details className="ld-rv" key={q} style={{ transitionDelay: `${i * 40}ms` }}>
                  <summary>{q}<ChevronDown size={18} /></summary>
                  <p>{a}</p>
                </details>
              ))}
            </div>
            <FaixaWhats chamada="duvida" />
          </div>
        </section>

        {/* ---------- CAPTURA DE LEAD ---------- */}
        <section id="quero-ver" className="ld-alt">
          <div className="ld-wrap ld-captura">
            <div className="ld-rv">
              <Cabeca kicker="Vamos conversar" titulo={['Quer ver como a MIMO', 'ficaria no seu salão?']}>Conta quantas profissionais atendem e a gente te mostra a agenda montada do seu jeito, sem compromisso.</Cabeca>
              <ul className="ld-checks"><li>Resposta de gente, pelo WhatsApp</li><li>Sem cartão, sem contrato</li><li>Se preferir, crie a conta agora e veja por dentro</li></ul>
            </div>
            <CapturaLead />
          </div>
        </section>

        {/* ---------- CONFIANÇA + CTA ---------- */}
        <section className="ld-fim">
          <div className="ld-wrap">
            <Confianca />
            <div className="ld-cta ld-rv">
              <div>
                <h2>A agenda é só o começo. A relação é o produto.</h2>
                <p>A MIMO organiza o dia do salão, preserva o vínculo com a cliente e transforma operação em relacionamento. Construída e testada junto à rotina real de profissionais de beleza.</p>
                <div className="ld-cta-lado">
                  <a className="ld-btn ld-branco ld-grande" href={comecar()}>Começar agora <ArrowRight size={18} /></a>
                  <span className="ld-bilhete ld-bilhete-cta">esse é só o começo <i>♥</i></span>
                </div>
              </div>
              <div className="ld-cta-foto"><Foto nome="lifestyle" alt="Bancada de beleza com pincéis, esmaltes e o app MIMO no celular" /></div>
            </div>
          </div>
        </section>
      </main>

      <PeSite />
    </div>
  )
}
