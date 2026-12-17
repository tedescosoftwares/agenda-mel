// 5.102: o passo do link na implantação pelo WhatsApp (Clara). Roda o atenderOnboarding de verdade, com banco e IA de
// mentira e dados fictícios. node --experimental-strip-types supabase/functions/_shared/guia_onboarding_link.teste.ts
import { atenderOnboarding } from './guia_onboarding.ts'
const dia = (w: number, f: string, open = true) => ({ weekday: w, open, start_time: '09:00', end_time: f })
const horarios = [dia(0, '18:00', false), dia(1, '18:00'), dia(2, '18:00'), dia(3, '18:00'), dia(4, '18:00'), dia(5, '18:00'), dia(6, '14:00')]
const servicos = [['Manicure', 35, 60], ['Pedicure', 35, 60]].map(([nome, preco, duracao]) => ({ nome, preco, duracao, a_partir: false, catalogo_id: null, categoria_id: null, observacao: null }))
const TEL = '5511900001234'
const PERGUNTA = '📋 *Sua agenda, até aqui*\n\nPrefere conferir os detalhes ou receber seu link de acesso?'
type Linha = { q: string; t: string; em: string }
function banco(extra: Record<string, unknown> = {}) {
  const dados: Record<string, unknown> = {
    implantacao_v1: true, tipo: 'salao', passo: 'operacao', sem_cnpj: true, cpf: '52998224725', nome: 'Studio Bela Unha',
    endereco: { logradouro: 'Rua das Flores', numero: '100', bairro: 'Centro', cidade: 'Santos', uf: 'SP', cep: '11000000' },
    responsavel_nome: 'Marina Souza Lima', responsavel_nascimento: '1990-05-10', email: 'marina@exemplo.com', telefone_salao: TEL, telefones_ok: true, perguntou_telefone: true,
    perguntado: ['documento', 'cpf', 'nome', 'responsavel', 'nascimento', 'operacao'], dona_atende: true, operacao_revisao: true,
    operacao_v1: { servicos, quantidade: 1, horarios, pausas: [], pendencias: [], equipe: [{ nome: 'Marina Souza Lima', telefone: TEL, servicos: servicos.map((s) => s.nome), herda: true, horarios: [] }] },
    ...extra,
  }
  const b = { conversa: { id: 1, telefone: TEL, origem: 'dona', estado: 'coletando', dados, mensagens: [{ q: 'mel', t: PERGUNTA, em: '2026-12-17T14:00:00Z' }] as Linha[] }, links: 0, avisos: [] as string[], ia: 0, relogio: Date.parse('2026-12-17T14:01:00Z') }
  const deps = {
    agora: () => new Date(b.relogio),
    rpc: (nome: string, a: Record<string, unknown>) => {
      if (nome === 'guia_onboarding_contexto') return Promise.resolve({ data: { config: { ligado: true, bolhas: true, pausa_seg: 2, link_dias: 1, tolerancia: 3, tolerancia_cnpj: 3, provedor: 'groq', modelo: '', gatilhos: [], numero_atendimento: '5511900000000', msg_link: 'x {link}', msg_encerrar: 'x' }, mel: { ligado: true, numero: '5511900000000', instancia: 'comercial', numero_avisos: '5511900000001' }, conversa: structuredClone(b.conversa) }, error: null })
      if (nome === 'guia_onboarding_conversa_salvar') { b.conversa.estado = String(a.estado_); b.conversa.dados = structuredClone(a.dados_) as Record<string, unknown>; b.conversa.mensagens.push(...(a.novas_ as Linha[])); return Promise.resolve({ data: 1, error: null }) }
      if (nome === 'guia_onboarding_gerar_link') { b.links++; return Promise.resolve({ data: 'token' + b.links, error: null }) }
      if (nome === 'subdominio_disponivel') return Promise.resolve({ data: { ok: true, nome: a.nome }, error: null })
      return Promise.resolve({ data: null, error: null })
    },
    ia: () => { b.ia++; return Promise.resolve({ leitura: null, erro: 'sem IA no teste' }) },
    enviar: (_i: string, _t: string, texto: string) => { b.avisos.push(texto); return Promise.resolve({ ok: true }) },
    consultarCnpj: () => Promise.resolve({ ok: false }),
  }
  const diz = async (texto: string, minutos = 1) => {
    b.relogio += minutos * 60_000
    // deno-lint-ignore no-explicit-any
    const r = await atenderOnboarding(deps as any, { telefone: TEL, texto, nomePerfil: 'Marina' }, { comercial: true, instancia: 'comercial' })
    return { ...r, tudo: (r.bolhas?.length ? r.bolhas : r.responder ? [r.responder] : []).join('\n\n') }
  }
  return { b, diz }
}
let n = 0
const certo = (cond: unknown, o_que: string) => { if (!cond) throw new Error('FALHOU: ' + o_que); n++ }
const enderecos = (t: string) => (t.match(/[a-z0-9.-]+\.mimo\.com\.vc\S*|mimo\.com\.vc\S*/g) ?? [])

