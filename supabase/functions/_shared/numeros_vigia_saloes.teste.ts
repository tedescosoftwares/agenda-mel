// node --experimental-strip-types supabase/functions/_shared/numeros_vigia_saloes.teste.ts
import { vigiarSaloes, lerInstancias } from './numeros_vigia.ts'

let casos = 0
const igual = (a: unknown, b: unknown, nome: string) => { casos++; if (JSON.stringify(a) !== JSON.stringify(b)) { console.error(`FALHOU: ${nome}\n  veio:     ${JSON.stringify(a)}\n  esperado: ${JSON.stringify(b)}`); process.exit(1) } }
const lista = [{ salon_id: 'a', instancia: 'salao-a' }, { salon_id: 'b', instancia: 'salao-b' }, { salon_id: 'c', instancia: 'salao-c' }]
const mapa = lerInstancias([{ name: 'salao-a', connectionStatus: 'open' }, { name: 'salao-b', connectionStatus: 'close', disconnectionReasonCode: 401 }])
let anotado: unknown = null
const rpc = (resposta: unknown) => (fn: string, args?: Record<string, unknown>) => {
  if (fn === 'whats_salao_vigia_lista') return Promise.resolve({ data: lista, error: null })
  anotado = args?.leituras_
  return Promise.resolve({ data: resposta, error: null })
}

// conectado, caído (com o motivo) e instância que não existe mais na Evolution
const r = await vigiarSaloes(rpc({ conferidos: 3, fora: 2, avisados: 1, segurado: false }), async () => mapa)
igual(anotado, [
  { salon_id: 'a', instancia: 'salao-a', estado: 'open', motivo: null },
  { salon_id: 'b', instancia: 'salao-b', estado: 'close', motivo: '401' },
  { salon_id: 'c', instancia: 'salao-c', estado: 'nao_existe', motivo: null },
], 'as leituras que vão para o banco')
igual(r, { conferidos: 3, fora: 2, avisados: 1, segurado: false }, 'a conta da passada')

// a Evolution não respondeu: nada é anotado (silêncio não é queda)
anotado = 'intacto'
igual(await vigiarSaloes(rpc({}), async () => null), null, 'Evolution muda')
igual(anotado, 'intacto', 'sem leitura, sem anotação')

// banco sem a 430: nada acontece
igual(await vigiarSaloes(() => Promise.resolve({ data: null, error: { message: 'não existe' } }), async () => mapa), null, 'banco sem a migração')
console.log(`${casos} casos, tudo certo`)
