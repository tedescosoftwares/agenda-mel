// A equipe do salão (119): o que é preset de vínculo, o que é permissão e
// o que a tela mostra de cada situação. Tudo que decide "como a
// profissional trabalha aqui" mora neste arquivo, para nenhuma tela
// espalhar `if (vinculo === 'parceira')` por aí.

// ---- vínculo operacional (preset) ---------------------------------------
// Não é classificação jurídica: é como o salão organiza a operação na MIMO.
export const VINCULOS = [
  { id: 'parceira', nome: 'Profissional parceira', texto: 'Atende no salão com repasse ou comissão configurados pelo salão.', repasse: 'percentual', clientes: 'proprias', servicos: false },
  { id: 'funcionaria', nome: 'Funcionária do salão', texto: 'Faz parte da equipe fixa e usa a estrutura e a agenda do salão.', repasse: 'nenhum', clientes: 'salao', servicos: false },
  { id: 'autonoma', nome: 'Autônoma vinculada', texto: 'Trabalha por conta própria, mas usa o salão e a agenda MIMO ligada ao negócio.', repasse: 'percentual', clientes: 'proprias', servicos: true },
  { id: 'aluga', nome: 'Aluga espaço', texto: 'Usa uma cadeira, sala ou espaço do salão para os próprios atendimentos.', repasse: 'nenhum', clientes: 'proprias', servicos: true },
  { id: 'temporaria', nome: 'Temporária', texto: 'Trabalha no salão por um período determinado.', repasse: 'percentual', clientes: 'proprias', servicos: false },
]
export const vinculoPor = (id) => VINCULOS.find((v) => v.id === id) ?? null
export const AVISO_VINCULO = 'Essa configuração representa como o salão organiza a operação na MIMO. A formalização jurídica da relação segue os contratos e obrigações aplicáveis ao seu negócio.'

// ---- permissões que o app respeita ---------------------------------------
// Só entram aqui as que o banco ou as telas de fato aplicam (119):
//   confirmar    aceitar ou recusar pedidos de horário (tela de pedidos)
//   bloquear     bloquear os próprios horários (regra no banco)
//   servicos     escolher os serviços que faz (regra no banco)
//   clientes     'proprias' = só as que ela trouxe ou atendeu; 'salao' = todas (regra no banco)
//   ver_repasse  ver o próprio repasse (regra no banco)
export const PERMISSOES = [
  { grupo: 'Agenda', itens: [
    { id: 'propria_agenda', nome: 'Ver a própria agenda', fixa: true },
    { id: 'confirmar', nome: 'Confirmar e recusar pedidos de horário' },
    { id: 'bloquear', nome: 'Bloquear horários próprios' },
  ] },
  { grupo: 'Clientes', escolha: 'clientes', itens: [
    { id: 'proprias', nome: 'Ver as clientes que ela trouxe ou já atendeu' },
    { id: 'salao', nome: 'Ver todas as clientes do salão' },
  ] },
  { grupo: 'Serviços', itens: [
    { id: 'servicos', nome: 'Escolher os serviços que faz' },
  ] },
  { grupo: 'Financeiro', itens: [
    { id: 'ver_repasse', nome: 'Ver o próprio repasse' },
  ] },
]
export const PERMISSOES_RECOMENDADAS = { confirmar: true, bloquear: true, clientes: 'proprias', servicos: false, ver_repasse: true }

// o preset de um vínculo: as permissões recomendadas, ajustadas pelo jeito de trabalhar
export function presetDoVinculo(id) {
  const v = vinculoPor(id)
  if (!v) return { ...PERMISSOES_RECOMENDADAS }
  return { ...PERMISSOES_RECOMENDADAS, clientes: v.clientes, servicos: v.servicos }
}
// o que uma profissional pode, com o mesmo padrão do banco (chave ausente = liberada)
export function pode(prof, chave) {
  if (!prof) return false
  const p = prof.permissoes ?? {}
  if (chave === 'clientes_do_salao') return (p.clientes ?? 'salao') === 'salao'
  if (chave === 'telefone') return p[chave] ?? false   // 266: a única que nasce desligada
  return p[chave] ?? true
}

