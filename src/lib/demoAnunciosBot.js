// o bot dos anúncios no modo de demonstração: nomes, números e conversas inventados; vale enquanto a página está aberta
const ha = (min) => new Date(Date.now() - min * 60000).toISOString()
const ORIENTACAO = 'Você é {nome} e faz o atendimento virtual, pelo WhatsApp, de quem tocou num anúncio do guia de salões da MIMO.\n\nSeu tom: simpático, direto e natural. Mensagens curtas, uma pergunta por vez.\n\n- Responda só com o que está em "A OFERTA".\n- Quando a pessoa quiser comprar ou falar com alguém, chame a equipe.'
export const demoBot = {
  config: { ligado: true, nome: 'Nina', numero: '5513988881234', instancia: 'mimo-anuncios', numero_avisos: '5513988885678', provedor: 'claude', modelo: null, orientacao: ORIENTACAO, silencio_min: 120, teto_dia: 40 },
  conectado: true,
  conversas: [
    { id: 1, telefone: '5513977771201', nome: 'Carla Menezes', pausada: false, com_a_equipe: false, pediu_humano_em: ha(6), criada_em: ha(22), ultima_em: ha(6), anuncio_id: 'an1',
      mensagens: [['cliente', 'Oi! Vi o anúncio "Coleção Verão 2027" no guia da MIMO e quero saber mais.', 22], ['bot', 'Oi, Carla! Eu sou a Nina, assistente virtual da Esmaltes Aurora 💅 A Coleção Verão tem 12 cores em gel que duram até 3 semanas. Você é profissional ou é para uso próprio?', 22], ['cliente', 'sou manicure. quanto sai o kit com as 12?', 20], ['bot', 'O kit com as 12 cores sai por R$ 189,00, com frete grátis para a Baixada Santista. Quer que eu chame a equipe para fechar o pedido?', 20], ['cliente', 'quero sim', 6], ['bot', 'Combinado! Uma pessoa da equipe continua a conversa por aqui em instantes.', 6]] },
    { id: 2, telefone: '5513977771202', nome: 'Renata', pausada: false, com_a_equipe: true, pediu_humano_em: ha(190), criada_em: ha(200), ultima_em: ha(48), anuncio_id: 'an1',
      mensagens: [['cliente', 'Oi! Vi o anúncio "Coleção Verão 2027" no guia da MIMO e quero saber mais.', 200], ['bot', 'Oi! Eu sou a Nina, assistente virtual da Esmaltes Aurora. Em que posso ajudar?', 200], ['cliente', 'vocês entregam em Peruíbe?', 195], ['bot', 'Essa eu preciso confirmar com a equipe. Uma pessoa já te responde por aqui.', 190], ['equipe', 'Oi, Renata! Entregamos sim, em até 2 dias úteis.', 48]] },
    { id: 3, telefone: '5513977771203', nome: null, pausada: false, com_a_equipe: false, pediu_humano_em: null, criada_em: ha(1500), ultima_em: ha(1490), anuncio_id: null,
      mensagens: [['cliente', 'boa tarde', 1500], ['bot', 'Boa tarde! Eu sou a Nina, assistente virtual. Qual dos anúncios te interessou: a Coleção Verão 2027 ou o curso de alongamento de unhas?', 1500], ['cliente', 'o curso', 1492], ['bot', 'A formação em alongamento tem turma em fevereiro, aos sábados, em Mongaguá. Quer saber o valor ou o que vem no kit?', 1490]] },
  ],
  teste: [],
}
const msgs = (c) => c.mensagens.map(([de, texto, min], i) => ({ id: c.id * 100 + i, de, texto, em: ha(min) }))

export function demoBotRpc(anuncios) {
  const tit = (id) => anuncios.find((a) => a.id === id)
  const linha = (c) => { const u = c.mensagens.at(-1); const a = tit(c.anuncio_id); return { id: c.id, telefone: c.telefone, nome: c.nome, pausada: c.pausada, com_a_equipe: c.com_a_equipe, pediu_humano_em: c.pediu_humano_em, criada_em: c.criada_em, ultima_em: c.ultima_em, anuncio: a?.titulo ?? null, anunciante: a?.anunciante ?? null, ultima_texto: u[1], ultima_de: u[0], mensagens: c.mensagens.length } }
  return {
    plataforma_anuncios_bot: () => ({
      config: { ...demoBot.config },
      numeros: { conversas: demoBot.conversas.length, hoje: demoBot.conversas.filter((c) => Date.now() - new Date(c.ultima_em) < 864e5).length, pediram_pessoa: demoBot.conversas.filter((c) => c.pediu_humano_em).length, esperando: demoBot.conversas.filter((c) => c.pediu_humano_em && c.mensagens.at(-1)[0] !== 'equipe').length },
      anuncios: anuncios.filter((a) => a.bot_ligado).map((a) => ({ id: a.id, anunciante: a.anunciante, titulo: a.titulo, no_ar: a.ativo })),
      conversas: demoBot.conversas.map(linha).sort((x, y) => new Date(y.ultima_em) - new Date(x.ultima_em)),
    }),
    plataforma_anuncios_bot_conversa: ({ id_ } = {}) => { const c = demoBot.conversas.find((x) => x.id === id_); if (!c) return null; const a = tit(c.anuncio_id); return { ...linha(c), anuncio: a?.titulo ?? null, anunciante: a?.anunciante ?? null, mensagens: msgs(c) } },
    plataforma_anuncios_bot_salvar: ({ dados } = {}) => {
      const d = { ...dados }
      for (const k of ['numero', 'numero_avisos']) if (k in d) { let n = String(d[k] ?? '').replace(/\D/g, ''); if (n.length === 10 || n.length === 11) n = '55' + n; d[k] = n || null }
      if (d.numero && !/^[1-9][0-9]{9,14}$/.test(d.numero)) return { ok: false, motivo: 'O número do bot não parece um WhatsApp válido. Use o DDD e o número.' }
      if ((d.ligado ?? demoBot.config.ligado) && !(d.numero ?? demoBot.config.numero)) return { ok: false, motivo: 'Informe o número do bot antes de ligar.' }
      Object.assign(demoBot.config, d)
      return { ok: true }
    },
    plataforma_anuncios_bot_pausar: ({ id_, pausada_ } = {}) => { const c = demoBot.conversas.find((x) => x.id === id_); if (c) { c.pausada = Boolean(pausada_); if (!pausada_) c.com_a_equipe = false } return { ok: Boolean(c) } },
    plataforma_anuncios_bot_apagar: ({ id_ } = {}) => { const i = demoBot.conversas.findIndex((x) => x.id === id_); if (i >= 0) demoBot.conversas.splice(i, 1); return { ok: i >= 0 } },
  }
}

