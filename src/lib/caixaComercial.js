// 5.59: a caixa de entrada do Comercial. Junta numa lista só as conversas de WhatsApp das três origens:
//  - abordagem: a equipe chamou o salão pelo chip de vendas (abordagem_caixa)
//  - comercial: o salão escreveu para o número comercial e a assistente atende (comercial_painel.conversas)
//  - cadastro:  quem está criando a conta pelo WhatsApp, com a assistente (guia_onboarding_painel.leads)
// Cada conversa cai num "balde" pelo que a equipe precisa fazer:
//  responder  = a última palavra foi do salão e é a equipe que responde
//  retorno    = a equipe já respondeu; falta o salão voltar
//  assistente = quem está conversando é a assistente (robô)
//  encerradas = virou cliente, perdeu, sem interesse, conta criada ou cadastro encerrado

export const BALDES = [
  ['responder', 'Para responder', 'rosa', 'A última mensagem foi do salão e é a equipe que responde.'],
  ['retorno', 'Aguardando retorno', 'ambar', 'A equipe já respondeu; falta o salão voltar.'],
  ['assistente', 'Com a assistente', 'roxo', 'Quem está conversando é a assistente (robô). Dá para assumir.'],
  ['encerradas', 'Encerradas', 'cinza', 'Viraram clientes, desistiram ou terminaram o cadastro.'],
]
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
  return {
    chave: 'a:' + x.id, origem: 'abordagem', id: x.id, titulo: x.nome || 'Contato', pessoa: '', telefone: x.telefone, cidade: '', lugar_id: x.lugar_id ?? null,
    ultima: x.ultima || (x.direcao ? '' : 'Ainda sem mensagens'), ultimaDe: veio ? 'salao' : x.direcao === 'equipe' ? 'equipe' : null, em: x.ultimo_em,
    etapa: veio ? ['Respondeu', 'rosa'] : null, balde: veio ? 'responder' : 'retorno', nova: novas?.[x.id] != null, chip: x.rotulo || x.instancia || '',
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
    ...(comercial ?? []).map(doComercial),
    ...(cadastro ?? []).map(doCadastro),
  ].sort((a, b) => String(b.em ?? '').localeCompare(String(a.em ?? '')))
}

const semAcento = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
export function filtrarConversas(linhas, { balde, origem = 'todas', busca = '' } = {}) {
  const q = semAcento(busca).trim(), qn = so(busca)
  return linhas.filter((l) => (!balde || l.balde === balde) && (origem === 'todas' || l.origem === origem)
    && (!q || semAcento(`${l.titulo} ${l.pessoa} ${l.cidade}`).includes(q) || (qn.length >= 3 && so(l.telefone).includes(qn))))
}
export function contarPorBalde(linhas) {
  const c = { responder: 0, retorno: 0, assistente: 0, encerradas: 0 }
  for (const l of linhas) c[l.balde] = (c[l.balde] ?? 0) + 1
  return c
}
export const iniciais = (nome) => { const p = String(nome ?? '').trim().split(/\s+/).filter((x) => /[\p{L}\p{N}]/u.test(x)); return ((p[0]?.[0] ?? '?') + (p.length > 1 ? p.at(-1)[0] : '')).toUpperCase() }
