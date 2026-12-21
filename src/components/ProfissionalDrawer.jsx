import { useEffect, useRef, useState } from 'react'
import { X, Check, ArrowRight, ArrowLeft, Camera, Copy, MessageCircle, Mail, Info, Sparkles, Clock, Percent, ShieldCheck, UserRound, Store, Link2, Smartphone, CalendarCheck } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { reduzirFoto } from '../lib/imagem'
import { formatarFone } from '../lib/fone'
import { formatPreco, formatDuracao } from '../lib/format'
import { urlDoAmbiente } from '../lib/ambiente'
import { VINCULOS, AVISO_VINCULO, PERMISSOES, PERMISSOES_RECOMENDADAS, presetDoVinculo, vinculoPor, FUNCOES, temContato, AVISO_CONTATO, cargosDe, alternarCargo, resumoDias, mensagemDeAcesso, primeiroNome, situacaoDe, SEM_APP_LIGADO, SEM_APP, enviarAcesso, enviarAcessoWhats, linkWhats } from '../lib/equipe'
import { categoriasDoSalao } from '../lib/categorias'
import Avatar from './Avatar'
import '../equipe.css'
import { PARCERIA_LIGADA } from '../lib/contratoParceria'
import { linkDaProfissional, prefixoDaProfissional, limparEndereco } from '../lib/endereco'
import BloqueiosEditor from './BloqueiosEditor'

