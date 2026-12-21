// acesso (3.98, migração 242): a cliente que se cadastrou pelo WhatsApp (sem senha) entra no app.
//
//   ver          o link de criar senha (/s/<token>) ainda vale? Devolve o primeiro nome e o telefone escondido.
//   criar_senha  com o link válido: grava a senha (e o e-mail, se ela quiser; sem confirmar, o telefone já foi
//                confirmado pelo WhatsApp), gasta o link e devolve a sessão para o app entrar direto.
//   pedir_link   "Receber link no WhatsApp" (primeiro acesso ou esqueceu a senha): manda um link novo pelo WhatsApp da
//                MIMO. Responde igual tendo ou não cadastro (ninguém descobre quem é cliente). 3 por hora por número.
//   visita       4.13 (migração 268): marcar sem criar conta. Nome, sobrenome e WhatsApp viram uma conta leve, sem senha,
//                e a sessão volta para o site seguir até o horário. O número NÃO foi conferido: um número que já tem
//                conta não entra por aqui (devolve existe: true; ela recebe o link no WhatsApp ou usa a senha).
//                Liga e desliga em config_publica.agendar_sem_cadastro. 3 por hora por número e 150 por hora no total.
//   convite_criar  4.38 (migração 272): a profissional cria a senha no link do convite do salão; sem segundo e-mail.
//   painel_criar   4.51 (migração 279): quem recebeu acesso ao painel (administração ou recepção) cria a senha no link.
//   convite_whats  4.38: o salão manda esse convite pelo WhatsApp da MIMO (precisa estar logado como o salão).
//   codigo_pedir   4.79 (migração 293): manda o código de 6 dígitos para o WhatsApp, por um dos números de codigo_canais.
//   codigo_entrar  confere o código: quem tem conta entra; quem é nova (com nome e sobrenome) ganha a conta, já conferida.
//   senha_definir  quem acabou de entrar pelo código cria uma senha (ou não: entra sempre pelo código).
//   entrar       WhatsApp e senha: acha a conta pelo número (só telefone confirmado) e devolve a sessão. 8 tentativas
//                a cada 15 minutos por número.
//
// Pública (quem chama ainda não entrou): a chave anônima basta. Senha nunca vai pelo WhatsApp: só o link, que vale uma
// vez, por 7 dias; no banco fica só o hash do token. O WhatsApp da MIMO é a instância da casa (whatsapp_instancia_casa).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { enviarPor } from '../_shared/canais.ts'
import { filaDeEnvio, vivasNaEvolution, type Canal } from '../_shared/codigo_reserva.ts'
import { numeroCompleto, telefoneEscondido, telefoneBonito, emailDoWhatsapp, nomeDeVerdade, tokenNovo, tokenValido, hashDoToken, urlDoLink, textoDoLinkPedido, senhaValida, emailValido, SITE_PADRAO } from '../_shared/acesso.ts'

const URL_SUPABASE = Deno.env.get('SUPABASE_URL') ?? ''
const CHAVE_ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
const CHAVE_SERVICO = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const SITE = (Deno.env.get('SITE_URL') ?? '').trim() || SITE_PADRAO

function json(corpo: unknown, status = 200) {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
    },
  })
}

const servico = createClient(URL_SUPABASE, CHAVE_SERVICO, { auth: { persistSession: false } })
const primeiroNome = (n: unknown) => String(n ?? '').trim().split(' ')[0] || null
// 4.83 (migração 296): os números de teste da Plataforma podem ter várias contas. Para eles o cadastro de cliente
// sempre cria uma conta nova (com um e-mail de entrada próprio, porque o do WhatsApp é um só por número).
async function numeroDeTeste(numero: string): Promise<boolean> {
  try { const { data } = await servico.rpc('telefone_e_de_teste', { tel: numero }); return data === true } catch { return false }
}
const emailDeEntrada = (numero: string, teste: boolean) => (teste ? emailDoWhatsapp(numero).replace('@', `.t${tokenNovo(6).toLowerCase()}@`) : emailDoWhatsapp(numero))
const LINK_RUIM: Record<string, string> = {
  usado: 'Esse link já foi usado. Para entrar de novo, peça outro em Entrar › Esqueci a senha.',
  expirado: 'Esse link expirou. Peça outro em Entrar › Esqueci a senha.',
  nao_existe: 'Esse link não vale. Peça outro em Entrar › Esqueci a senha.',
}

