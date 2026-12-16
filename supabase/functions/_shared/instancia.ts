// 4.12: o WhatsApp de um salão visto pela Plataforma. As contas puras (sem rede), para dar para testar.

export function numeroBonito(d: string): string {
  if (d.startsWith('55') && d.length === 13) return `+55 (${d.slice(2, 4)}) ${d.slice(4, 9)}-${d.slice(9)}`
  if (d.startsWith('55') && d.length === 12) return `+55 (${d.slice(2, 4)}) ${d.slice(4, 8)}-${d.slice(8)}`
  return `+${d}`
}

export type Obj = Record<string, unknown>
const obj = (x: unknown): Obj => (x && typeof x === 'object' && !Array.isArray(x) ? x as Obj : {})
export const txt = (x: unknown): string | null => (typeof x === 'string' && x.trim() ? x.trim() : null)

// A ficha de uma instância como o /instance/fetchInstances devolve. A Evolution 2 manda os campos soltos (name,
// connectionStatus, ownerJid); a 1 mandava dentro de instance (instanceName, status, owner). O token dela não sai daqui.
export function fichaDaInstancia(bruto: unknown) {
  const i = obj(bruto), d = obj(i.instance), c = obj(i._count)
  const jid = String(i.ownerJid ?? d.owner ?? i.number ?? '')
  const dig = jid.split('@')[0].replace(/\D/g, '')
  const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null)
  return {
    nome: txt(i.name) ?? txt(d.instanceName) ?? txt(i.instanceName),
    estado: txt(i.connectionStatus) ?? txt(d.status) ?? txt(d.state) ?? 'desconhecido',
    numero: dig.length >= 10 ? numeroBonito(dig) : null,
    perfil: txt(i.profileName) ?? txt(d.profileName),
    criada_em: txt(i.createdAt), atualizada_em: txt(i.updatedAt),
    caiu_em: txt(i.disconnectionAt), motivo_queda: i.disconnectionReasonCode == null ? null : String(i.disconnectionReasonCode),
    mensagens: n(c.Message), conversas: n(c.Chat), contatos: n(c.Contact),
  }
}

// A situação do WhatsApp de um salão em uma palavra, do que o banco anotou (canal) e do que a Evolution diz (estado
// da instância dele e da instância da casa). null = a Evolution não respondeu.
export function situacaoDoCanal(canal: Obj | null, estadoDele: string | null, estadoDaCasa: string | null, evolutionOk: boolean): string {
  if (!canal) return 'sem_canal'
  if (canal.ativo === false) return 'desligado'
  if (canal.numero_proprio === true) {
    if (!evolutionOk) return 'sem_resposta'
    return estadoDele === 'open' ? 'proprio_ok' : 'proprio_caido'
  }
  if (evolutionOk && estadoDele === 'connecting') return 'conectando'
  if (canal.canal === 'evolution') {
    if (!evolutionOk) return 'sem_resposta'
    return estadoDaCasa === 'open' ? 'casa' : 'casa_caida'
  }
  return canal.canal === 'cloud' ? 'cloud' : 'manual'
}

// o webhook da instância: ligado? aponta para o nosso whatsapp-webhook? com os eventos de mensagem? (a URL tem o
// token, então não sai daqui: só o veredito)
export function webhookDa(j: unknown, base: string) {
  const w0 = obj(j), w = Object.keys(obj(w0.webhook)).length ? obj(w0.webhook) : w0
  const url = txt(w.url)
  if (!url) return { existe: false, ligado: false, certo: false, eventos: [] as string[] }
  const eventos = (Array.isArray(w.events) ? w.events : []).map(String)
  const certo = !!base && url.startsWith(`${base}/functions/v1/whatsapp-webhook`)
  return { existe: true, ligado: w.enabled !== false, certo, eventos, falta_mensagens: !eventos.includes('MESSAGES_UPSERT') }
}