// A gaveta de "Adicionar profissional" (119). O salão configura tudo —
// dados, vínculo, serviços (com preço e duração dela, se for o caso),
// horários, repasse e permissões — e salva de uma vez pela
// equipe_salvar_profissional. A profissional só recebe o link de acesso.
// No PC abre pela direita; no celular ocupa a tela toda.
const ABAS = [
  { id: 1, rotulo: 'Dados', Icone: UserRound },
  { id: 2, rotulo: 'Vínculo', Icone: Store },
  { id: 3, rotulo: 'Serviços', Icone: Sparkles },
  { id: 4, rotulo: 'Horários', Icone: Clock },
  { id: 5, rotulo: 'Repasse', Icone: Percent },
  { id: 6, rotulo: 'Permissões', Icone: ShieldCheck },
  { id: 7, rotulo: 'Acesso', Icone: Link2 },
]
// 3.81: o simples primeiro. Por enquanto a gaveta pede só o que a agenda precisa: Dados, Serviços e Horários (e o
// Acesso, depois de salvar). Vínculo, Repasse e Permissões ficam escondidos e não são obrigatórios: quem é nova
// entra sem vínculo, com o repasse padrão da casa e as permissões recomendadas; quem já tem fica como está (a
// gaveta não manda esses campos e o servidor não mexe). Para voltar as 7 etapas: true.
const ETAPAS_COMPLETAS = false
const ETAPAS_DEPOIS = new Set([2, 5, 6])
const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']
const ORDEM_DIAS = [1, 2, 3, 4, 5, 6, 0]
const hhmm = (t) => String(t ?? '').slice(0, 5)
const centsDe = (t) => { const n = Number(String(t ?? '').replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null }
const emReais = (c) => (c == null ? '' : (Number(c) / 100).toFixed(2).replace('.', ','))

export default function ProfissionalDrawer({ salao, profissional = null, servicos = [], cats = [], onFechar, onSalvo, semServicos = false, abaInicial = null }) {
  const editando = Boolean(profissional?.id)
  // 3.83: a dona que também atende (147) configura a própria agenda aqui: abre nos serviços e não tem etapa de acesso
  const dona = Boolean(profissional?.dona)
  const [verTelefone, setVerTelefone] = useState(Boolean(profissional?.permissoes?.telefone))
  const [mudandoTel, setMudandoTel] = useState(false)
  async function mudarTelefone(v) {
    setMudandoTel(true)
    const { error } = await supabase.rpc('equipe_permissao', { prof: profissional.id, chave: 'telefone', valor: v })
    setMudandoTel(false)
    if (error) { setErro(error.message); return }
    setVerTelefone(v)
  }
  // semServicos (3.81): na Configuração, os serviços de cada uma se ligam na etapa seguinte ("Quem faz o quê")
  const abas = ABAS.filter((a) => (ETAPAS_COMPLETAS || !ETAPAS_DEPOIS.has(a.id)) && !(semServicos && a.id === 3) && !(dona && a.id === 7))
  const [aba, setAba] = useState(abaInicial ?? (dona ? 3 : 1))
  const pos = Math.max(0, abas.findIndex((a) => a.id === aba))
  const proxima = abas[pos + 1]?.id ?? 7
  const temProxima = pos < abas.length - 1
  const anterior = abas[pos - 1]?.id ?? 1
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [salva, setSalva] = useState(null)        // o resultado do salvar: { id, situacao, token }
  const [copiado, setCopiado] = useState(false)
  const [horasSalao, setHorasSalao] = useState(null)
  // o acesso vai por e-mail (129); depois dá pra avisar no WhatsApp
  const [enviadoPara, setEnviadoPara] = useState('')
  const [enviando, setEnviando] = useState(false)
  const arq = useRef(null)
  const [f, setF] = useState(() => inicial(profissional, servicos))
  const m = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))

  useEffect(() => {
    supabase.from('business_hours').select('weekday, open, start_time, end_time').eq('salon_id', salao.id).then(({ data }) => {
      const base = ORDEM_DIAS.map((d) => { const h = (data ?? []).find((x) => x.weekday === d); return h ? { ...h, start_time: hhmm(h.start_time), end_time: hhmm(h.end_time) } : { weekday: d, open: d >= 1 && d <= 5, start_time: '09:00', end_time: '18:00' } })
      setHorasSalao(base)
      setF((x) => (x.horarios ? x : { ...x, horarios: base }))
    })
  }, [salao.id])
  useEffect(() => { document.body.classList.add('com-gaveta'); return () => document.body.classList.remove('com-gaveta') }, [])

  const nome = primeiroNome(f.name)
  // 5.120: "só eu cuido da agenda": ela fica na agenda sem acesso ao app, e aí não precisa de WhatsApp nem de e-mail
  const podeSemApp = SEM_APP_LIGADO && !dona && !profissional?.user_id
  const semApp = podeSemApp && Boolean(f.sem_app)
  const escolhidos = servicos.filter((sv) => f.servicos[sv.id]?.on)
  const nomeCat = (id) => cats.find((c) => c.id === id)?.nome ?? 'Outros'
  // as categorias que ela pode atender (2.93): as do salão com serviço, mais as escolhidas pelo salão
  const comServico = new Set(servicos.map((sv) => sv.categoria_id).filter(Boolean))
  const catsAtende = categoriasDoSalao(cats, salao.id, salao.categorias_escolhidas).filter((c) => comServico.has(c.id) || c.salon_id || (salao.categorias_escolhidas ?? []).includes(c.id) || (f.categorias ?? []).includes(c.id)).filter((c) => c.slug !== 'outros' || comServico.has(c.id))
  // marcar a categoria pré-marca os serviços dela; desmarcar tira só os dela. A lista é a verdade.
  function alternarCategoria(id) {
    setF((x) => {
      const tem = (x.categorias ?? []).includes(id)
      const categorias = tem ? x.categorias.filter((c) => c !== id) : [...(x.categorias ?? []), id]
      const s = { ...x.servicos }
      for (const sv of servicos) if ((sv.categoria_id ?? null) === id) s[sv.id] = { ...(s[sv.id] ?? {}), on: !tem }
      return { ...x, categorias, servicos: s }
    })
  }
  // serviços agrupados por categoria, na ordem das categorias
  const grupos = (() => { const m = new Map(); for (const sv of servicos) { const k = sv.categoria_id ?? ''; if (!m.has(k)) m.set(k, []); m.get(k).push(sv) } return [...m.entries()].sort((a, b) => (cats.find((c) => c.id === a[0])?.ordem ?? 999) - (cats.find((c) => c.id === b[0])?.ordem ?? 999)) })()
  const link = salva?.token ? urlDoAmbiente('pro', `/ativar/${salva.token}`) : ''
  const situacao = salva ? (salva.semApp ? SEM_APP : situacaoDe({ situacao: salva.situacao })) : null

  // 4.39: WhatsApp ou e-mail que já é de alguém da equipe trava aqui, no passo dos dados (antes só no salvar)
  const [colegas, setColegas] = useState([])
  useEffect(() => {
    let vivo = true
    supabase.rpc('equipe_da_casa', { salao: salao.id }).then(({ data }) => { if (vivo) setColegas((Array.isArray(data) ? data : []).filter((x) => x.id !== profissional?.id && x.situacao !== 'inativa')) })
    return () => { vivo = false }
  }, [salao.id, profissional?.id])
  const soNumero = (t) => String(t ?? '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '')
  const foneDela = soNumero(f.phone)
  const emailDela = f.email.trim().toLowerCase()
  const dupFone = foneDela.length >= 10 ? colegas.find((x) => soNumero(x.phone) === foneDela) : null
  const dupEmail = emailDela ? colegas.find((x) => String(x.email ?? '').trim().toLowerCase() === emailDela) : null
  // 4.40: o número é único na MIMO inteira e cada conta atende em um salão só. Confere com o banco assim que o
  // WhatsApp e o e-mail estão completos, para o convite não quebrar só quando ela for ativar.
  const [conta, setConta] = useState(null)
  const emailOk = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailDela)
  const confere = !semApp && !dona && !profissional?.user_id && foneDela.length >= 10 && emailOk && !dupFone && !dupEmail
  useEffect(() => {
    if (!confere) return undefined
    let vivo = true
    const t = setTimeout(() => {
      supabase.rpc('equipe_conferir_contato', { salao: salao.id, fone: f.phone, email: emailDela, prof: profissional?.id ?? null })
        .then(({ data, error }) => { if (vivo) setConta(error ? null : { caso: data?.caso, fone: foneDela, email: emailDela }) })
    }, 500)
    return () => { vivo = false; clearTimeout(t) }
  }, [confere, foneDela, emailDela, salao.id, profissional?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const caso = confere && conta && conta.fone === foneDela && conta.email === emailDela ? conta.caso : null
  const AVISO_CONTA = {
    fone_de_outra: 'Esse WhatsApp já tem conta na MIMO com outro e-mail. Confira o número, ou peça a ela o e-mail que usa na MIMO e coloque aqui.',
    outro_salao: 'Esse contato já tem agenda em outro salão na MIMO. Hoje cada conta atende em um salão só: ela precisa sair de lá ou usar outro e-mail e outro WhatsApp.',
    dona: 'Esse contato já é de uma conta dona de negócio na MIMO. Para entrar na equipe ela precisa de outro e-mail e outro WhatsApp.',
  }
  const travaConta = caso ? AVISO_CONTA[caso] : null
  function validar(ate) {
    if (ate >= 1 && !f.name.trim()) { setAba(1); setErro('Diga o nome completo dela.'); return false }
    if (ate >= 1 && !dona && !editando && f.name.trim().split(/\s+/).length < 2) { setAba(1); setErro('Diga o nome e o sobrenome dela.'); return false }
    if (ate >= 1 && !semApp && !dona && !profissional?.user_id && !f.email.trim()) { setAba(1); setErro('Diga o e-mail dela: é com ele que ela entra na MIMO.'); return false }
    if (ate >= 1 && !dona && (temContato(f.bio) || temContato(f.especialidade))) { setAba(1); setErro(AVISO_CONTATO); return false }
    if (ate >= 1 && !semApp && f.phone.replace(/\D/g, '').length < 10) { setAba(1); setErro('Diga o WhatsApp: é por ele que chegam os avisos.'); return false }
    // 3.82: o e-mail não trava o caminho entre as etapas; no salvar, quem ainda não ativou precisa dele (o acesso vai por e-mail)
    if (ate >= 1 && !semApp && f.email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim())) { setAba(1); setErro('Esse e-mail não parece certo. Confira, por favor.'); return false }
    if (ate >= 1 && !semApp && dupFone) { setAba(1); setErro(`Esse WhatsApp já é de ${dupFone.name}, que está na equipe. Cada profissional precisa do próprio número.`); return false }
    if (ate >= 1 && !semApp && travaConta) { setAba(1); setErro(travaConta); return false }
    if (ate >= 1 && dupEmail) { setAba(1); setErro(`Esse e-mail já é de ${dupEmail.name}, que está na equipe. Cada profissional precisa do próprio e-mail.`); return false }
    if (ate >= 4 && !f.usa_horario_salao) for (const h of f.horarios ?? []) if (h.open && h.start_time >= h.end_time) { setAba(4); setErro(`${DIAS[h.weekday]}: o fim precisa ser depois do início.`); return false }
    if (ETAPAS_COMPLETAS && ate >= 5 && f.repasse !== 'nao') { const c = Number(f.cota_pct); if (!(c >= 0 && c <= 100)) { setAba(5); setErro('O percentual vai de 0 a 100.'); return false } }
    setErro(''); return true
  }
  function ir(n) { if (n > aba && !validar(Math.min(aba, 6))) return; setErro(''); setAba(n) }
  async function trocarFoto(e) {
    const file = e.target.files?.[0]; e.target.value = ''
    if (!file) return
    if (file.size > 5 * 1024 * 1024) { setErro('A imagem passa de 5 MB.'); return }
    try { setF((x) => ({ ...x, fotoNova: null })); const r = await reduzirFoto(file, { max: 512, quadrado: true }); setF((x) => ({ ...x, fotoNova: r })) } catch (err) { setErro(err.message) }
  }
  function escolherVinculo(id) {
    // o preset ajusta as permissões e o repasse, mas quem mexeu por cima não perde o que mexeu
    setF((x) => ({ ...x, vinculo: id, permissoes: x.permissoesMexidas ? x.permissoes : presetDoVinculo(id), repasse: x.repasseMexido ? x.repasse : (vinculoPor(id)?.repasse === 'percentual' ? 'padrao' : 'nao') }))
  }
  const mudaServico = (id, k, v) => setF((x) => ({ ...x, servicos: { ...x.servicos, [id]: { ...(x.servicos[id] ?? {}), [k]: v } } }))
  const mudaHora = (d, k, v) => setF((x) => ({ ...x, horarios: x.horarios.map((h) => (h.weekday === d ? { ...h, [k]: v } : h)) }))
  const mudaPerm = (k, v) => setF((x) => ({ ...x, permissoesMexidas: true, permissoes: { ...x.permissoes, [k]: v } }))

  async function salvar() {
    if (!validar(6)) return
    if (!semApp && !profissional?.user_id && !f.email.trim()) { setAba(1); setErro(`Diga o e-mail de ${nome || 'dela'}: é por ele que ela recebe o acesso para ativar. Ela já entra na agenda assim que você salvar.`); return }
    setSalvando(true); setErro('')
    try {
      let photo_url = f.photo_url ?? null
      if (f.fotoNova?.blob) {
        const path = `${profissional?.id ?? 'equipe'}/${crypto.randomUUID()}.jpg`
        const { error } = await supabase.storage.from('professional-photos').upload(path, f.fotoNova.blob, { contentType: 'image/jpeg', cacheControl: '31536000' })
        if (error) throw new Error('Não deu para subir a foto: ' + error.message)
        photo_url = supabase.storage.from('professional-photos').getPublicUrl(path).data.publicUrl
      }
      const dados = {
        id: profissional?.id ?? null,
        name: f.name.trim(), phone: semApp ? null : f.phone.trim(), email: semApp ? null : f.email.trim() || null, ...(podeSemApp ? { sem_app: semApp } : {}), especialidade: f.especialidade.trim() || null, photo_url, bio: f.bio.trim() || null, slug: editando ? f.slug.trim() : undefined,
        ...(ETAPAS_COMPLETAS ? { vinculo: f.vinculo || null } : {}),
        ...(semServicos ? {} : { servicos: escolhidos.map((sv) => ({ service_id: sv.id, preco_cents: f.servicos[sv.id]?.personalizar ? centsDe(f.servicos[sv.id]?.preco) : null, duracao_minutos: f.servicos[sv.id]?.personalizar && Number(f.servicos[sv.id]?.duracao) > 0 ? Number(f.servicos[sv.id].duracao) : null })) }),
        usa_horario_salao: f.usa_horario_salao,
        horarios: f.usa_horario_salao ? null : f.horarios,
        ...(ETAPAS_COMPLETAS ? {
          cota_pct: f.repasse === 'nao' ? null : Number(f.cota_pct),
          cota_excecoes: f.repasse === 'servico' ? escolhidos.filter((sv) => f.excecoes[sv.id] !== '' && f.excecoes[sv.id] != null).map((sv) => ({ service_id: sv.id, cota_pct: Number(f.excecoes[sv.id]) })) : [],
        } : {}),
        ...(ETAPAS_COMPLETAS || !editando ? { permissoes: f.permissoes } : {}),
      }
      const { data, error } = await supabase.rpc('equipe_salvar_profissional', { salao: salao.id, dados })
      // banco ainda sem a 428: ele exige o WhatsApp de todo mundo
      if (error) throw new Error(semApp && /^Diga o WhatsApp/.test(error.message) ? 'Para cadastrar sem acesso ao app, o sistema precisa da atualização 428 (opção B do .bat).' : error.message)
      const idSalvo = data?.id ?? profissional?.id
      const categorias = ETAPAS_COMPLETAS ? (f.categorias ?? []) : [...new Set(escolhidos.map((sv) => sv.categoria_id).filter(Boolean))]
      if (idSalvo && !semServicos) { const r2 = await supabase.rpc('equipe_definir_categorias', { prof: idSalvo, categorias }); if (r2.error) throw new Error(r2.error.message) }
      if (dona) { onSalvo?.(data); onFechar?.(); return }
      const situacaoSalva = data?.situacao ?? (profissional?.user_id ? 'ativa' : 'configurada')
      setSalva({ id: data?.id ?? profissional?.id, situacao: situacaoSalva, token: semApp ? null : data?.token ?? profissional?.token ?? null, semApp })
      setAba(7)
      onSalvo?.(data)
      // 4.38: nada sai sozinho; o salão escolhe na tela seguinte se o acesso vai por WhatsApp ou por e-mail
    } catch (err) { setErro(err.message) } finally { setSalvando(false) }
  }
  async function marcarEnviado() { if (salva?.id) try { await supabase.rpc('equipe_acesso_enviado', { prof: salva.id }) } catch { /* segue */ } }
  function copiar() { navigator.clipboard?.writeText(link); setCopiado(true); setTimeout(() => setCopiado(false), 2000); marcarEnviado() }
  async function enviarEmail() {
    if (!salva?.id) return
    setEnviando(true); setErro('')
    try { const r = await enviarAcesso(supabase, { id: salva.id }, f.email.trim()); setEnviadoPara(r.email) } catch (e) { setErro(e.message) } finally { setEnviando(false) }
  }
  // 4.38: o acesso também sai pelo WhatsApp da MIMO, direto para o número dela
  const [whatsPara, setWhatsPara] = useState('')
  const [enviandoWhats, setEnviandoWhats] = useState(false)
  async function enviarWhats() {
    if (!salva?.id) return
    setEnviandoWhats(true); setErro('')
    try { const r = await enviarAcessoWhats({ id: salva.id }); setWhatsPara(r.telefone || f.phone) } catch (e) { setErro(e.message) } finally { setEnviandoWhats(false) }
  }
  const whats = link ? linkWhats(f.phone, mensagemDeAcesso({ salao: salao.name, profissional: f.name, link, email: enviadoPara || f.email.trim() })) : ''

  return (
    <div className="gv-fundo" onClick={onFechar}>
      <div className="gv" role="dialog" aria-modal="true" aria-label={editando ? 'Configurar profissional' : 'Adicionar profissional'} onClick={(e) => e.stopPropagation()}>
        <header className="gv-topo">
          <div className="gv-topo-texto"><small>{dona ? 'Sua agenda' : editando ? 'Configurar profissional' : 'Adicionar profissional'}</small><strong>{f.name.trim() || 'Nova profissional'}</strong></div>
          <button type="button" className="gv-fechar" onClick={onFechar} aria-label="Fechar"><X size={18} /></button>
        </header>
        <nav className="gv-abas" aria-label="Etapas">
          {abas.map((a, i) => <button key={a.id} type="button" className={'gv-aba' + (aba === a.id ? ' atual' : '') + (i < pos || (a.id === 7 && salva) ? ' feita' : '')} onClick={() => (a.id === 7 && !salva ? ir(7) : ir(a.id))}><span>{i + 1}</span>{a.id === 7 && semApp ? 'Conferir' : a.rotulo}</button>)}
        </nav>
        <div className="gv-corpo">
          {erro && <div className="alert alert-error">{erro}</div>}

          {aba === 1 && (
            <section className="gv-secao">
              <h3>{dona ? 'Seus dados na agenda' : 'Quem é ela'}</h3>
              <p className="muted">{dona ? 'É assim que as clientes veem você na agenda. O login é o mesmo do painel.' : <>Você preenche tudo e ela já entra na agenda ao salvar: dá para distribuir os serviços e marcar horários com ela na hora.{!podeSemApp && ' No fim você escolhe mandar o acesso dela por WhatsApp ou por e-mail.'}</>}</p>
              {podeSemApp && (
                <div className="gv-uso" role="radiogroup" aria-label="Ela vai usar o app?" data-teste="gv-uso">
                  <span className="gv-uso-titulo">Ela vai usar o app?</span>
                  <button type="button" role="radio" aria-checked={!semApp} className={'gv-uso-op' + (!semApp ? ' ativa' : '')} onClick={() => { setErro(''); setF((x) => ({ ...x, sem_app: false })) }} data-teste="gv-uso-sim">
                    <span className="gv-uso-ico"><Smartphone size={20} /></span>
                    <span className="gv-uso-txt"><strong>Sim, ela usa o app</strong><small>Vê a própria agenda no celular e recebe os avisos. Você manda o acesso no fim.</small></span>
                    <span className="gv-uso-marca" aria-hidden="true"><Check size={13} strokeWidth={3} /></span>
                  </button>
                  <button type="button" role="radio" aria-checked={semApp} className={'gv-uso-op' + (semApp ? ' ativa' : '')} onClick={() => { setErro(''); setF((x) => ({ ...x, sem_app: true })) }} data-teste="gv-uso-nao">
                    <span className="gv-uso-ico"><CalendarCheck size={20} /></span>
                    <span className="gv-uso-txt"><strong>Não, só eu cuido da agenda</strong><small>Ela aparece na agenda e para as clientes, mas não entra no app. Não precisa de WhatsApp nem de e-mail.</small></span>
                    <span className="gv-uso-marca" aria-hidden="true"><Check size={13} strokeWidth={3} /></span>
                  </button>
                </div>
              )}
              <div className="gv-foto-linha">
                <button type="button" className="gv-foto" onClick={() => arq.current?.click()} aria-label="Foto">
                  {f.fotoNova?.preview || f.photo_url ? <img src={f.fotoNova?.preview ?? f.photo_url} alt="" /> : <Avatar nome={f.name || "?"} grande />}
                  <span className="gv-foto-cam"><Camera size={13} /></span>
                </button>
                <input ref={arq} type="file" accept="image/*" hidden onChange={trocarFoto} />
                <div className="gv-form">
                  <label><span className="gv-rot">Nome e sobrenome <b>*</b></span><input value={f.name} onChange={m('name')} placeholder="Carla Mendes" autoFocus /></label>
                  {!semApp && <label><span className="gv-rot">WhatsApp <b>*</b></span><input type="tel" inputMode="numeric" value={f.phone} onChange={(e) => setF((x) => ({ ...x, phone: formatarFone(e.target.value) }))} placeholder="(11) 98765-4321" />{dupFone ? <small className="gv-dup">Esse WhatsApp já é de {dupFone.name}, que está na equipe.</small> : <small className="muted">Precisa ser o número dela: o acesso e os avisos chegam por ele.</small>}</label>}
                </div>
              </div>
              <div className="gv-form gv-form-2">
                {!semApp && <label><span className="gv-rot">E-mail {!profissional?.user_id && <b>*</b>} <span className="muted">(é com ele que ela entra)</span></span><input type="email" value={f.email} onChange={m('email')} placeholder="carla@exemplo.com" />{dupEmail && <small className="gv-dup">Esse e-mail já é de {dupEmail.name}, que está na equipe.</small>}{travaConta && <small className="gv-dup">{travaConta}</small>}{caso === 'tem_conta' && <small className="muted">Ela já tem conta na MIMO: no convite, entra com a senha que já usa.</small>}</label>}
                <label><span className="gv-rot">Função <span className="muted">(opcional, pode ter mais de uma)</span></span><input value={f.especialidade} onChange={m('especialidade')} placeholder="Cabeleireira · Colorista" /></label>
              </div>
              <label className="gv-form gv-bio"><span className="gv-rot">Apresentação <span className="muted">(opcional, aparece na página dela; sem telefone, @ ou link)</span></span><textarea rows={2} value={f.bio} onChange={m('bio')} placeholder="Especialista em loiros e cortes modernos…" /></label>
              {editando && <label className="gv-form gv-slug">Link da agenda dela <span className="muted">(ela também pode trocar, em Meu link)</span><span className="gv-slug-campo"><span>{prefixoDaProfissional(salao)}</span><input value={f.slug} onChange={(e) => setF((x) => ({ ...x, slug: limparEndereco(e.target.value) }))} placeholder="carla" autoCapitalize="none" /></span></label>}
              <div className="chips gv-chips">{FUNCOES.map((x) => <button key={x} type="button" aria-pressed={cargosDe(f.especialidade).includes(x)} className={'chip' + (cargosDe(f.especialidade).includes(x) ? ' active' : '')} onClick={() => setF((y) => ({ ...y, especialidade: alternarCargo(y.especialidade, x) }))}>{x}</button>)}</div>
            </section>
          )}

          {aba === 2 && (
            <section className="gv-secao">
              <h3>Como {nome} trabalha aqui?</h3>
              <p className="muted">É um jeito de organizar a operação: define o padrão de repasse, clientes e permissões. Você ajusta tudo nas próximas etapas.</p>
              <div className="gv-opcoes">
                {VINCULOS.map((v) => (
                  <button key={v.id} type="button" className={'gv-opcao' + (f.vinculo === v.id ? ' ativa' : '')} onClick={() => escolherVinculo(v.id)} aria-pressed={f.vinculo === v.id}>
                    <span className="gv-opcao-radio">{f.vinculo === v.id && <Check size={12} />}</span>
                    <span><strong>{v.nome}</strong><small>{v.texto}</small></span>
                  </button>
                ))}
              </div>
              <p className="gv-aviso"><Info size={14} /> {AVISO_VINCULO}</p>
            </section>
          )}

          {aba === 3 && (
            <section className="gv-secao">
              <div className="gv-secao-linha"><div><h3>{dona ? 'Quais serviços você faz?' : `Quais serviços ${nome || 'ela'} faz?`}</h3><p className="muted">{dona ? 'Marque o que você atende. É só isso que a cliente consegue marcar na sua agenda.' : `Marque o que ${nome || 'ela'} atende. É só isso que a cliente consegue marcar na agenda dela.`}</p></div>
                {servicos.length > 0 && <button type="button" className="btn-mini btn-mini-neutro" onClick={() => setF((x) => { const todos = escolhidos.length === servicos.length; const s = { ...x.servicos }; for (const sv of servicos) s[sv.id] = { ...(s[sv.id] ?? {}), on: !todos }; return { ...x, servicos: s, categorias: todos ? [] : catsAtende.map((c) => c.id) } })}>{escolhidos.length === servicos.length ? 'Desmarcar todos' : 'Selecionar todos'}</button>}
              </div>
              {servicos.length > 0 && (
                <p className="gv-aviso gv-explica"><Info size={14} /><span>A lista vem dos serviços que você cadastrou em <b>Serviços</b>, com o preço e o tempo de lá. Se {nome || 'ela'} cobra ou demora diferente em algum, toque em <b>Preço ou tempo dela</b> ao lado do serviço.</span></p>
              )}
              {ETAPAS_COMPLETAS && catsAtende.length > 0 && (
                <div className="gv-cats">
                  <small className="gv-cats-rotulo">Categorias que {nome} atende</small>
                  <div className="chips gv-chips">{catsAtende.map((c) => { const on = (f.categorias ?? []).includes(c.id); const n = servicos.filter((sv) => sv.categoria_id === c.id).length; return <button key={c.id} type="button" className={'chip' + (on ? ' active' : '')} aria-pressed={on} onClick={() => alternarCategoria(c.id)}>{c.nome}{n ? ` · ${n}` : ''}</button> })}</div>
                </div>
              )}
              {servicos.length === 0 ? <p className="gv-vazio">Você ainda não cadastrou serviços. Pode salvar {nome || 'ela'} agora: depois de cadastrar os serviços em <b>Serviços</b>, volte aqui e marque o que ela faz.</p> : (
                <ul className="gv-servicos">
                  {grupos.map(([catId, lista]) => [
                    <li key={'cat-' + catId} className="gv-servicos-cat"><span>{catId ? nomeCat(catId) : 'Outros'}</span><small className="muted">{lista.filter((sv) => f.servicos[sv.id]?.on).length} de {lista.length}</small>{lista.length > 1 && <button type="button" className="gv-servicos-cat-todos" onClick={() => { const todos = lista.every((sv) => f.servicos[sv.id]?.on); setF((x) => { const s = { ...x.servicos }; for (const sv of lista) s[sv.id] = { ...(s[sv.id] ?? {}), on: !todos }; return { ...x, servicos: s } }) }}>{lista.every((sv) => f.servicos[sv.id]?.on) ? 'Desmarcar' : 'Marcar todos'}</button>}</li>,
                    ...lista.map((sv) => { const c = f.servicos[sv.id] ?? {}; return (
                    <li key={sv.id} className={c.on ? 'on' : ''}>
                      <label className="gv-servico">
                        <input type="checkbox" checked={Boolean(c.on)} onChange={(e) => mudaServico(sv.id, 'on', e.target.checked)} />
                        <span className="gv-servico-texto"><strong>{sv.name}</strong><small className="muted">{sv.a_partir ? 'a partir de ' : ''}{formatPreco(sv.price)} · {formatDuracao(sv.duration_minutes)}</small></span>
                        {c.on && <button type="button" className="gv-servico-pers" onClick={(e) => { e.preventDefault(); mudaServico(sv.id, 'personalizar', !c.personalizar) }}>{c.personalizar ? 'Usar o do salão' : 'Preço ou tempo dela'}</button>}
                      </label>
                      {c.on && c.personalizar && (
                        <div className="gv-servico-campos">
                          <label>Preço dela<span className="gv-reais"><span>R$</span><input value={c.preco ?? ''} onChange={(e) => mudaServico(sv.id, 'preco', e.target.value)} inputMode="decimal" placeholder={emReais(Math.round(sv.price * 100))} /></span></label>
                          <label>Duração dela<span className="gv-min"><input type="number" min="5" step="5" value={c.duracao ?? ''} onChange={(e) => mudaServico(sv.id, 'duracao', e.target.value)} placeholder={sv.duration_minutes} /><span>min</span></span></label>
                        </div>
                      )}
                    </li>
                  ) })])}
                </ul>
              )}
            </section>
          )}

          {aba === 4 && (
            <section className="gv-secao">
              <h3>{dona ? 'Quando você atende' : `Quando ${nome} atende`}</h3>
              <label className="gv-check"><input type="checkbox" checked={f.usa_horario_salao} onChange={(e) => setF((x) => ({ ...x, usa_horario_salao: e.target.checked, horarios: e.target.checked && horasSalao ? horasSalao : x.horarios }))} /><span><strong>Usar o horário geral do salão</strong><small>Ela herda o horário padrão e acompanha quando o salão mudar. {horasSalao ? `Hoje: ${resumoDias(horasSalao)}.` : ''}</small></span></label>
              {!f.usa_horario_salao && f.horarios && (
                <div className="gv-horas">
                  {f.horarios.map((h) => (
                    <div key={h.weekday} className={'gv-hora' + (h.open ? '' : ' fechado')}>
                      <span className="gv-hora-dia">{DIAS[h.weekday]}</span>
                      {h.open ? <><input type="time" value={h.start_time} onChange={(e) => mudaHora(h.weekday, 'start_time', e.target.value)} /><span className="muted">–</span><input type="time" value={h.end_time} onChange={(e) => mudaHora(h.weekday, 'end_time', e.target.value)} /></> : <span className="gv-hora-fechado">Não atende</span>}
                      <label className="switch"><input type="checkbox" checked={h.open} onChange={(e) => mudaHora(h.weekday, 'open', e.target.checked)} /><span></span></label>
                    </div>
                  ))}
                  {!profissional?.id && <small className="muted">Almoço, folgas e compromissos entram aqui mesmo, depois de salvar o cadastro.</small>}
                </div>
              )}
              {f.usa_horario_salao && !horasSalao && <p className="muted">Carregando o horário do salão…</p>}
              {/* 4.9: a dona também marca almoço, folga e compromisso (antes só a própria profissional, na área dela) */}
              {profissional?.id && <BloqueiosEditor professionalId={profissional.id} />}
            </section>
          )}

          {aba === 5 && (
            <section className="gv-secao">
              <h3>Como funciona o repasse?</h3>
              <p className="muted">Dá pra pular. Isso entra nos cálculos internos de repasse e fechamento: não movimenta dinheiro sozinho.</p>
              <div className="gv-opcoes gv-opcoes-linha">
                {[['nao', 'Não configurar agora', 'Vale o padrão da casa, em Ajustes.'], ['padrao', 'Percentual padrão', 'A mesma parte em todo serviço.'], ['servico', 'Personalizar por serviço', 'Um percentual base e exceções.']].map(([id, t, s]) => (
                  <button key={id} type="button" className={'gv-opcao' + (f.repasse === id ? ' ativa' : '')} onClick={() => setF((x) => ({ ...x, repasse: id, repasseMexido: true }))} aria-pressed={f.repasse === id}><span className="gv-opcao-radio">{f.repasse === id && <Check size={12} />}</span><span><strong>{t}</strong><small>{s}</small></span></button>
                ))}
              </div>
              {f.repasse !== 'nao' && (
                <>
                  <label className="gv-pct">Parte de {nome} em cada serviço<span><input type="number" min="0" max="100" value={f.cota_pct} onChange={m('cota_pct')} /><b>%</b></span></label>
                  <div className="chips gv-chips">{[30, 40, 50, 60, 70].map((v) => <button key={v} type="button" className={'chip' + (Number(f.cota_pct) === v ? ' active' : '')} onClick={() => setF((x) => ({ ...x, cota_pct: v }))}>{v}%</button>)}</div>
                </>
              )}
              {f.repasse === 'servico' && (
                escolhidos.length === 0 ? <p className="gv-vazio">Marque os serviços dela na etapa anterior para definir exceções.</p> : (
                  <ul className="gv-excecoes">
                    {escolhidos.map((sv) => <li key={sv.id}><span>{sv.name}</span><span className="gv-pct-mini"><input type="number" min="0" max="100" value={f.excecoes[sv.id] ?? ''} placeholder={f.cota_pct} onChange={(e) => setF((x) => ({ ...x, excecoes: { ...x.excecoes, [sv.id]: e.target.value } }))} /><b>%</b></span></li>)}
                  </ul>
                )
              )}
              {PARCERIA_LIGADA && <p className="gv-aviso"><Info size={14} /> Um contrato de parceria vigente, quando existir, passa na frente desta configuração.</p>}
            </section>
          )}

          {aba === 6 && (
            <section className="gv-secao">
              <div className="gv-secao-linha"><div><h3>O que {nome} pode fazer?</h3><p className="muted">Só o que o app de fato aplica. Comece pelo recomendado e ajuste se precisar.</p></div>
                <button type="button" className="btn-mini btn-mini-neutro" onClick={() => setF((x) => ({ ...x, permissoesMexidas: true, permissoes: f.vinculo ? presetDoVinculo(f.vinculo) : { ...PERMISSOES_RECOMENDADAS } }))}>Usar recomendado</button>
              </div>
              {PERMISSOES.map((g) => (
                <div key={g.grupo} className="gv-perm-grupo">
                  <strong>{g.grupo}</strong>
                  {g.itens.map((it) => g.escolha ? (
                    <label key={it.id} className="gv-perm"><input type="radio" name={g.escolha} checked={(f.permissoes[g.escolha] ?? 'salao') === it.id} onChange={() => mudaPerm(g.escolha, it.id)} /><span>{it.nome}</span></label>
                  ) : (
                    <label key={it.id} className={'gv-perm' + (it.fixa ? ' fixa' : '')}><input type="checkbox" checked={it.fixa ? true : (f.permissoes[it.id] ?? true)} disabled={it.fixa} onChange={(e) => mudaPerm(it.id, e.target.checked)} /><span>{it.nome}{it.fixa && <small className="muted"> · sempre</small>}</span></label>
                  ))}
                </div>
              ))}
            </section>
          )}

          {aba === 7 && (
            <section className="gv-secao">
              {/* 4.11 (266): a cliente é do salão: o telefone dela só aparece para a profissional se a casa liberar */}
              {profissional?.id && !dona && (
                <label className="gv-check gv-telefone">
                  <input type="checkbox" checked={verTelefone} disabled={mudandoTel} onChange={(e) => mudarTelefone(e.target.checked)} />
                  <span><strong>{nome} pode ver o telefone das clientes</strong><small className="muted">Desligado, ela vê nome, serviço e horário, e fala com o salão quando precisar. Ligado, o telefone das clientes que ela atende aparece para ela.</small></span>
                </label>
              )}
              {salva ? (
                <>
                  <div className="gv-pronta"><span className="gv-pronta-check"><Check size={18} /></span><div><h3>{nome} está pronta</h3><span className={'gv-situacao ' + (situacao?.cor ?? '')}>{situacao?.rotulo}</span></div></div>
                  <Resumo f={f} escolhidos={escolhidos} horasSalao={horasSalao} semServicos={semServicos} />
                  {salva.situacao === 'configurada' && link ? (
                    <div className="gv-acesso">
                      <strong>Falta ela ativar o acesso</strong>
                      <p className="muted">{nome} <b>já está na agenda</b>: você já pode marcar horários com ela e as clientes já veem os serviços dela. Falta só ela abrir o link e criar a senha. Por onde você quer mandar?</p>
                      {enviadoPara && <div className="alert alert-info">Acesso enviado para o e-mail {enviadoPara}.</div>}
                      {whatsPara && <div className="alert alert-info">Acesso enviado para o WhatsApp {whatsPara}, pelo número da MIMO.</div>}
                      <div className="gv-canais">
                        <button type="button" className="gv-canal" onClick={enviarWhats} disabled={enviandoWhats}>
                          <span className="gv-canal-ico"><MessageCircle size={18} /></span>
                          <span><strong>{enviandoWhats ? 'Enviando…' : whatsPara ? 'Reenviar por WhatsApp' : 'Enviar por WhatsApp'}</strong><small>{f.phone}</small></span>
                        </button>
                        <button type="button" className="gv-canal" onClick={enviarEmail} disabled={enviando || !f.email.trim()}>
                          <span className="gv-canal-ico"><Mail size={18} /></span>
                          <span><strong>{enviando ? 'Enviando…' : enviadoPara || profissional?.acesso_enviado_em ? 'Reenviar por e-mail' : 'Enviar por e-mail'}</strong><small>{f.email.trim()}</small></span>
                        </button>
                      </div>
                      <p className="muted gv-canais-nota">O WhatsApp sai do número da MIMO, não do seu. Prefere mandar você mesma? <a href={whats} target="_blank" rel="noreferrer" onClick={marcarEnviado}>Abrir no meu WhatsApp</a> ou copie o link:</p>
                      <div className="gv-link"><input readOnly value={link} onFocus={(e) => e.target.select()} /><button type="button" className="btn-mini" onClick={copiar}><Copy size={12} /> {copiado ? 'Copiado!' : 'Copiar link'}</button></div>
                    </div>
                  ) : salva.semApp ? (
                    <div className="gv-acesso gv-sem-app" data-teste="gv-sem-app">
                      <strong>Você cuida da agenda de {nome}</strong>
                      <p className="muted">{nome} <b>já está na agenda</b>: você marca os horários com ela e as clientes já veem os serviços dela. Ela não recebe acesso ao app, e os pedidos de horário dela chegam para você confirmar.</p>
                      <p className="muted">Mudou de ideia? É só editar a profissional e marcar "Sim, ela usa o app".</p>
                    </div>
                  ) : salva.situacao === 'ativa' ? (
                    <p className="gv-vazio">Ela já entrou e usa a agenda. O que você mudou aqui já vale.</p>
                  ) : null}
                  <div className="gv-rodape"><span /><button type="button" className="btn btn-primary" onClick={onFechar}>Concluir</button></div>
                </>
              ) : (
                <>
                  <h3>Confira e salve</h3>
                  <p className="muted">Ao salvar, {nome} <b>já entra na agenda</b>. {semApp ? 'Ela não recebe acesso ao app: quem cuida da agenda dela é você.' : 'Em seguida você escolhe se o acesso dela vai por WhatsApp ou por e-mail.'}{!ETAPAS_COMPLETAS && !semApp && ' Repasse e permissões seguem o padrão da casa por enquanto.'}</p>
                  <Resumo f={f} escolhidos={escolhidos} horasSalao={horasSalao} semServicos={semServicos} />
                </>
              )}
            </section>
          )}
        </div>

        {!(aba === 7 && salva) && (
          <footer className="gv-rodape">
            {pos > 0 ? <button type="button" className="btn btn-ghost" onClick={() => ir(anterior)} disabled={salvando}><ArrowLeft size={16} /> Voltar</button> : <span />}
            {/* 4.36: cadastrando uma nova, o botão forte é o do passo seguinte; "Salvar" só aparece no último passo */}
            {!editando && !salva && aba !== 7 && <small className="gv-rodape-passo">Passo {pos + 1} de {abas.filter((x) => x.id !== 7).length}</small>}
            <span className="gv-rodape-acoes">
              {!editando && !salva && aba !== 7 && temProxima && proxima !== 7
                ? <button type="button" className="btn btn-primary" onClick={() => ir(proxima)} disabled={salvando}>Continuar: {abas[pos + 1]?.rotulo} <ArrowRight size={16} /></button>
                : <>
                    {aba !== 7 && temProxima && proxima !== 7 && <button type="button" className="btn btn-ghost" onClick={() => ir(proxima)} disabled={salvando}>Continuar <ArrowRight size={16} /></button>}
                    <button type="button" className="btn btn-primary" onClick={salvar} disabled={salvando}>{salvando ? 'Salvando…' : dona ? 'Salvar minha agenda' : editando ? 'Salvar alterações' : 'Salvar profissional'}</button>
                  </>}
            </span>
          </footer>
        )}
      </div>
    </div>
  )
}

