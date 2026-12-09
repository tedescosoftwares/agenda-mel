// Bancada isolada: sem Supabase, sem Evolution e sem dados reais.
// deno test --no-check scripts/numeros-vigia-regressao.ts
import { lerInstancias, vigiarNumeros } from '../supabase/functions/_shared/numeros_vigia.ts'

const igual = (a: unknown, b: unknown, o: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${o}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`) }
const LISTA = [{ instancia: 'mimo', papel: 'guia', rotulo: 'Número principal do guia' }, { instancia: 'mimo-disparo', papel: 'vendas', rotulo: 'Chip A' }, { instancia: 'mimo-disparo-2', papel: 'vendas', rotulo: 'Chip B' }]

Deno.test('lê o estado de cada instância nos dois formatos da Evolution', () => {
  const m = lerInstancias([{ name: 'mimo', connectionStatus: 'open' }, { name: 'mimo-disparo', connectionStatus: 'close', disconnectionReasonCode: 401 }, { instance: { instanceName: 'velha', state: 'connecting' } }, { name: 'x', connectionStatus: 'estranho' }])!
  igual([...m.entries()], [['mimo', { estado: 'open', motivo: null }], ['mimo-disparo', { estado: 'close', motivo: '401' }], ['velha', { estado: 'connecting', motivo: null }], ['x', { estado: 'desconhecido', motivo: null }]], 'mapa')
  igual(lerInstancias({ erro: 'x' }), null, 'resposta que não é lista')
})

Deno.test('anota o estado de cada número; instância que sumiu da Evolution vira nao_existe', async () => {
  let anotado: unknown = null
  const rpc = (f: string, a?: Record<string, unknown>) => {
    if (f === 'numeros_vigia_lista') return Promise.resolve({ data: LISTA, error: null })
    anotado = a?.leituras_
    return Promise.resolve({ data: [{ tipo: 'caiu', instancia: 'mimo-disparo', titulo: 'WhatsApp desconectado: Chip A', texto: '...' }], error: null })
  }
  const r = await vigiarNumeros(rpc, () => Promise.resolve(lerInstancias([{ name: 'mimo', connectionStatus: 'open', disconnectionReasonCode: 401 }, { name: 'mimo-disparo', connectionStatus: 'close', disconnectionReasonCode: 401 }])))
  igual(anotado, [
    { instancia: 'mimo', papel: 'guia', rotulo: 'Número principal do guia', estado: 'open', motivo: null },
    { instancia: 'mimo-disparo', papel: 'vendas', rotulo: 'Chip A', estado: 'close', motivo: '401' },
    { instancia: 'mimo-disparo-2', papel: 'vendas', rotulo: 'Chip B', estado: 'nao_existe', motivo: null },
  ], 'leituras')
  igual([r?.conferidos, r?.avisos.length], [3, 1], 'resultado')
})

Deno.test('Evolution fora do ar não é número caído: nada é anotado', async () => {
  let anotou = false
  const rpc = (f: string) => { if (f === 'numeros_vigia_anotar') anotou = true; return Promise.resolve({ data: f === 'numeros_vigia_lista' ? LISTA : [], error: null }) }
  igual(await vigiarNumeros(rpc, () => Promise.resolve(null)), null, 'sem resposta')
  igual(anotou, false, 'não anotou')
})

Deno.test('banco sem a migração 370: segue sem erro', async () => {
  igual(await vigiarNumeros(() => Promise.resolve({ data: null, error: { code: 'PGRST202' } }), () => Promise.resolve(new Map())), null, 'sem a lista')
})
