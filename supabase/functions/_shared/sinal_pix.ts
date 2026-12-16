// 5.97.0 (migração 402): o sinal por Pix recebido pela MIMO. As contas puras (sem rede), para dar para testar:
// a chave Pix do salão é do mesmo CPF/CNPJ do cadastro? Que transferência mandar? O que o status dela quer dizer?

export const TIPOS_DE_CHAVE = ['CPF', 'CNPJ', 'EMAIL', 'PHONE', 'EVP'] as const
export type TipoDeChave = typeof TIPOS_DE_CHAVE[number]
const so = (t: unknown) => String(t ?? '').replace(/\D/g, '')

// a chave como o Asaas espera; null = não tem cara de chave daquele tipo
export function chaveLimpa(tipo: string, chave: unknown): string | null {
  const t = String(chave ?? '').trim()
  if (tipo === 'CPF') return so(t).length === 11 ? so(t) : null
  if (tipo === 'CNPJ') return so(t).length === 14 ? so(t) : null
  if (tipo === 'PHONE') { const d = so(t).replace(/^55(?=\d{10,11}$)/, ''); return d.length === 11 ? d : null }
  if (tipo === 'EMAIL') return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t) && t.length <= 77 ? t.toLowerCase() : null
  if (tipo === 'EVP') return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(t) ? t.toLowerCase() : null
  return null
}

// O titular da chave tem o mesmo CPF/CNPJ do cadastro? O Asaas devolve o documento mascarado (***.202.745-**): cada
// dígito visível tem de bater na mesma posição, e precisa haver pelo menos 4 visíveis. Chave que É o CPF/CNPJ confere
// pela própria chave. Documento de tamanho diferente (CPF no cadastro, titular com CNPJ) não confere.
export function titularConfere(tipo: string, chave: string, docDoCadastro: string, docDoTitular: unknown): boolean {
  const cadastro = so(docDoCadastro)
  if (cadastro.length !== 11 && cadastro.length !== 14) return false
  if (tipo === 'CPF' || tipo === 'CNPJ') return so(chave) === cadastro
  const visto = String(docDoTitular ?? '').replace(/[^0-9*xX]/g, '').replace(/[xX]/g, '*')
  if (visto.length !== cadastro.length) return false
  let visiveis = 0
  for (let i = 0; i < visto.length; i++) {
    if (visto[i] === '*') continue
    if (visto[i] !== cadastro[i]) return false
    visiveis++
  }
  return visiveis >= 4
}

// 5.99.4 (409): o banco da chave, como o Asaas devolve na consulta (financialInstitution.bank.name, o nome da
// instituição ou o do ISPB). Sem nenhum deles, null: a tela mostra "não informado".
export function bancoDaChave(resposta: unknown): string | null {
  // deno-lint-ignore no-explicit-any
  const r = (resposta ?? {}) as any
  const nome = [r?.financialInstitution?.name, r?.financialInstitution?.bank?.name, r?.ispbName]
    .map((x) => (typeof x === 'string' ? x.trim() : ''))
    .find((x) => x.length > 0)
  return nome ? nome.slice(0, 120) : null
}

// 5.98.0 (403): a consulta do titular no banco falhou. O que dizer à dona?
//   'nao_achou'  a chave não existe (ou foi digitada errado)
//   'analise'    a conta da MIMO não pode consultar titulares (401/403): a chave vai para a conferência da Plataforma
//   'tente'      falha passageira: ela tenta de novo
export function semConsulta(status: number | null | undefined, msg: unknown): 'nao_achou' | 'analise' | 'tente' {
  const m = String(msg ?? '')
  if (status === 404 || /n[aã]o (foi )?encontrad|not found|inv[aá]lid/i.test(m)) return 'nao_achou'
  if (status === 401 || status === 403) return 'analise'
  return 'tente'
}

// a transferência do saque: o valor já sem a tarifa, para a chave que o salão cadastrou
export function corpoDoSaque(q: { id: string; liquido_cents: number; chave_tipo: string; chave: string; salao?: string | null }) {
  return {
    value: Math.round(Number(q.liquido_cents)) / 100,
    pixAddressKey: q.chave,
    pixAddressKeyType: q.chave_tipo,
    description: `Saque MIMO${q.salao ? ' · ' + String(q.salao).slice(0, 60) : ''}`,
    externalReference: `saque:${q.id}`,
  }
}

// o status da transferência no Asaas, na nossa palavra
export function situacaoDoSaque(status: unknown): 'pago' | 'falhou' | 'aguardando_aprovacao' {
  const s = String(status ?? '').toUpperCase()
  if (s === 'DONE') return 'pago'
  if (s === 'FAILED' || s === 'CANCELLED') return 'falhou'
  return 'aguardando_aprovacao'
}
