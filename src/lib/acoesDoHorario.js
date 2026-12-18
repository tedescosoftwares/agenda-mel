import { supabase } from './supabase'
import { formatarCents } from './indicacao'
import { valorDoSinal } from './pagamento'

// 4.0: as ações sobre um horário, num lugar só (o quadro da Agenda no computador, a lista do celular e a folha de
// ações). As mesmas regras da AgendaDia: concluir oferece o crédito de indicação; não veio e cancelar pedem
// confirmação; pedido pendente passa pela casa_decide (avisa a cliente e completa a troca); remarcar usa a
// mover_horario (cancela o antigo e avisa o novo). Cada uma devolve { ok, erro } — ok false sem erro é "desistiu".
// O horário pode vir da pdv_dia (cliente, price_cents) ou da tabela crua (profiles.full_name, services.price).

const nome = (a) => a.cliente || a.profiles?.full_name || a.guest_name || 'A cliente'
const hora = (a) => String(a.start_time ?? '').slice(0, 5)
const precoCents = (a) => (a.price_cents != null ? Number(a.price_cents) : Math.round(Number(a.services?.price ?? 0) * 100))
const desistiu = { ok: false }

// 4.43 (migração 275): serviço "a combinar". Sem valor = preço zero e sem comanda fechada; "falta valor" é o concluído
// assim que não foi marcado como cortesia. O texto troca o "R$ 0,00" por "a combinar" (ou "cortesia", ou "sem valor").
export const temValor = (a) => precoCents(a) > 0 || Boolean(a.comanda_id)
export const faltaValor = (a) => a.status === 'concluido' && !temValor(a) && !a.cortesia
export const textoDoValor = (a, formatar = formatarCents) => (precoCents(a) > 0 ? formatar(precoCents(a)) : a.cortesia ? 'cortesia' : a.status === 'concluido' ? 'sem valor' : 'a combinar')
const SEM_275 = 'Para informar o valor, o banco precisa da atualização 275 (opção B do .bat).'
const semFuncao = (e) => e?.code === 'PGRST202' || /schema cache|could not find the function/i.test(e?.message ?? '')

// o serviço varia ("a partir de")? vem na linha quando a tela já trouxe; senão, uma consulta curta
async function variaComOCabelo(a) {
  if (a.a_partir != null) return Boolean(a.a_partir)
  if (a.services?.a_partir != null) return Boolean(a.services.a_partir)
  const sid = a.service_id ?? a.itens?.[0]?.service_id
  if (!sid) return false
  try { const { data } = await supabase.from('services').select('a_partir').eq('id', sid).maybeSingle(); return Boolean(data?.a_partir) } catch { return false }
}

// pergunta "quanto ficou?" e grava. Devolve { ok, erro } como as outras; { ok: true, depois: true } quando ficou para depois.
export async function informarValor(a, pedirValor, { concluindo = false, corrigindo = false } = {}) {
  if (!pedirValor) return { ok: true, depois: true }
  const preco = precoCents(a), nomeServico = a.servico || a.service_name || a.services?.name || 'Esse serviço'
  const r = await pedirValor({
    titulo: concluindo ? 'Quanto ficou?' : corrigindo ? 'Corrigir o valor' : 'Informar o valor',
    texto: corrigindo ? `${nomeServico} de ${nome(a)} está registrado ${a.cortesia ? 'como cortesia' : `com ${formatarCents(preco)}`}. Qual foi o valor cobrado? O faturamento do dia acompanha a correção.`
      : preco > 0 ? `${nomeServico} é a partir de ${formatarCents(preco)}. Confirme ou acerte o valor cobrado de ${nome(a)}.` : `${nomeServico} está como "a combinar". Qual foi o valor cobrado de ${nome(a)}?`,
    sugestaoCents: preco, minimoCents: Number(a.pago_cents ?? 0), ok: concluindo ? 'Concluir' : 'Salvar', semDepois: !concluindo,
  })
  if (!r) return desistiu
  if (r.depois) return { ok: true, depois: true }
  if (r.cents === preco && !a.cortesia) return { ok: true, cents: preco }
  const { error } = await supabase.rpc('informar_valor', r.cortesia ? { appt: a.id, cortesia_: true } : { appt: a.id, valor_cents: r.cents })
  if (error) return { ok: false, erro: semFuncao(error) ? SEM_275 : error.message }
  return { ok: true, cents: r.cortesia ? 0 : r.cents, cortesia: Boolean(r.cortesia) }
}
// antes de concluir: só pergunta quando o serviço é a combinar ou "a partir de" (e ainda não foi fechado no caixa)
export async function valorAoConcluir(a, pedirValor) {
  if (!pedirValor || a.comanda_id || a.cortesia) return { ok: true }
  if (precoCents(a) > 0 && !(await variaComOCabelo(a))) return { ok: true }
  return informarValor(a, pedirValor, { concluindo: true })
}
const falhou = (e) => ({ ok: false, erro: e?.message ?? String(e) })

