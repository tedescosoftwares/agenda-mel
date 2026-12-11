// 5.59: a caixa de entrada do Comercial. Junta numa lista só as conversas de WhatsApp das três origens:
//  - abordagem: a equipe chamou o salão pelo chip de vendas (abordagem_caixa)
//  - comercial: o salão escreveu para o número comercial e a assistente atende (comercial_painel.conversas)
//  - cadastro:  quem está criando a conta pelo WhatsApp, com a assistente (guia_onboarding_painel.leads)
// Cada conversa cai num "balde" pelo que a equipe precisa fazer:
//  responder  = a última palavra foi do salão e é a equipe que responde
//  retorno    = a equipe já respondeu; falta o salão voltar
//  assistente = quem está conversando é a assistente (robô)
//  encerradas = virou cliente, perdeu, sem interesse, conta criada ou cadastro encerrado

// 5.60: a assistente comercial antiga (Lia) e o cadastro antigo pelo WhatsApp saíram da tela do Comercial. O código e
// os dados continuam; ligar de novo é pôr `true` aqui (a caixa volta a ler as três origens e a mostrar "ver números").
export const ORIGENS_ANTIGAS = false

export const BALDES = [
  ['responder', 'Para responder', 'rosa', 'A última mensagem foi do salão e é a equipe que responde.'],
  ['retorno', 'Aguardando retorno', 'ambar', 'A equipe já respondeu; falta o salão voltar.'],
  ['assistente', ORIGENS_ANTIGAS ? 'Com a assistente' : 'Em implantação', 'roxo', ORIGENS_ANTIGAS ? 'Quem está conversando é a assistente (robô). Dá para assumir.' : 'A assistente de implantação está fazendo o cadastro nesta conversa. Dá para pausar e assumir.'],
  ['encerradas', ORIGENS_ANTIGAS ? 'Encerradas' : 'Contas criadas', 'cinza', ORIGENS_ANTIGAS ? 'Viraram clientes, desistiram ou terminaram o cadastro.' : 'A implantação terminou: a conta foi criada.'],
  // 5.75.0 (387): o que a equipe tirou da frente. Adiadas voltam sozinhas no dia; Encerradas ficam guardadas.
  ...(ORIGENS_ANTIGAS ? [] : [
    ['adiadas', 'Adiadas', 'azul', 'Conversas adiadas: voltam para "Para responder" no dia marcado, ou antes se o salão escrever.'],
    ['fechadas', 'Encerradas', 'cinza', 'Conversas encerradas com motivo e as excluídas (recuperáveis por 30 dias). Voltam se o salão escrever.'],
  ]),
]
// os motivos de encerrar uma conversa e os prazos de adiar
export const MOTIVOS = [['sem_interesse', 'Sem interesse'], ['nao_abordar', 'Não abordar'], ['cliente', 'Já é cliente'], ['numero_errado', 'Número errado']]
export const PRAZOS = [[1, 'Amanhã'], [3, 'Em 3 dias'], [7, 'Em 7 dias'], [15, 'Em 15 dias'], [30, 'Em 30 dias']]
const MOTIVO = Object.fromEntries(MOTIVOS)
export const hojeSP = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
export const somarDias = (dia, n) => { const d = new Date(dia + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
export const diaCurto = (dia) => (dia ? `${dia.slice(8, 10)}/${dia.slice(5, 7)}` : '')
// a marca de organização de uma conversa (387): excluída, encerrada ou adiada (que "voltou" quando o dia chega)
function marcaDe(x) {
  const por = x.marcada_por ? String(x.marcada_por).split(' ')[0] : ''
  if (x.excluida_em) return { tipo: 'excluida', em: x.excluida_em, por }
  if (x.encerrada_em) return { tipo: 'encerrada', motivo: x.encerrada_motivo, rotulo: MOTIVO[x.encerrada_motivo] ?? 'Encerrada', em: x.encerrada_em, por }
  if (x.adiada_ate) return { tipo: 'adiada', ate: x.adiada_ate, em: x.adiada_em, por, voltou: x.adiada_ate <= hojeSP() }
  return null
}
const PASSO = { tipo: 'tipo de conta', documento: 'CNPJ/CPF', endereco: 'endereço', nome: 'nome do negócio', profissionais: 'profissionais', servicos: 'serviços', horarios: 'horários', email: 'e-mail', telefone: 'WhatsApp do salão', explicacoes: 'explicações', resumo: 'resumo', link: 'link' }
export const ORIGENS = {
  abordagem: ['Nós chamamos', ''],
  comercial: ['O salão chamou', 'rosa'],
  cadastro: ['Criando a conta', 'roxo'],
}
const SITUACAO = {
  novo: ['Novo', ''], conversando: ['Conversando', ''], interessada: ['Interessada', 'rosa'], quer_comecar: ['Quer começar', 'verde'],
  cliente: ['Já é cliente', 'verde'], perdido: ['Perdido', ''], sem_interesse: ['Sem interesse', ''],
}
const ESTADO = { confirmando: ['Confirmando', 'ambar'], coletando: ['Cadastrando', ''], enviado: ['Link enviado', 'ambar'], concluido: ['Conta criada', 'verde'], encerrada: ['Encerrada', ''] }

export const comEquipe = (c) => !!c.pausada || (!!c.humano_ate && new Date(c.humano_ate) > new Date())
const so = (t) => String(t ?? '').replace(/\D/g, '')

function daAbordagem(x, novas) {
  const veio = x.direcao === 'cliente'
  // 367: a implantação (a assistente fazendo o cadastro nesta mesma conversa)
  const impl = x.implantacao_estado
  const implantando = impl === 'ativa' || impl === 'iniciando'
  const criada = impl === 'concluida'
  const passo = PASSO[x.implantacao_passo] ?? x.implantacao_passo
  const marca = marcaDe(x)
  const etapaMarca = !marca ? null : marca.tipo === 'excluida' ? ['Excluída', ''] : marca.tipo === 'encerrada' ? [marca.rotulo, ''] : marca.voltou ? ['Adiada: voltou', 'ambar'] : ['Volta ' + diaCurto(marca.ate), 'azul']
  const baldeMarca = !marca ? null : marca.tipo === 'adiada' ? (marca.voltou ? 'responder' : 'adiadas') : 'fechadas'
  const etapa = etapaMarca ? etapaMarca : criada ? ['Conta criada', 'verde'] : implantando ? ['Em implantação' + (passo ? ': ' + passo : ''), 'roxo'] : impl === 'pausada' ? ['Implantação pausada', 'ambar'] : veio ? ['Respondeu', 'rosa'] : null
  return {
    chave: 'a:' + x.id, origem: 'abordagem', id: x.id, titulo: x.nome || 'Contato', pessoa: '', telefone: x.telefone, cidade: x.cidade || '', lugar_id: x.lugar_id ?? null,
    ultima: x.ultima || (x.direcao ? '' : 'Ainda sem mensagens'), ultimaDe: veio ? 'salao' : x.direcao === 'equipe' ? (implantando ? 'assistente' : 'equipe') : null, em: x.ultimo_em,
    // 5.68.0 (380): quem mandou a última mensagem nossa, quando saiu pela MIMO
    ultimaPor: x.direcao === 'equipe' && x.ultima_por ? String(x.ultima_por).split(' ')[0] : '',
    // 5.69.0 (381): o atendente da conversa é quem fez o último envio da equipe por aquele número
    atendenteId: x.enviou_id ?? null, atendente: x.enviou_por ? String(x.enviou_por) : '',
    marca, salaoStatus: x.salao_status ?? null, implantando,
    etapa, balde: baldeMarca ?? (criada ? 'encerradas' : implantando ? 'assistente' : veio ? 'responder' : 'retorno'), nova: novas?.[x.id] != null, chip: x.rotulo || x.instancia || '', avulsa: !!x.avulsa,
  }
}
function doComercial(c) {
  const fechada = ['cliente', 'perdido', 'sem_interesse'].includes(c.situacao)
  const nossa = comEquipe(c)
  const veio = c.ultima_de === 'lead'
  const balde = fechada ? 'encerradas' : nossa ? (veio ? 'responder' : 'retorno') : c.situacao === 'quer_comecar' ? 'responder' : 'assistente'
  const pessoa = c.nome || c.nome_perfil || ''
  return {
    chave: 'c:' + c.id, origem: 'comercial', id: c.id, titulo: c.lugar_nome || c.salao || pessoa || 'Sem nome ainda', pessoa: c.lugar_nome || c.salao ? pessoa : '',
    telefone: c.telefone, cidade: c.lugar_cidade || c.cidade || '', lugar_id: c.lugar_id ?? null,
    ultima: c.ultima || '', ultimaDe: veio ? 'salao' : c.ultima_de === 'equipe' ? 'equipe' : c.ultima_de ? 'assistente' : null, em: c.atualizada_em,
    etapa: SITUACAO[c.situacao] ?? [c.situacao, ''], balde, nova: balde === 'responder' && veio, chip: 'Número comercial', comEquipe: nossa,
  }
}
function doCadastro(l) {
  const fechada = ['concluido', 'encerrada'].includes(l.estado)
  return {
    chave: 'o:' + l.id, origem: 'cadastro', id: l.id, titulo: l.nome || 'Sem nome ainda', pessoa: '', telefone: l.telefone, cidade: l.cidade || '', lugar_id: null,
    ultima: l.ultima || '', ultimaDe: null, em: l.atualizada_em, etapa: ESTADO[l.estado] ?? [l.estado, ''], balde: fechada ? 'encerradas' : 'assistente', nova: false, chip: 'Assistente de cadastro',
  }
}

// a lista única, a mais recente em cima
export function juntarConversas({ abordagem, comercial, cadastro, novas } = {}) {
  return [
    ...(abordagem ?? []).map((x) => daAbordagem(x, novas)),
    ...(ORIGENS_ANTIGAS ? (comercial ?? []).map(doComercial) : []),
    ...(ORIGENS_ANTIGAS ? (cadastro ?? []).map(doCadastro) : []),
  ].sort((a, b) => String(b.em ?? '').localeCompare(String(a.em ?? '')))
}

const semAcento = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
// 5.69.0: as conversas de um atendente. 'todos' não filtra; 'ninguem' = sem envio de ninguém pela MIMO; senão, a conta.
export function doAtendente(linhas, atendente) {
  if (!atendente || atendente === 'todos') return linhas
  return linhas.filter((l) => (atendente === 'ninguem' ? !l.atendenteId : l.atendenteId === atendente))
}
// quem aparece no filtro: cada conta que já enviou, com o primeiro nome (o nome inteiro quando dois começam igual)
export function atendentesDe(linhas) {
  const m = new Map()
  for (const l of linhas) if (l.atendenteId && !m.has(l.atendenteId)) m.set(l.atendenteId, l.atendente || 'Sem nome')
  const primeiros = [...m.values()].map((n) => n.split(' ')[0])
  return [...m.entries()].map(([id, nome]) => ({ id, nome: primeiros.filter((p) => p === nome.split(' ')[0]).length > 1 ? nome : nome.split(' ')[0] }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
}
export function filtrarConversas(linhas, { balde, origem = 'todas', busca = '' } = {}) {
  const q = semAcento(busca).trim(), qn = so(busca)
  return linhas.filter((l) => (!balde || l.balde === balde) && (origem === 'todas' || l.origem === origem)
    && (!q || semAcento(`${l.titulo} ${l.pessoa} ${l.cidade}`).includes(q) || (qn.length >= 3 && so(l.telefone).includes(qn))))
}
export function contarPorBalde(linhas) {
  const c = { responder: 0, retorno: 0, assistente: 0, encerradas: 0, adiadas: 0, fechadas: 0 }
  for (const l of linhas) c[l.balde] = (c[l.balde] ?? 0) + 1
  return c
}
export const iniciais = (nome) => { const p = String(nome ?? '').trim().split(/\s+/).filter((x) => /[\p{L}\p{N}]/u.test(x)); return ((p[0]?.[0] ?? '?') + (p.length > 1 ? p.at(-1)[0] : '')).toUpperCase() }