function Resumo({ f, escolhidos, horasSalao, semServicos = false }) {
  const v = vinculoPor(f.vinculo)
  const clientes = (f.permissoes.clientes ?? 'salao') === 'salao' ? 'todas as clientes do salão' : 'clientes relacionadas'
  return (
    <dl className="gv-resumo">
      <div><dt>Função</dt><dd>{f.especialidade || '—'}</dd></div>
      {ETAPAS_COMPLETAS && <div><dt>Vínculo</dt><dd>{v?.nome ?? 'Não definido'}</dd></div>}
      {!semServicos && <div><dt>Serviços</dt><dd>{escolhidos.length === 0 ? 'Nenhum ainda' : `${escolhidos.length} ${escolhidos.length === 1 ? 'serviço' : 'serviços'}${escolhidos.some((sv) => f.servicos[sv.id]?.personalizar) ? ', com preço ou duração próprios' : ''}`}</dd></div>}
      <div><dt>Horário</dt><dd>{f.usa_horario_salao ? `Do salão${horasSalao ? ` · ${resumoDias(horasSalao)}` : ''}` : resumoDias(f.horarios)}</dd></div>
      {ETAPAS_COMPLETAS && <div><dt>Repasse</dt><dd>{f.repasse === 'nao' ? 'Padrão da casa' : `${f.cota_pct}%${f.repasse === 'servico' ? ', com exceções' : ''}`}</dd></div>}
      {ETAPAS_COMPLETAS && <div><dt>Acesso</dt><dd>própria agenda e {clientes}{f.permissoes.ver_repasse === false ? ', sem ver repasse' : ''}</dd></div>}
    </dl>
  )
}

