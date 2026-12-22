import { Fragment, useMemo, useRef, useState } from 'react'
import { MapPin, Clock, Store, BadgePercent, MessageCircle, Star, Wallet, Share2, Sparkles, ChevronRight, X, CalendarHeart, Phone, Lock, Compass, ClipboardList } from 'lucide-react'
import ComoChegar from '../ComoChegar'
import { StarIcon, InstagramIcon } from '../icons'
import { iniciais } from '../../lib/booking'
import CapaGerada from './CapaGerada'
import { formatPreco, formatDuracao } from '../../lib/format'
import { agruparPorCategoria, capaPadrao } from '../../lib/categorias'
import { imagemDaCategoria } from '../../lib/catalogo'
import { temPino, linksDeRota } from '../../lib/geo'
import { MODOS, textoSinalDe, textoPoliticaDoSalao, POLITICAS } from '../../lib/pagamento'
import { precoEscrito, situacaoAgora, precoDoServico, duracaoDoServico, quemFaz, menorPrecoDaCasa, horaCurta, primeiroNome } from '../../../packages/core/salao.js'
import '../../salao-pagina.css'

// A página do salão (3.79), a mesma para quem visita (o endereço nome.mimo.com.vc, sem conta) e para a cliente
// logada (/cliente/salao/:id). Mostra tudo: fotos, se está aberto agora, serviços com preço por categoria, a equipe,
// as avaliações, o horário, o mapa e as regras de pagamento. As ações saem por callbacks e quem usa decide o que
// fazem: na página pública, marcar e falar com o salão pedem a conta (a folha "entre para marcar"); logada, seguem
// direto para o fluxo de marcar de sempre. O app (apps/mobile/src/app/salao/[id].tsx) espelha esta página.
//
//   modo        'publico' | 'cliente'
//   onAgendar   ({ servico, prof }) → marcar um serviço (prof: com quem, se já escolheu)
//   onContato   () → falar com o salão (público: pede a conta)
//   onProfissional (p) → logada: o perfil da profissional (no público, tocar nela filtra os serviços dela)
//   onPreferida (id|null) → logada: a estrela da preferida
//   onPromo     (promo) → a promoção tocada
//   guiaUrl     link do guia de salões (rodapé)
const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']
const POR_CATEGORIA = 5

//   foco        (4.11) id de uma profissional: a página vira a DELA (foto, nome, nota, serviços e avaliações dela),
//               sempre dentro do salão: o cartão "Atende no …" leva para a página da casa (salaoUrl) e o resto da
//               equipe aparece embaixo (profUrl(p) → a página de cada uma)
// a faixa de capa de uma categoria na lista de serviços: tenta cada foto na ordem; se nenhuma carregar, o gradiente
function FaixaDaCategoria({ nome, n, fotos }) {
  const lista = fotos.filter(Boolean)
  const [i, setI] = useState(0)
  const src = lista[i] ?? capaPadrao(nome)
  return (
    <div className="sal-cat-capa" data-teste="sal-cat-capa">
      <img src={src} alt="" loading="lazy" onError={() => setI((x) => x + 1)} />
      <span className="sal-cat-capa-txt"><h3>{nome}</h3><small>{n} {n === 1 ? 'serviço' : 'serviços'}</small></span>
    </div>
  )
}

