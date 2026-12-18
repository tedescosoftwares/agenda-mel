// O sinal por Pix recebido pela MIMO (5.97.0, migração 402): o que precisa falar com o Asaas pela conta da MIMO.
//
//   POST { acao, ... }   com o token de quem chama
//   acao:
//     chave_conferir  { salao, tipo, chave }   a titular do salão: consulta o titular da chave no Asaas e confere se o
//                                              CPF/CNPJ é o do cadastro. Desde a 403 isso NÃO registra a chave: vira uma
//                                              proposta, que ela lê, declara e registra (sinal_chave_registrar). Titular
//                                              de outro documento: recusada. Sem acesso à consulta: vai para a
//                                              conferência da Plataforma.
//     saque_enviar    { saque }                a Plataforma: cria a transferência Pix do saque. Ela fica esperando a
//                                              aprovação no app do Asaas (aprovação manual, de propósito).
//     saque_conferir  { saque }                a Plataforma: relê a transferência (aprovada e paga? falhou?). É o único
//                                              jeito de concluir um saque, além do aviso de transferência do Asaas (420).
//
// O banco decide quem pode (sinal_chave_preparar, sinal_saque_dados) e guarda tudo; aqui é só a conversa com o Asaas.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { asaas, chavePai, json, preflight, ErroAsaas } from '../_shared/asaas.ts'
import { chaveLimpa, titularConfere, corpoDoSaque, situacaoDoSaque, semConsulta, bancoDaChave, TIPOS_DE_CHAVE } from '../_shared/sinal_pix.ts'

const URL_SUPABASE = Deno.env.get('SUPABASE_URL') ?? ''
const servico = createClient(URL_SUPABASE, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false } })