function inicial(p, servicos) {
  const sel = {}
  for (const x of p?.servicos ?? []) sel[x.service_id] = { on: true, personalizar: x.preco_cents != null || x.duracao_minutos != null, preco: emReais(x.preco_cents), duracao: x.duracao_minutos ?? '' }
  if (!p) for (const sv of servicos) sel[sv.id] = { on: true }
  // as categorias que ela atende (2.93): as gravadas; quem é antiga sem nada deduz dos serviços; nova começa com todas que têm serviço
  const categorias = p?.categorias?.length ? [...p.categorias] : [...new Set((p ? servicos.filter((sv) => sel[sv.id]?.on) : servicos).map((sv) => sv.categoria_id).filter(Boolean))]
  const exc = {}
  for (const e of p?.cota_excecoes ?? []) exc[e.service_id] = e.cota_pct
  const horarios = p?.horarios?.length ? ORDEM_DIAS.map((d) => { const h = p.horarios.find((x) => x.weekday === d); return h ? { ...h, start_time: hhmm(h.start_time), end_time: hhmm(h.end_time) } : { weekday: d, open: false, start_time: '09:00', end_time: '18:00' } }) : null
  return {
    name: p?.name ?? '', phone: p?.phone ?? '', email: p?.email ?? '', sem_app: Boolean(p?.sem_app), especialidade: p?.especialidade ?? '', photo_url: p?.photo_url ?? null, fotoNova: null, bio: p?.bio ?? '', slug: p?.slug ?? '',
    vinculo: p?.vinculo ?? '',
    categorias,
    servicos: sel,
    usa_horario_salao: p ? Boolean(p.usa_horario_salao) : true,
    horarios,
    repasse: p?.cota_pct == null ? 'nao' : (p.cota_excecoes?.length ? 'servico' : 'padrao'), cota_pct: p?.cota_pct ?? 30, excecoes: exc,
    permissoes: p?.permissoes && Object.keys(p.permissoes).length ? { ...p.permissoes } : { ...PERMISSOES_RECOMENDADAS },
    permissoesMexidas: Boolean(p), repasseMexido: Boolean(p),
  }
}