// o horário marcado, no fuso do aparelho (dia + start_time, sem Z)
export const inicioDe = (a, dia) => new Date(`${dia ?? a.date}T${String(a.start_time).slice(0, 8)}`).getTime()
export const fimDe = (a, dia) => new Date(`${dia ?? a.date}T${String(a.end_time).slice(0, 8)}`).getTime()
// "Concluir" só depois que o horário começou (o banco também recusa antes)
export const jaComecou = (a, dia, agora = Date.now()) => agora >= inicioDe(a, dia)
// "Não veio" só depois do horário + a tolerância
export const passouDaTolerancia = (a, dia, toleranciaMin = 15, agora = Date.now()) => agora > inicioDe(a, dia) + toleranciaMin * 60000
export const atendendoAgora = (a, dia, agora = Date.now()) => a.status === 'confirmado' && agora >= inicioDe(a, dia) && agora < fimDe(a, dia)
export const ativo = (a) => a.status === 'pendente' || a.status === 'confirmado'

export async function concluirHorario(a0, confirmar, pedirValor) {
  try {
    let a = a0
    const v = await valorAoConcluir(a, pedirValor)
    if (!v.ok) return v
    if (v.cents != null) a = { ...a, price_cents: v.cents }
    if (a.client_id && !v.cortesia) {
      const { data: saldo } = await supabase.rpc('saldo_creditos', { cliente: a.client_id })
      if (Number(saldo) > 0) {
        const preco = precoCents(a)
        const maximo = Math.min(Number(saldo), preco || Number(saldo))
        const usar = await confirmar({
          titulo: 'Ela tem crédito',
          texto: `${nome(a)} tem ${formatarCents(Number(saldo))} de crédito. Abater ${formatarCents(maximo)} neste atendimento?`,
          ok: 'Abater', cancelar: 'Cobrar tudo',
        })
        if (usar) {
          const { error } = await supabase.rpc('usar_credito', { appt_id: a.id, valor_cents: maximo })
          if (error) return { ok: false, erro: 'Erro ao abater o crédito: ' + error.message }
        }
      }
    }
    const { error } = await supabase.from('appointments').update({ status: 'concluido' }).eq('id', a.id)
    return error ? falhou(error) : { ok: true }
  } catch (e) { return falhou(e) }
}

export async function marcarFalta(a, confirmar) {
  const ok = await confirmar({
    titulo: 'Ela não veio?',
    texto: `Marcar que ${nome(a)} não veio? O horário volta a ficar livre e quem está na lista de espera é avisada.`,
    ok: 'Marcar falta', perigo: true,
  })
  if (!ok) return desistiu
  const { error } = await supabase.from('appointments').update({ status: 'faltou' }).eq('id', a.id)
  return error ? falhou(error) : { ok: true }
}

export async function cancelarHorario(a, confirmar) {
  const ok = await confirmar({
    titulo: 'Cancelar este horário?',
    texto: `${nome(a)}, às ${hora(a)}. O horário volta a ficar livre e ela é avisada.`,
    ok: 'Cancelar horário', perigo: true,
  })
  if (!ok) return desistiu
  const { error } = await supabase.from('appointments').update({ status: 'cancelado' }).eq('id', a.id)
  return error ? falhou(error) : { ok: true }
}

