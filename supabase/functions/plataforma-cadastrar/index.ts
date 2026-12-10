// O cadastro completo de um salão feito pela Plataforma, a pedido da cliente (4.61, migração 286).
//
//   POST { acao: 'criar', tipo: 'salao' | 'autonoma', dona: { nome, email, whatsapp, nascimento? },
//          nome_negocio, cidade, salao: { ...os mesmos dados do cadastro público } }
//        cria a conta da responsável (confirmada, com senha aleatória que ninguém conhece). O gatilho de
//        sempre (handle_new_user) abre o negócio e grava os dados, como no cadastro que a cliente faz sozinha.
//        A Plataforma já sai com a montagem aberta para cadastrar serviços, equipe, horários e fotos.
//
//   POST { acao: 'entregar', salao, enviar_whats, base }
//        conclui o cadastro, arma o teste grátis, gera o link de criar a senha e manda o e-mail (e o WhatsApp,
//        pelo número da MIMO, se estiver conectado). O link e o texto voltam na resposta para copiar.
//
//   POST { acao: 'trocar_email', salao, email, base }   (5.66.0, migração 377)
//        troca o e-mail de acesso da dona (a mesma conta, outro endereço) e manda para o endereço novo o e-mail de
//        confirmação, com o link que prova o e-mail quando ela abre. Com o mesmo e-mail de hoje, só manda de novo.
//        O link volta na resposta para copiar, caso o e-mail não chegue.
//
//   POST { acao: 'equipe_incluir', email, nome, confirma, base }   (5.67.0 e 5.67.1, migrações 378 e 379)
//        cria um usuário da Plataforma: uma conta própria, sem ligação com salão, que recebe o link de criar a senha
//        (o link também volta para copiar). E-mail de conta de salão é recusado; e-mail de conta só de cliente passa
//        a ter o acesso apenas com confirma = true.
//
// Senha nunca passa por aqui nem pelo WhatsApp: a cliente cria a dela no link seguro (mimo.com.vc/senha).
// Só quem tem o perfil 'plataforma' chama.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { json, preflight } from '../_shared/asaas.ts'
import { enviarPor } from '../_shared/canais.ts'

const URL_SUPABASE = Deno.env.get('SUPABASE_URL') ?? ''
const servico = createClient(URL_SUPABASE, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false } })
const SITES = /^https:\/\/(www\.)?mimo\.com\.vc$|^http:\/\/localhost(:\d+)?$|^http:\/\/127\.0\.0\.1(:\d+)?$/
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const digitos = (v: unknown) => String(v ?? '').replace(/\D/g, '')
const senhaAleatoria = () => crypto.randomUUID().replace(/-/g, '') + 'Mm1!'