// a lista da equipe, usada no onboarding e no painel
export function CartaoProfissional({ p, salao, onConfigurar, onAcao, menuAberto, setMenu }) {
  const sit = situacaoDe(p)
  const n = (p.servicos ?? []).length
  const link = p.token ? urlDoAmbiente('pro', `/ativar/${p.token}`) : ''
  const pendente = p.situacao === 'configurada' && !p.user_id
  const whats = pendente && link && p.acesso_enviado_em ? linkWhats(p.phone, mensagemDeAcesso({ salao: salao?.name, profissional: p.name, link, email: p.email })) : ''
  return (
    <div className={'eq-cartao' + (p.situacao === 'inativa' ? ' inativa' : '')}>
      <Avatar nome={p.name} foto={p.photo_url} />
      <div className="eq-cartao-texto">
        <strong>{p.name}{p.dona && <em className="eq-papel">Administradora</em>}</strong>
        <span className="muted">{p.especialidade || (PARCERIA_LIGADA ? vinculoPor(p.vinculo)?.nome : null) || 'Profissional'}</span>
        <span className="muted eq-cartao-meta">{p.situacao === 'rascunho' ? 'Só nome e WhatsApp' : `${n} ${n === 1 ? 'serviço' : 'serviços'} · ${resumoDias(p.horarios)}`}</span>
      </div>
      <div className="eq-cartao-lado">
        <span className={'gv-situacao ' + sit.cor}>{sit.rotulo}</span>
        {p.situacao === 'rascunho' && <button type="button" className="btn-mini" onClick={() => onConfigurar(p)}>Configurar profissional</button>}
        {pendente && <button type="button" className="btn-mini" onClick={() => onAcao('enviar', p)}><Mail size={12} /> {p.acesso_enviado_em ? 'Reenviar acesso' : 'Enviar acesso'}</button>}
        {whats && <a className="btn-mini btn-mini-neutro" href={whats} target="_blank" rel="noreferrer" onClick={() => onAcao('enviado', p)}><MessageCircle size={12} /> Avisar no WhatsApp</a>}
      </div>
      <span className="ob-td-menu eq-cartao-menu">
        <button type="button" className="ob-menu-btn" onClick={() => setMenu(menuAberto === p.id ? null : p.id)} aria-label="Opções">•••</button>
        {menuAberto === p.id && (
          <span className="ob-menu">
            {!p.dona && <button type="button" onClick={() => { setMenu(null); onConfigurar(p) }}>Editar configuração</button>}
            {pendente && <button type="button" onClick={() => { setMenu(null); onAcao('enviar', p) }}>Reenviar acesso por e-mail</button>}
            {pendente && link && <button type="button" onClick={() => { setMenu(null); navigator.clipboard?.writeText(link); onAcao('copiado', p) }}>Copiar link</button>}
            {p.slug && <button type="button" onClick={() => { setMenu(null); window.open(linkDaProfissional(p, salao), '_blank') }}>Ver link dela</button>}
            {!p.dona && p.situacao !== 'inativa' && p.situacao !== 'rascunho' && <button type="button" onClick={() => { setMenu(null); onAcao('desativar', p) }}>Desativar</button>}
            {!p.dona && p.situacao === 'inativa' && <button type="button" onClick={() => { setMenu(null); onAcao('reativar', p) }}>Reativar</button>}
            {!p.dona && <button type="button" className="perigo" onClick={() => { setMenu(null); onAcao('remover', p) }}>Remover do salão</button>}
            {p.dona && <span className="muted">Você é a administradora.</span>}
          </span>
        )}
      </span>
    </div>
  )
}

