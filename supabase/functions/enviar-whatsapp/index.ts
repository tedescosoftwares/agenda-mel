// Drena a fila de saída.
//
// Puxa um lote de mensagens que já podem sair, manda pelo canal de cada
// salão, e escreve o resultado de volta. Roda de dois jeitos:
//
//   • pelo pg_cron, de minuto em minuto (chutar_fila(), migração 052)
//   • na unha:  curl -X POST .../functions/v1/enviar-whatsapp \
//                    -H "Authorization: Bearer $SERVICE_ROLE_KEY"
//
// É idempotente por construção: puxar_da_fila() marca as linhas como
// 'enviando' na mesma transação em que as devolve, com skip locked, e
// duas execuções ao mesmo tempo nunca pegam a mesma mensagem.

import { clienteDoChamador, naoAutorizado, semPermissao } from '../_shared/porteiro.ts'
import { enviarPor } from '../_shared/canais.ts'
import { remetenteDaMimo } from '../_shared/remetente_mimo.ts'

const LOTE = 20

Deno.serve(async (req) => {
  // só quem tem a chave de serviço drena a fila (ver _shared/porteiro.ts)
  const db = clienteDoChamador(req)
  if (!db) return naoAutorizado()

  // Pedido de horário com prazo vencido vira resolvido aqui também.
  // rodar_rotinas() (052) faz isso a cada 5 min; aqui é a cada minuto,
  // e custa nada. Deixar a cliente esperando resposta de um prazo que
  // já passou é o pior dos mundos. A falha não derruba o envio.
  try {
    const { data: vencidos } = await db.rpc('resolver_aceites_vencidos')
    if (vencidos) console.log(`aceites vencidos resolvidos: ${vencidos}`)
  } catch (e) {
    console.error('falha ao resolver aceites vencidos', e)
  }

  const { data: fila, error } = await db.rpc('puxar_da_fila', { quantas: LOTE })
  if (semPermissao(error)) return naoAutorizado(error?.message)
  if (error) {
    return new Response(JSON.stringify({ erro: error.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  let enviadas = 0
  let falhas = 0

  let pelaReserva = 0
  for (const m of fila ?? []) {
    const envio = {
      telefone: m.telefone,
      titulo: m.titulo,
      corpo: m.corpo,
      botoes: m.botoes,
      estilo: m.estilo_botao,
      identificador: m.identificador,
    }
    let r = await enviarPor(m.canal, envio)
    // 3.95.1 (236): o WhatsApp é o do salão; o da MIMO é só a reserva. Se o do salão não mandou (celular sem internet,
    // desconectado), tenta pelo nosso, para o aviso não se perder até ele reconectar.
    if (!r.ok && m.reserva && m.canal === 'evolution') {
      const ruim = r.erro
      r = await enviarPor('evolution', { ...envio, identificador: m.reserva })
      if (r.ok) { pelaReserva++; console.log(`pela reserva (${m.identificador} falhou: ${ruim})`) }
    }

    if (r.ok) {
      await db.rpc('confirmar_envio', { mensagem_id: m.id, id_provedor: r.providerId })
      enviadas++
    } else {
      falhas++
      // erro que não melhora tentando de novo desiste na hora;
      // o resto volta para a fila com espera crescente
      const fn = r.permanente ? 'falhar_de_vez' : 'devolver_para_fila'
      await db.rpc(fn, { mensagem_id: m.id, motivo: r.erro })
    }

    // ninguém dispara 20 mensagens no mesmo segundo sem parecer robô
    await new Promise((r) => setTimeout(r, 900))
  }

  // 5.93.0 (migração 398): os avisos de mensalidade da MIMO para as donas, numa fila à parte. Saem pelo número
  // comercial da MIMO (ou o da casa) e só se ele estiver conectado; desconectado, esperam. Nada aqui derruba a fila
  // dos salões: sem a migração, ou com a chave desligada na Plataforma, não há o que puxar.
  let cobrancas = 0
  try {
    const { data: avisos } = await db.rpc('cobranca_whats_puxar', { quantas: 10 })
    if (avisos?.length) {
      // 5.122 (429): comercial, casa (a escolhida na Plataforma) e, se nenhum dos dois estiver de pé, qualquer outro
      // número da MIMO conectado. Só espera quando não há nenhum. O banco guarda por qual instância saiu, para a
      // resposta da dona ser reconhecida (cobranca_whats_resposta, no webhook).
      const { data: casaDoBanco } = await db.rpc('instancia_da_casa').then((x) => x, () => ({ data: null }))
      const rem = await remetenteDaMimo(async () => (await db.from('comercial_config').select('numero, instancia').eq('id', 1).maybeSingle()).data, (casaDoBanco as string | null) ?? null)
      // banco ainda sem a 429 não conhece instancia_: anota do jeito antigo (o aviso saiu; não pode ficar como "enviando")
      const anotar = async (args: Record<string, unknown>) => {
        const { error } = await db.rpc('cobranca_whats_resultado', args)
        if (error && 'instancia_' in args) { const { instancia_: _fora, ...sem } = args; await db.rpc('cobranca_whats_resultado', sem) }
      }
      for (const a of avisos) {
        if (!rem) { await db.rpc('cobranca_whats_resultado', { mensagem: a.id, resultado: 'esperar', erro_: 'nenhum número da MIMO conectado' }); continue }
        const r = await enviarPor('evolution', { telefone: a.telefone, corpo: a.corpo, identificador: rem.instancia })
        if (r.ok) { cobrancas++; await anotar({ mensagem: a.id, resultado: 'enviado', remetente_: rem.nome, instancia_: rem.instancia }) }
        else await db.rpc('cobranca_whats_resultado', { mensagem: a.id, resultado: 'falhou', remetente_: rem.nome, erro_: r.erro, de_vez: r.permanente === true })
        await new Promise((ok) => setTimeout(ok, 900))
      }
    }
  } catch (e) {
    console.error('falha nos avisos de mensalidade', e)
  }

  return new Response(
    JSON.stringify({ puxadas: fila?.length ?? 0, enviadas, falhas, pela_reserva: pelaReserva, avisos_de_mensalidade: cobrancas }),
    { headers: { 'Content-Type': 'application/json' } },
  )
})
