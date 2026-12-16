// O Asaas avisa: cobrança paga, estornada, apagada; subconta aprovada.
//
// Público (deploy com --no-verify-jwt). A porta é o token no header
// asaas-access-token, o mesmo ASAAS_WEBHOOK_TOKEN cadastrado no webhook
// de cada subconta. E antes de dar baixa a gente confere a cobrança na
// API com a chave da subconta: o POST sozinho não vale como prova.
//
// Sempre responde 200 para o que entende ou ignora; erro de verdade
// (banco fora) responde 500 e o Asaas tenta de novo.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { obterCobranca, situacaoCobrancaMimo, situacaoDaSubconta, AMBIENTE, PAGO, ESTORNADA, json } from '../_shared/asaas.ts'
import { situacaoDoSaque } from '../_shared/sinal_pix.ts'

const servico = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false } })

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: true })
  const esperado = Deno.env.get('ASAAS_WEBHOOK_TOKEN') ?? ''
  const recebido = req.headers.get('asaas-access-token') ?? ''
  if (!esperado || recebido !== esperado) return json({ erro: 'token' }, 401)

  // deno-lint-ignore no-explicit-any
  let ev: any = null
  try { ev = await req.json() } catch { return json({ ok: true, ignorado: 'corpo' }) }
  const tipo = String(ev?.event ?? '')

  if (tipo.startsWith('PAYMENT_')) {
    const pay = ev.payment ?? {}
    const ref = String(pay.externalReference ?? '')
    const cobranca = String(pay.id ?? '')
    // a mensalidade da MIMO (128): cobrada na conta-pai, referência mimo:<id>
    if (ref.startsWith('mimo:')) {
      const id = ref.slice(5)
      const { data: linha } = await servico.from('cobrancas_mimo').select('id, status, metodo, cobranca_id').eq('id', id).maybeSingle()
      if (!linha) return json({ ok: true, ignorado: 'cobrança da MIMO desconhecida' })
      // confere na fonte: o POST sozinho não vale como prova. 3.94: apagada no Asaas (deleted ou 404) também conta
      let sit
      try { sit = await situacaoCobrancaMimo(cobranca) } catch (e) { return json({ erro: 'não deu para conferir: ' + String(e) }, 500) }
      const st = sit.status
      if (PAGO.has(st) && (st !== 'RECEIVED_IN_CASH' || AMBIENTE !== 'producao')) {
        const quando = sit.real?.paymentDate ? new Date(sit.real.paymentDate + 'T12:00:00-03:00').toISOString() : new Date().toISOString()
        const { data: r, error } = await servico.rpc('cobranca_mimo_confirmar', { cobranca: linha.id, cobranca_asaas: cobranca, quando })
        if (error) return json({ erro: error.message }, 500)
        return json({ ok: true, mimo: r })
      }
      // uma cobrança velha desta linha (trocada por outra no Asaas) que não foi paga: o evento é dela, não mexe
      // (paga, ela vale acima: dinheiro recebido é sempre creditado)
      if (linha.cobranca_id && cobranca && linha.cobranca_id !== cobranca) return json({ ok: true, ignorado: 'cobrança substituída' })
      // apagada no Asaas (por lá ou por nós) ou estornada: cancelada no painel. Vencida (OVERDUE) não: o Pix ainda
      // pode ser pago até o prazo da MIMO, e quem cancela no fim do prazo é a assinatura-cuidar.
      if ((sit.apagada || ESTORNADA.has(st)) && linha.status !== 'pago') {
        const { error } = await servico.rpc('cobranca_mimo_atualizar', { cobranca: linha.id, dados: { status: 'cancelado', erro: sit.apagada ? 'apagada no Asaas' : 'não vai ser paga (' + st + ')' } })
        if (error) return json({ erro: error.message }, 500)
        return json({ ok: true, mimo: 'cancelada' })
      }
      return json({ ok: true, mimo: st })
    }
    // 3.99 (248): respostas extras da assistente, cobradas na conta-pai, referência respostas:<id>
    // 5.97.0 (migração 402): o sinal recebido pela MIMO (cobrança na conta da MIMO, ref "sinal:<pagamento>")
    if (ref.startsWith('sinal:')) {
      const id = ref.slice('sinal:'.length)
      const { data: linha } = await servico.from('pagamentos').select('id, status, cobranca_id, modelo').eq('id', id).maybeSingle()
      if (!linha || linha.modelo !== 'mimo') return json({ ok: true, ignorado: 'sinal desconhecido' })
      let sit
      try { sit = await situacaoCobrancaMimo(cobranca) } catch (e) { return json({ erro: 'não deu para conferir: ' + String(e) }, 500) }
      const st = sit.status
      if (PAGO.has(st) && (st !== 'RECEIVED_IN_CASH' || AMBIENTE !== 'producao')) {
        const liquido = sit.real?.netValue != null ? Math.round(Number(sit.real.netValue) * 100) : null
        const quando = sit.real?.paymentDate ? new Date(sit.real.paymentDate + 'T12:00:00-03:00').toISOString() : new Date().toISOString()
        const { data: r, error } = await servico.rpc('confirmar_pagamento', { pagamento: linha.id, cobranca, liquido, quando })
        if (error) return json({ erro: error.message }, 500)
        return json({ ok: true, sinal: r })
      }
      // a MIMO devolveu o Pix (contestação, engano): sai do saldo do salão
      if (ESTORNADA.has(st)) {
        await servico.from('pagamentos').update({ status: 'estornado', estornado_em: new Date().toISOString(), baixa_no_provedor_em: new Date().toISOString(), atualizado_em: new Date().toISOString() })
          .eq('id', linha.id).in('status', ['pago', 'estorno_pendente'])
        return json({ ok: true, sinal: 'estornado' })
      }
      if (sit.apagada || tipo === 'PAYMENT_OVERDUE') {
        await servico.from('pagamentos').update({ status: linha.status === 'aguardando' ? 'cancelado' : linha.status, baixa_no_provedor_em: new Date().toISOString(), atualizado_em: new Date().toISOString() }).eq('id', linha.id)
        return json({ ok: true, sinal: 'baixado' })
      }
      return json({ ok: true, sinal: st })
    }
    if (ref.startsWith('respostas:')) {
      const id = ref.slice('respostas:'.length)
      const { data: linha } = await servico.from('respostas_compras').select('id, status, cobranca_id').eq('id', id).maybeSingle()
      if (!linha) return json({ ok: true, ignorado: 'compra de respostas desconhecida' })
      // confere na fonte: o POST sozinho não vale como prova
      let sit
      try { sit = await situacaoCobrancaMimo(cobranca) } catch (e) { return json({ erro: 'não deu para conferir: ' + String(e) }, 500) }
      const st = sit.status
      if (PAGO.has(st) && (st !== 'RECEIVED_IN_CASH' || AMBIENTE !== 'producao')) {
        const quando = sit.real?.paymentDate ? new Date(sit.real.paymentDate + 'T12:00:00-03:00').toISOString() : new Date().toISOString()
        const { data: r, error } = await servico.rpc('respostas_compra_paga', { compra: linha.id, cobranca_asaas: cobranca, quando })
        if (error) return json({ erro: error.message }, 500)
        return json({ ok: true, respostas: r })
      }
      if ((sit.apagada || ESTORNADA.has(st)) && linha.status === 'aguardando' && (!linha.cobranca_id || linha.cobranca_id === cobranca)) {
        const { error } = await servico.rpc('respostas_compra_cancelar', { compra: linha.id, motivo: sit.apagada ? 'apagada no Asaas' : 'não vai ser paga (' + st + ')' })
        if (error) return json({ erro: error.message }, 500)
        return json({ ok: true, respostas: 'cancelada' })
      }
      return json({ ok: true, respostas: st })
    }
    // 4.10 (265): agendas a mais do plano, cobradas na conta-pai, referência agendas:<id>
    if (ref.startsWith('agendas:')) {
      const id = ref.slice('agendas:'.length)
      const { data: linha } = await servico.from('agendas_compras').select('id, status, cobranca_id').eq('id', id).maybeSingle()
      if (!linha) return json({ ok: true, ignorado: 'compra de agendas desconhecida' })
      // confere na fonte: o POST sozinho não vale como prova
      let sit
      try { sit = await situacaoCobrancaMimo(cobranca) } catch (e) { return json({ erro: 'não deu para conferir: ' + String(e) }, 500) }
      const st = sit.status
      if (PAGO.has(st) && (st !== 'RECEIVED_IN_CASH' || AMBIENTE !== 'producao')) {
        const quando = sit.real?.paymentDate ? new Date(sit.real.paymentDate + 'T12:00:00-03:00').toISOString() : new Date().toISOString()
        const { data: r, error } = await servico.rpc('agendas_compra_paga', { compra: linha.id, cobranca_asaas: cobranca, quando })
        if (error) return json({ erro: error.message }, 500)
        return json({ ok: true, agendas: r })
      }
      if ((sit.apagada || ESTORNADA.has(st)) && linha.status === 'aguardando' && (!linha.cobranca_id || linha.cobranca_id === cobranca)) {
        const { error } = await servico.rpc('agendas_compra_cancelar', { compra: linha.id, motivo: sit.apagada ? 'apagada no Asaas' : 'não vai ser paga (' + st + ')' })
        if (error) return json({ erro: error.message }, 500)
        return json({ ok: true, agendas: 'cancelada' })
      }
      return json({ ok: true, agendas: st })
    }
    // a nossa linha: pela referência (o id do pagamento) ou pelo id da cobrança
    let linha = null
    if (/^[0-9a-f-]{36}$/i.test(ref)) {
      const { data } = await servico.from('pagamentos').select('id, salon_id, status, valor_cents').eq('id', ref).maybeSingle()
      linha = data
    }
    if (!linha && cobranca) {
      const { data } = await servico.from('pagamentos').select('id, salon_id, status, valor_cents').eq('cobranca_id', cobranca).maybeSingle()
      linha = data
    }
    if (!linha) return json({ ok: true, ignorado: 'cobrança desconhecida' })

    if (tipo === 'PAYMENT_RECEIVED' || tipo === 'PAYMENT_CONFIRMED') {
      // confere na fonte antes de acreditar
      const { data: chaveSub } = await servico.rpc('ler_segredo', { nome: `asaas_sub_${linha.salon_id}` })
      if (!chaveSub) return json({ erro: 'sem chave da subconta' }, 500)
      let real
      try { real = await obterCobranca(String(chaveSub), cobranca) } catch (e) { return json({ erro: 'não deu para conferir: ' + String(e) }, 500) }
      const st = String(real?.status ?? '')
      const valeu = st === 'RECEIVED' || st === 'CONFIRMED' || (AMBIENTE !== 'producao' && st === 'RECEIVED_IN_CASH')
      if (!valeu) return json({ ok: true, ignorado: 'status ' + st })
      const liquido = real?.netValue != null ? Math.round(Number(real.netValue) * 100) : null
      const quando = real?.paymentDate ? new Date(real.paymentDate + 'T12:00:00-03:00').toISOString() : new Date().toISOString()
      const { data: r, error } = await servico.rpc('confirmar_pagamento', { pagamento: linha.id, cobranca, liquido, quando })
      if (error) return json({ erro: error.message }, 500)
      return json({ ok: true, resultado: r })
    }

    if (tipo === 'PAYMENT_REFUNDED') {
      await servico.from('pagamentos').update({ status: 'estornado', estornado_em: new Date().toISOString(), baixa_no_provedor_em: new Date().toISOString(), atualizado_em: new Date().toISOString() })
        .eq('id', linha.id).in('status', ['pago', 'estorno_pendente', 'retido'])
      return json({ ok: true })
    }

    if (tipo === 'PAYMENT_DELETED' || tipo === 'PAYMENT_OVERDUE') {
      await servico.from('pagamentos').update({ status: linha.status === 'aguardando' ? 'cancelado' : linha.status, baixa_no_provedor_em: new Date().toISOString(), atualizado_em: new Date().toISOString() })
        .eq('id', linha.id)
      return json({ ok: true })
    }
    return json({ ok: true, ignorado: tipo })
  }

  // Pix Automático (128/130): a autorização ativou = o primeiro mês foi pago; recusou/expirou = morreu
  // 5.97.0 (migração 402): a transferência do saque do salão foi paga, falhou ou foi cancelada no Asaas
  if (tipo.startsWith('TRANSFER_')) {
    const tr = ev.transfer ?? {}
    const ref = String(tr.externalReference ?? '')
    const idTr = String(tr.id ?? '')
    let saque: string | null = ref.startsWith('saque:') ? ref.slice('saque:'.length) : null
    if (!saque && idTr) saque = (await servico.from('sinal_saques').select('id').eq('transfer_id', idTr).maybeSingle()).data?.id ?? null
    if (!saque || !/^[0-9a-f-]{36}$/i.test(saque)) return json({ ok: true, ignorado: 'transferência que não é saque' })
    const st = situacaoDoSaque(tr.status)
    const { error } = await servico.rpc('sinal_saque_resolver', { saque, novo_status: st, transfer: idTr || null, erro_: st === 'falhou' ? String(tr.failReason ?? tr.status ?? 'falhou') : null })
    if (error) return json({ erro: error.message }, 500)
    return json({ ok: true, saque: st })
  }

  if (tipo.startsWith('PIX_AUTOMATIC_RECURRING_AUTHORIZATION_')) {
    const aut = ev.authorization ?? {}
    const id = String(aut.id ?? '')
    if (!id) return json({ ok: true, ignorado: 'sem autorização' })
    const { data: a } = await servico.from('assinaturas').select('salon_id').eq('autorizacao_id', id).maybeSingle()
    if (!a) return json({ ok: true, ignorado: 'autorização desconhecida' })
    const status = String(aut.status ?? (tipo.endsWith('ACTIVATED') ? 'ACTIVE' : tipo.endsWith('CANCELLED') ? 'CANCELLED' : tipo.endsWith('REFUSED') ? 'REFUSED' : tipo.endsWith('EXPIRED') ? 'EXPIRED' : 'CREATED'))
    await servico.from('assinaturas').update({ autorizacao_status: status, atualizado_em: new Date().toISOString() }).eq('salon_id', a.salon_id)
    const { data: cob } = await servico.from('cobrancas_mimo').select('id').eq('salon_id', a.salon_id).eq('metodo', 'pix_automatico').eq('tipo', 'avista').eq('status', 'aguardando').order('criado_em', { ascending: false }).limit(1).maybeSingle()
    if (cob && status === 'ACTIVE') {
      const { data: r, error } = await servico.rpc('cobranca_mimo_confirmar', { cobranca: cob.id, cobranca_asaas: null, quando: new Date().toISOString() })
      if (error) return json({ erro: error.message }, 500)
      return json({ ok: true, mimo: r })
    }
    if (cob && /CANCELLED|REFUSED|EXPIRED/.test(status)) await servico.rpc('cobranca_mimo_atualizar', { cobranca: cob.id, dados: { status: 'expirado', erro: 'autorização ' + status } })
    return json({ ok: true, autorizacao: status })
  }

  if (tipo.startsWith('ACCOUNT_STATUS_')) {
    // a subconta mudou de situação: relê tudo com a chave dela
    const contaId = String(ev.account?.id ?? ev.accountStatus?.id ?? '')
    if (!contaId) return json({ ok: true, ignorado: 'sem conta' })
    const { data: c } = await servico.from('contas_de_recebimento').select('salon_id').eq('conta_id', contaId).maybeSingle()
    if (!c) return json({ ok: true, ignorado: 'conta desconhecida' })
    const { data: chaveSub } = await servico.rpc('ler_segredo', { nome: `asaas_sub_${c.salon_id}` })
    if (!chaveSub) return json({ ok: true, ignorado: 'sem chave' })
    try {
      const situ = await situacaoDaSubconta(String(chaveSub))
      await servico.from('contas_de_recebimento').update({ status: situ.status, situacao: situ.situacao, documentos: situ.documentos, atualizado_em: new Date().toISOString() }).eq('salon_id', c.salon_id)
    } catch (e) { return json({ erro: String(e) }, 500) }
    return json({ ok: true })
  }

  return json({ ok: true, ignorado: tipo })
})