// ---- situação ---------------------------------------------------------------
export const SITUACOES = {
  rascunho: { rotulo: 'Dados recebidos', cor: 'cinza', texto: 'Ela mandou nome e WhatsApp pelo link. Falta você configurar.' },
  // 3.82: quem o salão cadastrou já está na agenda (recebe horários, a cliente vê); o acesso dela ao app é à parte
  configurada: { rotulo: 'Na agenda · falta ativar', cor: 'verde', texto: 'Já recebe horários e aparece para as clientes. Falta ela abrir o e-mail de acesso e criar a senha para ver a agenda no celular.' },
  ativa: { rotulo: 'Ativa', cor: 'verde', texto: 'Ela já entrou e usa a agenda.' },
  inativa: { rotulo: 'Inativa', cor: 'cinza', texto: 'Não aparece para as clientes e não recebe horários.' },
}
// 5.120: a profissional que o salão cadastrou para ficar só na agenda, sem acesso ao app (a dona cuida de tudo).
// Em teste: a opção aparece no cadastro só no ambiente de demonstração até a entrega ser aprovada (e a migração entrar).
export const SEM_APP_LIGADO = import.meta.env?.VITE_DEMO === '1'
export const SEM_APP = { rotulo: 'Na agenda · sem app', cor: 'verde', texto: 'Recebe horários e aparece para as clientes. Quem cuida da agenda dela é o salão.' }
export const ficaSemApp = (p) => Boolean(p?.sem_app) && !p?.user_id && p?.situacao === 'configurada'
export const situacaoDe = (p) => (ficaSemApp(p) ? SEM_APP : SITUACOES[p?.situacao] ?? (p?.user_id ? SITUACOES.ativa : SITUACOES.configurada))

// ---- resumos para a lista e o link ----------------------------------------------
const DIAS_CURTOS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
// [1,2,3,4,5,6] → "Seg–Sáb"; [1,3,5] → "Seg, Qua, Sex"; [] → "Sem dias"
export function resumoDias(horarios) {
  const dias = (horarios ?? []).filter((h) => h.open).map((h) => Number(h.weekday)).sort((a, b) => a - b)
  if (!dias.length) return 'Sem dias'
  const ordem = [1, 2, 3, 4, 5, 6, 0]
  const seq = ordem.filter((d) => dias.includes(d))
  const contiguo = seq.every((d, i) => i === 0 || ordem.indexOf(d) === ordem.indexOf(seq[i - 1]) + 1)
  if (seq.length >= 3 && contiguo) return `${DIAS_CURTOS[seq[0]]}–${DIAS_CURTOS[seq[seq.length - 1]]}`
  return seq.map((d) => DIAS_CURTOS[d]).join(', ')
}
export const primeiroNome = (nome) => String(nome ?? '').trim().split(/\s+/)[0] || 'ela'

// o link de acesso que a profissional recebe, e a mensagem de WhatsApp pronta
export function mensagemDeAcesso({ salao, profissional, link, email }) {
  return email
    ? `Oi, ${primeiroNome(profissional)}! Te mandei o acesso da sua agenda no ${salao} por e-mail (${email}). Dá uma olhada lá, é só abrir o link e criar a senha 💗 Se não achar, confere o spam. Se preferir, é este link: ${link}`
    : `Oi, ${primeiroNome(profissional)}! Sua agenda no ${salao} já está pronta na MIMO. Ative seu acesso por aqui: ${link}`
}

// manda o e-mail de acesso (129) e devolve { email, link, whats }
export async function enviarAcesso(supabase, p, email) {
  const { data, error } = await supabase.rpc('acesso_enviar', { prof: p.id, email_: email ?? null, base: window.location.origin })
  if (error) throw new Error(error.message)
  return data
}
// 4.38 (migração 272): manda o acesso pelo WhatsApp da MIMO, direto para o número dela; devolve { telefone }
export async function enviarAcessoWhats(p) {
  const { chamar } = await import('./pagamento.js')
  return chamar('acesso', { acao: 'convite_whats', prof: p.id, base: window.location.origin })
}
export const linkWhats = (fone, texto) => `https://wa.me/55${String(fone ?? '').replace(/\D/g, '')}?text=${encodeURIComponent(texto)}`