// a casa decide um pedido pendente: confirma ou recusa (a cliente é avisada; troca completa)
export async function decidirPedido(a, aceitou, confirmar) {
  if (!aceitou) {
    const ok = await confirmar({
      titulo: a.remarca_de ? 'Recusar a troca?' : 'Recusar este pedido?',
      texto: a.remarca_de
        ? `${nome(a)} pediu para trocar para as ${hora(a)}. O horário de antes continua valendo e ela é avisada.`
        : `${nome(a)}, às ${hora(a)}. O horário volta a ficar livre e ela recebe o aviso para escolher outro.`,
      ok: 'Recusar', perigo: true,
    })
    if (!ok) return desistiu
  }
  const { data, error } = await supabase.rpc('casa_decide', { appt: a.id, aceitou })
  if (error) return falhou(error)
  if (data?.ok === false) return { ok: false, erro: data.motivo ? 'Não deu: ' + data.motivo + '.' : 'Não deu para decidir esse pedido.' }
  return { ok: true }
}

// 5.105.2: o atendimento que o sistema concluiu sozinho (ninguém deu baixa e o horário passou) ainda pode virar "não
// veio". Antes isso só existia na tela Fechar o dia, que a dona não tem no menu: na Agenda o cartão
// aparecia como concluído, sem ação nenhuma. `corrigivel` lê quem deu a baixa; o banco (dar_baixa) confere de novo.
// 5.106 (migração 417): o prazo do salão passou de 3 para 30 dias; a equipe da MIMO, no modo master, não tem prazo.
export const PRAZO_DE_CORRECAO_DIAS = 30
// 5.106.1 (418): vale para qualquer concluído sem comanda, também o que a própria casa concluiu por engano. Devolve
// null (não dá) ou { sozinho } (dá; `sozinho` diz se foi o sistema que concluiu, para o texto do aviso).
export async function concluiuSozinho(a, { semPrazo = false, agora = Date.now() } = {}) {
  const { data, error } = await supabase.from('appointments').select('status, baixa_por, date, end_time').eq('id', a.id).maybeSingle()
  if (error || !data || data.status !== 'concluido') return null
  if (!semPrazo && agora - fimDe(data) >= PRAZO_DE_CORRECAO_DIAS * 86400000) return null
  return { sozinho: data.baixa_por === 'sistema' }
}
// 5.106.2: a mesma regra sem consulta, para a folha do celular/Semana e a agenda da profissional (o banco confere de novo)
export const aindaCorrige = (a, dia, { semPrazo = false, agora = Date.now() } = {}) =>
  a.status === 'concluido' && !a.comanda_id && (semPrazo || agora - fimDe(a, dia) < PRAZO_DE_CORRECAO_DIAS * 86400000)
// 5.118: o valor registrado saiu errado (concluiu com R$ 100,00 e cobrou R$ 80,00). O banco sempre deixou acertar
// (informar_valor: concluído sem comanda fechada); faltava o botão, que só aparecia para horário sem valor nenhum.
// Com comanda fechada o valor é o da comanda: aí é estornar no PDV e fechar de novo.
export const podeCorrigirValor = (a, dia, opcoes) => aindaCorrige(a, dia, opcoes) && !faltaValor(a)
export async function naoVeioDepois(a, confirmar) {
  // 5.105.3: a confirmação diz as duas consequências: vira falta e o valor sai do faturamento do dia (que só soma concluídos)
  const valor = precoCents(a) > 0 ? `, ${formatarCents(precoCents(a))},` : ''
  const diaDele = a.date ? ` de ${String(a.date).slice(8, 10)}/${String(a.date).slice(5, 7)}` : ''
  const ok = await confirmar({
    titulo: `Marcar que ${nome(a)} não veio?`,
    texto: `Este atendimento será marcado como falta. O valor dele${valor} deixa de contar no faturamento do dia${diaDele}, e a falta fica registrada na ficha dela.`,
    ok: 'Marcar falta', perigo: true,
  })
  if (!ok) return desistiu
  const { error } = await supabase.rpc('dar_baixa', { appt: a.id, resultado: 'nao_veio' })
  return error ? falhou(error) : { ok: true }
}

