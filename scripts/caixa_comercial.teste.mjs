// a caixa de entrada do Comercial: em que balde cada conversa cai (node scripts/caixa_comercial.teste.mjs)
import { juntarConversas, filtrarConversas, contarPorBalde, ORIGENS_ANTIGAS } from '../src/lib/caixaComercial.js'
const daqui = (min) => new Date(Date.now() + min * 60000).toISOString()
const linhas = juntarConversas({
  abordagem: [
    { id: 'a1', nome: 'Studio Lírio', telefone: '5513990001101', rotulo: 'Chip 1', cidade: 'Itanhaém', ultima: 'quanto custa?', direcao: 'cliente', ultimo_em: daqui(-5), ultimo_id: 4, implantacao_estado: 'comercial' },
    { id: 'a2', nome: 'Olhar Lash', telefone: '5513990001104', rotulo: 'Chip 1', ultima: 'Oi!', direcao: 'equipe', ultimo_em: daqui(-90), ultimo_id: 6, implantacao_estado: 'comercial' },
    { id: 'a3', nome: 'Ateliê Cabelo & Arte', telefone: '5513977002222', rotulo: 'Chip 1', ultima: 'qual e-mail?', direcao: 'equipe', ultimo_em: daqui(-20), ultimo_id: 9, implantacao_estado: 'ativa', implantacao_passo: 'email' },
    { id: 'a4', nome: 'Bela Vida', telefone: '5513977003333', rotulo: 'Chip 2', ultima: 'meu cnpj é...', direcao: 'cliente', ultimo_em: daqui(-10), ultimo_id: 12, implantacao_estado: 'iniciando' },
    { id: 'a5', nome: 'Rô Nails', telefone: '5513977004444', rotulo: 'Chip 2', ultima: 'obrigada!', direcao: 'cliente', ultimo_em: daqui(-600), ultimo_id: 20, implantacao_estado: 'concluida', implantacao_passo: 'link' },
    { id: 'a6', nome: 'Ju Hair', telefone: '5513977005555', rotulo: 'Chip 2', ultima: 'pode falar', direcao: 'cliente', ultimo_em: daqui(-30), ultimo_id: 22, implantacao_estado: 'pausada', implantacao_passo: 'servicos' },
    { id: 'a7', nome: 'Antiga', telefone: '5513977006666', rotulo: 'Chip 1', ultima: 'oi', direcao: 'cliente', ultimo_em: daqui(-700), ultimo_id: 30 }, // banco sem a 367: sem o campo
  ],
  comercial: [{ id: 1, telefone: '5513977007777', nome: 'Daniela', situacao: 'quer_comecar', ultima: 'oi', ultima_de: 'lead', atualizada_em: daqui(-2) }],
  cadastro: [{ id: 7, telefone: '5513977770000', nome: 'Ana Nails', estado: 'enviado', ultima: 'link', atualizada_em: daqui(-180) }],
  novas: { a1: 4 },
})
const por = Object.fromEntries(linhas.map((l) => [l.chave, l]))
let falhou = 0
const conferir = (nome, ok) => { if (!ok) falhou++; console.log(ok ? 'ok  ' : 'ERRO', nome) }
const esperado = { 'a:a1': 'responder', 'a:a2': 'retorno', 'a:a3': 'assistente', 'a:a4': 'assistente', 'a:a5': 'encerradas', 'a:a6': 'responder', 'a:a7': 'responder' }
for (const [k, v] of Object.entries(esperado)) conferir(`${k} → ${v}`, por[k]?.balde === v)
conferir('a etiqueta da implantação diz o passo', por['a:a3'].etapa[0] === 'Em implantação: e-mail' && por['a:a4'].etapa[0] === 'Em implantação')
conferir('conta criada e implantação pausada', por['a:a5'].etapa[0] === 'Conta criada' && por['a:a6'].etapa[0] === 'Implantação pausada')
conferir('em implantação, quem falou por último é a assistente', por['a:a3'].ultimaDe === 'assistente' && por['a:a2'].ultimaDe === 'equipe')
conferir('a Lia e o cadastro antigo ficam de fora', ORIGENS_ANTIGAS === false && linhas.length === 7 && linhas.every((l) => l.origem === 'abordagem'))
conferir('a mais recente em cima', linhas[0].chave === 'a:a1' && linhas.at(-1).chave === 'a:a7')
conferir('contagem por balde', JSON.stringify(contarPorBalde(linhas)) === JSON.stringify({ responder: 3, retorno: 1, assistente: 2, encerradas: 1 }))
conferir('filtro por balde', filtrarConversas(linhas, { balde: 'assistente' }).length === 2)
conferir('busca sem acento e por cidade', filtrarConversas(linhas, { busca: 'atelie' }).length === 1 && filtrarConversas(linhas, { busca: 'itanhaem' }).length === 1)
conferir('busca por telefone', filtrarConversas(linhas, { busca: '97700-2222' }).length === 1)
conferir('mensagem nova marcada', por['a:a1'].nova === true && por['a:a2'].nova === false)
process.exit(falhou ? 1 : 0)
