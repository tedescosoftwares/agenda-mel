// A descrição do serviço escrita pela IA (5.15, migração 311).
//
//   POST { salao, nome, tom?, categoria?, subcategoria?, duracao?, atual? }   com o token de quem manda no salão
//   tom: 'elegante' | 'descontraida' (padrão) | 'ousada'   o jeito do texto (5.15.1)
//   → { ok: true, texto, restam }            a descrição pronta e quantas ainda dá para gerar nesta janela
//   → { erro, espera_s? } com 429            passou do limite (5 a cada 10 minutos por salão); a mensagem não diz os números
//
// O banco decide se pode e conta o uso (ia_descricao_pedir); aqui é só a conversa com a IA. Sempre o modelo mais
// barato: o texto é curto e o pedido é simples. A chave é a mesma da assistente (ANTHROPIC_API_KEY) e, quando ela
// é de organização, o workspace vai no cabeçalho (ANTHROPIC_WORKSPACE_ID), como nas outras funções.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { json, preflight } from '../_shared/asaas.ts'

const URL_SUPABASE = Deno.env.get('SUPABASE_URL') ?? ''
const servico = createClient(URL_SUPABASE, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false } })
const URL_CLAUDE = 'https://api.anthropic.com/v1/messages'
const MODELO = 'claude-haiku-5-5'
const MAX = 280 // caracteres da descrição
const MAX_TOKENS = 1024 // raciocínio + texto (o texto usa bem menos)

const SISTEMA = `Você escreve a descrição de um serviço de salão de beleza para a página de agendamento, em português do Brasil.
Regras:
- Uma ou duas frases, no máximo ${MAX} caracteres. Texto corrido, sem título, sem lista, sem aspas, sem emoji.
- Parta sempre do nome do serviço e da categoria em que ele está: descreva ESTE serviço, do jeito que ele é feito nessa área (cabelo, unhas, sobrancelhas...). Nada de texto genérico que serviria para qualquer serviço.
- Diga o que é feito e para quem é indicado, falando com a cliente, no tom pedido.
- Não invente o que não sabe: nada de marca de produto, técnica exclusiva, preço, promoção, tempo de duração do resultado ou nome de profissional.
- Não prometa resultado garantido nem efeito de saúde ou tratamento médico.
- Não use a palavra "barbearia".
Responda só com a descrição.`

// 5.15.1: os três jeitos de escrever. As regras de cima valem para todos; aqui muda só a voz.
export const TONS: Record<string, string> = {
  elegante: 'Tom elegante: sóbrio e sofisticado, frases bem construídas, vocabulário cuidado, sem gíria e sem exclamação.',
  descontraida: 'Tom descontraído: leve e próximo, como uma conversa simpática com a cliente, simples e acolhedor. No máximo uma exclamação.',
  ousada: 'Tom ousado: divertido, cheio de personalidade e atitude, com humor e uma pitada de exagero carinhoso, daqueles que fazem a cliente sorrir. Pode usar gíria leve e exclamação. Sem palavrão, sem duplo sentido e sem deboche com a cliente.',
}
export const tomDe = (v: unknown) => (typeof v === 'string' && v in TONS ? v : 'descontraida')

const limpo = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n)

