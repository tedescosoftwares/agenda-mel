import { supabase, isDemo } from './supabase'

// Pagamento pelo app (090): o que o front precisa saber e como fala com
// as Edge Functions. Tudo que é regra fica no banco e nas funções; aqui
// é só rótulo e transporte.

// modos, políticas, textos e formatCents vivem em packages/core (compartilhado com o app)
export { MODOS, SINAIS, POLITICAS, POLITICAS_DO_SALAO, SINAL_TERMO_VERSAO, NOME_PIX, textoPoliticaDoSalao, valorDoSinal, textoSinalDe, simularSinal, CREDITO_DIAS, TERMOS_VERSAO, TAXA_PIX_TEXTO, textoPolitica, textoSinal, COMO_FUNCIONA, formatCents } from '../../packages/core/pagamento.js'

// chama uma Edge Function com o token da pessoa logada
export async function chamar(nome, corpo, opcoes = {}) {
  if (isDemo) return demoFuncao(nome, corpo)
  const { data, error } = await supabase.functions.invoke(nome, { body: corpo, ...opcoes })
  if (error) {
    // a função respondeu com erro e um corpo explicando
    let detalhe = error.message
    try { const j = await error.context?.json?.(); if (j?.erro) detalhe = j.erro } catch { /* sem corpo */ }
    throw new Error(detalhe)
  }
  if (data?.erro) throw new Error(data.erro)
  return data
}