// ---- serviços sugeridos por categoria (passo 4) ------------------------------------
// só nome e uma duração de referência: preço nunca é inventado. Desde a 2.91
// é só o plano B de quando o catálogo (catalogo_itens) não carregou.
export const SUGESTOES_DE_SERVICO = {
  cabelo: [['Corte de cabelo', 60], ['Escova', 45], ['Hidratação', 60], ['Progressiva', 180], ['Coloração', 120], ['Mechas', 180]],
  unhas: [['Manicure', 45], ['Pedicure', 45], ['Manutenção em gel', 60], ['Alongamento', 120], ['Esmaltação em gel', 60]],
  sobrancelhas: [['Design de sobrancelhas', 30], ['Henna', 40], ['Extensão de cílios', 120]],
  estetica: [['Limpeza de pele', 60], ['Peeling', 45], ['Drenagem linfática', 60]],
  rosto: [['Limpeza de pele', 60], ['Peeling', 45]],
  massagem: [['Massagem relaxante', 60], ['Drenagem linfática', 60]],
  maquiagem: [['Maquiagem social', 60], ['Maquiagem para noiva', 120]],
  depilacao: [['Depilação com cera', 40], ['Depilação a laser', 30]],
  corpo: [['Drenagem linfática', 60], ['Massagem modeladora', 60]],
  cilios: [['Extensão de cílios', 120], ['Manutenção de cílios', 60], ['Lash lifting', 60]],
  noivas: [['Penteado de noiva', 90], ['Maquiagem para noiva', 120], ['Dia da noiva', 240]],
  coloracao: [['Coloração', 120], ['Mechas', 180], ['Retoque de raiz', 90], ['Tonalização', 60]],
  trancas: [['Tranças box braids', 240], ['Tranças nagô', 120], ['Manutenção de tranças', 90]],
  micropigmentacao: [['Micropigmentação de sobrancelhas', 120], ['Micropigmentação labial', 120]],
  bronzeamento: [['Bronzeamento a jato', 40], ['Bronze natural com marquinha', 90]],
  spa: [['Massagem relaxante', 60], ['Day spa', 180], ['Reflexologia', 45]],
  infantil: [['Corte infantil', 30], ['Penteado infantil', 30]],
}
const semAcento = (t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
export function sugestoesPara(nomeCategoria) {
  const n = semAcento(nomeCategoria)
  const chave = Object.keys(SUGESTOES_DE_SERVICO).find((k) => n.includes(k) || (k === 'sobrancelhas' && n.includes('cilios')) || (k === 'estetica' && n.includes('estet')))
  return chave ? SUGESTOES_DE_SERVICO[chave] : []
}

// ---- funções/especialidades sugeridas -----------------------------------------------
export const FUNCOES = ['Cabeleireira', 'Manicure', 'Nail designer', 'Lash designer', 'Esteticista', 'Massoterapeuta', 'Maquiadora', 'Designer de sobrancelhas', 'Colorista', 'Depiladora']
// 3.88: mais de um cargo. Ficam juntos no mesmo campo (especialidade), separados por " · ", e é assim que
// aparecem em todo lugar (cartão, página da profissional, app). Quem digitar com vírgula também vale.
export const cargosDe = (texto) => String(texto ?? '').split(/\s*[·,]\s*/).map((x) => x.trim()).filter(Boolean)
export const juntarCargos = (lista) => [...new Set(lista.map((x) => String(x).trim()).filter(Boolean))].join(' · ')
export const alternarCargo = (texto, cargo) => {
  const l = cargosDe(texto)
  return juntarCargos(l.includes(cargo) ? l.filter((x) => x !== cargo) : [...l, cargo])
}

// 4.11 (266): a apresentação e a função da profissional não levam contato pessoal (o contato da página é o do salão).
// O banco barra do mesmo jeito (professionals_sem_contato_tg); aqui é só para avisar antes de salvar.
export function temContato(texto) {
  const t = String(texto ?? '')
  return /(@|https?:|www\.|wa\.me|\.com\b|instagram|insta\b|whats|zap\b|telegram)/i.test(t) || /\d{8,}/.test(t.replace(/[\s().-]/g, ''))
}
export const AVISO_CONTATO = 'A apresentação não pode ter telefone, @ de rede social nem link: o contato da página dela é o do salão.'
