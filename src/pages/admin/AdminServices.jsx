import { useEffect, useState } from 'react'
import { MESMO_HORARIO_LIGADO, REGIOES, regiaoSugerida } from '../../lib/mesmoHorario'
import { useDialogo } from '../../context/DialogoContext'
import AdminShell from '../../components/AdminShell'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { ChevronIcon, SparkleIcon } from '../../components/icons'
import { Star, Plus, LayoutGrid, Lock, Layers, Clock, FolderPlus, ImagePlus, ChevronDown, Check, RefreshCw } from 'lucide-react'
import '../../retornos.css'
import { AjudaRetorno } from '../../components/Retorno'
import { formatPreco, formatDuracao, labelDuracao } from '../../lib/format'
import { useCategorias, categoriasDoSalao, agruparPorCategoria, bate, capaPadrao, temCategoria } from '../../lib/categorias'
import { ajustarCriativo } from '../../lib/imagem'
import Portal from '../../components/Portal'
import NovaCategoria from '../../components/NovaCategoria'
import { soPrincipais, subcategoriasDe, pertenceA, contarPorCategoria, categoriaMae, escolhidasEfetivas } from '../../lib/categorias'
import { EscolherCategoriaDoServico, CamposDeCategoria, NomeComSugestoes } from '../../components/CategoriaDoServico'
import { MelFala, useFalaDaMel } from '../../components/CadastroDeServico'
import APartirOpcao from '../../components/APartirOpcao'
import EscolhaDeCategorias, { ImagemCategoria, tonsDaCategoria } from '../../components/EscolhaDeCategorias'
import { useCatalogo } from '../../lib/catalogo'
import { falaDaMel } from '../../lib/melMotor'
import DescricaoComIA from '../../components/DescricaoComIA'