// 5.90.3: a conexão que sobrou morta nos números da casa (comercial, chips de abordagem, números do guia). Quando o
// celular é restaurado ou o aparelho é removido, o WhatsApp encerra a sessão de vez (401, 402, 403, 406) e a Evolution
// não reconecta; o "Conectar" tentava reaproveitar o que sobrou e o código novo nunca pareava. A regra é a mesma que
// os salões já usam desde a 5.72.2: 'sim' = apagar e criar de novo; 'esperar' = a Evolution está acabando de reiniciar
// (sem estado na memória, mas o registro diz conectada ou conectando: apagar agora derrubaria uma conexão boa).
// novo = a pessoa pediu outro código com um ainda na tela: recomeça do zero, a não ser que já esteja conectada
// ou que a Evolution esteja reiniciando.
const QUEDAS_SEM_VOLTA = ['401', '402', '403', '406']
export function recomecarConexao(estado: string, ficha: { estado?: string | null; motivo_queda?: string | null } | null, novo = false): 'sim' | 'nao' | 'esperar' {
  if (estado === 'open') return 'nao'
  if (estado !== 'connecting' && estado !== 'close') return ['open', 'connecting'].includes(String(ficha?.estado ?? '')) ? 'esperar' : 'sim'
  if (novo) return 'sim'
  if (estado === 'connecting') return 'nao'
  return QUEDAS_SEM_VOLTA.includes(String(ficha?.motivo_queda ?? '')) ? 'sim' : 'nao'
}

type Resposta = { ok: boolean; status: number; json: unknown; erro?: string }
type Evolution = (caminho: string, metodo?: string, corpo?: unknown) => Promise<Resposta>
const JA_EXISTE = /already|in use|exists|já existe/i

// Decide e, se for o caso, apaga a instância e espera ela sumir (a Evolution apaga em segundo plano: criar antes
// disso dá "nome já em uso"). Devolve 'recomecou' (quem chamou cria de novo), 'ficou' ou 'esperar'.
export async function soltarSeMorta(evolution: Evolution, instancia: string, estado: string, novo = false, pausa = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Promise<'recomecou' | 'ficou' | 'esperar'> {
  const inst = encodeURIComponent(instancia)
  const fichaAgora = async () => {
    const f = await evolution(`/instance/fetchInstances?instanceName=${inst}`)
    return { resposta: f, bruto: (Array.isArray(f.json) ? f.json : f.json ? [f.json] : [])[0] }
  }
  let ficha: ReturnType<typeof fichaDaInstancia> | null = null
  if (estado !== 'open' && estado !== 'connecting' && !(novo && estado === 'close')) {
    const f = await fichaAgora()
    // a Evolution não respondeu pela ficha: não dá para saber se a conexão morreu, então não apaga às cegas
    if (!f.resposta.ok) return 'ficou'
    ficha = f.bruto ? fichaDaInstancia(f.bruto) : null
  }
  const d = recomecarConexao(estado, ficha, novo)
  if (d === 'esperar') return 'esperar'
  if (d === 'nao') return 'ficou'
  await evolution(`/instance/logout/${inst}`, 'DELETE')
  await evolution(`/instance/delete/${inst}`, 'DELETE')
  await pausa(800)
  for (let i = 0; i < 10; i++) {
    const f = await fichaAgora()
    if (f.resposta.status === 404 || (f.resposta.ok && Array.isArray(f.resposta.json) && f.resposta.json.length === 0)) break
    await pausa(700)
  }
  return 'recomecou'
}

// cria a instância; "nome já em uso" logo depois de apagar é a Evolution ainda limpando: espera e tenta de novo
export async function criarComCalma(evolution: Evolution, corpo: Record<string, unknown>, pausa = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Promise<Resposta> {
  let c = await evolution('/instance/create', 'POST', corpo)
  for (let i = 0; i < 2 && !c.ok && JA_EXISTE.test(c.erro ?? ''); i++) { await pausa(2000); c = await evolution('/instance/create', 'POST', corpo) }
  return c
}