// no demo as funções "dão certo" com dados fictícios
function demoFuncao(nome, corpo) {
  // 4.61: o cadastro feito pela Plataforma e a entrega da agenda
  // 5.67.0: incluir alguém na equipe da Plataforma (o e-mail sem conta pede o nome e cria a conta)
  if (nome === 'plataforma-cadastrar' && corpo?.acao === 'equipe_incluir') return import('./demo.js').then((m) => m.demoEquipeIncluir(corpo))
  // 5.66.0: trocar o e-mail de acesso da dona pela ficha do salão
  if (nome === 'plataforma-cadastrar' && corpo?.acao === 'trocar_email') return Promise.resolve(/@exemplo\.com$/i.test(corpo.email ?? '')
    ? { ok: false, motivo: 'Já existe outra conta na MIMO com esse e-mail. Se o salão é dela, use "Passar para outra conta".' }
    : { ok: true, trocado: true, email: String(corpo.email ?? '').trim().toLowerCase(), antigo: 'ela@email.com', enviado: true, link: 'https://mimo.com.vc/senha#demo', aviso: null, criar_senha: true, outros_saloes: 0 })
  if (nome === 'plataforma-cadastrar') return Promise.resolve(corpo?.acao === 'entregar'
    ? { ok: true, link_senha: 'https://mimo.com.vc/senha#demo', email: { para: 'ela@email.com', enviado: true }, whats: { enviado: false, numero: '5513991234567', texto: 'Oi, Camila! Aqui é a MIMO 💗 Criamos a agenda do Studio Mel: plano MIMO Pro (até 3 profissionais), com 7 dias grátis para começar. Crie a sua senha e entre por este link: https://mimo.com.vc/senha#demo' }, servicos: 6, profissionais: 3 }
    : { ok: true, salao_id: 's1', nome: corpo?.nome_negocio ?? 'Salão novo', email_conferido: true })
  // o guia de salões: a IA do demo monta um texto dos dados e grava o rascunho (src/lib/demoGuia.js)
  if (nome === 'guia-gerar') return import('./demoGuia.js').then((m) => m.demoGuiaGerar(corpo))
  // o WhatsApp do guia (3.48): conectar, simular a Mel, reenviar (src/lib/demoGuiaWhats.js)
  if (nome === 'guia-whats') return import('./demoGuiaWhats.js').then((m) => m.demoGuiaWhats(corpo))
  // 4.4: o disparo (src/lib/demoDisparo.js)
  if (nome === 'disparo') return import('./demoDisparo.js').then((m) => m.demoDisparo(corpo))
  // o WhatsApp comercial (3.74): conectar, simular a assistente, responder pelo painel (src/lib/demoComercial.js)
  // 5.135.0: o bot dos anúncios usa a mesma função, com canal: 'anuncios' (src/lib/demoAnunciosBot.js)
  if (nome === 'comercial' && corpo?.canal === 'anuncios') return import('./demoAnunciosBot.js').then((m) => m.demoAnunciosBot(corpo))
  if (nome === 'comercial') return import('./demoComercial.js').then((m) => m.demoComercial(corpo))
  // a assistente do WhatsApp do salão (3.95): número próprio e teste (src/lib/demoAssistente.js)
  if (nome === 'assistente') return import('./demoAssistente.js').then((m) => m.demoAssistente(corpo))
  // as respostas extras da assistente (3.99): o Pix do pacote e a conferência (src/lib/demoRespostas.js)
  if (nome === 'respostas-extras') return import('./demoRespostas.js').then((m) => m.demoRespostasExtras(corpo))
  // o acesso de quem se cadastrou pelo WhatsApp (3.98): o link /s/<token>, criar a senha, pedir o link, entrar
  if (nome === 'acesso') {
    if (corpo?.acao === 'ver') return String(corpo.token ?? '').startsWith('usado') ? Promise.reject(new Error('Esse link já foi usado. Para entrar de novo, peça outro em Entrar › Esqueci a senha.')) : { ok: true, nome: 'Ana', telefone: '(13) •••••-1234' }
    // 4.13: marcar sem cadastro. No demo, um número terminado em 0000 "já tem conta"
    if (corpo?.acao === 'visita') return String(corpo.telefone ?? '').replace(/\D/g, '').endsWith('0000') ? { ok: false, existe: true } : { ok: true, sessao: { access_token: 'demo', refresh_token: 'demo' }, nome: corpo.nome }
    // 4.79: o código pelo WhatsApp. No demo o código é 123456; número terminado em 0000 "já tem conta" e em 1111 "não enviou"
    if (corpo?.acao === 'codigo_pedir') {
      const d = String(corpo.telefone ?? '').replace(/\D/g, ''); const base = { ok: true, existe: d.endsWith('0000'), para: '(13) •••••-' + d.slice(-4), chamar: '5513999990000' }
      if (corpo.enviar === false) return { ...base, modo: 'cliente', enviado: false, pedido: 'K7Q2M' }
      return d.endsWith('1111') ? { ...base, modo: 'direto', enviado: false, pode_pular: true } : { ...base, modo: 'direto', enviado: true }
    }
    if (corpo?.acao === 'codigo_pular') return { ok: true, nova: true, sem_conferir: true, sessao: { access_token: 'demo', refresh_token: 'demo' }, nome: String(corpo.nome ?? '').split(' ')[0] }
    if (corpo?.acao === 'codigo_entrar') {
      if (String(corpo.codigo) !== '123456') return Promise.reject(new Error('O código não confere. Confira os 6 números.'))
      const d = String(corpo.telefone ?? '').replace(/\D/g, '')
      if (d.endsWith('0000')) return { ok: true, nova: false, sessao: { access_token: 'demo', refresh_token: 'demo' }, nome: 'Juliana' }
      if (!corpo.nome) return { ok: false, sem_conta: true }
      return { ok: true, nova: true, sessao: { access_token: 'demo', refresh_token: 'demo' }, nome: String(corpo.nome).split(' ')[0] }
    }
    if (corpo?.acao === 'senha_definir') return { ok: true }
    // 4.91: o passe de instalação
    if (corpo?.acao === 'passe_criar') return { ok: true, passe: 'DEMOpasse234567892345678923456789234567' }
    if (corpo?.acao === 'passe_entrar') return { ok: false }
    if (corpo?.acao === 'entrar') return { ok: true, sessao: { access_token: 'demo', refresh_token: 'demo' } }
    if (corpo?.acao === 'convite_whats') return { ok: true, telefone: '(13) 99999-0005' }
    if (corpo?.acao === 'convite_criar') return { ok: true, sessao: null }
    if (corpo?.acao === 'painel_criar') return { ok: true, sessao: null }
    if (corpo?.acao === 'pedir_link') return { ok: true, mensagem: 'Se esse WhatsApp tiver cadastro na MIMO, o link chega em instantes.' }
    return { ok: true, sessao: null }
  }
  if (nome === 'pagamento-criar') {
    return { ok: true, pagamento_id: 'pg-demo', valor_cents: 4250, sinal_pct: 50, sandbox: true, expira_em: new Date(Date.now() + 14 * 60e3).toISOString(), existente: false,
      copia_cola: '00020126580014br.gov.bcb.pix0136demo-mimo-' + (corpo?.appointment_id ?? 'x') + '5204000053039865406017.505802BR5904MIMO6006Santos62070503***6304ABCD' }
  }
  // 5.97.0: o Sinal por Pix em teste (o saque "vai para o Asaas")
  if (nome === 'sinal-pix') return import('./supabase').then(async ({ supabase: db }) => {
    if (corpo?.acao === 'chave_conferir') {
      // no demo: o CPF do cadastro (ou celular/e-mail) confere; outro CPF é de outra pessoa; a chave aleatória cai na
      // conferência da Plataforma (como quando o banco não informa o titular)
      await new Promise((r) => setTimeout(r, 1600))
      const chave = String(corpo.chave ?? '')
      if (chave.replace(/\D/g, '') === '00000000000') throw new Error('Você já fez 5 consultas de chave hoje, que é o limite por dia. Tente de novo amanhã ou fale com a MIMO.')   // para ver o erro na tela
      await db.rpc('sinal_painel', {})   // garante o estado do demo de pé (é lá que a proposta fica guardada)
      if (corpo.tipo === 'EVP') { globalThis.__demoSinalPropor?.({ tipo: 'EVP', chave, titular_nome: null, titular_doc: null, situacao: 'analise' }); return { ok: true, analise: true } }
      const confere = corpo.tipo !== 'CPF' || chave.replace(/\D/g, '') === '11144477735'
      const dono = { titular_nome: confere ? 'Mel Ramos Duarte' : 'Outra Pessoa Silva', titular_doc: confere ? '***.444.777-**' : '***.222.333-**', banco: 'Banco Exemplo S.A.' }
      globalThis.__demoSinalPropor?.({ tipo: corpo.tipo, chave: corpo.tipo === 'CPF' ? chave.replace(/\D/g, '') : chave, ...dono, situacao: confere ? 'conferida' : 'recusada' })
      return { ok: true, confere, ...dono }
    }
    if (corpo?.acao === 'saque_enviar') { await db.rpc('sinal_saque_resolver', { saque: corpo.saque, novo_status: 'aguardando_aprovacao' }); return { ok: true, status: 'aguardando_aprovacao' } }
    if (corpo?.acao === 'saque_conferir') { await db.rpc('sinal_saque_resolver', { saque: corpo.saque, novo_status: 'pago' }); return { ok: true, status: 'pago' } }
    return { ok: true }
  })
  if (nome === 'conta-recebimento') {
    return { ok: true, conta_id: 'acc_demo', status: corpo?.acao === 'criar' ? 'aguardando' : 'aprovada', documentos: corpo?.acao === 'criar' ? [{ id: 'd1', status: 'NOT_SENT', titulo: 'Documento de identificação', link: 'https://exemplo.local/onboarding' }] : [] }
  }
  if (nome === 'assinatura-metodo') {
    const acesso = { fase: 'teste', tipo: 'salao', situacao: 'teste', teste: true, dias: 5, ate: new Date(Date.now() + 5 * 86400e3).toISOString(), cobrar_em: new Date(Date.now() + 5 * 86400e3).toISOString(), mensalidade: { agendas: 5, plano: 'pro', valor_cents: 6970, desconto_cents: 0, total_cents: 6970 }, bonus_usado: false }
    const qr = '00020126580014br.gov.bcb.pix0136demo-mimo-assinatura5204000053039865406069.705802BR5904MIMO6006Santos62070503***6304ABCD'
    const meses = [1, 6, 12].includes(Number(corpo?.meses)) ? Number(corpo.meses) : 1
    let agendas = 5
    try { agendas = Math.max(1, Number(localStorage.getItem('mimo-demo-agendas') || 5)) } catch { /* sem armazenamento */ }
    const mes = 4990 + Math.max(0, Math.min(agendas, 10) - 3) * 990
    const totalDe = (inicial) => Math.floor((mes * meses * (100 - (meses === 12 ? 15 : meses === 6 ? 10 : inicial ? 20 : 0))) / 100)
    const emDias = (n) => new Date(Date.now() + n * 86400e3).toISOString().slice(0, 10)
    // 5.92.0: a Plataforma cobra o salão vencido (o demo responde como se o WhatsApp tivesse saído; sem telefone, só no app)
    if (corpo?.acao === 'cobrar') {
      const semTel = corpo.salao === 's2'
      globalThis.__demoCobrou = { ...(globalThis.__demoCobrou ?? {}), [corpo.salao]: { em: new Date().toISOString(), com_pix: corpo.com_pix === true, whatsapp: semTel ? 'sem_telefone' : 'enviado' } }
      return { ok: true, whatsapp: semTel ? 'sem_telefone' : 'enviado', erro: null, remetente: 'comercial', anotado: true, pix: corpo.com_pix ? { total_cents: 4990, vencimento: emDias(3) } : null }
    }
    if (corpo?.acao === 'inicio_pix') return { ok: true, cobranca: { id: 'cm-inicial', status: 'aguardando', metodo: 'pix', meses, copia_cola: qr, total_cents: totalDe(true), vencimento: emDias(0), cancelar_em: emDias(3), sandbox: true }, acesso: { fase: 'configurando', tipo: 'salao', ativacao_pendente: true } }
    if (corpo?.acao === 'inicio_cartao') return { ok: true, cobranca: { id: 'cm-inicial', status: 'CONFIRMED', metodo: 'cartao', total_cents: 5576 }, cartao: { final: '4242', bandeira: 'VISA' }, acesso: { ...acesso, fase: 'ativa', teste: false, ate: new Date(Date.now() + 30 * 86400e3).toISOString(), metodo: 'cartao', recorrente: false } }
    if (corpo?.acao === 'inicio_conferir') return { ok: true, estado: { desconto_pct: 20, valor_cents: 6970, oferta_cents: 5576, cobranca: { id: 'cm-inicial', status: 'pago', metodo: 'pix', total_cents: 5576 } }, acesso: { ...acesso, fase: 'ativa', teste: false, ate: new Date(Date.now() + 30 * 86400e3).toISOString(), metodo: 'pix', recorrente: false } }
    if (corpo?.acao === 'inicio_cancelar') return { ok: true, estado: { desconto_pct: 20, valor_cents: 6970, oferta_cents: 5576, cobranca: null }, acesso: { fase: 'configurando', tipo: 'salao', ativacao_pendente: true } }
    if (corpo?.acao === 'renovar_pix') return { ok: true, cobranca: { id: 'cm-renovar', status: 'aguardando', metodo: 'pix', meses, copia_cola: qr, total_cents: totalDe(false), vencimento: emDias(5), cancelar_em: emDias(8), periodo_inicio: emDias(5), sandbox: true }, acesso }
    if (corpo?.acao === 'renovar_cartao') return { ok: true, cobranca: { id: 'cm-renovar', status: 'CONFIRMED', metodo: 'cartao', total_cents: 6970 }, cartao: { final: '4242', bandeira: 'VISA' }, acesso: { ...acesso, fase: 'ativa', teste: false, ate: new Date(Date.now() + 30 * 86400e3).toISOString(), metodo: 'cartao', recorrente: false } }
    if (corpo?.acao === 'cartao') return { ok: true, cartao: { final: '4242', bandeira: 'VISA' }, cobranca: corpo.cobrar_agora ? { ok: true, status: 'pago' } : null, acesso: corpo.cobrar_agora ? { ...acesso, fase: 'ativa', ate: new Date(Date.now() + 37 * 86400e3).toISOString(), metodo: 'cartao', cartao_final: '4242' } : { ...acesso, metodo: 'cartao', cartao_final: '4242' } }
    if (corpo?.acao === 'pix_automatico') return { ok: true, autorizacao: { id: 'aut_demo', status: 'CREATED', copiaCola: qr, imagem: null }, cobranca: { id: 'cm-pa', total_cents: 6270, status: 'aguardando' }, acesso: { ...acesso, metodo: 'pix_automatico', desconto_pct: 10, autorizacao_status: 'CREATED', autorizacao_qr: qr, pendente: { id: 'cm-pa', status: 'aguardando', metodo: 'pix_automatico', copia_cola: qr, total_cents: 6270 } } }
    if (corpo?.acao === 'pix_avista') return { ok: true, cobranca: { ok: true, id: 'cm-demo', status: 'aguardando', copia_cola: qr, total_cents: 6970, vencimento: new Date().toISOString().slice(0, 10), sandbox: true }, acesso: { ...acesso, metodo: 'pix', pendente: { id: 'cm-demo', status: 'aguardando', metodo: 'pix', copia_cola: qr, total_cents: 6970 } } }
    if (corpo?.acao === 'conferir') return { ok: true, acesso: { ...acesso, metodo: 'pix_automatico', autorizacao_status: 'CREATED', pendente: { id: 'cm-pa', status: 'aguardando', metodo: 'pix_automatico', total_cents: 6270 } } }
    if (corpo?.acao === 'simular') return { ok: true, acesso: { ...acesso, fase: 'ativa', ate: new Date(Date.now() + 37 * 86400e3).toISOString(), metodo: 'pix_automatico', autorizacao_status: 'ACTIVE', pendente: null } }
    if (corpo?.acao === 'cancelar') return { ok: true, acesso: { ...acesso, metodo: null } }
    if (corpo?.acao === 'descartar_pix') return { ok: true, descartados: 1, acesso: { ...acesso, pendente: null } }
  }
  return { ok: true }
}
