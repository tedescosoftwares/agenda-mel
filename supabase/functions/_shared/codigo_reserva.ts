// 5.121: o código de entrada não pode depender de um número só.
//
// O envio sorteava entre os números marcados em Plataforma › Mensagens › Código de entrada. Com um só marcado (o do
// guia), quando ele caiu ninguém mais recebeu código, mesmo com outros números da MIMO conectados. Agora, a cada
// pedido, a função pergunta à Evolution quem está conectado e monta a fila:
//   1. os marcados que estão conectados (na ordem do sorteio);
//   2. qualquer outro número da MIMO conectado (a reserva; os números dos salões ficam sempre de fora);
//   3. por último, os marcados que não aparecem conectados (a leitura pode estar atrasada).
// Se a Evolution não responder à pergunta, vale a lista dos marcados, como era.
import { fichaDaInstancia } from './instancia.ts'

export type Canal = { instancia: string; numero: string | null }
export type Viva = { nome: string; estado: string; numero: string | null }

const DE_SALAO = /^salao-[0-9a-f]{32}$/i

// a resposta de /instance/fetchInstances, só com os números da MIMO
export function instanciasDaMimo(j: unknown): Viva[] | null {
  if (!Array.isArray(j)) return null
  const lista: Viva[] = []
  for (const b of j) {
    const f = fichaDaInstancia(b)
    if (!f.nome || DE_SALAO.test(String(f.nome))) continue
    lista.push({ nome: String(f.nome), estado: String(f.estado ?? 'desconhecido').toLowerCase(), numero: f.numero ?? null })
  }
  return lista
}

export async function vivasNaEvolution(prazoMs = 4000): Promise<Viva[] | null> {
  const raiz = Deno.env.get('EVOLUTION_URL')?.replace(/\/+$/, ''), api = Deno.env.get('EVOLUTION_API_KEY')
  if (!raiz || !api) return null
  try {
    const r = await fetch(`${raiz}/instance/fetchInstances`, { headers: { apikey: api }, signal: AbortSignal.timeout(prazoMs) })
    return r.ok ? instanciasDaMimo(await r.json()) : null
  } catch { return null }
}

// a fila de tentativa do envio. `marcados` já vem na ordem do sorteio; `vivas` nulo = a Evolution não respondeu
export function filaDeEnvio(marcados: Canal[], vivas: Viva[] | null, maximo = 6): Canal[] {
  if (!vivas) return marcados.slice(0, 3)
  const estado = new Map(vivas.map((v) => [v.nome, v]))
  const aberta = (nome: string) => estado.get(nome)?.estado === 'open'
  const comNumero = (c: Canal): Canal => ({ instancia: c.instancia, numero: c.numero ?? estado.get(c.instancia)?.numero ?? null })
  const marcadosNomes = new Set(marcados.map((c) => c.instancia))
  const prontos = marcados.filter((c) => aberta(c.instancia)).map(comNumero)
  const reserva = vivas.filter((v) => v.estado === 'open' && !marcadosNomes.has(v.nome)).map((v) => ({ instancia: v.nome, numero: v.numero }))
  const resto = marcados.filter((c) => !aberta(c.instancia)).slice(0, 2).map(comNumero)
  return [...prontos, ...reserva, ...resto].slice(0, maximo)
}