// 5.114 (migração 422): pedir o sinal de um horário que já estava marcado. O salão precisa estar cobrando pelo Pix
// pelo app; a cliente precisa ter conta (sem conta ela não paga pelo app). O horário não é cancelado se ela não pagar.
const _pix = {}
export async function pixDoSalao(salaoId) {
  if (!salaoId) return null
  if (_pix[salaoId] && Date.now() - _pix[salaoId].em < 60000) return _pix[salaoId].r
  let r = null
  try { const { data } = await supabase.rpc('pagamento_do_salao', { salao: salaoId }); r = data?.modelo === 'mimo' && data.modo !== 'nao' ? data : null } catch { r = null }
  _pix[salaoId] = { r, em: Date.now() }
  return r
}
export const podePedirSinal = (a) => ativo(a) && !a.comanda_id && Boolean(a.client_id) && !(Number(a.pago_cents ?? 0) > 0) && precoCents(a) > 0
// quando o sinal foi pedido (null = nunca, ou o banco ainda não tem a 422)
export async function sinalPedidoEm(a) {
  try { const { data, error } = await supabase.from('appointments').select('sinal_pedido_em').eq('id', a.id).maybeSingle(); return error ? null : data?.sinal_pedido_em ?? null } catch { return null }
}
export async function pedirSinal(a, confirmar, regras, avisar) {
  const valor = valorDoSinal(regras, precoCents(a))
  const ok = await confirmar({
    titulo: `Pedir o sinal de ${formatarCents(valor)}?`,
    texto: `${nome(a)} recebe um aviso com o link para pagar por Pix pelo app. O horário continua valendo mesmo se ela não pagar: quem decide é você.`,
    ok: 'Pedir o sinal',
  })
  if (!ok) return desistiu
  const { error } = await supabase.rpc('pedir_sinal', { appt: a.id })
  if (error) return { ok: false, erro: semFuncao(error) ? 'Para pedir o sinal, o banco precisa da atualização 422 (opção B do .bat).' : error.message }
  if (avisar) await avisar({ titulo: 'Sinal pedido', texto: `${nome(a)} foi avisada. Quando ela pagar, o horário aparece como "sinal pago" e o valor entra no seu saldo.` })
  return { ok: true }
}

export async function perdoarFalta(a) {
  const { data, error } = await supabase.rpc('perdoar_falta', { appt_id: a.id })
  if (error) return falhou(error)
  if (data === 'ocupado') return { ok: false, erro: 'O horário já foi ocupado por outra pessoa: não dá para voltar atrás.' }
  return { ok: true }
}

// mover para outro dia, hora ou profissional (o antigo é cancelado). 4.30: quem move escolhe se avisa a cliente e a
// profissional. O "avisar" só vai na chamada quando é falso, para o banco de antes da 271 continuar aceitando.
export const SEM_271 = 'Para mover sem avisar, o banco precisa da atualização 271 (opção B do .bat). Nada foi movido.'
export const pedeAviso = { rotulo: 'Avisar a cliente e a profissional', nota: 'Desmarque se foi só um acerto e ninguém precisa receber notificação.' }
export async function moverNoBanco(a, { dia, hora: novaHora, prof, avisar = true }) {
  const r = await supabase.rpc('mover_horario', { appt: a.id, nova_data: dia, nova_hora: novaHora, nova_prof: prof, ...(avisar ? {} : { avisar: false }) })
  if (r.error && !avisar && (r.error.code === 'PGRST202' || /avisar|schema cache|does not exist/i.test(r.error.message ?? ''))) return { data: null, error: { message: SEM_271 } }
  return r
}
export async function remarcarHorario(a, { dia, hora: novaHora, prof, avisar = true }) {
  const { data, error } = await moverNoBanco(a, { dia, hora: novaHora, prof, avisar })
  if (error) return falhou(error)
  if (data && data.ok === false) {
    return { ok: false, erro: data.motivo === 'ocupado' ? 'Esse horário já está ocupado.' : data.motivo === 'nao_faz' ? `${data.profissional ?? 'Essa profissional'} não faz esse serviço.` : 'Não deu para mover.' }
  }
  return { ok: true }
}

// o link do WhatsApp da cliente (null sem telefone)
export function zapDaCliente(a) {
  const d = String(a.telefone ?? a.profiles?.phone ?? a.guest_phone ?? '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '')
  return d.length >= 10 ? `https://wa.me/55${d}` : null
}
