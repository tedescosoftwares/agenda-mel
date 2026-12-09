// a caixa de entrada do Comercial: em que balde cada conversa cai (node scripts/caixa_comercial.teste.mjs)
import { juntarConversas, filtrarConversas, contarPorBalde } from '../src/lib/caixaComercial.js'
const daqui = (min) => new Date(Date.now() + min * 60000).toISOString()
const linhas = juntarConversas({
  abordagem: [
    { id: 'a1', nome: 'Studio Lírio', telefone: '5513990001101', rotulo: 'Chip 1', ultima: 'quanto custa?', direcao: 'cliente', ultimo_em: daqui(-5), ultimo_id: 4 },
    { id: 'a2', nome: 'Olhar Lash', telefone: '5513990001104', rotulo: 'Chip 1', ultima: 'Oi!', direcao: 'equipe', ultimo_em: daqui(-90), ultimo_id: 6 },
  ],
  comercial: [
    { id: 1, telefone: '5513977002222', nome: 'Daniela', lugar_nome: 'Ateliê', situacao: 'quer_comecar', humano_ate: daqui(20), ultima: 'meu e-mail é x', ultima_de: 'lead', atualizada_em: daqui(-2) },
    { id: 2, telefone: '5513977003333', nome: 'Carla', situacao: 'interessada', humano_ate: daqui(20), ultima: 'Oi, Carla', ultima_de: 'equipe', atualizada_em: daqui(-30) },
    { id: 3, telefone: '5513977004444', nome: 'Bia', situacao: 'conversando', ultima: 'Entendo!', ultima_de: 'ia', atualizada_em: daqui(-40) },
    { id: 4, telefone: '5513977005555', nome: 'Rô', situacao: 'cliente', ultima: 'ok', ultima_de: 'lead', atualizada_em: daqui(-600) },
    { id: 5, telefone: '5513977006666', nome: 'Lu', situacao: 'quer_comecar', ultima: 'quero', ultima_de: 'lead', atualizada_em: daqui(-50) },
    { id: 6, telefone: '5513977007777', nome: 'Ju', situacao: 'conversando', pausada: true, humano_ate: daqui(-500), ultima: 'e aí?', ultima_de: 'lead', atualizada_em: daqui(-60) },
  ],
  cadastro: [
    { id: 7, telefone: '5513977770000', nome: 'Ana Nails', estado: 'enviado', ultima: 'link', atualizada_em: daqui(-180) },
    { id: 8, telefone: '5513977771111', nome: 'Demo', estado: 'concluido', ultima: 'pronto', atualizada_em: daqui(-900) },
  ],
  novas: { a1: 4 },
})
const balde = Object.fromEntries(linhas.map((l) => [l.chave, l.balde]))
const esperado = { 'a:a1': 'responder', 'a:a2': 'retorno', 'c:1': 'responder', 'c:2': 'retorno', 'c:3': 'assistente', 'c:4': 'encerradas', 'c:5': 'responder', 'c:6': 'responder', 'o:7': 'assistente', 'o:8': 'encerradas' }
let falhou = 0
const conferir = (nome, ok) => { if (!ok) falhou++; console.log(ok ? 'ok  ' : 'ERRO', nome) }
for (const [k, v] of Object.entries(esperado)) conferir(`${k} → ${v}`, balde[k] === v)
conferir('a mais recente em cima', linhas[0].chave === 'c:1' && linhas.at(-1).chave === 'o:8')
conferir('contagem por balde', JSON.stringify(contarPorBalde(linhas)) === JSON.stringify({ responder: 4, retorno: 2, assistente: 2, encerradas: 2 }))
conferir('filtro por balde e origem', filtrarConversas(linhas, { balde: 'responder', origem: 'comercial' }).length === 3)
conferir('busca sem acento', filtrarConversas(linhas, { busca: 'atelie' }).length === 1 && filtrarConversas(linhas, { busca: 'studio lirio' }).length === 1)
conferir('busca por telefone', filtrarConversas(linhas, { busca: '97700-2222' }).length === 1)
conferir('mensagem nova marcada', linhas.find((l) => l.chave === 'a:a1').nova === true && linhas.find((l) => l.chave === 'a:a2').nova === false)
process.exit(falhou ? 1 : 0)
