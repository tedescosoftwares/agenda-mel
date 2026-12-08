// 5.21: o motor do laboratório da Academia. Roda uma conversa fictícia do começo ao fim e devolve o que aconteceu.
//
//   tipo 'venda'  cliente simulada × Copiloto comercial (função disparo, ação copiloto_simular)
//   tipo 'clara'  cliente simulada × Clara, a implantação (função guia-whats, ação simular_onboarding em modo de
//                 teste: nada sai por WhatsApp, a ficha é de teste e não vira salão)
//
// A cliente pode ser uma IA (o cenário descreve o papel) ou um ROTEIRO: a lista de falas dela, na ordem. Com roteiro
// a cliente não gasta IA e a execução é repetível, que é o que serve para conferir se um defeito foi corrigido.
import { supabase, isDemo } from './supabase'
import { chamar } from './pagamento'
import { disparo } from './disparo'
import { checarConversa, contar, temLaco } from './labChecagens'

export const MODELOS = [['claude-haiku-5-5', 'Haiku 5.5'], ['claude-sonnet-5-5', 'Sonnet 5.5'], ['claude-opus-5-5', 'Opus 5.5']]
export const ESTILOS = [['curta', 'Curtas, como no WhatsApp'], ['natural', 'Naturais, 1 a 2 frases'], ['detalhada', 'Detalhadas']]
export const TIPOS = { venda: 'Venda (Copiloto)', clara: 'Implantação (Clara)' }
export const CONFIG_PADRAO = { modelo: 'claude-haiku-5-5', modeloCliente: 'claude-haiku-5-5', modeloAvaliador: 'claude-sonnet-5-5', estiloCliente: 'curta', persona: '', supervisor: true, motor: 'v7', avaliar: false, limiteVenda: 6, limiteClara: 45 }
const sessaoNova = () => Math.random().toString(36).slice(2, 10)
const idNovo = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${sessaoNova()}`)
// o simulador de cliente exige papéis alternados e no máximo 24 mensagens: manda o fim da conversa, já juntado
function paraCliente(conversa) {
  const juntas = []
  for (const m of conversa) { const u = juntas.at(-1); if (u && u.de === m.de) u.texto = (u.texto + '\n' + m.texto).slice(0, 1900); else juntas.push({ de: m.de, texto: String(m.texto).slice(0, 1900) }) }
  let corte = juntas.slice(-20)
  if (corte[0]?.de === 'cliente' && corte.length > 1) corte = corte.slice(1)
  return corte
}

// ---------- uma execução ----------
// aoTurno(conversa, info) é chamado a cada fala; deveParar() interrompe. Devolve o registro completo da execução.
export async function executar({ cenario, config = {}, revisao, aoTurno, deveParar = () => false, lote = null }) {
  const cfg = { ...CONFIG_PADRAO, ...config }
  const tipo = cenario.tipo === 'clara' ? 'clara' : 'venda'
  const roteiro = Array.isArray(cenario.roteiro) ? cenario.roteiro.map((x) => String(x ?? '').trim()).filter(Boolean) : []
  const inicio = Date.now()
  const conversa = []; const diagnosticos = []; let fim = ''; let erro = ''; let memoria = null; let chamadasIa = 0
  const dizer = (de, texto) => { conversa.push({ de, texto }); aoTurno?.([...conversa], { de, tipo }) }
  const base = { cenario: cenario.descricao, modelo: cfg.modelo, modeloCliente: cfg.modeloCliente, estiloCliente: cfg.estiloCliente, persona: cfg.persona, supervisor: cfg.supervisor, motor: cfg.motor, revisao }
  const sessao = sessaoNova()
  let passoRoteiro = 0
  const falaDaCliente = async () => {
    if (roteiro.length) return passoRoteiro < roteiro.length ? { texto: roteiro[passoRoteiro++], situacao: 'continuar' } : { texto: '', situacao: 'fim-roteiro' }
    chamadasIa++
    if (isDemo) return demoCliente(conversa, tipo)
    return disparo('copiloto_simular', { ...base, modo: 'cliente', conversa: paraCliente(conversa) })
  }
  try {
    if (tipo === 'venda') {
      const limite = Math.max(2, Math.min(12, Number(cfg.limiteVenda) || 6)) * 2
      while (!deveParar()) {
        const vezDaCliente = conversa.at(-1)?.de === 'equipe'
        if (vezDaCliente) {
          const r = await falaDaCliente()
          if (r.situacao === 'fim-roteiro') { fim = 'Roteiro terminou.'; break }
          if (!String(r.texto ?? '').trim()) { fim = 'A cliente simulada não respondeu.'; break }
          dizer('cliente', r.texto)
          if (r.situacao === 'encerrar') {
            if (conversa.length < 24 && !deveParar()) { chamadasIa++; const d = isDemo ? demoVendedora(conversa) : await disparo('copiloto_simular', { ...base, modo: 'vendedora', conversa, memoria }); diagnosticos.push({ modo: 'vendedora', ...d }); if (String(d.texto ?? '').trim()) dizer('equipe', d.texto) }
            fim = 'Cliente simulada encerrou.'; break
          }
        } else {
          chamadasIa += cfg.supervisor ? 2 : 1
          const r = isDemo ? demoVendedora(conversa) : await disparo('copiloto_simular', { ...base, modo: 'vendedora', conversa, memoria })
          diagnosticos.push({ modo: 'vendedora', ...r }); if (r.perfil) memoria = r.perfil
          if (!String(r.texto ?? '').trim()) { fim = 'A vendedora decidiu não responder.'; break }
          dizer('equipe', r.texto)
        }
        if (temLaco(conversa, tipo)) { fim = 'Laço detectado: a mesma resposta três vezes.'; break }
        if (conversa.length >= limite) { fim = 'Limite de turnos atingido.'; break }
      }
    } else {
      const limite = Math.max(6, Math.min(80, Number(cfg.limiteClara) || 45)) * 2
      let fala = roteiro.length ? roteiro[passoRoteiro++] : 'oi'
      while (!deveParar()) {
        dizer('cliente', fala)
        chamadasIa++
        const r = isDemo ? demoClara(conversa) : await chamar('guia-whats', { acao: 'simular_onboarding', clara: true, sessao, texto: fala, contexto: cenario.descricao, profissionais: cenario.profissionais })
        const bolhas = (Array.isArray(r.bolhas) && r.bolhas.length ? r.bolhas : [r.responder]).map((b) => String(b ?? '').trim()).filter(Boolean)
        if (r.erro) { erro = String(r.erro); fim = 'A Clara devolveu um erro.'; break }
        if (!bolhas.length) { fim = r.acao === 'passa' ? 'A Clara não assumiu a conversa.' : 'A Clara não respondeu.'; erro = 'O teste não chegou a rodar.'; break }
        dizer('equipe', bolhas.join('\n\n'))
        if (r.acao === 'link' || r.estado === 'enviado') { fim = 'Chegou ao link de acesso.'; break }
        if (r.estado === 'encerrada') { fim = 'A Clara encerrou o cadastro.'; break }
        if (temLaco(conversa, tipo)) { fim = 'Laço detectado: a mesma resposta três vezes.'; break }
        if (conversa.length >= limite) { fim = 'Limite de turnos atingido.'; break }
        const c = await falaDaCliente()
        if (c.situacao === 'fim-roteiro') { fim = 'Roteiro terminou antes do link de acesso.'; break }
        if (!String(c.texto ?? '').trim() || c.situacao === 'encerrar') { if (String(c.texto ?? '').trim()) dizer('cliente', c.texto); fim = 'Cliente simulada encerrou.'; break }
        fala = c.texto
      }
      if (!isDemo) chamar('guia-whats', { acao: 'reiniciar_onboarding', sessao }).catch(() => {})
    }
    if (!fim) fim = 'Interrompida.'
  } catch (e) { erro = e?.message || 'Falha na execução.'; fim = fim || 'Parou por erro.' }

  // a avaliação por IA é opcional (custa uma chamada grande); as checagens automáticas rodam sempre
  let notas = null; let avaliacao = null
  if (cfg.avaliar && tipo === 'venda' && conversa.length >= 2 && !erro && !deveParar()) {
    try {
      chamadasIa++
      avaliacao = isDemo ? demoAvaliacao() : await disparo('copiloto_simular', { ...base, modeloAvaliador: cfg.modeloAvaliador, modo: 'avaliar', conversa, diagnosticos: diagnosticos.slice(-13), fim })
      notas = Object.fromEntries(['conhecimento', 'naturalidade', 'persuasao', 'descoberta', 'argumentacao'].map((k) => [k, notaDe(avaliacao?.[k])]).filter(([, v]) => v !== null))
    } catch (e) { erro = erro || `Avaliação: ${e?.message || 'falhou'}` }
  }
  const checagens = checarConversa(conversa, { tipo, fim })
  return { id: idNovo(), lote, cenario_id: cenario.id ?? null, cenario_nome: cenario.nome, tipo, config: { ...cfg, comRoteiro: roteiro.length > 0 }, conversa, checagens, ...contar(checagens), notas, avaliacao, fim, erro, turnos: conversa.length, ms: Date.now() - inicio, chamadasIa, criado_em: new Date().toISOString() }
}
// "8 - justificativa" ou "nota 7/10: ..." → 8 / 7
export function notaDe(texto) { const m = /(\d{1,2})(?:[.,]\d)?\s*(?:\/\s*10)?/.exec(String(texto ?? '')); const n = m ? Number(m[1]) : NaN; return Number.isFinite(n) && n >= 0 && n <= 10 ? n : null }
export const mediaDasNotas = (notas) => { const v = Object.values(notas ?? {}).filter((x) => typeof x === 'number'); return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null }

// ---------- cenários e histórico (tabelas da migração 347) ----------
const falta = (e) => /abordagem_cenarios|abordagem_lab|schema cache|does not exist|PGRST20[25]/i.test(`${e?.code ?? ''} ${e?.message ?? ''}`)
const explicar = (e) => new Error(falta(e) ? 'Falta aplicar a migração 347 no banco (opção B).' : (e?.message || 'Não deu certo.'))
export async function listarCenarios() {
  if (isDemo) return DEMO.cenarios
  const { data, error } = await supabase.from('abordagem_cenarios').select('id,nome,tipo,descricao,roteiro,padrao,ativo,atualizado_em').eq('ativo', true).order('tipo').order('nome')
  if (error) throw explicar(error)
  return data ?? []
}
export async function salvarCenario(c) {
  const linha = { nome: String(c.nome ?? '').trim(), tipo: c.tipo === 'clara' ? 'clara' : 'venda', descricao: String(c.descricao ?? '').trim(), roteiro: (c.roteiro ?? []).map((x) => String(x ?? '').trim()).filter(Boolean).slice(0, 120), atualizado_em: new Date().toISOString() }
  if (linha.nome.length < 2) throw new Error('Dê um nome ao cenário.')
  if (linha.descricao.length < 10) throw new Error('Descreva quem é a cliente (pelo menos uma frase).')
  if (isDemo) { const novo = { ...linha, id: c.id ?? idNovo(), ativo: true, padrao: false }; DEMO.cenarios = [...DEMO.cenarios.filter((x) => x.id !== novo.id), novo]; return novo }
  const q = c.id ? supabase.from('abordagem_cenarios').update(linha).eq('id', c.id) : supabase.from('abordagem_cenarios').insert(linha)
  const { data, error } = await q.select().single()
  if (error) throw new Error(error.code === '23505' ? 'Já existe um cenário com esse nome.' : explicar(error).message)
  return data
}
export async function excluirCenario(id) {
  if (isDemo) { DEMO.cenarios = DEMO.cenarios.filter((x) => x.id !== id); return }
  const { error } = await supabase.from('abordagem_cenarios').update({ ativo: false }).eq('id', id)
  if (error) throw explicar(error)
}
export async function guardarExecucao(e) {
  if (isDemo) { DEMO.execucoes = [e, ...DEMO.execucoes]; return e.id }
  const { data, error } = await supabase.rpc('abordagem_lab_guardar', { e: { lote: e.lote, cenario_id: e.cenario_id, cenario_nome: e.cenario_nome, tipo: e.tipo, config: e.config, conversa: e.conversa, checagens: e.checagens, notas: e.notas, fim: e.erro ? `${e.fim} (${e.erro})`.slice(0, 300) : e.fim, ms: e.ms } })
  if (error) throw explicar(error)
  return data
}
export async function listarExecucoes(limite = 120) {
  if (isDemo) return DEMO.execucoes
  const { data, error } = await supabase.from('abordagem_lab_execucoes').select('id,lote,cenario_id,cenario_nome,tipo,config,checagens,notas,fim,turnos,erros,alertas,ms,criado_em').order('criado_em', { ascending: false }).limit(limite)
  if (error) throw explicar(error)
  return data ?? []
}
export async function lerExecucao(id) {
  if (isDemo) return DEMO.execucoes.find((x) => x.id === id) ?? null
  const { data, error } = await supabase.from('abordagem_lab_execucoes').select('*').eq('id', id).maybeSingle()
  if (error) throw explicar(error)
  return data
}
export async function excluirExecucoes(ids) {
  if (isDemo) { DEMO.execucoes = DEMO.execucoes.filter((x) => !ids.includes(x.id)); return }
  const { error } = await supabase.from('abordagem_lab_execucoes').delete().in('id', ids)
  if (error) throw explicar(error)
}

// ---------- roteiro a partir de uma conversa exportada ----------
// Aceita o JSON que o Copiloto exporta ({ mensagens: [{ direcao, texto }] }). Devolve só as falas da cliente, com
// CPF, CNPJ, e-mail e telefone trocados por valores de exemplo: o laboratório não guarda dado pessoal de conversa real.
export function roteiroDeExportacao(json) {
  const msgs = Array.isArray(json?.mensagens) ? json.mensagens : []
  const falas = msgs.filter((m) => m?.direcao === 'cliente' && String(m?.texto ?? '').trim()).map((m) => limparDados(String(m.texto)))
  const inicioClara = msgs.findIndex((m) => m?.direcao !== 'cliente' && /sou a clara/i.test(String(m?.texto ?? '')))
  const daClara = inicioClara >= 0 ? msgs.slice(inicioClara).filter((m) => m?.direcao === 'cliente' && String(m?.texto ?? '').trim()).map((m) => limparDados(String(m.texto))) : []
  return { todas: falas.slice(0, 120), daClara: daClara.slice(0, 120), temClara: inicioClara >= 0, total: msgs.length }
}
export function limparDados(t) {
  return String(t)
    .replace(/\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g, 'cliente.teste@exemplo.com')
    .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, '11.222.333/0001-81')
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '529.982.247-25')
    .replace(/(?:\+?55\s?)?\(?\b[1-9]\d\)?\s?9\s?\d{4}[-\s]?\d{4}\b/g, '(11) 91234-5678')
    .slice(0, 1500)
}

// ---------- demonstração (VITE_DEMO): nada é chamado; serve para ver a tela ----------
const DEMO = {
  cenarios: [
    { id: 'c1', nome: 'Autônoma ocupada', tipo: 'venda', descricao: 'Sou Ana, manicure autônoma, trabalho sozinha, uso caderneta e WhatsApp. Quero entender benefícios e preço.', roteiro: [], padrao: true, ativo: true },
    { id: 'c2', nome: 'Recusa', tipo: 'venda', descricao: 'Sou Beatriz, dona de salão, estou satisfeita com meu sistema. Recuso educadamente; não aceite insistência.', roteiro: [], padrao: true, ativo: true },
    { id: 'c3', nome: 'Sozinha, sem CNPJ, com intervalo', tipo: 'clara', descricao: 'Sou Marina, cabeleireira, atendo sozinha. Não tenho CNPJ. No fim quero receber o link de acesso.', roteiro: ['oi', 'nao tenho cnpj', '529.982.247-25', 'Corte 60 reais 1 hora', 'sim isso', 'link de acesso', 'link de acesso', 'receber meu link'], padrao: true, ativo: true },
    { id: 'c4', nome: 'Salão com equipe, por foto', tipo: 'clara', descricao: 'Sou Débora, dona de um salão com três profissionais e CNPJ. Mando a tabela por foto.', roteiro: [], padrao: true, ativo: true },
  ],
  execucoes: [],
}
const RESUMO_DEMO = '📋 *Sua agenda, até aqui*\n\n💅 *Serviços*\n• 3 anotado(s) · 3 com preço e duração\n\nPrefere conferir os detalhes ou receber seu link de acesso?'
function demoClara(conversa) {
  const n = conversa.filter((m) => m.de === 'cliente').length; const ultima = String(conversa.at(-1)?.texto ?? '').toLowerCase()
  if (/link/.test(ultima) && globalThis.__labDemoLaco) return { bolhas: [RESUMO_DEMO], acao: 'coleta', estado: 'coletando' }
  if (/link/.test(ultima)) return { bolhas: ['Combinado! Vou te passar o acesso.', 'Aqui está o seu link para criar a senha: https://pro.mimo.com.vc/finalizar-cadastro?c=[link enviado]'], acao: 'link', estado: 'enviado' }
  const falas = ['Oi! Sou a Clara, da implantação da MIMO. Para começar: qual é o CNPJ do salão?', 'Sem problema, podemos cadastrar pelo CPF da pessoa responsável. Qual é o seu CPF?', 'Anotado. Agora vamos montar sua agenda! Quais serviços você realiza?', 'Recebi e anotei 1 serviço como rascunho ✅\n\nSó para confirmar: você também realiza os atendimentos?', RESUMO_DEMO]
  return { bolhas: [falas[Math.min(n - 1, falas.length - 1)]], acao: 'coleta', estado: 'coletando' }
}
function demoVendedora(conversa) {
  const n = conversa.filter((m) => m.de === 'equipe').length
  const falas = ['Olá, aqui é a Aylla, da MIMO. Vi a página do seu salão no nosso guia. Posso te contar como a agenda funciona?', 'O plano Pro custa R$ 49,90 por mês e cobre até 3 agendas. Você testa 7 dias, sem cartão.', 'A assistente atende no WhatsApp do seu salão e marca direto na agenda. Quer que eu te encaminhe para começar o teste?', 'Combinado! Fico por aqui se precisar.']
  return { texto: falas[Math.min(n, falas.length - 1)], perfil: { etapa: 'descoberta' } }
}
function demoCliente(conversa, tipo) {
  const n = conversa.filter((m) => m.de === 'cliente').length
  const falas = tipo === 'clara' ? ['nao tenho cnpj', '529.982.247-25', 'Corte 60 reais 1 hora', 'sim', 'link de acesso'] : ['oi, pode sim', 'quanto custa?', 'e como funciona no whatsapp?', 'vou pensar, obrigada']
  return { texto: falas[Math.min(n, falas.length - 1)], situacao: n >= falas.length - 1 ? 'encerrar' : 'continuar' }
}
const demoAvaliacao = () => ({ avaliacao: 'Conversa objetiva, respondeu o preço na hora.', acertos: 'Preço direto, sem interrogatório.', falhas: 'Poderia ter perguntado como ela agenda hoje.', conhecimento: '9 - valores corretos', naturalidade: '8 - tom leve', persuasao: '7 - faltou conectar à dor', descoberta: '6 - uma pergunta só', argumentacao: '8 - benefício claro' })
