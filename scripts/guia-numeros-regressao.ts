// deno test scripts/guia-numeros-regressao.ts — o envio do guia com mais de um número, sem rede.
import { enviarDoGuia, esquecerNumerosDoGuia } from '../supabase/functions/_shared/guia_numeros.ts'
function eq(a: unknown, b: unknown) { if (JSON.stringify(a) !== JSON.stringify(b)) throw Error(JSON.stringify({ a, b })) }
function mundo(lista: string[], rotas: string[]) {
  const chamadas: string[] = [], enviados: string[] = []; let i = 0
  const db = { rpc: async (nome: string, args?: Record<string, unknown>) => { chamadas.push(nome + (args?.estado_ ? ':' + args.estado_ : '')); if (nome === 'guia_whats_instancias') return { data: lista, error: null }; if (nome === 'guia_whats_rota') return { data: rotas[Math.min(i++, rotas.length - 1)], error: null }; return { data: null, error: null } } }
  return { db, chamadas, enviados }
}
Deno.test('um número só: envia direto, sem consultar rota', async () => {
  esquecerNumerosDoGuia(); const m = mundo(['mimo-guia'], [])
  const r = await enviarDoGuia(m.db, { telefone: '5511999990001', corpo: 'oi', identificador: 'mimo-guia' }, async (e) => { m.enviados.push(String(e.identificador)); return { ok: true, providerId: 'x' } as never })
  eq(r.ok, true); eq(m.enviados, ['mimo-guia']); eq(m.chamadas.includes('guia_whats_rota'), false)
})
Deno.test('dois números: o envio segue a rota do contato', async () => {
  esquecerNumerosDoGuia(); const m = mundo(['mimo-guia', 'mimo-guia-2'], ['mimo-guia-2'])
  await enviarDoGuia(m.db, { telefone: '5511999990001', corpo: 'oi', identificador: 'mimo-guia' }, async (e) => { m.enviados.push(String(e.identificador)); return { ok: true, providerId: 'x' } as never })
  eq(m.enviados, ['mimo-guia-2'])
})
Deno.test('instância que não é do guia (um salão) não é roteada', async () => {
  esquecerNumerosDoGuia(); const m = mundo(['mimo-guia', 'mimo-guia-2'], ['mimo-guia-2'])
  await enviarDoGuia(m.db, { telefone: '5511999990001', corpo: 'oi', identificador: 'salao-abc' }, async (e) => { m.enviados.push(String(e.identificador)); return { ok: true, providerId: 'x' } as never })
  eq(m.enviados, ['salao-abc'])
})
Deno.test('falha sem confirmação de queda não reenvia por outro número', async () => {
  esquecerNumerosDoGuia(); const m = mundo(['mimo-guia', 'mimo-guia-2'], ['mimo-guia-2', 'mimo-guia'])
  const r = await enviarDoGuia(m.db, { telefone: '5511999990001', corpo: 'oi', identificador: 'mimo-guia' }, async (e) => { m.enviados.push(String(e.identificador)); return { ok: false, erro: '500' } })
  eq(r.ok, false); eq(m.enviados, ['mimo-guia-2']); eq(m.chamadas.includes('guia_whats_numero_estado:caiu'), false)
})