export default function PaginaSalao({ pg, cats, modo = 'cliente', onAgendar, onContato, onProfissional, onPreferida, onPromo, guiaUrl, foco = null, salaoUrl = null, profUrl = null }) {
  const publico = modo === 'publico'
  const s = pg.salao
  const [foto, setFoto] = useState(0)
  const faixa = useRef(null)
  const servicosRef = useRef(null)
  const [descAberta, setDescAberta] = useState(false)
  const [abertas, setAbertas] = useState({})   // categoria → mostra todos
  const [tocada, setComQuem] = useState(null) // público: a profissional tocada filtra os serviços dela
  const [todasAvaliacoes, setTodasAvaliacoes] = useState(false)
  const [dica, setDica] = useState(false) // 4.49: o "Agendar" rola até os serviços e diz o que fazer ali

  const fotos = s.fotos ?? []
  const notaCasa = pg.nota?.quantas ? pg.nota : null
  const pino = temPino(s.lat, s.lng)
  const rota = linksDeRota({ lat: s.lat, lng: s.lng, nome: s.nome, endereco: s.endereco, cidade: s.cidade })?.google ?? null
  const local = [s.bairro, s.cidade].filter(Boolean).join(', ')
  const agora = situacaoAgora(pg.horarios)
  const hoje = new Date().getDay()
  const equipe = pg.equipe ?? []
  const dela = foco ? equipe.find((p) => p.id === foco) ?? null : null
  const comQuem = dela ?? tocada
  const primeiro = dela ? primeiroNome(dela.nome) : ''
  // o que ninguém faz não dá para marcar: fica fora da vitrine
  const servicos = useMemo(() => (pg.servicos ?? []).filter((x) => (x.quem ?? []).length > 0), [pg.servicos])
  const visiveis = comQuem ? servicos.filter((x) => (x.quem ?? []).some((q) => q.id === comQuem.id)) : servicos
  const grupos = agruparPorCategoria(visiveis, cats)
  const destaques = comQuem ? [] : servicos.filter((x) => x.destaque).slice(0, 8)
  const promos = (pg.promocoes ?? []).filter((p) => !dela || p.professional_id === dela.id || (!p.professional_id && (!p.service_id || (pg.servicos ?? []).some((x) => x.id === p.service_id && (x.quem ?? []).some((q) => q.id === dela.id)))))
  const descontoDe = (id) => promos.find((p) => p.service_id === id && p.desconto_pct)?.desconto_pct ?? null
  const nota = dela ? (dela.nota ? { media: dela.nota, quantas: dela.avaliacoes || 0 } : null) : notaCasa
  const todasAsAvaliacoes = (pg.avaliacoes ?? []).filter((a) => !dela || a.profissional === dela.nome)
  const avaliacoes = todasAsAvaliacoes.filter((a) => a.comentario || todasAvaliacoes)
  const menor = menorPrecoDaCasa(servicos)
  const pag = s.pagamento?.modo && s.pagamento.modo !== 'nao' ? s.pagamento : null
  const politica = pag?.politica ? POLITICAS[pag.politica] : null
  const zap = s.whatsapp ? 'https://wa.me/55' + String(s.whatsapp).replace(/\D/g, '').replace(/^55/, '') : null
  const insta = s.instagram ? 'https://instagram.com/' + String(s.instagram).replace(/^@/, '') : null
  const fechado = s.aceita === false
  // 5.125.0 (432): neste salão só a equipe marca. A página mostra serviços e preços, e o "Agendar" vira o contato:
  // logada, abre o WhatsApp do salão já com o serviço escrito; visitante, pede para entrar (o contato é só para contas).
  const soSalao = s.so_salao_marca === true && !fechado
  const combinar = (sv) => {
    if (!zap) { onContato?.(); return }
    window.open(zap + '?text=' + encodeURIComponent(`Oi! Vi a página de ${s.nome} na MIMO e quero agendar${sv?.name ? ': ' + sv.name : ' um horário'}.`), '_blank', 'noopener')
  }

  const irParaServicos = () => { setDica(true); servicosRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  const irParaCategoria = (id) => document.getElementById('sal-cat-' + (id || 'outros'))?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  async function compartilhar() {
    const url = window.location.href
    try {
      if (navigator.share) await navigator.share({ title: dela?.nome ?? s.nome, text: dela ? `${dela.nome}, no ${s.nome}` : `${s.nome} na MIMO`, url })
      else { await navigator.clipboard?.writeText(url); window.alert('Link copiado.') }
    } catch { /* ela desistiu */ }
  }
  const escolher = (p) => {
    if (dela) { const u = profUrl?.(p); if (u) window.location.href = u; return }
    if (publico) { setComQuem((x) => (x?.id === p.id ? null : p)); irParaServicos() }
    else onProfissional?.(p)
  }

  return (
    <div className={'sal' + (publico ? ' sal-publico' : ' sal-cliente')}>
      {/* ---- a capa ---- */}
      <section className="sal-capa" aria-label="Fotos do salão">
        {fotos.length ? (
          <div className="sal-capa-faixa" ref={faixa} onScroll={() => { const el = faixa.current; if (el) setFoto(Math.round(el.scrollLeft / Math.max(1, el.clientWidth))) }}>
            {fotos.map((f, i) => <img key={f} src={f} alt="" loading={i === 0 ? 'eager' : 'lazy'} />)}
          </div>
        ) : <CapaGerada nome={s.nome} linha={local || null} />}
        <span className="sal-capa-veu" aria-hidden="true" />
        {fotos.length > 1 && (
          <div className="sal-capa-pontos">
            {fotos.map((f, i) => <button key={f} type="button" className={i === foto ? 'on' : ''} onClick={() => faixa.current?.scrollTo({ left: i * faixa.current.clientWidth, behavior: 'smooth' })} aria-label={`Foto ${i + 1} de ${fotos.length}`} />)}
          </div>
        )}
      </section>

      <div className="sal-corpo">
        {/* ---- quem é, se está aberto, marcar ---- */}
        <aside className={'sal-id' + (dela ? ' sal-id-prof' : '')} aria-label={dela?.nome ?? s.nome}>
          {dela ? (
            <>
              <div className="sal-id-topo">
                <span className="sal-logo sal-logo-prof">{dela.foto ? <img src={dela.foto} alt="" /> : iniciais(dela.nome)}</span>
                <div className="sal-id-nome">
                  <h1>{dela.nome}</h1>
                  {(dela.especialidade || (dela.faz ?? []).length > 0) && <p className="sal-id-local">{dela.especialidade || (dela.faz ?? []).slice(0, 2).join(' · ')}</p>}
                </div>
              </div>
              {/* sempre ligada à casa: quem chega pela página dela também conhece o salão */}
              <a className="sal-casa" href={salaoUrl ?? '#'}>
                <span className="sal-casa-logo">{s.logo_url ? <img src={s.logo_url} alt="" /> : iniciais(s.nome)}</span>
                <span className="sal-casa-txt"><small>Atende no</small><strong>{s.nome}</strong>{local && <em><MapPin size={11} /> {local}</em>}</span>
                <span className="sal-casa-ir">Ver o salão <ChevronRight size={14} /></span>
              </a>
            </>
          ) : (
          <div className="sal-id-topo">
            <span className="sal-logo">{s.logo_url ? <img src={s.logo_url} alt="" /> : iniciais(s.nome)}</span>
            <div className="sal-id-nome">
              <h1>{s.nome}</h1>
              {local && <p className="sal-id-local"><MapPin size={13} /> {local}</p>}
            </div>
          </div>
          )}
          <div className="sal-id-selos">
            {nota && <span className="sal-selo sal-selo-nota"><StarIcon /> <b>{Number(nota.media).toFixed(1)}</b> <span>({nota.quantas})</span></span>}
            {agora && <span className={'sal-selo ' + (agora.aberto ? 'sal-selo-aberto' : 'sal-selo-fechado')}><i aria-hidden="true" />{agora.texto}</span>}
            {pag && <span className="sal-selo sal-selo-pag"><Wallet size={13} /> {MODOS[pag.modo]?.curto ?? 'Paga pelo app'}</span>}
          </div>
          {fechado && <p className="sal-aviso">Este salão não está recebendo agendamentos novos pelo app no momento. Os horários já marcados continuam valendo.</p>}
          {soSalao && (
            <div className="sal-so-salao" data-teste="sal-so-salao">
              <span className="sal-so-salao-ico"><MessageCircle size={20} /></span>
              <div><strong>Aqui o horário é combinado com o salão</strong><p>Veja os serviços e os preços e chame {dela ? primeiro : 'o salão'} no WhatsApp para agendar.</p></div>
              <button type="button" className="btn btn-primary btn-block sal-marcar" onClick={() => combinar(null)} data-teste="sal-combinar"><MessageCircle size={18} /> Chamar no WhatsApp</button>
            </div>
          )}
          {!fechado && !soSalao && (
            <button type="button" className="btn btn-primary btn-block sal-marcar" onClick={irParaServicos}>
              <CalendarHeart size={18} /> {dela ? `Agendar com ${primeiro}` : 'Agendar horário'}{menor && !dela ? <small> · a partir de {formatPreco(menor)}</small> : null}
            </button>
          )}
          <div className="sal-acoes">
            <button type="button" onClick={() => onContato?.()} className="sal-acao" aria-label={publico ? 'Falar com o salão (entre na sua conta)' : 'Falar pelo WhatsApp'}>
              <span><MessageCircle size={19} />{publico && <Lock size={10} className="sal-acao-cadeado" />}</span>WhatsApp
            </button>
            {rota && <a href={rota} target="_blank" rel="noreferrer" className="sal-acao"><span><Compass size={19} /></span>Rota</a>}
            {insta && <a href={insta} target="_blank" rel="noreferrer" className="sal-acao"><span><InstagramIcon /></span>Instagram</a>}
            <button type="button" onClick={compartilhar} className="sal-acao"><span><Share2 size={19} /></span>Compartilhar</button>
          </div>
          {publico && <p className="sal-id-dica"><Lock size={12} /> Para marcar ou falar com o salão, você cria sua conta grátis.</p>}
        </aside>

        <div className="sal-miolo">
          {/* ---- promoções ---- */}
          {promos.length > 0 && (
            <section className="sal-secao">
              <h2 className="sal-titulo"><BadgePercent size={17} /> {dela ? 'Promoções' : 'Promoções da casa'}</h2>
              <div className="sal-faixa">
                {promos.map((p) => (
                  <button key={p.id} type="button" className="sal-promo" onClick={() => onPromo?.(p)}>
                    {p.imagem_url ? <img src={p.imagem_url} alt="" loading="lazy" /> : <span className="sal-promo-fundo" />}
                    {p.desconto_pct != null && <span className="sal-promo-selo">-{p.desconto_pct}%</span>}
                    <span className="sal-promo-veu"><strong>{p.titulo}</strong>{p.texto && <span>{p.texto}</span>}{p.fim && <small>até {new Date(p.fim + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}</small>}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* ---- destaques ---- */}
          {destaques.length > 0 && (
            <section className="sal-secao">
              <h2 className="sal-titulo"><Sparkles size={17} /> Destaques da casa</h2>
              <div className="sal-faixa">
                {destaques.map((sv) => {
                  const pr = precoDoServico(sv)
                  const capa = sv.images?.[0] ?? pg.capas?.[sv.categoria_id]?.[0] ?? null
                  const d = descontoDe(sv.id)
                  return (
                    <button key={sv.id} type="button" className="sal-dest" onClick={() => (soSalao ? combinar(sv) : onAgendar?.({ servico: sv }))} disabled={fechado}>
                      <span className="sal-dest-foto">{capa ? <img src={capa} alt="" loading="lazy" /> : <Sparkles size={26} />}{d && <i>-{d}%</i>}</span>
                      <strong>{sv.name}</strong>
                      <span className="sal-dest-meta">{pr.aPartir && pr.valor > 0 && 'a partir de '}<b>{precoEscrito(pr.valor, formatPreco)}</b> · {formatDuracao(duracaoDoServico(sv))}</span>
                    </button>
                  )
                })}
              </div>
            </section>
          )}

          {/* ---- serviços ---- */}
          <section className={'sal-secao' + (dica ? ' sal-pisca' : '')} ref={servicosRef} id="sal-servicos">
            <h2 className="sal-titulo"><Sparkles size={17} /> {dela ? `Serviços com ${primeiro}` : 'Serviços'} {(dela ? visiveis : servicos).length > 0 && <span className="sal-conta">{(dela ? visiveis : servicos).length}</span>}</h2>
            {dica && !fechado && !soSalao && visiveis.length > 0 && (
              <div className="sal-dica" role="status">
                <CalendarHeart size={17} />
                <span>
                  <strong>{comQuem ? `Escolha o serviço que você quer fazer com ${primeiroNome(comQuem.nome)}.` : 'Escolha o serviço que você quer marcar.'}</strong>
                  {' '}{comQuem ? 'Em seguida você escolhe o dia e a hora.' : equipe.length > 1 ? 'Prefere uma profissional? Toque nela em “A equipe”, mais abaixo, e veja só os serviços dela.' : 'Em seguida você escolhe o dia e a hora.'}
                </span>
                <button type="button" onClick={() => setDica(false)} aria-label="Fechar a dica"><X size={15} /></button>
              </div>
            )}
            {dela && onPreferida && (
              <button type="button" className={'sal-pref-dela' + (pg.preferida === dela.id ? ' on' : '')} onClick={() => onPreferida(pg.preferida === dela.id ? null : dela.id)} aria-pressed={pg.preferida === dela.id}>
                <Star size={15} /> {pg.preferida === dela.id ? `${primeiro} é a sua preferida` : `Marcar ${primeiro} como minha preferida`}
              </button>
            )}
            {comQuem && !dela && (
              <div className="sal-filtro">
                <span className="sal-filtro-av">{comQuem.foto ? <img src={comQuem.foto} alt="" /> : iniciais(comQuem.nome)}</span>
                <span>Serviços com <b>{primeiroNome(comQuem.nome)}</b></span>
                <button type="button" onClick={() => setComQuem(null)} aria-label="Ver todos os serviços"><X size={15} /></button>
              </div>
            )}
            {grupos.length > 1 && (
              <div className="sal-chips" role="tablist" aria-label="Categorias">
                {grupos.map((g) => <button key={g.id || 'outros'} type="button" className="sal-chip" onClick={() => irParaCategoria(g.id)}>{g.nome} <span>{g.itens.length}</span></button>)}
              </div>
            )}
            {visiveis.length === 0 && <div className="sal-vazio"><p>{comQuem ? `${primeiroNome(comQuem.nome)} ainda não tem serviços na agenda.` : 'O salão ainda não cadastrou serviços.'}</p></div>}
            {grupos.map((g) => {
              const todos = abertas[g.id || 'outros'] || g.itens.length <= POR_CATEGORIA + 1
              const itens = todos ? g.itens : g.itens.slice(0, POR_CATEGORIA)
              const capaCat = pg.capas?.[g.id]?.[0] ?? null
              return (
                <div key={g.id || 'outros'} className="sal-cat" id={'sal-cat-' + (g.id || 'outros')}>
                  {/* 5.13.5: a categoria principal sempre aparece, com a capa dela (a do salão, senão a da MIMO, senão o gradiente) */}
                  <FaixaDaCategoria nome={g.nome} n={g.itens.length} fotos={[capaCat, g.id ? imagemDaCategoria(cats.find((c) => c.id === g.id) ?? null) : null]} />
                  <ul className="sal-lista">
                    {itens.map((sv, i) => {
                      // 5.13.4: o nome da subcategoria em cima do primeiro serviço dela (os que estão direto na categoria vêm antes)
                      const sub = g.subDe?.[sv.id] ?? ''
                      const antes = i > 0 ? g.subDe?.[itens[i - 1].id] ?? '' : null
                      const pr = precoDoServico(sv, comQuem?.id)
                      const dur = duracaoDoServico(sv, comQuem?.id)
                      const capa = sv.images?.[0] ?? capaCat
                      const d = descontoDe(sv.id)
                      return (
                        <Fragment key={sv.id}>{sub !== antes && sub ? <li className="sal-sub" data-teste="sal-sub">{sub}</li> : null}<li>
                          <button type="button" className="sal-item" onClick={() => (soSalao ? combinar(sv) : onAgendar?.({ servico: sv, prof: comQuem?.id ?? null }))} disabled={fechado}>
                            <span className="sal-item-foto">{capa ? <img src={capa} alt="" loading="lazy" /> : <Sparkles size={18} />}</span>
                            <span className="sal-item-txt">
                              <strong>{sv.name}</strong>
                              <span className="sal-item-meta"><Clock size={12} /> {sv.is_combo ? `~${formatDuracao(dur)}` : formatDuracao(dur)}{!comQuem && quemFaz(sv) ? ` · ${quemFaz(sv)}` : ''}</span>
                              {sv.description && <span className="sal-item-desc">{sv.description}</span>}
                            </span>
                            <span className="sal-item-preco">
                              {d && <i>-{d}%</i>}
                              {pr.aPartir && pr.valor > 0 && <small>a partir de</small>}
                              <b>{precoEscrito(pr.valor, formatPreco)}</b>
                              <span className="sal-item-ir">{soSalao ? 'Combinar' : 'Agendar'} <ChevronRight size={14} /></span>
                            </span>
                          </button>
                        </li></Fragment>
                      )
                    })}
                  </ul>
                  {!todos && <button type="button" className="sal-mais" onClick={() => setAbertas((x) => ({ ...x, [g.id || 'outros']: true }))}>Ver mais {g.itens.length - POR_CATEGORIA} em {g.nome}</button>}
                </div>
              )
            })}
          </section>

          {/* ---- a equipe ---- */}
          {equipe.length > 0 && (
            <section className="sal-secao">
              <h2 className="sal-titulo"><Star size={17} /> {dela ? `Mais gente do ${s.nome}` : equipe.length === 1 ? 'Quem atende' : 'A equipe'}</h2>
              {dela && <p className="sal-sub">A {primeiro} faz parte desta equipe. Toque para conhecer cada uma.</p>}
              {!dela && publico && equipe.length > 1 && <p className="sal-sub">Toque em quem você prefere para ver os serviços dela.{onPreferida ? ' A estrela guarda a sua preferida: os serviços que ela faz já vão com ela.' : ''}</p>}
              {!publico && equipe.length > 1 && <p className="sal-sub">Marque a estrela da sua preferida: quando mais de uma faz o mesmo serviço, o app já leva para ela.</p>}
              <div className="sal-faixa sal-equipe">
                {equipe.filter((p) => !dela || p.id !== dela.id).map((p) => {
                  const pref = (!publico || Boolean(onPreferida)) && pg.preferida === p.id
                  return (
                    <div key={p.id} className={'sal-prof' + (comQuem?.id === p.id ? ' on' : '') + (pref ? ' preferida' : '')}>
                      <button type="button" className="sal-prof-corpo" onClick={() => escolher(p)}>
                        <span className="sal-prof-av">{p.foto ? <img src={p.foto} alt="" loading="lazy" /> : iniciais(p.nome)}</span>
                        <strong>{p.nome}</strong>
                        {p.nota ? <span className="sal-prof-nota"><StarIcon /> {Number(p.nota).toFixed(1)}{p.avaliacoes ? <span> ({p.avaliacoes})</span> : null}</span> : <span className="sal-prof-nota sal-prof-nova">nova na casa</span>}
                        <span className="sal-prof-faz">{p.especialidade || (p.faz ?? []).slice(0, 2).join(' · ') || p.bio || ''}</span>
                      </button>
                      {(!publico || (onPreferida && !dela)) && equipe.length > 1 && (
                        <button type="button" className={'sal-prof-estrela' + (pref ? ' on' : '')} onClick={() => onPreferida?.(pref ? null : p.id)} aria-pressed={pref} aria-label={pref ? 'Tirar a preferência' : `Marcar ${p.nome} como preferida`}><Star size={16} /></button>
                      )}
                    </div>
                  )
                })}
              </div>
            </section>
          )}

          {/* ---- avaliações ---- */}
          {nota && (
            <section className="sal-secao">
              <h2 className="sal-titulo"><StarIcon /> {dela ? `O que dizem da ${primeiro}` : 'Avaliações'}</h2>
              <div className="sal-nota">
                <b>{Number(nota.media).toFixed(1)}</b>
                <span className="sal-nota-estrelas" aria-label={`${Number(nota.media).toFixed(1)} de 5`}>{[1, 2, 3, 4, 5].map((n) => <StarIcon key={n} cheio={n <= Math.round(nota.media)} />)}</span>
                <span className="sal-nota-conta">{nota.quantas} {nota.quantas === 1 ? 'avaliação' : 'avaliações'} de quem foi atendida</span>
              </div>
              {avaliacoes.length > 0 && (
                <ul className="sal-avals">
                  {avaliacoes.slice(0, todasAvaliacoes ? 12 : 3).map((a, i) => (
                    <li key={i} className="sal-aval">
                      <div className="sal-aval-topo">
                        <span className="sal-aval-ini">{iniciais(a.quem)}</span>
                        <span><strong>{a.quem}</strong><small>{[a.servico, a.profissional && `com ${primeiroNome(a.profissional)}`].filter(Boolean).join(' ')}</small></span>
                        <span className="sal-aval-estrelas" aria-label={`${a.nota} de 5`}>{[1, 2, 3, 4, 5].map((n) => <StarIcon key={n} cheio={n <= a.nota} />)}</span>
                      </div>
                      {a.comentario && <p>{a.comentario}</p>}
                      <small className="sal-aval-quando">{new Date(a.quando).toLocaleDateString('pt-BR')}</small>
                    </li>
                  ))}
                </ul>
              )}
              {!todasAvaliacoes && todasAsAvaliacoes.length > 3 && <button type="button" className="sal-mais" onClick={() => setTodasAvaliacoes(true)}>Ver mais avaliações</button>}
            </section>
          )}

          {/* ---- sobre ---- */}
          {dela?.bio && (
            <section className="sal-secao">
              <h2 className="sal-titulo"><Star size={17} /> Sobre a {primeiro}</h2>
              <div className="sal-desc aberta"><p>{dela.bio}</p></div>
            </section>
          )}
          <section className="sal-secao sal-sobre">
            <h2 className="sal-titulo"><Store size={17} /> {dela ? `Onde ela atende: ${s.nome}` : `Sobre o ${s.tipo === 'autonoma' ? 'espaço' : 'salão'}`}</h2>
            {s.descricao && (
              <div className={'sal-desc' + (descAberta ? ' aberta' : '')}>
                <p>{s.descricao}</p>
                {s.descricao.length > 220 && <button type="button" className="link-ver" onClick={() => setDescAberta((v) => !v)}>{descAberta ? 'Mostrar menos' : 'Continuar lendo'}</button>}
              </div>
            )}
            <div className="sal-dados">
              {(pg.horarios ?? []).length > 0 && (
                <div className="sal-dado">
                  <Clock size={18} />
                  <div>
                    <span className="sal-dado-rotulo">Horário</span>
                    {agora && <span className={'sal-dado-agora ' + (agora.aberto ? 'aberto' : '')}>{agora.texto}</span>}
                    <ul className="sal-horarios">
                      {[1, 2, 3, 4, 5, 6, 0].map((d) => {
                        const h = (pg.horarios ?? []).find((x) => x.weekday === d)
                        return <li key={d} className={d === hoje ? 'hoje' : ''}><span>{DIAS[d]}</span><span>{h?.open ? `${horaCurta(h.start_time)} às ${horaCurta(h.end_time)}` : 'fechado'}</span></li>
                      })}
                    </ul>
                  </div>
                </div>
              )}
              {(s.endereco || s.cidade) && (
                <div className="sal-dado">
                  <MapPin size={18} />
                  <div>
                    <span className="sal-dado-rotulo">Onde</span>
                    <strong>{s.endereco}</strong>
                    <span className="muted">{[s.bairro && !String(s.endereco ?? '').includes(s.bairro) ? s.bairro : null, s.cidade].filter(Boolean).join(' · ')}</span>
                  </div>
                </div>
              )}
              {pino && <ComoChegar lat={s.lat} lng={s.lng} nome={s.nome} endereco={s.endereco} cidade={s.cidade} altura={170} />}
              {pag && (
                <div className="sal-dado">
                  <Wallet size={18} />
                  <div>
                    <span className="sal-dado-rotulo">Pagamento</span>
                    <span>{textoSinalDe(pag)} por PIX ao marcar{pag.modo === 'opcional' ? ' (opcional)' : ''}.</span>
                    {pag.modelo === 'mimo' ? <span className="muted">{textoPoliticaDoSalao(pag.politica, 'O salão')}</span> : politica && <span className="muted">Cancelamento {politica.rotulo.toLowerCase()}: devolve até {politica.horas} h antes.</span>}
                  </div>
                </div>
              )}
              {/* 5.126.0 (433): a política de agendamento que o salão escreveu */}
              {s.politica_agendamento && (
                <div className="sal-dado" data-teste="sal-politica">
                  <ClipboardList size={18} />
                  <div>
                    <span className="sal-dado-rotulo">Política de agendamento</span>
                    <span className="sal-politica">{s.politica_agendamento}</span>
                  </div>
                </div>
              )}
              {(s.tem_contato || zap || s.telefone) && (
                <div className="sal-dado">
                  <Phone size={18} />
                  <div>
                    <span className="sal-dado-rotulo">Contato</span>
                    {publico ? (
                      <button type="button" className="link-ver sal-contato-trava" onClick={() => onContato?.()}><Lock size={12} /> Entre na sua conta para ver o WhatsApp</button>
                    ) : (
                      <>
                        {zap && <a href={zap} target="_blank" rel="noreferrer" className="link-ver">WhatsApp {s.whatsapp}</a>}
                        {s.telefone && s.telefone !== s.whatsapp && <a href={`tel:${String(s.telefone).replace(/\D/g, '')}`} className="muted">Telefone {s.telefone}</a>}
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* ---- o rodapé: a MIMO e o guia ---- */}
          <footer className="sal-rodape">
            <span className="sal-rodape-marca"><CalendarHeart size={15} /> {s.nome} agenda pela <b>MIMO</b></span>
            {guiaUrl && <a href={guiaUrl} className="sal-rodape-guia">Procurando outro serviço? Veja o guia de salões{s.cidade ? ` de ${s.cidade}` : ''} <ChevronRight size={14} /></a>}
          </footer>
        </div>
      </div>

      {/* ---- o botão de marcar, no pé (celular) ---- */}
      {publico && !fechado && (
        <div className="sal-pe">
          <span>{menor ? <>a partir de <b>{formatPreco(menor)}</b></> : <b>{s.nome}</b>}{agora && <small className={agora.aberto ? 'aberto' : ''}>{agora.texto}</small>}</span>
          {soSalao ? <button type="button" className="btn btn-primary" onClick={() => combinar(null)}><MessageCircle size={16} /> WhatsApp</button>
            : <button type="button" className="btn btn-primary" onClick={irParaServicos}>Agendar</button>}
        </div>
      )}
    </div>
  )
}