// 5.90: de quanto em quanto tempo a cliente volta. Fica no serviço porque cada um tem o seu ritmo (cílios em 15 dias,
// corte em 45). É por esse prazo que a tela Retornos sabe quem chamar e quando o lembrete automático sai.
const PRAZOS = [7, 15, 21, 30, 45, 60, 90]
function prazoSugerido(nome) {
  const n = String(nome ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  if (/manutencao|cilios|lash|volume/.test(n)) return 15
  if (/gel|alongamento|fibra|blindagem|sobrancelha|henna|depila/.test(n)) return 21
  if (/manicure|pedicure|unha|esmalta|escova/.test(n)) return 15
  if (/retoque|raiz|limpeza de pele|hidrata/.test(n)) return 30
  if (/corte|coloracao|tintura|mechas|luzes/.test(n)) return 45
  if (/progressiva|selagem|alisamento|botox/.test(n)) return 90
  return null
}
function PrazoDeVolta({ nome, valor, onMudar }) {
  const sug = prazoSugerido(nome)
  const atual = Number(valor) > 0 ? Number(valor) : null
  const fora = atual && !PRAZOS.includes(atual)
  const ligado = Boolean(atual)
  return (
    <div className={'svc-volta' + (ligado ? ' ligado' : '')} data-teste="svc-volta">
      <div className="svc-volta-topo">
        <span className="svc-volta-titulo"><RefreshCw size={17} aria-hidden="true" /> Lembrar a cliente de voltar</span>
        <AjudaRetorno />
        <button type="button" className={'switch' + (ligado ? ' on' : '')} role="switch" aria-checked={ligado} aria-label="Lembrar a cliente de voltar" onClick={() => onMudar(ligado ? '' : (sug ?? 30))} data-teste="svc-volta-liga" />
      </div>
      {!ligado && <small>Desligado: este serviço não entra em Retornos e ninguém é lembrada de voltar.{sug ? ` Para este serviço, o comum é voltar em ${sug} dias.` : ''}</small>}
      {ligado && <>
        <small>De quanto em quanto tempo ela volta? Ao concluir o atendimento a MIMO sugere marcar a volta nesse prazo, e quem não marcar aparece em Retornos.</small>
        <div className="rt-chips">
          {PRAZOS.map((d) => <button key={d} type="button" className={atual === d ? 'on' : ''} onClick={() => onMudar(d)}>{d} dias{sug === d && atual !== d ? <em>sugestão</em> : null}</button>)}
        </div>
        <div className="svc-volta-outro"><span>Outro prazo:</span><input type="number" min="1" max="365" inputMode="numeric" value={fora ? atual : ''} onChange={(e) => onMudar(e.target.value)} placeholder="ex.: 25" aria-label="Outro prazo, em dias" /><span>dias</span></div>
      </>}
    </div>
  )
}

const FORM_VAZIO = {
  name: '',
  description: '',
  duration_minutes: 60,
  price: '0,00',       // 5.16: já vem zerado; sem preço a cliente vê "a combinar"
  a_partir: false,   // 3.80: "a partir de" (varia com o cabelo)
  is_combo: false,
  categoria_id: '',   // vazio = o app chuta pelo nome
  regiao: '',         // a parte do corpo (em desenho): vazio = o palpite pelo nome e pela categoria
  catalogo_item_id: '',   // o item do catálogo (2.91); vazio = serviço personalizado
  return_days: '',   // 5.90: de quanto em quanto tempo a cliente volta (vazio = não se aplica)
}

const MAX_IMAGENS = 3
const MAX_TAMANHO_MB = 5

export default function AdminServices() {
  const { confirmar } = useDialogo()
  const { salao, recarregarNegocio } = useAuth()
  const [services, setServices] = useState([])
  const [profs, setProfs] = useState([])               // a equipe do salão (para "quem faz")
  const [quemFaz, setQuemFaz] = useState({})           // service_id → [professional_id]: sem ninguém, a cliente não vê
  const [quem, setQuem] = useState([])                 // no formulário: quem faz este serviço
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(null) // null | 'escolher' (o catálogo) | 'new' | id do serviço
  const [form, setForm] = useState(FORM_VAZIO)
  // de onde veio no catálogo (2.91): ['Cabelo', 'Alisamento e alinhamento', 'Progressiva', 'Orgânica'] ou null
  const [origem, setOrigem] = useState(null)
  const catalogo = useCatalogo()
  const [falaSalvo, setFalaSalvo] = useState(null)
  // cada item: { url } (já salva) ou { file, preview } (nova)
  const [imagens, setImagens] = useState([])
  const [comboIds, setComboIds] = useState([])
  // "costuma ir junto": o que sugerir quando a cliente marca este serviço,
  // inclusive com outra profissional do salão (081)
  const [juntos, setJuntos] = useState([])
  const [juntosTodos, setJuntosTodos] = useState([])   // linhas de servicos_juntos do salão
  const [saving, setSaving] = useState(false)
  // categorias (082): as da plataforma e as do salão
  const catsTodas = useCategorias()
  const [catsExtra, setCatsExtra] = useState([])       // criadas/renomeadas nesta tela
  const [catEmEdicao, setCatEmEdicao] = useState(null)        // 4.96: a categoria do salão aberta para editar
  const [novaCatAberta, setNovaCatAberta] = useState(false)   // 4.95: o modal de criar categoria (nome, subcategoria, parte do corpo, capa)
  const comSub = catsTodas.some((c) => 'pai_id' in c)          // o banco já tem a migração 301
  // 4.73: a parte de cada categoria. null = o banco ainda não tem a migração 292 (aí nada disto aparece nem é enviado)
  const [regioes, setRegioes] = useState(null)
  useEffect(() => {
    if (!MESMO_HORARIO_LIGADO) return
    supabase.from('categorias_de_servico').select('id, regiao').then(({ data, error }) => setRegioes(error ? null : Object.fromEntries((data ?? []).map((c) => [c.id, c.regiao ?? '']))), () => setRegioes(null))
  }, [salao?.id])
  const comPartes = MESMO_HORARIO_LIGADO && regioes !== null
  const regiaoDaCategoria = (id) => (id && regioes ? regioes[id] || null : null)
  const [buscaPicker, setBuscaPicker] = useState('')
  const [gerindo, setGerindo] = useState(false)
  const [catEdit, setCatEdit] = useState(null)         // { id, nome, regiao }
  const [capas, setCapas] = useState({})               // categoria_id → url (087): a do salão, senão a padrão
  const [capasDoSalao, setCapasDoSalao] = useState({}) // só as que o salão subiu
  const [subindoCapa, setSubindoCapa] = useState('')
  // as categorias escolhidas (2.91): vivem em salons.categorias_escolhidas; aqui a cópia local muda na hora
  const [escolhidas, setEscolhidas] = useState(() => (Array.isArray(salao?.categorias_escolhidas) ? salao.categorias_escolhidas : []))
  useEffect(() => { setEscolhidas(Array.isArray(salao?.categorias_escolhidas) ? salao.categorias_escolhidas : []) }, [salao?.categorias_escolhidas])
  const [escolhendoCats, setEscolhendoCats] = useState(false)
  const [avisoCats, setAvisoCats] = useState(false)   // tentou cadastrar serviço sem categoria
  const [avisoUltima, setAvisoUltima] = useState('')  // 5.105.1: tentou desmarcar a única categoria, e ela tem serviço
  const [filtroCat, setFiltroCat] = useState('')
  const [trocandoCat, setTrocandoCat] = useState(false)   // 5.13: os cartões de categoria abertos por cima do formulário
  const [outro, setOutro] = useState(null)                // 5.13: { nome, mae }: "cadastrar outro em …" depois de salvar
  const [filtroSub, setFiltroSub] = useState('')   // 5.12.2: dentro da principal escolhida, só uma subcategoria
  const catsVivas = [...catsTodas.filter((c) => !catsExtra.some((e) => e.id === c.id)), ...catsExtra].filter((c) => !c.apagada)
  // 5.12.2: a categoria principal soma os serviços das subcategorias dela; a faixa de cima mostra só as principais
  const contagens = contarPorCategoria(services, catsVivas)
  // 5.105.1: salão sem escolha gravada (quem entrou pela implantação no WhatsApp, por exemplo). A regra antiga, "sem
  // escolha valem todas", fazia a tela mostrar as 11 categorias da MIMO e escrever "11 escolhidas", com nenhuma marcada
  // por dentro: marcar uma deixava só ela, desmarcar voltava às 11. Agora, sem escolha gravada, as categorias do salão
  // são as que já têm serviço dele; a primeira marcação grava a partir delas. Sem escolha e sem serviço, nenhuma.
  const efetivas = escolhidasEfetivas(catsVivas, escolhidas, contagens)
  const semEscolha = efetivas.length === 0
  const cats = categoriasDoSalao(catsVivas, salao?.id, efetivas)
  const semCategoria = catsVivas.length > 0 && !temCategoria(catsVivas, salao?.id, efetivas)
  // as que contam como "escolhidas" na tela: as da MIMO só quando há escolha (ou serviço), e as criadas pelo salão
  const nEscolhidas = cats.filter((c) => c.slug !== 'outros' && (c.salon_id || !semEscolha)).length
  const principais = soPrincipais(cats)
  // 5.13.1: nos cartões do cadastro aparecem TODAS as categorias: primeiro as que o salão já usa, depois as outras da
  // MIMO. Escolher uma que ainda não era do salão passa a incluí-la nas escolhidas.
  const idsPrincipais = new Set(principais.map((c) => c.id))
  const paraEscolher = [
    ...principais.filter((c) => c.slug !== 'outros'),
    ...catsVivas.filter((c) => !c.salon_id && !c.pai_id && c.ativa !== false && c.slug !== 'outros' && !idsPrincipais.has(c.id)),
  ]
  const usarCategoria = (c) => { if (!c.salon_id && efetivas.length && !efetivas.includes(c.id)) alternarCategoria(c.id) }
  const subsDoFiltro = filtroCat ? subcategoriasDe(catsVivas, filtroCat).filter((c) => contagens[c.id]) : []
  const subAtiva = filtroSub && subsDoFiltro.some((c) => c.id === filtroSub) ? filtroSub : ''
  const noFiltro = (x) => !filtroCat || (subAtiva ? x.categoria_id === subAtiva : pertenceA(catsVivas, x.categoria_id, filtroCat))
  async function alternarCategoria(id) {
    const prox = efetivas.includes(id) ? efetivas.filter((x) => x !== id) : [...efetivas, id]
    // a última categoria que tem serviço não sai: sem nenhuma marcada, ela voltaria marcada sozinha (é onde os serviços estão)
    if (prox.length === 0 && (contagens[id] ?? 0) > 0) { setAvisoUltima(catsVivas.find((c) => c.id === id)?.nome ?? 'Esta categoria'); return }
    setAvisoUltima('')
    setEscolhidas(prox)
    if (filtroCat === id && !prox.includes(id)) setFiltroCat('')
    const { error } = await supabase.from('salons').update({ categorias_escolhidas: prox }).eq('id', salao?.id)
    if (error) { setError('Não deu para guardar as categorias: ' + error.message); return }
    recarregarNegocio?.()
  }

  useEffect(() => {
    fetchServices()
  }, [])
  useEffect(() => {
    if (!salao?.id) return
    supabase.rpc('capas_do_salao', { salao: salao.id }).then(({ data }) => setCapas(Object.fromEntries((data ?? []).map((c) => [c.categoria_id, c.imagens ?? []]))))
    supabase.from('capas_de_categoria').select('categoria_id, imagens').eq('salon_id', salao.id).then(({ data }) => setCapasDoSalao(Object.fromEntries((data ?? []).map((c) => [c.categoria_id, c.imagens ?? []]))))
  }, [salao?.id])

  // as capas da categoria (088): até 10 imagens largas que rodam no cartão da página do salão
  const MAX_CAPAS = 10
  async function gravarCapas(c, lista) {
    if (lista.length) {
      const { error } = await supabase.from('capas_de_categoria').upsert({ salon_id: salao.id, categoria_id: c.id, imagens: lista, imagem_url: lista[0] })
      if (error) throw new Error(error.message)
    } else {
      const { error } = await supabase.from('capas_de_categoria').delete().eq('salon_id', salao.id).eq('categoria_id', c.id)
      if (error) throw new Error(error.message)
    }
    setCapasDoSalao((m) => ({ ...m, [c.id]: lista }))
    const { data } = await supabase.rpc('capas_do_salao', { salao: salao.id })
    setCapas(Object.fromEntries((data ?? []).map((x) => [x.categoria_id, x.imagens ?? []])))
  }
  async function addCapas(c, e) {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (!files.length) return
    const atuais = capasDoSalao[c.id] ?? []
    const espaco = MAX_CAPAS - atuais.length
    if (espaco <= 0) { setError(`No máximo ${MAX_CAPAS} imagens por categoria.`); return }
    setSubindoCapa(c.id)
    setError('')
    try {
      const novas = []
      for (const file of files.slice(0, espaco)) {
        const { blob } = await ajustarCriativo(file, { largura: 1200, altura: 400 })
        const path = `${salao.id}/capas/${crypto.randomUUID()}.jpg`
        const { error: eu } = await supabase.storage.from('saloes').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' })
        if (eu) throw new Error(eu.message)
        novas.push(supabase.storage.from('saloes').getPublicUrl(path).data.publicUrl)
      }
      await gravarCapas(c, [...atuais, ...novas])
      if (files.length > espaco) setError(`Só cabem ${MAX_CAPAS} imagens por categoria: as primeiras ${espaco} entraram.`)
    } catch (err) { setError('Não deu para subir a capa: ' + err.message) } finally { setSubindoCapa('') }
  }
  async function tirarCapa(c, url) {
    const lista = (capasDoSalao[c.id] ?? []).filter((u) => u !== url)
    try {
      await gravarCapas(c, lista)
      const path = url.split('/saloes/')[1]
      if (path) supabase.storage.from('saloes').remove([path])
    } catch (err) { setError(err.message) }
  }

  async function fetchServices() {
    setLoading(true)
    const { data, error } = await supabase
      .from('services')
      .select('*')
      .eq('salon_id', salao?.id)
      .order('name')
    if (error) {
      setError('Erro ao carregar serviços: ' + error.message)
    } else {
      setServices(data)
      setError('')
      const ids = data.map((s) => s.id)
      const [{ data: j }, { data: v }, { data: pr }] = await Promise.all([
        ids.length ? supabase.from('servicos_juntos').select('service_id, sugerido_id').in('service_id', ids) : { data: [] },
        ids.length ? supabase.from('professional_services').select('professional_id, service_id').in('service_id', ids) : { data: [] },
        salao?.id ? supabase.from('professionals').select('id, name, categorias').eq('salon_id', salao.id).eq('active', true).order('name') : { data: [] },
      ])
      setJuntosTodos(j ?? [])
      const mapa = {}
      for (const x of v ?? []) (mapa[x.service_id] ??= []).push(x.professional_id)
      setQuemFaz(mapa)
      setProfs(pr ?? [])
    }
    setLoading(false)
  }

  // "Adicionar serviço" abre o catálogo assistido; dele sai pré-preenchido
  // (escolherDoCatalogo) ou em branco (personalizado), no mesmo painel
  function startNew(catInicial) {
    // sem categoria não tem onde guardar o serviço nem o que sugerir: escolhe primeiro
    if (semCategoria) { setAvisoCats(true); setEscolhendoCats(true); return }
    setForm(FORM_VAZIO)
    setOrigem(null)
    setImagens([])
    setComboIds([])
    setJuntos([])
    setQuem(profs.length === 1 ? [profs[0].id] : [])   // só uma na casa? já é ela
    setError('')
    // 5.13: primeiro a categoria (cartões); filtrando por uma, ou vindo de "cadastrar outro", ela já vem escolhida
    const ja = typeof catInicial === 'string' && catInicial ? catInicial : (subAtiva || filtroCat)
    if (ja) { personalizado({ categoria_id: ja }); return }
    setEditing('escolher')
  }
  // quem faz, pré-marcado pela categoria (2.93): quem atende a categoria; sem ninguém marcado para ela, a única da casa
  const [quemMexido, setQuemMexido] = useState(false)
  function quemPorCategoria(categoriaId) {
    const atendem = categoriaId ? profs.filter((p) => (p.categorias ?? []).includes(categoriaId)).map((p) => p.id) : []
    if (atendem.length) return atendem
    return profs.length === 1 ? [profs[0].id] : []
  }
  // combo (2.97): entrada própria; começa já no editor de combo, sem catálogo
  const candidatosCombo = services.filter((s) => !s.is_combo && s.id !== editing)
  function startCombo() {
    if (semCategoria) { setAvisoCats(true); setEscolhendoCats(true); return }
    setForm({ ...FORM_VAZIO, is_combo: true })
    setOrigem(null); setImagens([]); setComboIds([]); setJuntos([]); setQuem([]); setQuemMexido(false)
    setEditing('new'); setError('')
  }
  function personalizado({ categoria_id, nome } = {}) {
    setForm({ ...FORM_VAZIO, name: nome ?? '', categoria_id: categoria_id ?? '' })
    setOrigem(null); setImagens([]); setComboIds([]); setJuntos([])
    setQuem(quemPorCategoria(categoriaMae(catsVivas, categoria_id)?.id ?? categoria_id)); setQuemMexido(false)
    setEditing('new')
  }
  const nServicosDoCatalogo = services.filter((x) => x.catalogo_item_id).length
  const falaForma = useFalaDaMel(salao?.id, editing === 'new' && origem ? 'cardapio_forma' : null, origem ? { categoria: origem[0], familia: origem[1], servico: origem[2] } : null)

  function startEdit(service) {
    setForm({
      name: service.name,
      description: service.description ?? '',
      duration_minutes: service.duration_minutes,
      price: Number(service.price ?? 0).toFixed(2).replace('.', ','),
      a_partir: Boolean(service.a_partir),
      is_combo: Boolean(service.is_combo),
      categoria_id: service.categoria_id ?? '',
      regiao: service.regiao ?? '',
      catalogo_item_id: service.catalogo_item_id ?? '',
      return_days: service.return_days ?? '',
    })
    setOrigem(service.catalogo_item_id ? (catalogo?.porId.get(service.catalogo_item_id)?.caminho ?? null) : null)
    setImagens((service.images ?? []).map((url) => ({ url })))
    setComboIds(service.combo_service_ids ?? [])
    setJuntos(juntosTodos.filter((j) => j.service_id === service.id).map((j) => j.sugerido_id))
    setQuem(quemFaz[service.id] ?? [])
    setEditing(service.id)
    setError('')
  }

  function cancelEdit() {
    imagens.forEach((img) => img.preview && URL.revokeObjectURL(img.preview))
    setEditing(null)
    setForm(FORM_VAZIO)
    setOrigem(null)
    setImagens([])
    setComboIds([])
    setJuntos([])
  }

  // cria a categoria do salão na hora: no escolhedor de categorias ou dentro do formulário do serviço
  // a categoria criada no modal entra na lista, vira a categoria do serviço aberto e a capa já aparece
  function categoriaCriada({ cat, regiao, capas: novas, aviso }) {
    setCatsExtra((l) => [...l, cat])
    if (comPartes && regiao) setRegioes((r) => ({ ...(r ?? {}), [cat.id]: regiao }))
    if (novas?.length) { setCapasDoSalao((m) => ({ ...m, [cat.id]: novas })); setCapas((m) => ({ ...m, [cat.id]: novas })) }
    if (editing !== null && editing !== 'escolher') {
      setForm((f) => ({ ...f, categoria_id: cat.id, regiao: regiao || f.regiao }))
      if (editing === 'new' && !quemMexido) setQuem(quemPorCategoria(cat.id))
    } else if (editing === 'escolher') {
      // 5.13: criada a partir dos cartões de categoria: segue direto para o formulário, já nela
      setForm({ ...FORM_VAZIO, categoria_id: cat.id, regiao: regiao || '' }); setOrigem(null); setQuem(quemPorCategoria(cat.id)); setQuemMexido(false); setEditing('new')
    }
    setTrocandoCat(false)
    setNovaCatAberta(false)
    setError(aviso || '')
  }
  // a categoria editada no modal: nome, onde fica, parte do corpo e capa
  function categoriaEditada({ cat, regiao, capas: novas, aviso }) {
    setCatsExtra((l) => [...l.filter((c) => c.id !== cat.id), cat])
    if (comPartes && regiao) setRegioes((r) => ({ ...(r ?? {}), [cat.id]: regiao }))
    if (novas) { setCapasDoSalao((m) => ({ ...m, [cat.id]: novas })); if (novas.length) setCapas((m) => ({ ...m, [cat.id]: novas })) }
    setCatEmEdicao(null)
    setError(aviso || '')
  }
  async function renomearCategoria() {
    const nome = catEdit?.nome?.trim()
    if (!catEdit || !nome) return
    const { error } = await supabase.from('categorias_de_servico').update({ nome, ...(comPartes && catEdit.regiao ? { regiao: catEdit.regiao } : {}) }).eq('id', catEdit.id)
    if (error) { setError(error.message.includes('duplicate') ? 'Já existe uma categoria com esse nome.' : error.message); return }
    const base = cats.find((c) => c.id === catEdit.id)
    setCatsExtra((l) => [...l.filter((c) => c.id !== catEdit.id), { ...base, nome }])
    if (comPartes && catEdit.regiao) setRegioes((r) => ({ ...(r ?? {}), [catEdit.id]: catEdit.regiao }))
    setCatEdit(null)
  }
  async function apagarCategoria(c) {
    const quantos = services.filter((s) => s.categoria_id === c.id).length
    const ok = await confirmar({ titulo: `Apagar "${c.nome}"?`, texto: quantos ? `${quantos} ${quantos === 1 ? 'serviço volta' : 'serviços voltam'} para a categoria sugerida pelo nome.` : 'Nenhum serviço usa essa categoria.', ok: 'Apagar', perigo: true })
    if (!ok) return
    const { error } = await supabase.from('categorias_de_servico').delete().eq('id', c.id)
    if (error) { setError(error.message); return }
    setCatsExtra((l) => [...l.filter((x) => x.id !== c.id), { ...c, apagada: true }])
    fetchServices()
  }

  function toggleJunto(id) {
    setJuntos((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }
  const candidatosJuntos = services.filter((s) => s.active && s.id !== editing)

  function toggleComboId(id) {
    const prox = comboIds.includes(id) ? comboIds.filter((x) => x !== id) : [...comboIds, id]
    setComboIds(prox)
    // a categoria do combo é a da primeira parte; quem faz é quem faz todas as partes
    const partes = prox.map((x) => services.find((s) => s.id === x)).filter(Boolean)
    if (editing === 'new' && !form.categoria_id && partes[0]?.categoria_id) setForm((f) => ({ ...f, categoria_id: partes[0].categoria_id }))
    if (!quemMexido && prox.length) {
      const todas = profs.filter((p) => prox.every((x) => (quemFaz[x] ?? []).includes(p.id))).map((p) => p.id)
      setQuem(todas.length ? todas : profs.length === 1 ? [profs[0].id] : [])
    }
  }

  const somaCombo = comboIds.reduce((soma, id) => {
    const s = services.find((x) => x.id === id)
    return soma + (s ? s.duration_minutes : 0)
  }, 0)

  function handleAddImagens(e) {
    const files = Array.from(e.target.files)
    e.target.value = ''
    setError('')

    const espaco = MAX_IMAGENS - imagens.length
    if (files.length > espaco) {
      setError(`Cada serviço pode ter no máximo ${MAX_IMAGENS} imagens.`)
    }

    const novas = []
    for (const file of files.slice(0, espaco)) {
      if (!file.type.startsWith('image/')) continue
      if (file.size > MAX_TAMANHO_MB * 1024 * 1024) {
        setError(`Imagem muito grande (máx. ${MAX_TAMANHO_MB} MB): ${file.name}`)
        continue
      }
      novas.push({ file, preview: URL.createObjectURL(file) })
    }
    if (novas.length) setImagens((prev) => [...prev, ...novas])
  }

  function removeImagem(index) {
    setImagens((prev) => {
      const img = prev[index]
      if (img?.preview) URL.revokeObjectURL(img.preview)
      return prev.filter((_, i) => i !== index)
    })
  }

  async function uploadImagens() {
    const urls = []
    for (const img of imagens) {
      if (img.url) {
        urls.push(img.url)
        continue
      }
      const ext = (img.file.name.split('.').pop() || 'jpg').toLowerCase()
      const path = `${crypto.randomUUID()}.${ext}`
      const { error } = await supabase.storage
        .from('service-images')
        .upload(path, img.file, { contentType: img.file.type })
      if (error) {
        throw new Error('Erro ao enviar imagem: ' + error.message)
      }
      const { data } = supabase.storage.from('service-images').getPublicUrl(path)
      urls.push(data.publicUrl)
    }
    return urls
  }

  // Remove do Storage as imagens que saíram do serviço (melhor esforço)
  async function limparImagensRemovidas(antigas, atuais) {
    const removidas = (antigas ?? []).filter((url) => !atuais.includes(url))
    const paths = removidas
      .map((url) => url.split('/service-images/')[1])
      .filter(Boolean)
    if (paths.length) {
      await supabase.storage.from('service-images').remove(paths)
    }
  }

  // 5.16: a parte do corpo do serviço vem da categoria: a da subcategoria, senão a da principal. Só quando a categoria
  // é "mais de uma" (ou ainda não informou) vale o que o serviço já tinha, ou o palpite pelo nome.
  function regiaoDoServico() {
    const mae = categoriaMae(catsVivas, form.categoria_id)
    const daCat = regiaoDaCategoria(form.categoria_id) || regiaoDaCategoria(mae?.id)
    if (daCat && daCat !== 'varias') return daCat
    return form.regiao || regiaoSugerida(form.name, mae?.nome ?? cats.find((c) => c.id === form.categoria_id)?.nome) || daCat || null
  }

  async function handleSave(e) {
    e.preventDefault()
    const price = Number(String(form.price).trim().replace(',', '.') || 0)
    if (!form.name.trim()) {
      setError('Informe o nome do serviço.')
      return
    }
    if (Number.isNaN(price) || price < 0) {
      setError('Preço inválido.')
      return
    }
    if (form.is_combo && comboIds.length < 2) {
      setError('Um combo precisa de pelo menos 2 serviços.')
      return
    }

    setSaving(true)
    try {
      const images = await uploadImagens()

      const payload = {
        name: form.name.trim(),
        description: form.description.trim() || null,
        duration_minutes: form.is_combo ? somaCombo : Number(form.duration_minutes),
        price,
        a_partir: Boolean(form.a_partir),
        images,
        is_combo: form.is_combo,
        combo_service_ids: form.is_combo ? comboIds : [],
        categoria_id: form.categoria_id || null,
        ...(comPartes ? { regiao: form.is_combo ? 'varias' : regiaoDoServico() } : {}),
        catalogo_item_id: form.catalogo_item_id || null,
        return_days: Number(form.return_days) > 0 ? Math.min(365, Math.round(Number(form.return_days))) : null,
      }

      const antigas =
        editing !== 'new'
          ? services.find((s) => s.id === editing)?.images
          : []

      const query =
        editing === 'new'
          ? supabase.from('services').insert({ ...payload, salon_id: salao?.id }).select('id').maybeSingle()
          : supabase.from('services').update(payload).eq('id', editing).select('id').maybeSingle()

      const { data: salvo, error } = await query
      if (error) {
        setError('Erro ao salvar: ' + error.message)
        return
      }
      const idSalvo = salvo?.id ?? (editing !== 'new' ? editing : null)
      const antesJuntos = juntosTodos.filter((j) => j.service_id === idSalvo).map((j) => j.sugerido_id)
      if (idSalvo && (juntos.length || antesJuntos.length)) {
        const { error: ej } = await supabase.rpc('salvar_servicos_juntos', { servico: idSalvo, sugeridos: juntos })
        if (ej) { setError('Serviço salvo, mas não deu para guardar o "costuma ir junto": ' + ej.message); return }
      }

      // quem faz: sem pelo menos uma profissional o serviço não aparece para as clientes
      if (idSalvo) {
        const antes = quemFaz[idSalvo] ?? []
        const entra = quem.filter((id) => !antes.includes(id))
        const sai = antes.filter((id) => !quem.includes(id))
        if (entra.length) {
          const { error: ev } = await supabase.from('professional_services').insert(entra.map((professional_id) => ({ professional_id, service_id: idSalvo })))
          if (ev) { setError('Serviço salvo, mas não deu para marcar quem faz: ' + ev.message); return }
        }
        if (sai.length) {
          const { error: ev } = await supabase.from('professional_services').delete().eq('service_id', idSalvo).in('professional_id', sai)
          if (ev) { setError('Serviço salvo, mas não deu para tirar quem não faz mais: ' + ev.message); return }
        }
      }

      await limparImagensRemovidas(antigas, images)
      const veioDoCatalogo = editing === 'new' && Boolean(form.catalogo_item_id)
      const nomeSalvo = payload.name
      const maeSalva = editing === 'new' && !form.is_combo ? categoriaMae(catsVivas, payload.categoria_id) : null
      cancelEdit()
      fetchServices()
      setOutro(maeSalva ? { nome: nomeSalvo, mae: maeSalva } : null)
      // a Mel comemora o serviço que veio do catálogo (frase da biblioteca; sem frase, nada)
      if (veioDoCatalogo) falaDaMel(salao?.id, 'cardapio_salvo', { servico: nomeSalvo, n: nServicosDoCatalogo + 1 }).then((f) => { if (f) { setFalaSalvo(f); setTimeout(() => setFalaSalvo(null), 9000) } })
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  // destaque (086): aparece na home das clientes do salão
  async function toggleDestaque(service) {
    const { error } = await supabase.from('services').update({ destaque: !service.destaque }).eq('id', service.id)
    if (error) setError('Erro ao atualizar: ' + error.message)
    else setServices((l) => l.map((s) => (s.id === service.id ? { ...s, destaque: !s.destaque } : s)))
  }

  async function toggleActive(service) {
    const { error } = await supabase
      .from('services')
      .update({ active: !service.active })
      .eq('id', service.id)
    if (error) {
      setError('Erro ao atualizar: ' + error.message)
    } else {
      fetchServices()
    }
  }

  async function handleDelete() {
    const service = services.find((s) => s.id === editing)
    if (!service) return
    const ok = await confirmar({
      titulo: `Excluir "${service.name}"?`,
      texto: 'Essa ação não pode ser desfeita.',
      ok: 'Excluir', perigo: true,
    })
    if (!ok) return
    const { error } = await supabase.from('services').delete().eq('id', service.id)
    // 4.93: serviço que já teve agendamento não pode ser apagado (o histórico da cliente aponta para ele). Em vez do erro
    // do banco, oferece desativar: ele some para as clientes e os horários já marcados continuam como estão.
    if (error && (error.code === '23503' || /foreign key|violates/i.test(error.message ?? ''))) {
      const desativar = await confirmar({
        titulo: 'Esse serviço já tem agendamentos',
        texto: `"${service.name}" aparece no histórico de clientes, por isso não dá para excluir. Dá para desativar: ele some da lista das clientes e ninguém marca mais, e os horários já marcados continuam como estão.`,
        ok: service.active ? 'Desativar o serviço' : 'Entendi', cancelar: service.active ? 'Deixar como está' : 'Fechar',
      })
      if (desativar && service.active) {
        const { error: e2 } = await supabase.from('services').update({ active: false }).eq('id', service.id)
        if (e2) { setError('Não deu para desativar: ' + e2.message); return }
        cancelEdit()
        fetchServices()
      }
    } else if (error) {
      setError('Erro ao excluir: ' + error.message)
    } else {
      await limparImagensRemovidas(service.images, [])
      cancelEdit()
      fetchServices()
    }
  }

  const ativos = services.filter((s) => s.active).length

  return (
    <AdminShell>
      <div className="page-head">
        <div>
          <h2>Serviços</h2>
          <p className="muted">
            {services.length} {services.length === 1 ? 'cadastrado' : 'cadastrados'}
            {services.length > 0 ? ` · ${ativos} ${ativos === 1 ? 'ativo' : 'ativos'}` : ''}
            {services.some((s) => s.destaque) ? ` · ${services.filter((s) => s.destaque).length} em destaque na home` : ' · toque na ★ para destacar na home das clientes'}
          </p>
        </div>
        {editing === null && <div className="page-head-acoes">
          {candidatosCombo.length >= 2 && <button type="button" className="btn btn-ghost cardapio-abrir" onClick={startCombo}><Layers size={15} /> Montar combo</button>}
          <button type="button" className="btn btn-primary cardapio-abrir" onClick={() => { setOutro(null); startNew() }} data-teste="novo-servico"><Plus size={16} aria-hidden="true" /> Cadastrar novo serviço</button>
        </div>}
      </div>

      {error && editing === null && <div className="alert alert-error">{error}</div>}
      <MelFala fala={falaSalvo} className="cardapio-mel-pagina" />

      {outro && (
        <div className="cs-outro" role="status" data-teste="cs-outro">
          <span><strong>{outro.nome}</strong> entrou em {outro.mae.nome}.</span>
          <span>
            <button type="button" className="btn btn-primary btn-mini" onClick={() => { const id = outro.mae.id; setOutro(null); startNew(id) }}><Plus size={14} /> Cadastrar outro em {outro.mae.nome}</button>{' '}
            <button type="button" className="btn btn-ghost btn-mini" onClick={() => setOutro(null)}>Fechar</button>
          </span>
        </div>
      )}
      {!loading && (
        <section className="svc-cats" aria-label="Suas categorias">
          <div className="svc-cats-rolo">
            <button type="button" className="svc-cat svc-cat-mais" onClick={() => setEscolhendoCats(true)}>
              <span className="svc-cat-mais-icone">{nEscolhidas ? <LayoutGrid size={18} /> : <Plus size={18} />}</span>
              <span className="svc-cat-txt" data-teste="cats-quantas"><strong>{nEscolhidas ? 'Escolher categorias' : 'Escolha suas categorias'}</strong><small>{nEscolhidas ? `${nEscolhidas} ${nEscolhidas === 1 ? 'escolhida' : 'escolhidas'}` : 'as áreas do seu trabalho'}</small></span>
            </button>
            {principais.filter((c) => (c.slug !== 'outros' || contagens[c.id]) && (c.salon_id || !semEscolha)).map((c, i) => {
              const nome = c.nome
              const n = contagens[c.id] ?? 0
              const [a, b] = tonsDaCategoria(i)
              return (
                <button key={c.id} type="button" className={'svc-cat' + (filtroCat === c.id ? ' ativa' : '') + (c.salon_id ? ' do-salao' : '')} onClick={() => { setFiltroSub(''); setFiltroCat(filtroCat === c.id ? '' : c.id) }} aria-pressed={filtroCat === c.id} style={{ '--cat-a': a, '--cat-b': b }}>
                  <ImagemCategoria cat={c} className="svc-cat-img" />
                  <span className="svc-cat-txt"><strong>{nome}</strong><small>{n ? `${n} ${n === 1 ? 'serviço' : 'serviços'}` : 'sem serviço ainda'}{subcategoriasDe(catsVivas, c.id).length ? ` · ${subcategoriasDe(catsVivas, c.id).length} sub` : ''}</small></span>
                </button>
              )
            })}
          </div>
          {filtroCat && subsDoFiltro.length > 0 && (
            <div className="filtro-chips svc-subs" role="group" aria-label="Subcategorias" data-teste="svc-subs">
              <button type="button" className={subAtiva ? 'chip' : 'chip active'} onClick={() => setFiltroSub('')}>Tudo · {contagens[filtroCat] ?? 0}</button>
              {subsDoFiltro.map((c) => <button key={c.id} type="button" className={subAtiva === c.id ? 'chip active' : 'chip'} onClick={() => setFiltroSub(subAtiva === c.id ? '' : c.id)}>{c.nome} · {contagens[c.id]}</button>)}
            </div>
          )}
          {filtroCat && <p className="muted svc-cats-filtro">Mostrando só <strong>{cats.find((c) => c.id === filtroCat)?.nome}{subAtiva ? ` › ${catsVivas.find((c) => c.id === subAtiva)?.nome}` : ''}</strong>. <button type="button" className="plat-link" onClick={() => { setFiltroCat(''); setFiltroSub('') }}>Ver todos</button></p>}
        </section>
      )}

      {escolhendoCats && (
        <Portal><div className="modal-fundo" onClick={() => setEscolhendoCats(false)}>
          <div className="card modal-caixa cardapio-caixa" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Suas categorias">
            <div className="cardapio">
              <header className="cardapio-topo">
                <div className="cardapio-titulos"><h3>Suas categorias</h3><p>As áreas do seu trabalho. Marque as que você atende, crie as suas e edite nome, foto de capa e onde cada uma fica.</p></div>
                <button type="button" className="modal-fechar" onClick={() => { setEscolhendoCats(false); setAvisoCats(false); setAvisoUltima('') }} aria-label="Fechar">×</button>
              </header>
              {avisoCats && <p className="svc-cats-aviso"><Lock size={14} /> Antes de cadastrar um serviço, marque pelo menos uma categoria: é nela que o serviço vai morar e de onde vêm as sugestões.</p>}
              {avisoUltima && <p className="svc-cats-aviso" role="alert" data-teste="cats-aviso-ultima"><Lock size={14} /> {avisoUltima} é a única categoria marcada e tem serviço seu. Para trocar, marque a outra categoria antes de desmarcar esta.</p>}
              <div className="cardapio-corpo">
                <EscolhaDeCategorias categorias={catsVivas} escolhidas={efetivas} onAlternar={alternarCategoria} minhas={catsVivas.filter((c) => c.salon_id === salao?.id)} onTirar={apagarCategoria} contagens={contagens} onNova={() => setNovaCatAberta(true)} onEditar={setCatEmEdicao} capas={capasDoSalao} />
              </div>
              <footer className="cardapio-rodape"><button type="button" className="btn btn-primary cardapio-seguir" onClick={() => { setEscolhendoCats(false); if (avisoCats && !semCategoria) { setAvisoCats(false); startNew() } else setAvisoCats(false) }}>{avisoCats ? 'Pronto, cadastrar serviço' : 'Pronto'}</button></footer>
            </div>
          </div>
        </div></Portal>
      )}

      {catEmEdicao && <NovaCategoria key={catEmEdicao.id} categoria={catEmEdicao} capasAtuais={capasDoSalao[catEmEdicao.id] ?? []} salaoId={salao?.id} cats={cats} comPartes={comPartes} regiaoDaCategoria={regiaoDaCategoria} comSub={comSub} onFechar={() => setCatEmEdicao(null)} onEditada={categoriaEditada} />}
      {novaCatAberta && <NovaCategoria salaoId={salao?.id} cats={cats} comPartes={comPartes} regiaoDaCategoria={regiaoDaCategoria} comSub={comSub} onFechar={() => setNovaCatAberta(false)} onCriada={categoriaCriada} />}
      {editing === 'escolher' && (
        <Portal><div className="modal-fundo" onClick={cancelEdit}>
          <div className="card modal-caixa cardapio-caixa" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Adicionar serviço">
            <EscolherCategoriaDoServico categorias={paraEscolher} contagens={contagens} onEscolher={(c) => { usarCategoria(c); personalizado({ categoria_id: c.id }) }} onNova={() => setNovaCatAberta(true)} onFechar={cancelEdit} />
          </div>
        </div></Portal>
      )}
      {trocandoCat && (
        <Portal><div className="modal-fundo" onClick={() => setTrocandoCat(false)} style={{ zIndex: 1300 }}>
          <div className="card modal-caixa cardapio-caixa" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Trocar a categoria">
            <EscolherCategoriaDoServico titulo="Trocar a categoria" sub="Em qual categoria este serviço fica?" categorias={paraEscolher} contagens={contagens}
              onEscolher={(c) => { usarCategoria(c); setForm((f) => ({ ...f, categoria_id: c.id })); if (editing === 'new' && !quemMexido) setQuem(quemPorCategoria(c.id)); setTrocandoCat(false) }} onNova={() => setNovaCatAberta(true)} onFechar={() => setTrocandoCat(false)} />
          </div>
        </div></Portal>
      )}
      {editing !== null && editing !== 'escolher' && (
        <Portal><div className="modal-fundo" onClick={cancelEdit}>
        <form className="card modal-caixa modal-form form service-form" onSubmit={handleSave} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={editing === 'new' ? 'Novo serviço' : 'Editar serviço'}>
          <button type="button" className="modal-fechar" onClick={cancelEdit} aria-label="Fechar">×</button>
          <h3>{form.is_combo ? (editing === 'new' ? 'Novo combo' : 'Editar combo') : editing === 'new' ? (origem ? 'Quase lá' : 'Novo serviço') : 'Editar serviço'}</h3>
          {form.is_combo && editing === 'new' && <p className="muted cardapio-forma-dica">Um combo junta serviços que você já tem num pacote com preço fechado. A cliente marca tudo de uma vez e a agenda reserva o tempo somado.</p>}
          {origem && (
            <div className="cardapio-origem">
              <span>{origem.map((p, i) => <span key={i}>{i > 0 && <ChevronIcon />}{p}</span>)}</span>
              {editing === 'new' && <button type="button" className="plat-link" onClick={() => setEditing('escolher')}>Trocar</button>}
            </div>
          )}
          {editing === 'new' && origem && <p className="muted cardapio-forma-dica">Nome e duração já vieram do catálogo. Ajuste do seu jeito e coloque o preço.</p>}
          <MelFala fala={falaForma} />
          {error && <div className="alert alert-error">{error}</div>}

          {form.is_combo && (
            <ComboEditor services={services} candidatos={candidatosCombo} cats={cats} comboIds={comboIds} onToggle={toggleComboId} form={form} setForm={setForm} busca={buscaPicker} setBusca={setBuscaPicker} />
          )}

          {/* 5.13: a categoria e a subcategoria vêm antes do nome; as sugestões do catálogo aparecem embaixo do campo */}
          <CamposDeCategoria cats={catsVivas} valor={form.categoria_id} salaoId={salao?.id} comSub={comSub} onTrocar={() => setTrocandoCat(true)}
            onMudar={(id) => setForm((f) => ({ ...f, categoria_id: id }))}
            onSubCriada={(cat) => { setCatsExtra((l) => [...l, cat]); setForm((f) => ({ ...f, categoria_id: cat.id })) }} />
          {form.is_combo ? (
            <label>
              Nome do combo
              <input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ex.: Manicure + Pedicure" required />
            </label>
          ) : (
            <NomeComSugestoes valor={form.name} onMudar={(v) => setForm((f) => ({ ...f, name: v, catalogo_item_id: '' }))} catalogo={editing === 'new' ? catalogo : null}
              categoriaId={categoriaMae(catsVivas, form.categoria_id)?.id ?? null} jaTem={services.map((x) => x.name)}
              onSugestao={({ nome, duracao, item }) => setForm((f) => ({ ...f, name: nome, duration_minutes: duracao ?? f.duration_minutes, catalogo_item_id: item?.id ?? '' }))} />
          )}

          <DescricaoComIA salao={salao?.id} nome={form.name} categoria={(categoriaMae(catsVivas, form.categoria_id) ?? catsVivas.find((c) => c.id === form.categoria_id))?.nome ?? null}
            subcategoria={(() => { const c = catsVivas.find((x) => x.id === form.categoria_id); const mae = categoriaMae(catsVivas, form.categoria_id); return c && mae && mae.id !== c.id ? c.nome : null })()} duracao={form.duration_minutes}
            atual={form.description} onTexto={(t) => setForm((f) => ({ ...f, description: t }))} />
          <label>
            Descrição (opcional)
            <textarea
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Detalhes do serviço…"
              rows={2}
            />
          </label>

          <div className="img-field">
            <span className="img-field-label">
              <ImagePlus size={15} aria-hidden="true" /> Fotos do serviço ({imagens.length}/{MAX_IMAGENS})
            </span>
            <p className="muted salao-dica">Fotos do resultado deste serviço: o antes e depois, o acabamento, o detalhe. A primeira aparece na lista; as outras, na página do serviço. Fotos do espaço ficam em Página do salão.</p>
            <div className="img-thumbs">
              {imagens.map((img, i) => (
                <div key={img.url ?? img.preview} className="img-thumb">
                  <img src={img.url ?? img.preview} alt={`Foto ${i + 1}`} />
                  <button
                    type="button"
                    className="img-remove"
                    onClick={() => removeImagem(i)}
                    aria-label="Remover foto"
                  >
                    ×
                  </button>
                </div>
              ))}
              {imagens.length < MAX_IMAGENS && (
                <label className="img-add">
                  +
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handleAddImagens}
                    hidden
                  />
                </label>
              )}
            </div>
          </div>

          <div className="campo-quem-faz">
            <span className="campo-quem-faz-rotulo">Quem faz</span>
            {profs.length === 0 ? (
              <span className="muted">Cadastre a equipe em Profissionais; sem alguém que faça, o serviço não aparece para as clientes.</span>
            ) : (
              <div className="filtro-chips">
                {profs.map((p) => {
                  const on = quem.includes(p.id)
                  return <button key={p.id} type="button" className={on ? 'chip active' : 'chip'} onClick={() => { setQuemMexido(true); setQuem((q) => (on ? q.filter((x) => x !== p.id) : [...q, p.id])) }}>{p.name}</button>
                })}
              </div>
            )}
            {profs.length > 0 && quem.length === 0 && <span className="campo-dica campo-dica-alerta">Sem ninguém marcado, o serviço fica só aqui: não entra na categoria nem no marcar da cliente.</span>}
            {profs.length > 1 && editing === 'new' && quem.length > 0 && !quemMexido && <span className="campo-dica">Pré-marcadas pelas categorias que cada uma atende. Ajuste se for diferente.</span>}
          </div>
          {/* 5.16: a parte do corpo saiu do serviço: quem diz é a categoria (ou a subcategoria) em que ele está */}

          {!form.is_combo ? (
            <div className="combo-toggle">
              <label className="switch">
                <input type="checkbox" checked={false} onChange={() => { if (candidatosCombo.length < 2) { setError('Cadastre pelo menos 2 serviços comuns antes de montar um combo.'); return } setForm({ ...form, is_combo: true }) }} />
                <span></span>
              </label>
              <div className="combo-toggle-texto">
                <span><Layers size={13} /> É um combo (pacote de serviços)</span>
                <span className="muted">Junta serviços que você já tem num preço fechado. Ligue para escolher as partes.</span>
              </div>
            </div>
          ) : (
            <button type="button" className="plat-link combo-desfazer" onClick={() => { setForm({ ...form, is_combo: false }); setComboIds([]) }}>Não é combo? Voltar para serviço simples</button>
          )}

          {!form.is_combo && candidatosJuntos.length > 0 && (
            <JuntosEmMiniaturas itens={candidatosJuntos} cats={catsVivas} marcados={juntos} onToggle={toggleJunto} />
          )}

          {!form.is_combo && <div className="form-row">
            {!form.is_combo && (
              <label>
                Duração (minutos)
                <input
                  type="number"
                  min="5"
                  step="5"
                  value={form.duration_minutes}
                  onChange={(e) =>
                    setForm({ ...form, duration_minutes: e.target.value })
                  }
                  required
                />
              </label>
            )}

            <label>
              Preço
              <span className="svc-preco">
                <em>R$</em>
                <input
                  type="text"
                  inputMode="decimal"
                  value={form.price}
                  onChange={(e) => setForm({ ...form, price: e.target.value })}
                  onFocus={(e) => e.target.select()}
                  placeholder="0,00"
                  data-teste="svc-preco"
                />
              </span>
            </label>
          </div>}
          {!form.is_combo && <APartirOpcao ligado={form.a_partir} onMudar={(a_partir) => setForm({ ...form, a_partir })} preco={Number(String(form.price).replace(',', '.')) || null} />}

          <PrazoDeVolta nome={form.name} valor={form.return_days} onMudar={(return_days) => setForm({ ...form, return_days })} />

          <div className="form-actions">
            {editing !== 'new' && (
              <button
                type="button"
                className="btn btn-danger btn-excluir"
                onClick={handleDelete}
              >
                Excluir
              </button>
            )}
            <button type="button" className="btn btn-ghost" onClick={cancelEdit}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Salvando…' : 'Salvar'}
            </button>
          </div>
        </form>
        </div></Portal>
      )}

      {loading ? (
        <p className="muted">Carregando…</p>
      ) : services.length === 0 ? (
        <div className="card empty-state">
          <p>Nenhum serviço cadastrado ainda.</p>
          <p className="muted">Toque em “Cadastrar novo serviço”: a MIMO sugere o que você oferece e você só ajusta nome, duração e preço.</p>
        </div>
      ) : (
        <div className="service-list">
          {agruparPorCategoria(services.filter(noFiltro), catsVivas).map((g, _, todos) => (
          <section key={g.id || 'outros'} className="cat-grupo">
          {todos.length > 1 && <h3 className="cat-titulo">{g.nome} <span className="muted">{g.itens.length}</span></h3>}
          {g.itens.map((s) => (
            <div
              key={s.id}
              className={s.active ? 'card service-row' : 'card service-row inactive'}
            >
              {s.images?.[0] ? (
                <img className="service-thumb" src={s.images[0]} alt={s.name} />
              ) : (
                <div className="service-thumb service-thumb-vazio">
                  <SparkleIcon />
                </div>
              )}
              <div className="service-info">
                <span className="service-nome">
                  <span className="nome-txt">{s.name}</span>
                  {g.subDe?.[s.id] && <span className="badge badge-sub" data-teste="svc-sub">{g.subDe[s.id]}</span>}
                  {s.is_combo && <span className="badge badge-combo">combo</span>}
                  {s.is_combo && (s.combo_service_ids ?? []).length > 0 && <span className="muted service-meta service-combo-partes">Inclui: {(s.combo_service_ids ?? []).map((id) => services.find((x) => x.id === id)?.name).filter(Boolean).join(' + ')}</span>}
                </span>
                <span className="muted service-meta">
                  {labelDuracao(s)} · {s.a_partir ? 'a partir de ' : ''}{formatPreco(s.price)}
                </span>
                {s.active && profs.length > 0 && !(quemFaz[s.id] ?? []).length && (
                  <button type="button" className="service-meta service-sem-quem" onClick={() => startEdit(s)}>Ninguém faz ainda: toque e marque quem faz, senão a cliente não vê</button>
                )}
                {juntosTodos.some((j) => j.service_id === s.id) && (
                  <span className="muted service-meta service-juntos">
                    Vai junto: {juntosTodos.filter((j) => j.service_id === s.id).map((j) => services.find((x) => x.id === j.sugerido_id)?.name).filter(Boolean).join(', ')}
                  </span>
                )}
              </div>
              <button
                type="button"
                className={'icon-btn destaque-estrela' + (s.destaque ? ' on' : '')}
                onClick={() => toggleDestaque(s)}
                aria-pressed={Boolean(s.destaque)}
                aria-label={s.destaque ? `Tirar ${s.name} dos destaques` : `Destacar ${s.name} na home`}
                title={s.destaque ? 'Em destaque na home' : 'Destacar na home'}
              >
                <Star size={18} />
              </button>
              <label className="switch" title={s.active ? 'Desativar' : 'Ativar'}>
                <input
                  type="checkbox"
                  checked={s.active}
                  onChange={() => toggleActive(s)}
                />
                <span></span>
              </label>
              <button
                className="icon-btn"
                onClick={() => startEdit(s)}
                aria-label={`Editar ${s.name}`}
              >
                <ChevronIcon />
              </button>
            </div>
          ))}
          </section>
          ))}
        </div>
      )}

      {!loading && editing === null && (
        <section className="card cat-gestao">
          <button type="button" className="cat-gestao-topo" onClick={() => setGerindo((v) => !v)} aria-expanded={gerindo}>
            <span><strong>Capas das categorias</strong><span className="muted"> · as imagens dos cartões na página do salão</span></span>
            <ChevronIcon />
          </button>
          {gerindo && (
            <div className="cat-gestao-corpo">
              <p className="muted">Para escolher ou criar categorias, use “Escolher categorias” lá em cima. Aqui dá para renomear as suas e cuidar das capas.</p>
              <button type="button" className="btn btn-ghost btn-mini cat-gestao-nova" onClick={() => setNovaCatAberta(true)}><FolderPlus size={15} aria-hidden="true" /> Nova categoria ou subcategoria</button>
              <ul className="cat-gestao-lista">
                {cats.filter((c) => c.salon_id).map((c) => (
                  <li key={c.id}>
                    {catEdit?.id === c.id ? (
                      <>
                        <input value={catEdit.nome} maxLength={40} onChange={(e) => setCatEdit({ ...catEdit, nome: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); renomearCategoria() } }} autoFocus />
                        <button type="button" className="btn btn-primary btn-mini" onClick={renomearCategoria}>Salvar</button>
                        <button type="button" className="btn btn-ghost btn-mini" onClick={() => setCatEdit(null)}>Cancelar</button>
                        {comPartes && (
                          <span className="mh-partes mh-partes-linha" data-teste="mh-cat-editar">
                            <span className="mh-partes-rotulo">Parte do corpo</span>
                            <span className="filtro-chips">{REGIOES.map((r) => <button key={r.id} type="button" className={catEdit.regiao === r.id ? 'chip active' : 'chip'} onClick={() => setCatEdit({ ...catEdit, regiao: r.id })}>{r.rotulo}</button>)}</span>
                          </span>
                        )}
                      </>
                    ) : (
                      <>
                        <span className="cat-gestao-nome">{c.nome} <span className="muted">{services.filter((s) => s.categoria_id === c.id).length}</span>{comPartes && !regioes[c.id] && <span className="mh-falta" data-teste="mh-falta">falta a parte do corpo</span>}</span>
                        <button type="button" className="btn btn-ghost btn-mini" onClick={() => setCatEdit({ id: c.id, nome: c.nome, regiao: regioes?.[c.id] || '' })}>{comPartes && !regioes[c.id] ? 'Informar' : 'Renomear'}</button>
                        <button type="button" className="btn btn-ghost btn-mini perigo" onClick={() => apagarCategoria(c)}>Apagar</button>
                      </>
                    )}
                  </li>
                ))}
                {cats.filter((c) => c.salon_id).length === 0 && <li className="muted">Nenhuma categoria sua ainda.</li>}
              </ul>
              <h4 className="cat-capas-titulo">Capas</h4>
              <p className="muted">São as imagens do cartão de cada categoria na página do salão: até {MAX_CAPAS} por categoria, rodando sozinhas. Escolha fotos que representem o tipo de trabalho, como um close de unhas para Unhas ou um cabelo finalizado para Cabelo. Não precisa ser do seu salão, mas evite texto e logos: o nome da categoria já vai escrito por cima. Formato recomendado: <strong>1200×400 (3:1)</strong>, na horizontal; a gente ajusta e corta pelo centro. Sem imagem, o app usa um fundo da marca. Só aparecem as categorias com serviço.</p>
              <div className="cat-capas">
                {agruparPorCategoria(services.filter((s) => s.active), cats).filter((g) => g.id).map((g) => {
                  const c = cats.find((x) => x.id === g.id)
                  if (!c) return null
                  const minhas = capasDoSalao[c.id] ?? []
                  const mostra = (capas[c.id] ?? [])[0] || capaPadrao(c.nome)
                  return (
                    <div key={c.id} className="cat-capa-item">
                      <div className="cat-capa-figura">
                        <img src={mostra} alt="" />
                        <span className="cat-capa-nome">{c.nome}</span>
                        <span className="cat-capa-acao">{minhas.length ? `${minhas.length}/${MAX_CAPAS}` : 'padrão'}</span>
                      </div>
                      {minhas.length > 0 && (
                        <div className="cat-capa-minis">
                          {minhas.map((u) => (
                            <span key={u} className="cat-capa-mini"><img src={u} alt="" /><button type="button" onClick={() => tirarCapa(c, u)} aria-label="Tirar imagem">×</button></span>
                          ))}
                        </div>
                      )}
                      <label className={'btn btn-ghost btn-mini cat-capa-add' + (subindoCapa === c.id || minhas.length >= MAX_CAPAS ? ' desabilitado' : '')}>
                        {subindoCapa === c.id ? 'Enviando…' : minhas.length >= MAX_CAPAS ? 'Cheio' : minhas.length ? '+ Adicionar imagens' : 'Escolher imagens'}
                        <input type="file" accept="image/*" multiple hidden onChange={(e) => addCapas(c, e)} disabled={Boolean(subindoCapa) || minhas.length >= MAX_CAPAS} />
                      </label>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </section>
      )}

    </AdminShell>
  )
}

// o editor de combo (2.97): partes em chips, resumo somado, preço com desconto e nome sugerido
function precoNumero(txt) { const n = Number(String(txt ?? '').replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? n : 0 }
function ComboEditor({ services, candidatos, cats, comboIds, onToggle, form, setForm, busca, setBusca }) {
  const partes = comboIds.map((id) => services.find((s) => s.id === id)).filter(Boolean)
  const somaMin = partes.reduce((t, s) => t + Number(s.duration_minutes || 0), 0)
  const somaPreco = partes.reduce((t, s) => t + Number(s.price || 0), 0)
  const preco = precoNumero(form.price)
  const desconto = somaPreco - preco
  const pct = somaPreco > 0 ? Math.round((desconto / somaPreco) * 100) : 0
  const sugestaoNome = partes.map((s) => s.name).join(' + ')
  const aplicar = (fator) => setForm({ ...form, price: (Math.round(somaPreco * fator * 2) / 2).toFixed(2).replace('.', ',') })
  return (
    <div className="combo-editor">
      <div className="combo-passo">
        <span className="combo-num">1</span>
        <div><strong>Quais serviços entram?</strong><p className="muted">Escolha 2 ou mais dos que você já tem.</p></div>
      </div>
      {partes.length > 0 && (
        <div className="combo-chips">
          {partes.map((s) => <span key={s.id} className="combo-chip">{s.name}<small>{formatDuracao(s.duration_minutes)} · {formatPreco(s.price)}</small><button type="button" onClick={() => onToggle(s.id)} aria-label={`Tirar ${s.name}`}>×</button></span>)}
        </div>
      )}
      {candidatos.length < 2 ? (
        <p className="muted combo-aviso">Cadastre pelo menos 2 serviços comuns antes de montar um combo.</p>
      ) : (
        <ListaPorCategoria itens={candidatos} cats={cats} marcados={comboIds} onToggle={onToggle} busca={busca} setBusca={setBusca} />
      )}
      {partes.length >= 2 && (
        <>
          <div className="combo-passo">
            <span className="combo-num">2</span>
            <div><strong>Preço do pacote</strong><p className="muted">Separados, esses serviços somam {formatPreco(somaPreco)} e {formatDuracao(somaMin)}.</p></div>
          </div>
          <div className="combo-resumo">
            {partes.map((s) => <div key={s.id} className="combo-resumo-linha"><span>{s.name}</span><em>{formatDuracao(s.duration_minutes)}</em><b>{formatPreco(s.price)}</b></div>)}
            <div className="combo-resumo-linha combo-resumo-total"><span>Separados</span><em>{formatDuracao(somaMin)}</em><b>{formatPreco(somaPreco)}</b></div>
          </div>
          <div className="combo-preco">
            <label>
              Preço do combo (R$)
              <input type="text" inputMode="decimal" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} placeholder={`Ex.: ${(somaPreco * 0.9).toFixed(2).replace('.', ',')}`} required />
            </label>
            <div className="combo-atalhos" aria-label="Atalhos de preço">
              <button type="button" className="btn-mini" onClick={() => aplicar(0.9)}>10% off</button>
              <button type="button" className="btn-mini" onClick={() => aplicar(0.85)}>15% off</button>
              <button type="button" className="btn-mini" onClick={() => aplicar(0.8)}>20% off</button>
              <button type="button" className="btn-mini btn-mini-neutro" onClick={() => aplicar(1)}>Mesmo preço</button>
            </div>
            <p className={'combo-preco-dica' + (preco > somaPreco ? ' alerta' : desconto > 0 ? ' bom' : '')}>
              {!preco ? 'Combo com desconto vende mais que os serviços separados.' : preco > somaPreco ? `Fica ${formatPreco(preco - somaPreco)} mais caro que separado. Tem certeza?` : desconto > 0 ? `A cliente economiza ${formatPreco(desconto)} (${pct}% off).` : 'Mesmo preço dos serviços separados.'}
            </p>
          </div>
          <p className="muted combo-soma"><Clock size={12} /> Duração: {formatDuracao(somaMin)}, a soma das partes. Para a cliente aparece como “tempo médio”.</p>
          {sugestaoNome && form.name !== sugestaoNome && <button type="button" className="plat-link combo-nome-sug" onClick={() => setForm({ ...form, name: sugestaoNome })}>Chamar de “{sugestaoNome}”</button>}
        </>
      )}
    </div>
  )
}

// checkboxes agrupados por categoria, com busca quando a lista é grande
// 5.13.2: "Costuma ir junto" recolhido por padrão e em miniaturas (como as categorias), separadas por categoria.
// Fechado, mostra só quantos estão escolhidos e os nomes; aberto, cada serviço é um quadradinho com a foto dele.
function JuntosEmMiniaturas({ itens, cats, marcados, onToggle }) {
  const [aberto, setAberto] = useState(false)
  const grupos = agruparPorCategoria(itens, cats)
  const nomes = itens.filter((x) => marcados.includes(x.id)).map((x) => x.name)
  return (
    <div className={'jm' + (aberto ? ' aberto' : '')} data-teste="juntos">
      <button type="button" className="jm-topo" onClick={() => setAberto((v) => !v)} aria-expanded={aberto} data-teste="juntos-topo">
        <span className="jm-topo-txt">
          <strong>Costuma ir junto</strong>
          <small>{nomes.length ? `${nomes.length} ${nomes.length === 1 ? 'escolhido' : 'escolhidos'}: ${nomes.join(', ')}` : 'Opcional: o que oferecer na sequência deste serviço'}</small>
        </span>
        <ChevronDown size={18} className="jm-seta" aria-hidden="true" />
      </button>
      {aberto && (
        <div className="jm-corpo">
          <p className="muted combo-aviso">Quando a cliente marcar este serviço, o app oferece estes na sequência, inclusive com outra profissional do salão. Não é combo: cada um continua com o próprio preço e a própria agenda.</p>
          {grupos.map((g) => (
            <div key={g.id || 'outros'} className="jm-grupo">
              {grupos.length > 1 && <span className="jm-grupo-titulo">{g.nome}</span>}
              <div className="jm-grade">
                {g.itens.map((sv) => { const on = marcados.includes(sv.id); return (
                  <button key={sv.id} type="button" className={'jm-item' + (on ? ' on' : '')} onClick={() => onToggle(sv.id)} aria-pressed={on} title={sv.name} data-teste="juntos-item">
                    <span className="jm-img">{sv.images?.[0] ? <img src={sv.images[0]} alt="" loading="lazy" /> : <SparkleIcon />}{on && <i><Check size={12} strokeWidth={3.2} /></i>}</span>
                    <span className="jm-nome">{sv.name}</span>
                    {g.subDe?.[sv.id] && <small>{g.subDe[sv.id]}</small>}
                  </button>
                ) })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function ListaPorCategoria({ itens, cats, marcados, onToggle, busca, setBusca }) {
  const grupos = agruparPorCategoria(itens.filter((s) => bate(s.name, busca)), cats)
  return (
    <div className="combo-lista combo-lista-cats">
      {itens.length > 10 && (
        <input className="combo-busca" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar serviço" aria-label="Buscar serviço" />
      )}
      {marcados.length > 0 && (
        <p className="muted combo-marcados">Marcados: {marcados.map((id) => itens.find((s) => s.id === id)?.name).filter(Boolean).join(', ')}</p>
      )}
      {grupos.length === 0 && <p className="muted">Nada com esse nome.</p>}
      {grupos.map((g) => (
        <div key={g.id || 'outros'} className="combo-grupo">
          {grupos.length > 1 && <span className="combo-grupo-titulo">{g.nome}</span>}
          {g.itens.map((s) => (
            <label key={s.id} className="combo-item">
              <input type="checkbox" checked={marcados.includes(s.id)} onChange={() => onToggle(s.id)} />
              <span className="combo-item-nome">{s.name}</span>
              <span className="muted">{formatDuracao(s.duration_minutes)}</span>
            </label>
          ))}
        </div>
      ))}
    </div>
  )
}