// corta na última frase inteira que cabe, para não terminar no meio de uma palavra
export function ajustar(texto: string, max = MAX): string {
  let t = texto.replace(/\s+/g, ' ').trim().replace(/^["“”'`]+|["“”'`]+$/g, '').trim()
  if (t.length <= max) return t
  t = t.slice(0, max)
  const fim = Math.max(t.lastIndexOf('. '), t.lastIndexOf('! '), t.lastIndexOf('.'))
  return fim > 60 ? t.slice(0, fim + 1).trim() : t.slice(0, t.lastIndexOf(' ')).trim() + '…'
}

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
  const nome = limpo(corpo.nome, 80)
  if (!corpo.salao || nome.length < 2) return json({ erro: 'escreva o nome do serviço primeiro' }, 400)

  const chave = String(Deno.env.get('ANTHROPIC_API_KEY') ?? '').trim()
  if (!chave) return json({ erro: 'a IA ainda não está ligada por aqui. Escreva a descrição do seu jeito.' }, 503)

  // o banco confere quem pede e o limite, e já registra o uso
  const { data: pode, error } = await quem.rpc('ia_descricao_pedir', { salao: corpo.salao })
  if (error) return json({ erro: error.message }, 403)
  if (!pode?.ok) {
    // 5.15.2: a tela não conta quantas faltam nem quanto tempo: só pede para esperar
    return json({ erro: 'Opa, muitas tentativas. Espere um pouquinho e tente de novo.', espera_s: pode?.espera_s ?? 60 }, 429)
  }

  const dados = [
    TONS[tomDe(corpo.tom)],
    `Serviço: ${nome}`,
    limpo(corpo.categoria, 60) && `Categoria: ${limpo(corpo.categoria, 60)}`,
    limpo(corpo.subcategoria, 60) && `Subcategoria: ${limpo(corpo.subcategoria, 60)}`,
    Number(corpo.duracao) > 0 && `Duração do atendimento: ${Math.round(Number(corpo.duracao))} minutos (não cite o número)`,
    limpo(corpo.atual, 400) && `Descrição atual, para melhorar sem copiar: ${limpo(corpo.atual, 400)}`,
  ].filter(Boolean).join('\n')

  // deu errado depois de contar o uso: devolve a tentativa, para a falha da IA não gastar o limite da dona
  const devolver = async () => {
    try {
      const { data: ult } = await servico.from('ia_descricao_uso').select('id').eq('salon_id', corpo.salao).eq('user_id', u.user.id).order('criado_em', { ascending: false }).limit(1)
      if (ult?.[0]?.id) await servico.from('ia_descricao_uso').delete().eq('id', ult[0].id)
    } catch { /* fica contado */ }
  }
  const falhou = async (erro: string, status: number) => { await devolver(); return json({ erro }, status) }

  try {
    const workspace = String(Deno.env.get('ANTHROPIC_WORKSPACE_ID') ?? '').trim()
    const headers = { 'x-api-key': chave, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json', ...(workspace ? { 'anthropic-workspace-id': workspace } : {}) }
    // 5.18.2: o modelo raciocina antes de responder, e o raciocínio sai do mesmo max_tokens. Com 300 ele gastava tudo
    // pensando e não sobrava texto. Agora: espaço de sobra e esforço baixo (o texto é curto), como na assistente.
    const pedir = (comEsforco: boolean) => fetch(URL_CLAUDE, {
      method: 'POST', headers,
      body: JSON.stringify({ model: MODELO, max_tokens: MAX_TOKENS, ...(comEsforco ? { output_config: { effort: 'low' } } : {}), system: SISTEMA, messages: [{ role: 'user', content: dados }] }),
      signal: AbortSignal.timeout(25000),
    })
    let r = await pedir(true)
    let bruto = await r.text()
    // modelo que não aceita o esforço: o mesmo pedido sem ele
    if (r.status === 400 && /effort|output_config/i.test(bruto)) { r = await pedir(false); bruto = await r.text() }
    if (r.status !== 200) {
      console.error('descricao-servico: a IA respondeu', r.status, bruto.slice(0, 300))
      return await falhou('A IA não respondeu agora. Tente de novo em instantes.', 502)
    }
    const resp = JSON.parse(bruto)
    if (resp?.stop_reason === 'refusal') return await falhou('A IA não conseguiu escrever esta descrição. Escreva do seu jeito.', 422)
    // deno-lint-ignore no-explicit-any
    const texto = ajustar((resp?.content ?? []).filter((b: any) => b?.type === 'text').map((b: any) => String(b.text ?? '')).join(' '))
    if (!texto) {
      // deno-lint-ignore no-explicit-any
      console.error('descricao-servico: sem texto. parada:', resp?.stop_reason, 'blocos:', (resp?.content ?? []).map((b: any) => b?.type).join(','), 'uso:', JSON.stringify(resp?.usage ?? {}))
      return await falhou('A IA não devolveu texto. Tente de novo.', 502)
    }
    return json({ ok: true, texto, restam: pode.restam ?? 0 })
  } catch (e) {
    console.error('descricao-servico:', e instanceof Error ? e.message : e)
    return await falhou('A IA não respondeu agora. Tente de novo em instantes.', 502)
  }
})