// as ações da função Edge (comercial, canal: 'anuncios')
// para ensaiar o servidor com a função antiga (de antes do bot): ela ignora o canal e responde como a comercial
const funcaoVelha = () => { try { return localStorage.getItem('mimo-demo-funcao-velha') === '1' } catch { return false } }
export async function demoAnunciosBot(corpo) {
  if (funcaoVelha()) return corpo?.acao === 'estado' ? { instancia: 'mimo-comercial', numero: '5513988880000', estado: 'open', erro: null, segredos: { evolution: true, webhook: true, groq: true, claude: true } } : { ok: true, acao: 'respondeu', bolhas: ['Oi! Eu sou a assistente comercial.'] }
  return { canal: 'anuncios', ...(await acaoDoBot(corpo)) }
}
async function acaoDoBot(corpo) {
  const acao = corpo?.acao
  if (acao === 'estado') return { instancia: demoBot.config.instancia, numero: demoBot.config.numero, estado: !demoBot.config.numero ? 'nao_existe' : demoBot.conectado ? 'open' : 'close', erro: null, segredos: { evolution: true, webhook: true, groq: true, claude: true } }
  if (acao === 'conectar') { if (!demoBot.config.numero) throw new Error('informe o número do WhatsApp e salve antes de conectar'); demoBot.conectado = true; return { estado: 'connecting', webhook: 'ok', pairingCode: 'MIMO-2027', qr: null } }
  if (acao === 'desconectar') { demoBot.conectado = false; return { ok: true } }
  if (acao === 'reiniciar') { demoBot.teste = []; return { ok: true } }
  if (acao === 'enviar') { const c = demoBot.conversas.find((x) => x.id === corpo.conversa); if (!c) throw new Error('conversa não encontrada'); c.mensagens.push(['equipe', corpo.texto, 0]); c.com_a_equipe = true; c.ultima_em = new Date().toISOString(); return { ok: true } }
  if (acao === 'simular') {
    const { demoAnunciosDoBot } = await import('./demo.js')
    const a = demoAnunciosDoBot().find((x) => x.id === corpo.anuncio)
    const t = String(corpo.texto ?? '').toLowerCase()
    const primeira = demoBot.teste.length === 0
    demoBot.teste.push(t)
    const quer = /comprar|fechar|quero|pessoa|atendente|reserv/.test(t) && !primeira
    let resposta
    if (!a) resposta = 'Oi! Eu sou a Nina, assistente virtual. De qual anúncio você veio? Assim eu te passo as informações certas.'
    else if (quer) resposta = 'Combinado! Uma pessoa da equipe continua a conversa por aqui em instantes.'
    else if (/pre[cç]o|quanto|valor|custa/.test(t)) resposta = /R\$\s?[\d.,]+/.test(a.bot_contexto ?? '') ? `Pelo que tenho aqui: ${(a.bot_contexto.match(/[^.\n]*R\$\s?[\d.,]+[^.\n]*/) ?? [''])[0].trim()}. Quer que eu chame a equipe para fechar?` : 'O valor eu preciso confirmar com a equipe. Uma pessoa já te responde por aqui.'
    else resposta = `${primeira ? `Oi! Eu sou a ${demoBot.config.nome}, assistente virtual de ${a.anunciante}. ` : ''}${a.texto || a.titulo} Quer saber o valor ou como comprar?`
    return { ok: true, texto: corpo.texto, acao: quer ? 'chamou_equipe' : 'respondeu', bolhas: [resposta], anuncio: a?.titulo ?? null, aviso: quer ? `Bot dos anúncios: tem gente querendo falar com uma pessoa.\nAnúncio: ${a?.titulo ?? 'não identificado'}\nQuem: Você\nÚltima mensagem: ${corpo.texto}` : null }
  }
  throw new Error('ação desconhecida')
}