// entra com o e-mail de entrada da conta (o do WhatsApp ou o que ela cadastrou) e devolve a sessão para o app
async function sessaoDe(conta: string, senha: string): Promise<{ access_token: string; refresh_token: string } | null> {
  const { data: u } = await servico.auth.admin.getUserById(conta)
  const email = u?.user?.email
  if (!email) return null
  const anon = createClient(URL_SUPABASE, CHAVE_ANON, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data, error } = await anon.auth.signInWithPassword({ email, password: senha })
  if (error || !data.session) return null
  return { access_token: data.session.access_token, refresh_token: data.session.refresh_token }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return json({ ok: true })
  if (req.method !== 'POST') return json({ erro: 'use POST' }, 405)
  let corpo: Record<string, unknown> = {}
  try { corpo = await req.json() } catch { /* vazio */ }
  const acao = String(corpo.acao ?? '')

  try {
    // A conta da Clara usa uma identidade técnica, não confirma um e-mail real
    // sem comprovação. O número de login é o destinatário do link da implantação.
    if (acao === 'clara_email_enviar' || acao === 'clara_email_confirmar') {
      const bearer=(req.headers.get('Authorization')??'').replace(/^Bearer\s+/i,'').trim()
      const anon=createClient(URL_SUPABASE,CHAVE_ANON,{auth:{persistSession:false,autoRefreshToken:false}})
      const {data: auth,error: ea}=await anon.auth.getUser(bearer)
      const u=auth?.user
      if(ea||!u?.id||!u.app_metadata?.clara_lead_id||!String(u.email??'').endsWith('@whatsapp.mimo.com.vc'))return json({erro:'Este procedimento exige a conta de implantação ativa.'},403)
      const {data: dono,error: ed}=await servico.from('salons').select('id').eq('owner_id',u.id).limit(1).maybeSingle()
      if(ed||!dono)return json({erro:'Conta sem salão vinculado.'},403)
      const {data:pode,error:el}=await servico.rpc('acesso_tentativa',{chave_:'clara-email:'+acao+':'+u.id,maximo:acao==='clara_email_enviar'?3:8,minutos:60})
      if(el||pode!==true)return json({erro:'Muitas tentativas. Tente mais tarde.'},429)
      const senha=String(corpo.senha??'')
      if(!senha)return json({erro:'Informe sua senha atual.'},400)
      const {data:reauth,error:es}=await anon.auth.signInWithPassword({email:u.email!,password:senha})
      if(es||reauth?.user?.id!==u.id)return json({erro:'Senha atual incorreta.'},401)
      await anon.auth.signOut({scope:'local'})
      if(acao==='clara_email_enviar'){
        const email=String(corpo.email??'').trim().toLowerCase()
        if(!emailValido(email)||email.length>254)return json({erro:'Confira o e-mail informado.'},400)
        const chave=Deno.env.get('RESEND_API_KEY')??''
        if(!chave)return json({erro:'O envio de e-mail está temporariamente indisponível.'},503)
        const codigo=String(crypto.getRandomValues(new Uint32Array(1))[0]%100000000).padStart(8,'0')
        const hash=await hashDoToken('clara-email:'+u.id+':'+codigo+':'+CHAVE_SERVICO)
        const {error:eg}=await servico.from('clara_email_verificacao').upsert({user_id:u.id,email,codigo_hash:hash,expira_em:new Date(Date.now()+15*60*1000).toISOString(),tentativas:0,criado_em:new Date().toISOString()})
        if(eg)return json({erro:'Não foi possível preparar a confirmação.'},500)
        const envio=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+chave,'Content-Type':'application/json'},body:JSON.stringify({from:Deno.env.get('EMAIL_DE')??'MIMO <oi@mimo.com.vc>',to:[email],subject:'Confirme seu e-mail na MIMO',text:'Seu código de confirmação é '+codigo+'. Ele vale por 15 minutos. Digite-o somente no painel da MIMO. Se você não solicitou, ignore esta mensagem.'})}).catch(()=>null)
        if(!envio?.ok){await servico.from('clara_email_verificacao').delete().eq('user_id',u.id).eq('codigo_hash',hash);return json({erro:'Não foi possível enviar o código. Tente mais tarde.'},502)}
        return json({ok:true})
      }
      const codigo=String(corpo.codigo??'').trim()
      if(!/^\d{8}$/.test(codigo))return json({erro:'Informe os 8 dígitos do código.'},400)
      const hash=await hashDoToken('clara-email:'+u.id+':'+codigo+':'+CHAVE_SERVICO)
      const {data:email,error:ev}=await servico.rpc('clara_email_consumir',{conta_:u.id,hash_:hash})
      if(ev||!email)return json({erro:'Código incorreto, expirado ou já utilizado. Solicite outro se necessário.'},400)
      const {error:eu}=await servico.auth.admin.updateUserById(u.id,{email:String(email),email_confirm:true})
      if(eu)return json({erro:'Não foi possível vincular este e-mail. Ele pode já pertencer a outra conta. Solicite um novo código para outro endereço.'},409)
      return json({ok:true})
    }

    if (acao === 'implantacao_criar') {
      const token = String(corpo.token ?? '')
      const senha = String(corpo.senha ?? '')
      const ruim = senhaValida(senha)
      if (ruim) return json({ erro: ruim }, 400)
      if (!/^[A-Za-z0-9_-]{20,128}$/.test(token)) return json({ erro: 'Link inválido.' }, 400)
      const { data: limite, error: el } = await servico.rpc('acesso_tentativa', { chave_: 'clara:'+await hashDoToken(token), maximo: 6, minutos: 15 })
      if (el || limite !== true) return json({ erro: 'Tente novamente mais tarde.' }, 429)
      // 5.20.1 (345): o banco guarda só o hash do link; a ficha vem por uma função que faz a conta
      const { data: lead, error: er } = await servico.rpc('implantacao_v1_ficha_do_link', { token_: token })
      if(er || !lead || lead.teste || lead.estado!=='enviado' || !(Date.parse(lead.token_expira)>Date.now()) || lead.dados?.implantacao_v1!==true || lead.dados?.operacao_confirmada!==true || lead.dados?.lembrete_optout===true) return json({erro:'Link indisponível. Solicite outro à equipe.'},410)
      const numero=numeroCompleto(lead.telefone)
      if(!numero) return json({erro:'Não foi possível validar o destinatário.'},400)
      const {data: existente,error: ec}=await servico.rpc('conta_para_link',{tel:numero})
      if(ec || existente) return json({erro:'Já existe um acesso para este número. Fale com a equipe para vinculá-lo com segurança.'},409)
      const email=emailDoWhatsapp(numero)
      // 5.20.1 (345): conta pela metade. Se uma tentativa anterior criou a conta e caiu antes de finalizar, ela
      // ficou sem salão e travava toda tentativa nova. É a conta desta mesma ficha: troca a senha e segue.
      const {data: orfa}=await servico.rpc('implantacao_v1_conta_orfa',{lead_:lead.id})
      let id=''
      if(orfa){
        const {error: eo}=await servico.auth.admin.updateUserById(String(orfa),{password:senha})
        if(eo) return json({erro:'Não foi possível retomar o acesso. Tente novamente em instantes.'},500)
        id=String(orfa)
      } else {
        const {data: novo,error: en}=await servico.auth.admin.createUser({email,password:senha,email_confirm:true,user_metadata:{full_name:lead.dados.responsavel_nome},app_metadata:{clara_lead_id:String(lead.id)}})
        if(en || !novo?.user?.id) return json({erro:'Não foi possível criar o acesso. Se já possui conta, fale com a equipe.'},409)
        id=novo.user.id
      }
      const sessao=await sessaoDe(id,senha)
      // sem sessão a conta fica: a próxima tentativa a reaproveita (antes era apagada, e apagar podia falhar)
      if(!sessao) return json({erro:'Não foi possível iniciar a sessão. Tente novamente.'},500)
      const cliente=createClient(URL_SUPABASE,CHAVE_ANON,{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:'Bearer '+sessao.access_token}}})
      const {data: fim,error: ef}=await cliente.rpc('implantacao_v1_finalizar',{token_:token,aceites_:corpo.aceites})
      if(ef || !fim?.ok){
        // Só remove a conta recém-criada se a transação não gerou negócio.
        const {data: negocio,error: eb}=await servico.from('salons').select('id').eq('owner_id',id).maybeSingle()
        if(!eb&&!negocio) await servico.auth.admin.deleteUser(id).then(()=>{},()=>{})
        return json({erro:'Não conseguimos concluir o cadastro. Confira os dados com a equipe.'},409)
      }
      await servico.rpc('conta_conferida_pelo_link',{conta:id})
      return json({ok:true,sessao})
    }

    if (acao === 'ver' || acao === 'criar_senha') {
      if (!tokenValido(corpo.token)) return json({ erro: LINK_RUIM.nao_existe }, 400)
      const hash = await hashDoToken(String(corpo.token))
      const { data: v, error } = await servico.rpc('link_de_acesso_ver', { hash })
      if (error) return json({ erro: 'Não deu para abrir o link agora. Tente de novo em instantes.' }, 500)
      const link = (v ?? {}) as Record<string, unknown>
      if (!link.ok) return json({ erro: LINK_RUIM[String(link.motivo)] ?? LINK_RUIM.nao_existe, motivo: link.motivo ?? 'nao_existe' }, 410)
      if (acao === 'ver') return json({ ok: true, nome: primeiroNome(link.nome), telefone: telefoneEscondido(link.telefone) })

      const senha = String(corpo.senha ?? '')
      const ruim = senhaValida(senha)
      if (ruim) return json({ erro: ruim }, 400)
      const email = String(corpo.email ?? '').trim().toLowerCase()
      if (email && !emailValido(email)) return json({ erro: 'Confira o e-mail (ou deixe em branco).' }, 400)
      const conta = String(link.conta)
      const { error: e1 } = await servico.auth.admin.updateUserById(conta, email ? { password: senha, email, email_confirm: true } : { password: senha })
      if (e1) {
        const ja = /already|registered|exists|duplicate/i.test(e1.message ?? '')
        return json({ erro: ja ? 'Esse e-mail já tem cadastro na MIMO. Use outro ou deixe em branco.' : 'Não deu para criar a senha agora. Tente de novo.' }, ja ? 409 : 500)
      }
      await servico.rpc('link_de_acesso_usar', { hash })
      // 4.13: abrir o link prova que o número é dela. Se a conta veio do site (número só digitado), quem estava dentro sai.
      const { data: eraNova } = await servico.rpc('conta_conferida_pelo_link', { conta })
      if (eraNova === true) await servico.rpc('conta_encerrar_sessoes', { conta }).then(() => {}, () => {})
      const sessao = await sessaoDe(conta, senha)
      return json({ ok: true, sessao })
    }

    if (acao === 'pedir_link') {
      const numero = numeroCompleto(corpo.telefone)
      if (!numero) return json({ erro: 'Confira o WhatsApp: DDD e número (ex.: 13 99999-1234).' }, 400)
      const resposta = { ok: true, mensagem: 'Se esse WhatsApp tiver cadastro na MIMO, o link chega em instantes.' }
      const { data: pode } = await servico.rpc('acesso_tentativa', { chave_: `link:${numero}`, maximo: 3, minutos: 60 })
      if (pode === false) return json({ erro: 'Você já pediu o link algumas vezes. Espere um pouco e tente de novo.' }, 429)
      let { data: conta } = await servico.rpc('conta_para_entrar', { tel: numero })
      // 4.13: a conta feita pelo site ainda não tem o número conferido; o link é o que confere
      if (!conta) conta = (await servico.rpc('conta_para_link', { tel: numero })).data ?? null
      if (!conta) return json(resposta)
      const token = tokenNovo()
      const { error: eg } = await servico.rpc('link_de_acesso_guardar', { conta, hash: await hashDoToken(token), origem_: 'app' })
      if (eg) return json({ erro: 'Não deu para mandar o link agora. Tente de novo em instantes.' }, 500)
      const { data: casa } = await servico.rpc('instancia_da_casa')
      const { data: p } = await servico.from('profiles').select('full_name').eq('id', conta).maybeSingle()
      const env = await enviarPor('evolution', { telefone: numero, corpo: textoDoLinkPedido(urlDoLink(token, SITE), p?.full_name), identificador: (casa as string | null) ?? null })
      if (!env.ok) console.error('acesso: o link não saiu pelo WhatsApp da MIMO:', env.erro)
      return json(resposta)
    }

    if (acao === 'visita') {
      const { data: cfg } = await servico.from('config_publica').select('valor').eq('chave', 'agendar_sem_cadastro').maybeSingle()
      if (cfg?.valor !== 'ligado') return json({ erro: 'Para marcar, crie sua conta ou entre.', desligado: true }, 403)
      const nome = nomeDeVerdade(`${String(corpo.nome ?? '').trim()} ${String(corpo.sobrenome ?? '').trim()}`)
      if (!nome) return json({ erro: 'Confira o nome e o sobrenome.' }, 400)
      const numero = numeroCompleto(corpo.telefone)
      if (!numero) return json({ erro: 'Confira o WhatsApp: DDD e número (ex.: 13 99999-1234).' }, 400)
      const { data: p1 } = await servico.rpc('acesso_tentativa', { chave_: `visita:${numero}`, maximo: 3, minutos: 60 })
      if (p1 === false) return json({ erro: 'Muitas tentativas com esse número. Espere um pouco ou entre com a sua conta.' }, 429)
      const teste = await numeroDeTeste(numero)
      const { data: ja } = teste ? { data: null } : await servico.rpc('cliente_pelo_telefone', { tel: numero })
      if (ja) return json({ ok: false, existe: true })
      const { data: p2 } = await servico.rpc('acesso_tentativa', { chave_: 'visita:todas', maximo: 150, minutos: 60 })
      if (p2 === false) return json({ erro: 'Muita gente marcando agora. Crie sua conta ou tente de novo em alguns minutos.', cheio: true }, 429)
      // a senha é sorteada aqui e ninguém fica com ela: serve só para abrir esta sessão. Ela cria a dela depois, pelo link.
      const senha = tokenNovo(40)
      const email = emailDeEntrada(numero, teste)
      const { data: novo, error: e1 } = await servico.auth.admin.createUser({ email, password: senha, email_confirm: true, user_metadata: { full_name: nome, phone: telefoneBonito(numero), origem: 'site' } })
      if (e1 || !novo?.user?.id) {
        if (/already|registered|exists|duplicate/i.test(e1?.message ?? '')) return json({ ok: false, existe: true })
        console.error('acesso visita: não criou a conta:', e1?.message)
        return json({ erro: 'Não deu para continuar agora. Tente de novo em instantes.' }, 500)
      }
      await servico.rpc('cliente_da_visita', { conta: novo.user.id })
      const sessao = await sessaoDe(novo.user.id, senha)
      if (!sessao) return json({ erro: 'Não deu para continuar agora. Tente de novo em instantes.' }, 500)
      return json({ ok: true, sessao, nome: primeiroNome(nome) })
    }

    // 4.79 (migração 293): o código de 6 dígitos pelo WhatsApp da MIMO. Vale para quem é nova e para quem já tem conta.
    // Sai por um dos números cadastrados em codigo_canais (sorteado; se um falha, tenta o próximo; sem nenhum, a casa).
    if (acao === 'codigo_pedir') {
      const numero = numeroCompleto(corpo.telefone)
      if (!numero) return json({ erro: 'Confira o WhatsApp: DDD e número (ex.: 13 99999-1234).' }, 400)
      const { data: p1 } = await servico.rpc('acesso_tentativa', { chave_: `codigo:${numero}`, maximo: 4, minutos: 15 })
      if (p1 === false) return json({ erro: 'Você já pediu o código algumas vezes. Espere uns minutos e tente de novo.' }, 429)
      const { data: p2 } = await servico.rpc('acesso_tentativa', { chave_: 'codigo:todas', maximo: 400, minutos: 60 })
      if (p2 === false) return json({ erro: 'Muita gente entrando agora. Tente de novo em alguns minutos.', cheio: true }, 429)
      const { data: ja } = (await numeroDeTeste(numero)) ? { data: null } : await servico.rpc('cliente_pelo_telefone', { tel: numero })
      const codigo = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0')
      // 5.121: o código não depende de um número só. Os marcados conectados vão na frente; se nenhum estiver de pé,
      // sai por qualquer outro número da MIMO conectado (os dos salões nunca entram). Ver _shared/codigo_reserva.ts.
      const [{ data: lista }, vivas] = await Promise.all([servico.rpc('codigo_canais_para_enviar'), vivasNaEvolution()])
      const marcados = (lista ?? []) as Canal[]
      let canais = filaDeEnvio(marcados, vivas)
      const eraMarcado = new Set(marcados.map((c) => c.instancia))
      if (!canais.length) { const { data: casa } = await servico.rpc('instancia_da_casa'); if (casa) canais = [{ instancia: String(casa), numero: null }] }
      // 4.80 (migração 294): o caminho principal é ela chamar a MIMO (enviar: false). O banco guarda um código que
      // ninguém conhece só para marcar o pedido; o código de verdade nasce no webhook, na resposta à mensagem dela.
      // Sem número para chamar, cai no envio direto.
      const paraChamar = canais.find((c) => c.numero)?.numero ?? null
      if (corpo.enviar === false && paraChamar) {
        await servico.rpc('acesso_codigo_guardar', { tel: numero, hash: await hashDoToken(`mimo-codigo:${tokenNovo(24)}`), canal_: null })
        // 4.81 (migração 295): o pedido vai escrito na mensagem dela; é por ele que o número da MIMO sabe do que se trata
        const letras = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
        const pedido = Array.from(crypto.getRandomValues(new Uint8Array(5))).map((b) => letras[b % letras.length]).join('')
        const { error: ep } = await servico.rpc('acesso_codigo_pedido', { tel: numero, pedido_: pedido })
        if (ep) return json({ erro: 'Não deu para preparar a confirmação agora. Tente de novo em instantes.' }, 500)
        return json({ ok: true, modo: 'cliente', enviado: false, existe: Boolean(ja), para: telefoneEscondido(numero), chamar: paraChamar, pedido })
      }
      const texto = `Seu código da MIMO: *${codigo}*\n\nEle vale por 10 minutos. Se não foi você que pediu, é só ignorar esta mensagem.`
      let saiu: { instancia: string; numero: string | null } | null = null
      let erroDoEnvio: string | null = canais.length ? null : 'nenhum número da MIMO para enviar'
      for (const c of canais) {
        const env = await enviarPor('evolution', { telefone: numero, corpo: texto, identificador: c.instancia }).catch((e) => ({ ok: false, erro: String(e) }))
        await servico.rpc('codigo_canal_resultado', { instancia_: c.instancia, deu_certo: Boolean(env.ok), erro_: env.ok ? null : String((env as { erro?: unknown }).erro ?? '') }).then(() => {}, () => {})
        if (env.ok) { saiu = c; if (!eraMarcado.has(c.instancia)) console.warn('acesso codigo: saiu pela reserva', c.instancia); break }
        erroDoEnvio = String((env as { erro?: unknown }).erro ?? 'não saiu').slice(0, 300)
        console.error('acesso codigo: não saiu por', c.instancia, (env as { erro?: unknown }).erro)
      }
      // guarda mesmo se não saiu: pelo plano B ela chama a MIMO e recebe este código na resposta
      await servico.rpc('acesso_codigo_guardar', { tel: numero, hash: await hashDoToken(`mimo-codigo:${codigo}`), canal_: saiu?.instancia ?? null })
      // 5.95.0 (migração 400): o que saiu, por qual número e para quem, para a equipe ver na Plataforma (o código
      // some do registro em 24 horas). Se a anotação falhar, o login segue igual.
      await servico.rpc('acesso_codigo_anotar', { tel: numero, codigo_: codigo, canal_: saiu?.instancia ?? canais[0]?.instancia ?? null, modo_: 'direto', saiu_: Boolean(saiu), erro_: saiu ? null : erroDoEnvio }).then(() => {}, () => {})
      const chamar = (saiu?.numero ?? canais.find((c) => c.numero)?.numero) || null
      // não saiu por nenhum número: a cliente nova ganha a saída de emergência por 15 minutos (codigo_pular)
      if (!saiu) await servico.rpc('acesso_codigo_falhou', { tel: numero }).then(() => {}, () => {})
      return json({ ok: true, modo: 'direto', enviado: Boolean(saiu), existe: Boolean(ja), para: telefoneEscondido(numero), chamar, pode_pular: !saiu && !ja })
    }

    if (acao === 'codigo_entrar') {
      const numero = numeroCompleto(corpo.telefone)
      const codigo = String(corpo.codigo ?? '').replace(/\D/g, '')
      if (!numero || codigo.length !== 6) return json({ erro: 'Digite os 6 números do código.' }, 400)
      const hash = await hashDoToken(`mimo-codigo:${codigo}`)
      const nome = nomeDeVerdade(`${String(corpo.nome ?? '').trim()} ${String(corpo.sobrenome ?? '').trim()}`)
      const teste = await numeroDeTeste(numero)
      let conta: unknown = null
      if (teste) {
        // número de teste: com nome é sempre cadastro novo; sem nome ("já tenho conta") entra na conta de cliente mais nova
        if (!nome) conta = (await servico.rpc('conta_de_teste_cliente', { tel: numero })).data ?? null
      } else {
        conta = (await servico.rpc('conta_para_entrar', { tel: numero })).data ?? null
        if (!conta) conta = (await servico.rpc('conta_para_link', { tel: numero })).data ?? null
      }
      // sem conta e sem nome (veio pelo "já tenho conta"): confere sem gastar o código e pede o cadastro
      const { data: res } = await servico.rpc('acesso_codigo_conferir', { tel: numero, hash, consumir: Boolean(conta || nome) })
      if (res !== 'ok') {
        const motivo: Record<string, string> = { errado: 'O código não confere. Confira os 6 números.', expirado: 'Esse código venceu. Peça outro.', muitas: 'Muitas tentativas. Peça um código novo.', sem_codigo: 'Peça o código primeiro.' }
        return json({ erro: motivo[String(res)] ?? 'Não deu para conferir o código.', motivo: res }, 401)
      }
      if (!conta && !nome) return json({ ok: false, sem_conta: true })
      if (conta) {
        await servico.rpc('conta_conferida_pelo_link', { conta })
        const { data: u } = await servico.auth.admin.getUserById(String(conta))
        const email = u?.user?.email
        if (!email) return json({ erro: 'Não deu para entrar agora. Tente de novo em instantes.' }, 500)
        const { data: l, error: el } = await servico.auth.admin.generateLink({ type: 'magiclink', email })
        const th = l?.properties?.hashed_token
        if (el || !th) return json({ erro: 'Não deu para entrar agora. Tente de novo em instantes.' }, 500)
        const anon = createClient(URL_SUPABASE, CHAVE_ANON, { auth: { persistSession: false, autoRefreshToken: false } })
        let v = await anon.auth.verifyOtp({ token_hash: th, type: 'magiclink' })
        if (v.error || !v.data?.session) v = await anon.auth.verifyOtp({ token_hash: th, type: 'email' })
        const se = v.data?.session
        if (!se) return json({ erro: 'Não deu para entrar agora. Tente de novo em instantes.' }, 500)
        const { data: pf } = await servico.from('profiles').select('full_name').eq('id', conta).maybeSingle()
        return json({ ok: true, nova: false, sessao: { access_token: se.access_token, refresh_token: se.refresh_token }, nome: primeiroNome(pf?.full_name) })
      }
      // cliente nova: a conta nasce com o número já conferido; a senha sorteada não fica com ninguém
      const senha = tokenNovo(40)
      const { data: novo, error: e1 } = await servico.auth.admin.createUser({ email: emailDeEntrada(numero, teste), password: senha, email_confirm: true, user_metadata: { full_name: nome, phone: telefoneBonito(numero), origem: 'site' } })
      if (e1 || !novo?.user?.id) {
        console.error('acesso codigo_entrar: não criou a conta:', e1?.message)
        return json({ erro: 'Não deu para criar o seu acesso agora. Tente de novo em instantes.' }, 500)
      }
      await servico.rpc('cliente_da_visita', { conta: novo.user.id })
      await servico.rpc('conta_conferida_pelo_link', { conta: novo.user.id })
      const sessao = await sessaoDe(novo.user.id, senha)
      if (!sessao) return json({ erro: 'Não deu para continuar agora. Tente de novo em instantes.' }, 500)
      return json({ ok: true, nova: true, sessao, nome: primeiroNome(nome) })
    }

    // 4.80: a saída de emergência. Só vale quando o envio direto falhou em todos os números há menos de 15 minutos
    // (o banco anotou), e só para cliente nova: a conta nasce com o número NÃO conferido, como no cadastro de antes.
    if (acao === 'codigo_pular') {
      const numero = numeroCompleto(corpo.telefone)
      const nome = nomeDeVerdade(`${String(corpo.nome ?? '').trim()} ${String(corpo.sobrenome ?? '').trim()}`)
      if (!numero || !nome) return json({ erro: 'Confira o nome, o sobrenome e o WhatsApp.' }, 400)
      const { data: pode } = await servico.rpc('acesso_codigo_pode_pular', { tel: numero })
      if (pode !== true) return json({ erro: 'Peça o código de novo: a confirmação voltou a funcionar.' }, 403)
      const { data: p1 } = await servico.rpc('acesso_tentativa', { chave_: `visita:${numero}`, maximo: 3, minutos: 60 })
      if (p1 === false) return json({ erro: 'Muitas tentativas com esse número. Espere um pouco.' }, 429)
      const testeP = await numeroDeTeste(numero)
      const { data: ja } = testeP ? { data: null } : await servico.rpc('cliente_pelo_telefone', { tel: numero })
      if (ja) return json({ erro: 'Esse WhatsApp já tem conta. Entre com a senha, ou tente o código de novo em alguns minutos.', existe: true }, 409)
      const senha = tokenNovo(40)
      const { data: novo, error: e1 } = await servico.auth.admin.createUser({ email: emailDeEntrada(numero, testeP), password: senha, email_confirm: true, user_metadata: { full_name: nome, phone: telefoneBonito(numero), origem: 'site' } })
      if (e1 || !novo?.user?.id) return json({ erro: 'Não deu para criar o seu acesso agora. Tente de novo em instantes.' }, 500)
      await servico.rpc('cliente_da_visita', { conta: novo.user.id })
      const sessao = await sessaoDe(novo.user.id, senha)
      if (!sessao) return json({ erro: 'Não deu para continuar agora. Tente de novo em instantes.' }, 500)
      return json({ ok: true, nova: true, sem_conferir: true, sessao, nome: primeiroNome(nome) })
    }

    // quem acabou de entrar pelo código escolhe criar uma senha (a outra escolha é não fazer nada: entra sempre pelo código)
    if (acao === 'senha_definir') {
      const token = String(corpo.access_token ?? '')
      const senha = String(corpo.senha ?? '')
      const ruim = senhaValida(senha)
      if (ruim) return json({ erro: ruim }, 400)
      const anon = createClient(URL_SUPABASE, CHAVE_ANON, { auth: { persistSession: false, autoRefreshToken: false } })
      const { data: u } = await anon.auth.getUser(token)
      if (!u?.user?.id) return json({ erro: 'Sua entrada expirou. Peça o código de novo.' }, 401)
      const { error } = await servico.auth.admin.updateUserById(u.user.id, { password: senha })
      if (error) return json({ erro: 'Não deu para criar a senha agora. Você continua entrando pelo código no WhatsApp.' }, 500)
      return json({ ok: true })
    }

    // 4.91 (migração 300): o passe de instalação. Quem está logada no navegador pede um passe; o app instalado
    // (que no iPhone não enxerga a sessão do Safari) troca o passe pela sessão na primeira abertura. Uso único, 7 dias.
    if (acao === 'passe_criar') {
      const anon = createClient(URL_SUPABASE, CHAVE_ANON, { auth: { persistSession: false, autoRefreshToken: false } })
      const { data: u } = await anon.auth.getUser(String(corpo.access_token ?? ''))
      const conta = u?.user?.id
      if (!conta) return json({ erro: 'Entre na conta primeiro.' }, 401)
      const { data: pode } = await servico.rpc('acesso_tentativa', { chave_: `passe:${conta}`, maximo: 12, minutos: 60 })
      if (pode === false) return json({ ok: false })
      const { data: pf } = await servico.from('profiles').select('role').eq('id', conta).maybeSingle()
      if (pf?.role !== 'cliente') return json({ ok: false })
      const passe = tokenNovo(40)
      const { error } = await servico.rpc('acesso_passe_guardar', { conta_: conta, hash_: await hashDoToken('mimo-passe:' + passe) })
      if (error) { console.error('acesso passe_criar:', error.message); return json({ ok: false }) }
      return json({ ok: true, passe })
    }
    if (acao === 'passe_entrar') {
      const passe = String(corpo.passe ?? '')
      if (passe.length < 30 || passe.length > 80) return json({ ok: false })
      const { data: pode } = await servico.rpc('acesso_tentativa', { chave_: 'passe:entrar', maximo: 600, minutos: 60 })
      if (pode === false) return json({ ok: false })
      const { data: conta } = await servico.rpc('acesso_passe_usar', { hash_: await hashDoToken('mimo-passe:' + passe) })
      if (!conta) return json({ ok: false })
      const { data: u } = await servico.auth.admin.getUserById(String(conta))
      const email = u?.user?.email
      if (!email) return json({ ok: false })
      const { data: l, error: el } = await servico.auth.admin.generateLink({ type: 'magiclink', email })
      const th = l?.properties?.hashed_token
      if (el || !th) return json({ ok: false })
      const anon = createClient(URL_SUPABASE, CHAVE_ANON, { auth: { persistSession: false, autoRefreshToken: false } })
      let v = await anon.auth.verifyOtp({ token_hash: th, type: 'magiclink' })
      if (v.error || !v.data?.session) v = await anon.auth.verifyOtp({ token_hash: th, type: 'email' })
      const se = v.data?.session
      if (!se) return json({ ok: false })
      return json({ ok: true, sessao: { access_token: se.access_token, refresh_token: se.refresh_token } })
    }

    if (acao === 'entrar') {
      const numero = numeroCompleto(corpo.telefone)
      const senha = String(corpo.senha ?? '')
      if (!numero || !senha) return json({ erro: 'Digite o WhatsApp com DDD e a senha.' }, 400)
      const { data: pode } = await servico.rpc('acesso_tentativa', { chave_: `entrar:${numero}`, maximo: 8, minutos: 15 })
      if (pode === false) return json({ erro: 'Muitas tentativas. Espere 15 minutos ou receba um link no WhatsApp.' }, 429)
      const { data: conta } = await servico.rpc('conta_para_entrar', { tel: numero })
      const sessao = conta ? await sessaoDe(String(conta), senha) : null
      if (!sessao) return json({ erro: 'WhatsApp ou senha não conferem. No primeiro acesso, toque em Esqueci a senha ou entre com o código no WhatsApp.' }, 401)
      return json({ ok: true, sessao })
    }

    // 4.38 (migração 272): a profissional abre o link do convite (/ativar/<token>) e cria a senha ali mesmo. O link
    // chegou no e-mail ou no WhatsApp que o salão cadastrou: isso já é a prova. A conta nasce com o e-mail do convite
    // confirmado (sem o segundo e-mail), o gatilho do cadastro liga a agenda (ativar_token) e a sessão volta pronta.
    if (acao === 'convite_criar') {
      const token = String(corpo.token ?? '').toLowerCase()
      if (!/^[a-f0-9]{16}$/.test(token)) return json({ erro: 'Esse link de acesso não vale. Peça outro ao salão.' }, 400)
      const { data: pode } = await servico.rpc('acesso_tentativa', { chave_: `convite_criar:${token}`, maximo: 8, minutos: 15 })
      if (pode === false) return json({ erro: 'Muitas tentativas. Espere 15 minutos e tente de novo.' }, 429)
      const senha = String(corpo.senha ?? '')
      const ruim = senhaValida(senha)
      if (ruim) return json({ erro: ruim }, 400)
      const { data: a } = await servico.rpc('acesso_por_token', { token })
      const conv = (a ?? null) as Record<string, any> | null
      if (!conv) return json({ erro: 'Link de acesso não encontrado. Confira com o salão.' }, 404)
      if (conv.usado || conv.tem_conta) return json({ erro: 'Esse acesso já foi ativado. É só entrar com a sua conta.', usado: true }, 409)
      if (conv.situacao === 'inativa') return json({ erro: 'Essa agenda está desativada. Fale com o salão.' }, 409)
      const email = String(conv.profissional?.email ?? '').trim().toLowerCase()
      if (!emailValido(email)) return json({ erro: 'O salão ainda não cadastrou o seu e-mail. Peça para ele completar e mandar o acesso de novo.' }, 409)
      const meta: Record<string, unknown> = { full_name: conv.profissional?.nome ?? '', phone: conv.profissional?.telefone ?? '', ativar_token: token }
      if (corpo.termos) meta.termos = corpo.termos
      if (corpo.aceites && typeof corpo.aceites === 'object') meta.aceites = corpo.aceites
      const { data: novo, error: e1 } = await servico.auth.admin.createUser({ email, password: senha, email_confirm: true, user_metadata: meta })
      if (e1 || !novo?.user?.id) {
        if (/already|registered|exists|duplicate/i.test(e1?.message ?? '')) return json({ ok: false, existe: true })
        // 4.40: o WhatsApp é único no cadastro (067): se já é de outra conta, o cadastro falha aqui. Diz o porquê.
        const { data: livre } = await servico.rpc('telefone_disponivel', { fone: String(conv.profissional?.telefone ?? '') })
        if ((livre as Record<string, any> | null)?.em_uso) return json({ erro: 'O WhatsApp que o salão cadastrou para você já tem conta na MIMO com outro e-mail. Peça ao salão para conferir o número ou trocar o e-mail pelo dessa conta.' }, 409)
        console.error('acesso convite_criar: não criou a conta:', e1?.message)
        return json({ erro: 'Não deu para criar a conta agora. Tente de novo em instantes.' }, 500)
      }
      // o gatilho do cadastro já liga a agenda; se por algum motivo não ligou, liga aqui e diz o porquê se não der
      const { data: depois } = await servico.rpc('acesso_por_token', { token })
      if (!(depois as Record<string, any> | null)?.tem_conta) {
        const { error: e2 } = await servico.rpc('ativar_acesso_interno', { conta: novo.user.id, token, fone: conv.profissional?.telefone ?? null })
        if (e2) {
          await servico.auth.admin.deleteUser(novo.user.id).then(() => {}, () => {})
          return json({ erro: e2.message || 'Não deu para ativar o acesso. Fale com o salão.' }, 409)
        }
      }
      const sessao = await sessaoDe(novo.user.id, senha)
      return json({ ok: true, sessao })
    }

    // 4.51 (migração 279): quem recebeu um acesso ao painel (administração ou recepção) cria a senha no link do
    // convite, como a profissional: a conta nasce com o e-mail do convite confirmado e já entra no salão.
    if (acao === 'painel_criar') {
      const token = String(corpo.token ?? '').toLowerCase()
      if (!/^[a-f0-9]{32}$/.test(token)) return json({ erro: 'Esse convite não vale. Peça outro ao salão.' }, 400)
      const { data: pode } = await servico.rpc('acesso_tentativa', { chave_: `painel_criar:${token}`, maximo: 8, minutos: 15 })
      if (pode === false) return json({ erro: 'Muitas tentativas. Espere 15 minutos e tente de novo.' }, 429)
      const senha = String(corpo.senha ?? '')
      const ruim = senhaValida(senha)
      if (ruim) return json({ erro: ruim }, 400)
      const { data: v } = await servico.rpc('acesso_painel_ver', { token_: token })
      const conv = (v ?? null) as Record<string, any> | null
      if (!conv) return json({ erro: 'Convite não encontrado. Confira o link com o salão.' }, 404)
      if (conv.usado) return json({ erro: 'Esse convite já foi usado. É só entrar com a sua conta.', usado: true }, 409)
      const email = String(conv.email ?? '').trim().toLowerCase()
      if (!emailValido(email)) return json({ erro: 'O convite está sem e-mail. Peça ao salão para refazer.' }, 409)
      const meta: Record<string, unknown> = { full_name: conv.nome ?? '' }
      if (corpo.termos) meta.termos = corpo.termos
      if (corpo.aceites && typeof corpo.aceites === 'object') meta.aceites = corpo.aceites
      const { data: novo, error: e1 } = await servico.auth.admin.createUser({ email, password: senha, email_confirm: true, user_metadata: meta })
      if (e1 || !novo?.user?.id) {
        if (/already|registered|exists|duplicate/i.test(e1?.message ?? '')) return json({ ok: false, existe: true })
        console.error('acesso painel_criar: não criou a conta:', e1?.message)
        return json({ erro: 'Não deu para criar a conta agora. Tente de novo em instantes.' }, 500)
      }
      const { error: e2 } = await servico.rpc('acesso_painel_ativar_interno', { conta: novo.user.id, token_: token })
      if (e2) {
        await servico.auth.admin.deleteUser(novo.user.id).then(() => {}, () => {})
        return json({ erro: e2.message || 'Não deu para ativar o acesso. Fale com o salão.' }, 409)
      }
      const sessao = await sessaoDe(novo.user.id, senha)
      return json({ ok: true, sessao })
    }

    // 4.38: o salão manda o acesso da profissional pelo WhatsApp da MIMO. Quem confere se pode é o banco
    // (acesso_convite_whats, com a conta de quem chamou); aqui só sai a mensagem. 3 por hora por profissional.
    if (acao === 'convite_whats') {
      const autorizacao = req.headers.get('Authorization') ?? ''
      if (!autorizacao) return json({ erro: 'Entre na sua conta para mandar o acesso.' }, 401)
      const prof = String(corpo.prof ?? '')
      const dela = createClient(URL_SUPABASE, CHAVE_ANON, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: autorizacao } } })
      // 5.19.6 (migração 314): sem número da casa nada é contado; e o envio que falha devolve a tentativa
      const { data: casa } = await servico.rpc('instancia_da_casa')
      if (!casa) {
        // 5.19.5: sem número da casa definido (config whatsapp_instancia_casa). Para a equipe da MIMO, o aviso diz
        // onde resolver; para o salão, só que o envio por WhatsApp não está disponível (o número não é dele).
        const { data: daMimo } = await dela.rpc('eh_plataforma')
        return json({ erro: daMimo === true
          ? 'O número da MIMO que manda os convites não está definido. Escolha em Plataforma › Mensagens › Código de entrada. Por enquanto, mande por e-mail ou copie o link.'
          : 'O envio por WhatsApp não está disponível agora. Mande por e-mail ou copie o link.', sem_whats: true, sem_casa: true }, 503)
      }
      const { data: c, error: ec } = await dela.rpc('acesso_convite_whats', { prof, base: String(corpo.base ?? '') })
      if (ec) return json({ erro: ec.message || 'Não deu para preparar o acesso.' }, 400)
      const conv = (c ?? {}) as Record<string, any>
      const numero = numeroCompleto(conv.telefone)
      if (!numero) return json({ erro: 'Confira o WhatsApp dela: DDD e número.' }, 400)
      const { data: pode } = await servico.rpc('acesso_tentativa', { chave_: `convite_whats:${prof}`, maximo: 3, minutos: 60 })
      if (pode === false) return json({ erro: 'Você já mandou o acesso dela algumas vezes agora há pouco. Espere um pouco ou copie o link.' }, 429)
      const env = await enviarPor('evolution', { telefone: numero, corpo: String(conv.texto ?? ''), identificador: casa as string })
      if (!env.ok) {
        console.error('acesso convite_whats: não saiu:', env.erro)
        await servico.rpc('acesso_convite_devolver', { prof }).then(() => {}, () => {})
        return json({ erro: 'A mensagem não saiu pelo WhatsApp agora. Mande por e-mail ou copie o link.', sem_whats: true }, 502)
      }
      return json({ ok: true, telefone: telefoneBonito(numero) })
    }

    return json({ erro: 'ação desconhecida' }, 400)
  } catch (e) {
    console.error('acesso:', e)
    return json({ erro: 'Não deu agora. Tente de novo em instantes.' }, 500)
  }
})