Deno.serve(async (req) => {
  const pre = preflight(req); if (pre) return pre
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  if (!token) return json({ erro: 'entre na sua conta' }, 401)
  const quem = createClient(URL_SUPABASE, Deno.env.get('SUPABASE_ANON_KEY') ?? '', { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } } })
  const { data: u } = await quem.auth.getUser()
  if (!u?.user) return json({ erro: 'entre na sua conta' }, 401)

  // deno-lint-ignore no-explicit-any
  let corpo: any = {}
  try { corpo = await req.json() } catch { return json({ erro: 'corpo inválido' }, 400) }
  const acao = String(corpo.acao ?? '')

  try {
    if (acao === 'chave_conferir') {
      const salao = String(corpo.salao ?? '')
      const tipo = String(corpo.tipo ?? '').toUpperCase()
      if (!(TIPOS_DE_CHAVE as readonly string[]).includes(tipo)) return json({ erro: 'Escolha o tipo da chave.' }, 400)
      const chave = chaveLimpa(tipo, corpo.chave)
      if (!chave) return json({ erro: 'Confira a chave: ela não está no formato desse tipo.' }, 400)
      // o banco confere que é a dona, que o salão está liberado e que ainda há consulta hoje
      const { data: prep, error: ePrep } = await quem.rpc('sinal_chave_preparar', { salao })
      if (ePrep) return json({ erro: ePrep.message }, 403)
      if (!prep?.ok) return json({ erro: prep?.motivo ?? 'Não deu para conferir agora.' }, 400)

      // nada aqui vira a chave do saque: o resultado é só uma proposta, que a dona lê e registra (ou não) na tela
      // 5.99.4 (409): o banco da chave vai junto (a consulta do Asaas devolve a instituição)
      let banco: string | null = null
      const propor = (situacao: string, nome = '', doc = '') =>
        servico.rpc('sinal_chave_propor', { salao, tipo, chave_: chave, titular_nome_: nome, titular_doc_: doc, situacao, quem: u.user.id, banco_: banco })
      // deno-lint-ignore no-explicit-any
      let dono: any = null
      try {
        const r = await asaas(chavePai(), 'GET', `/pix/addressKeys/external?type=${encodeURIComponent(tipo)}&key=${encodeURIComponent(chave)}`)
        dono = r?.owner ?? null
        banco = bancoDaChave(r)
      } catch (e) {
        const msg = e instanceof ErroAsaas ? e.message : String(e)
        const que = semConsulta(e instanceof ErroAsaas ? e.status : null, msg)
        if (que === 'nao_achou') return json({ erro: 'Essa chave Pix não foi encontrada. Confira se digitou certo e se ela está ativa no seu banco.' }, 404)
        if (que === 'tente') return json({ erro: `Não deu para consultar a chave agora. Tente de novo em instantes. (${msg})` }, 502)
        const { error: eA } = await propor('analise')
        if (eA) return json({ erro: eA.message }, 500)
        return json({ ok: true, analise: true })
      }
      if (!dono?.name && !dono?.cpfCnpj) {
        const { error: eA } = await propor('analise')
        if (eA) return json({ erro: eA.message }, 500)
        return json({ ok: true, analise: true })
      }
      const confere = titularConfere(tipo, chave, String(prep.documento), dono?.cpfCnpj)
      const { error: eG } = await propor(confere ? 'conferida' : 'recusada', String(dono?.name ?? ''), String(dono?.cpfCnpj ?? ''))
      if (eG) return json({ erro: eG.message }, 500)
      return json({ ok: true, confere, titular_nome: dono?.name ?? null, titular_doc: dono?.cpfCnpj ?? null, banco })
    }

    if (acao === 'saque_enviar' || acao === 'saque_conferir') {
      const saque = String(corpo.saque ?? '')
      // só a Plataforma lê os dados do saque (a função do banco recusa os outros)
      const { data: q, error: eQ } = await quem.rpc('sinal_saque_dados', { saque })
      if (eQ) return json({ erro: eQ.message }, 403)

      if (acao === 'saque_enviar') {
        if (q.status !== 'solicitado') return json({ erro: 'Este saque já saiu daqui.', status: q.status }, 409)
        if (q.transfer_id) return json({ erro: 'Este saque já tem uma transferência no Asaas. Use Conferir.' }, 409)
        const { data: vez, error: eT } = await quem.rpc('sinal_saque_travar', { saque })
        if (eT) return json({ erro: eT.message }, 500)
        if (vez !== true) return json({ erro: 'Este saque já está sendo enviado. Espere um instante e confira.' }, 409)
        let t
        try { t = await asaas(chavePai(), 'POST', '/transfers', corpoDoSaque(q)) } catch (e) {
          const msg = e instanceof ErroAsaas ? e.message : String(e)
          // não saiu: continua "solicitado", com o motivo à vista da Plataforma (dá para tentar de novo ou pagar por fora)
          await quem.rpc('sinal_saque_resolver', { saque, novo_status: 'solicitado', erro_: msg })
          return json({ erro: `O Asaas não aceitou a transferência: ${msg}` }, 502)
        }
        const st = situacaoDoSaque(t?.status)
        // 420: "pago" só entra com a chave de serviço, e só daqui (o Asaas acabou de dizer que a transferência saiu)
        await (st === 'pago' ? servico : quem).rpc('sinal_saque_resolver', { saque, novo_status: st, transfer: String(t?.id ?? ''), erro_: st === 'falhou' ? String(t?.failReason ?? t?.status ?? 'falhou') : null })
        return json({ ok: true, status: st, transfer_id: t?.id ?? null, asaas: t?.status ?? null })
      }

      if (!q.transfer_id) return json({ ok: true, status: q.status, sem_transferencia: true })
      const t = await asaas(chavePai(), 'GET', `/transfers/${encodeURIComponent(String(q.transfer_id))}`)
      const st = situacaoDoSaque(t?.status)
      if (st !== q.status) {
        const { error: eR } = await (st === 'pago' ? servico : quem).rpc('sinal_saque_resolver', { saque, novo_status: st, erro_: st === 'falhou' ? String(t?.failReason ?? t?.status ?? 'falhou') : null })
        if (eR) return json({ erro: eR.message }, 500)
      }
      return json({ ok: true, status: st, asaas: t?.status ?? null })
    }

    return json({ erro: 'ação desconhecida' }, 400)
  } catch (e) {
    const msg = e instanceof ErroAsaas ? e.message : String(e)
    return json({ erro: msg }, e instanceof ErroAsaas && e.status < 500 ? 400 : 502)
  }
})