// A. quem pede o link de acesso recebe o link de acesso: um link só, nenhum endereço de página clicável
{
  const { b, diz } = banco()
  const r = await diz('link de acesso')
  certo(r.acao === 'link' && r.estado === 'enviado', 'A: o pedido do link manda o link')
  certo(r.tudo.includes('https://pro.mimo.com.vc/finalizar-cadastro?c=token1'), 'A: o link de criar a senha')
  certo(enderecos(r.tudo).length === 1, 'A: só um endereço na resposta (o de criar a senha): ' + enderecos(r.tudo).join(' | '))
  certo(!/link exclusivo|Gostou ou prefere outro nome/.test(r.tudo), 'A: não pergunta mais o endereço da página')
  certo(/vai ter o nome \*studiobelaunha\*/.test(r.tudo) && b.conversa.dados.subdominio === 'studiobelaunha', 'A: o nome da página é escolhido sozinho e dito sem virar link')
  certo(/vale 1 dia\)/.test(r.tudo), 'A: "1 dia", não "1 dias"')
  certo(b.ia === 0, 'A: sem IA')
}
// B. "conferir e receber o link": mostra os detalhes; o "sim" seguinte libera o acesso
{
  const { b, diz } = banco()
  const r1 = await diz('Conferir e receber oh link')
  certo(r1.acao === 'operacao' && /Manicure · R\$ 35,00 · 60 min/.test(r1.tudo) && /Respondendo \*sim\*, eu já te mando o link de acesso/.test(r1.tudo), 'B: detalhes e a pergunta do sim')
  certo(enderecos(r1.tudo).length === 0, 'B: nenhum endereço antes do link')
  const r2 = await diz('Sim')
  certo(r2.acao === 'link' && b.ia === 0, 'B: o sim manda o link, sem IA')
}
// C. uma conversa que ficou parada no passo antigo (com um nome já sugerido) não recomeça o passo: vai ao link
{
  const { b, diz } = banco({ passo: 'subdominio', operacao_confirmada: true, operacao_revisao: false, resumo_ok: true, resumo_mostrado: true, subdominio_sugerido: 'belaunha' })
  const r = await diz('Link não abre')
  certo(r.acao === 'link' && b.conversa.dados.subdominio === 'belaunha', 'C: usa o nome sugerido e manda o link')
  certo(!/vamos escolher/i.test(r.tudo) && b.ia === 0, 'C: não recomeça o passo')
}
// D. depois do link: a primeira reclamação ganha um link novo; a segunda chama a equipe; depois a Clara se cala
{
  const { b, diz } = banco()
  await diz('ok')
  const r1 = await diz('Não tá entrando')
  certo(r1.acao === 'link_reenviado' && r1.tudo.includes('?c=token2') && /os links que mandei antes deixam de valer/.test(r1.tudo), 'D: "não tá entrando" reenvia de verdade')
  const avisosAntes = b.avisos.length
  const r2 = await diz('Não está indo o link')
  certo(r2.acao === 'link_com_equipe' && /Chamei uma pessoa da equipe/.test(r2.tudo) && b.avisos.length === avisosAntes + 1 && b.links === 2, 'D: a segunda chama a equipe, sem terceiro link')
  const r3 = await diz('Nenhum está abrindo aqui')
  certo(r3.responder === null && b.avisos.length === avisosAntes + 1, 'D: com a equipe avisada, a Clara não repete')
  const r4 = await diz('novo link')
  certo(r4.acao === 'link_reenviado' && r4.tudo.includes('?c=token3'), 'D: o pedido explícito sempre manda um link novo')
  const r5 = await diz('não abre', 45)
  certo(r5.acao === 'link_com_equipe' && r5.responder, 'D: 45 minutos depois, avisa a equipe de novo')
  certo(b.ia === 0, 'D: sem IA')
}
// E. cancelar depois do link: uma resposta, a equipe é avisada, a Clara se cala; uma pergunta sobre cancelar não cancela
{
  const { b, diz } = banco()
  await diz('ok')
  const p = await diz('Como eu cancelo depois se não gostar?')
  certo(p.acao !== 'cancelou_depois_do_link', 'E: pergunta sobre cancelar segue para a conversa')
  const avisosAntes = b.avisos.length
  const r1 = await diz('Quero cancelar meu cadastro')
  certo(r1.acao === 'cancelou_depois_do_link' && /Nada é cobrado/.test(r1.tudo) && !/link está aí em cima/.test(r1.tudo) && b.avisos.length === avisosAntes + 1, 'E: cancela com uma resposta e avisa a equipe')
  certo(b.conversa.dados.lembrete_optout === true, 'E: sem lembretes depois')
  const r2 = await diz('Isso é golpe')
  certo(r2.responder === null, 'E: a Clara não insiste')
  const r3 = await diz('novo link')
  certo(r3.acao === 'link_reenviado', 'E: se ela mudar de ideia, o link novo sai')
}
// F. "ajuda" depois do link não fala em continuar o cadastro
{
  const { diz } = banco()
  await diz('ok')
  const r = await diz('ajuda')
  certo(r.acao === 'ajuda' && !/continua o cadastro/.test(r.tudo), 'F: ajuda sem "continua o cadastro"')
}
console.log(`passo do link da implantação: ${n} verificações, tudo certo`)