Deno.serve(async (req) => {
  const pre = preflight(req); if (pre) return pre
  if (req.method !== 'POST') return json({ erro: 'só POST' }, 405)
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  if (!token) return json({ erro: 'entre na sua conta' }, 401)
  const quem = createClient(URL_SUPABASE, Deno.env.get('SUPABASE_ANON_KEY') ?? '', { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } } })
  const { data: u } = await quem.auth.getUser()
  if (!u?.user) return json({ erro: 'entre na sua conta' }, 401)
  const { data: perfil } = await servico.from('profiles').select('role').eq('id', u.user.id).maybeSingle()
  if (perfil?.role !== 'plataforma') return json({ erro: 'só a Plataforma faz o cadastro pela cliente' }, 403)

  // deno-lint-ignore no-explicit-any
  const corpo: any = await req.json().catch(() => ({}))
  const base = SITES.test(String(corpo.base ?? '')) ? String(corpo.base).replace(/\/+$/, '') : 'https://mimo.com.vc'

  if (corpo.acao === 'criar') {
    const dona = corpo.dona ?? {}
    const email = String(dona.email ?? '').trim().toLowerCase()
    const nome = String(dona.nome ?? '').trim()
    const whats = digitos(dona.whatsapp)
    const tipo = corpo.tipo === 'autonoma' ? 'autonoma' : 'salao'
    if (!nome) return json({ erro: 'Diga o nome completo da responsável.' }, 400)
    if (!EMAIL.test(email)) return json({ erro: 'Confere o e-mail da responsável.' }, 400)
    if (whats.length < 10) return json({ erro: 'Confere o WhatsApp da responsável.' }, 400)
    const fone = `+${whats.replace(/^(?!55)/, '55')}`
    const { data: livre, error: e0 } = await quem.rpc('plataforma_cadastro_conferir', { email_: email, fone_: fone })
    if (e0) return json({ erro: e0.message }, 400)
    if (!livre?.ok) return json({ ok: false, campo: livre?.campo ?? null, motivo: livre?.motivo ?? 'Não deu para conferir os dados.' })

    const salao = corpo.salao && typeof corpo.salao === 'object' ? corpo.salao : {}
    const meta = {
      full_name: nome, phone: fone,
      ...(dona.nascimento ? { nascimento: String(dona.nascimento) } : {}),
      papel_desejado: tipo, nome_negocio: String(corpo.nome_negocio ?? '').trim() || null, cidade: String(corpo.cidade ?? '').trim() || null,
      salao, pela_plataforma: true,
    }
    const { data: c, error } = await servico.auth.admin.createUser({ email, email_confirm: true, password: senhaAleatoria(), user_metadata: meta })
    if (error || !c?.user?.id) return json({ erro: `Não deu para criar a conta: ${error?.message ?? 'sem resposta'}` }, 400)
    // o gatilho abre o negócio; aqui regrava os dados (caso o gatilho tenha pulado algum) e registra quem cadastrou
    const { data: reg, error: e2 } = await quem.rpc('plataforma_cadastro_registrar', { dona: c.user.id, dados: salao })
    if (e2) return json({ erro: e2.message, conta: c.user.id }, 400)
    if (!reg?.ok) return json({ ok: false, motivo: reg?.motivo ?? 'O salão não abriu.', conta: c.user.id })
    return json({ ok: true, salao_id: reg.salao_id, nome: reg.nome, email_conferido: Boolean(reg.email_conferido) })
  }

  if (corpo.acao === 'entregar') {
    const salaoId = String(corpo.salao ?? '')
    if (!salaoId) return json({ erro: 'sem o salão' }, 400)
    const { data: ent, error } = await quem.rpc('plataforma_cadastro_entregar', { salao: salaoId })
    if (error) return json({ erro: error.message }, 400)
    if (!ent?.ok) return json({ ok: false, motivo: ent?.motivo ?? 'Não deu para entregar.' })
    let link: string | null = null
    let aviso: string | null = null
    if (ent.email) {
      const { data: l, error: e1 } = await servico.auth.admin.generateLink({ type: 'recovery', email: ent.email, options: { redirectTo: `${base}/senha` } })
      if (e1) aviso = `Não deu para gerar o link de senha (${e1.message}). Ela pode usar "Esqueci a senha" em ${base}/login.`
      link = l?.properties?.action_link ?? null
    }
    const { data: msg } = await quem.rpc('plataforma_promocao_mensagens', { salao: salaoId, link_senha: link ?? `${base}/login`, modo: 'automatica', cobranca: null })
    // deno-lint-ignore no-explicit-any
    let whats: any = { enviado: false, texto: msg?.whats_texto ?? '', numero: msg?.whats_numero ?? '', erro: null }
    if (corpo.enviar_whats === true && whats.numero) {
      const { data: cfg } = await servico.from('guia_whats_config').select('ligado, instancia').eq('id', 1).maybeSingle()
      if (cfg?.ligado && cfg.instancia) {
        const tel = String(whats.numero).replace(/^(?!55)/, '55')
        const r = await enviarPor('evolution', { telefone: tel, corpo: whats.texto, identificador: cfg.instancia }).catch((e) => ({ ok: false, erro: String(e) }))
        whats = { ...whats, enviado: Boolean(r.ok), erro: r.ok ? null : (r.erro ?? 'não enviou') }
      } else {
        whats = { ...whats, erro: 'o WhatsApp da MIMO não está conectado' }
      }
    }
    return json({ ok: true, link_senha: link, aviso, email: { para: msg?.email ?? ent.email, enviado: Boolean(msg?.email_enviado) }, whats, acesso: ent.acesso, servicos: ent.servicos, profissionais: ent.profissionais })
  }

  if (corpo.acao === 'trocar_email') {
    const salaoId = String(corpo.salao ?? '')
    const email = String(corpo.email ?? '').trim().toLowerCase()
    if (!salaoId) return json({ erro: 'sem o salão' }, 400)
    const { data: c, error: e0 } = await quem.rpc('plataforma_dona_email_conferir', { salao: salaoId, email_: email })
    if (e0) return json({ erro: e0.message }, 400)
    if (!c?.ok) return json({ ok: false, motivo: c?.motivo ?? 'Não deu para conferir o e-mail.' })
    if (!c.igual) {
      // sem email_confirm: a conta que já estava confirmada continua entrando; a que não estava se confirma pelo link
      const { error: e1 } = await servico.auth.admin.updateUserById(c.dona, { email })
      if (e1) return json({ ok: false, motivo: `O e-mail não foi trocado: ${e1.message}` })
    }
    // quem nunca entrou (cadastro feito pela Plataforma) cria a senha; quem já tem senha só confirma e entra
    const pro = base === 'https://mimo.com.vc' ? 'https://pro.mimo.com.vc' : base
    const pedido = c.criar_senha
      ? { type: 'recovery' as const, email, options: { redirectTo: `${base}/senha` } }
      : { type: 'magiclink' as const, email, options: { redirectTo: `${pro}/email-confirmado` } }
    const { data: l, error: e2 } = await servico.auth.admin.generateLink(pedido)
    const link = l?.properties?.action_link ?? null
    const aviso = e2 || !link ? `O e-mail foi trocado, mas não deu para gerar o link de confirmação${e2 ? ` (${e2.message})` : ''}. Ela pode usar "Esqueci a senha" em ${base}/login.` : null
    const { data: f, error: e3 } = await quem.rpc('plataforma_dona_email_trocado', { salao: salaoId, antigo: c.atual ?? '', link, criar_senha: Boolean(c.criar_senha) })
    if (e3) return json({ ok: false, trocado: !c.igual, motivo: `O e-mail foi trocado, mas a confirmação não saiu: ${e3.message}`, link })
    return json({ ok: true, trocado: !c.igual, email, antigo: c.atual ?? null, enviado: Boolean(f?.email_enviado), link, aviso, criar_senha: Boolean(c.criar_senha), outros_saloes: Number(c.outros_saloes ?? 0) })
  }

  if (corpo.acao === 'equipe_incluir') {
    const email = String(corpo.email ?? '').trim().toLowerCase()
    const nome = String(corpo.nome ?? '').trim().replace(/\s+/g, ' ')
    const { data: a, error: e0 } = await quem.rpc('plataforma_equipe_por', { email_: email, confirma: corpo.confirma === true })
    if (e0) return json({ erro: e0.message }, 400)
    if (a?.ok) return json({ ok: true, criada: false, ja: Boolean(a.ja), nome: a.nome ?? null, email })
    if (a?.existe !== false) return json({ ok: false, motivo: a?.motivo ?? 'Não deu para criar o usuário.', confirmar: Boolean(a?.confirmar), de_salao: Boolean(a?.de_salao), nome: a?.nome ?? null })
    // o caminho normal: o e-mail não tem conta. Cria (confirmada, com senha aleatória que ninguém conhece) e manda o link
    if (nome.length < 3) return json({ ok: false, precisa_nome: true, motivo: 'Diga o nome completo da pessoa.' })
    const { data: c, error: e1 } = await servico.auth.admin.createUser({ email, email_confirm: true, password: senhaAleatoria(), user_metadata: { full_name: nome, equipe_plataforma: true } })
    if (e1 || !c?.user?.id) return json({ ok: false, motivo: `Não deu para criar a conta: ${e1?.message ?? 'sem resposta'}` })
    const { data: b, error: e2 } = await quem.rpc('plataforma_equipe_por', { email_: email, confirma: true })
    if (e2 || !b?.ok) return json({ ok: false, motivo: `A conta foi criada, mas o acesso não foi dado: ${e2?.message ?? b?.motivo ?? 'sem resposta'}. Tente criar de novo com o mesmo e-mail.`, confirmar: true })
    const { data: l, error: e3 } = await servico.auth.admin.generateLink({ type: 'recovery', email, options: { redirectTo: `${base}/senha` } })
    const link = l?.properties?.action_link ?? null
    const aviso = e3 || !link ? `Não deu para gerar o link de criar a senha${e3 ? ` (${e3.message})` : ''}. Ela pode usar "Esqueci a senha" em ${base}/login.` : null
    const { data: f } = await quem.rpc('plataforma_equipe_convite', { pessoa: c.user.id, link })
    return json({ ok: true, criada: true, ja: false, nome, email, enviado: Boolean(f?.email_enviado), link, aviso })
  }

  return json({ erro: 'ação desconhecida' }, 400)
})
