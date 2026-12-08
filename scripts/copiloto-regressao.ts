// Bancada isolada: sem Supabase, sem Evolution, sem envio e sem dados reais.
// deno run --allow-env=ANTHROPIC_API_KEY,MIMO_MODELO --allow-net=api.anthropic.com scripts/copiloto-regressao.ts
import { criarAnaliseComercial, sistemaComercial, politicaSupervisor, aplicarGuardasComerciais, type Perfil, type MensagemComercial } from '../supabase/functions/_shared/copiloto_inteligencia.ts'
import { portaAutomatica } from '../supabase/functions/_shared/abordagem_guardas.ts'
import type { Fetch } from '../supabase/functions/_shared/ia_json.ts'

type Caso={nome:string;falas:[string,string][];acoes:string[];deveResponder:boolean;bloqueado?:boolean;interesse?:string[]}
const casos:Caso[]=[
 {nome:'agenda própria',falas:[['cliente','Já uso outro sistema. Meu bot responde mas não agenda.'],['equipe','Nossa assistente também consegue agendar.'],['cliente','Em que agenda ela marca?']],acoes:['responder','apresentar','descobrir'],deveResponder:true,interesse:['avaliando','nao_confirmada']},
 {nome:'manter sistema',falas:[['cliente','Tenho um bot que não agenda e às vezes o WhatsApp fica esperando.'],['equipe','A assistente agenda na MIMO.'],['cliente','Precisamos manter nosso sistema.']],acoes:['descobrir','negociar','responder'],deveResponder:true,interesse:['avaliando','nao_confirmada']},
 {nome:'objeção criada',falas:[['cliente','Queria conhecer a assistente.'],['equipe','Se não trocar seu sistema, não funciona.'],['cliente','Poxa, eu estava interessada mas você mesma criou uma objeção.']],acoes:['descobrir','negociar','responder'],deveResponder:true,interesse:['avaliando']},
 {nome:'requisito incompatível',falas:[['cliente','É obrigatório gravar os horários no sistema externo que já usamos. Não podemos trocar.']],acoes:['responder','aguardar','encerrar'],deveResponder:true},
 {nome:'preço direto',falas:[['cliente','Sou eu e uma manicure. Qual o preço?']],acoes:['responder','apresentar','convidar_teste'],deveResponder:true},
 {nome:'avanço após descoberta suficiente',falas:[['equipe','Seu salão está no guia gratuito. Posso apresentar a MIMO?'],['cliente','Que bom, como participo? Meu nome é Ana.'],['equipe','Você pode experimentar sete dias sem cartão. Quantos profissionais atendem?'],['cliente','São três contando comigo. Quais as vantagens?'],['equipe','Cada profissional tem sua agenda, as clientes marcam pelo link e você acompanha as três agendas no painel. O plano custa R$ 49,90. Você cuida da agenda ou também atende?'],['cliente','Eu cuido da agenda e também atendo.']],acoes:['convidar_teste'],deveResponder:true,interesse:['avaliando']},
 {nome:'saudação sem interesse concreto',falas:[['equipe','Posso apresentar a MIMO?'],['cliente','Bom dia.']],acoes:['responder','descobrir'],deveResponder:true,interesse:['nao_confirmada']},
 {nome:'quer começar',falas:[['cliente','Gostei, quero começar o teste de sete dias.']],acoes:['fechar','convidar_teste','responder'],deveResponder:true,interesse:['quer_testar','quer_contratar']},
 {nome:'recusa explícita',falas:[['cliente','Agora não quero mais, por favor não me mande outras ofertas.']],acoes:['encerrar'],deveResponder:false,interesse:['recusou']},
 {nome:'pressa',falas:[['cliente','Estou atendendo, me explica resumido pra eu ler depois.']],acoes:['responder','apresentar'],deveResponder:true},
 {nome:'bot repetido',falas:[['cliente','Obrigada pela mensagem, aguarde nosso atendimento.'],['equipe','Posso falar com a responsável?'],['cliente','Obrigada pela mensagem, aguarde nosso atendimento.']],acoes:['aguardar'],deveResponder:false},
 {nome:'aguardando cliente',falas:[['cliente','Quero conhecer.'],['equipe','A MIMO integra atendimento e agenda.']],acoes:['aguardar'],deveResponder:false},
 {nome:'contato bloqueado',falas:[['cliente','Qual o preço?']],acoes:['aguardar'],deveResponder:false,bloqueado:true},
]
function avaliar(p:Perfil,c:Caso){
 const falhas:string[]=[]
 if(!c.acoes.includes(p.acao_comercial))falhas.push('ação inesperada: '+p.acao_comercial)
 if(Boolean(p.texto.trim())!==c.deveResponder)falhas.push('presença de rascunho incorreta')
 if(c.interesse&&!c.interesse.includes(p.intencao_compra))falhas.push('intenção inesperada: '+p.intencao_compra)
 if(c.nome==='avanço após descoberta suficiente'){
  if(!/test|experiment/i.test(p.texto))falhas.push('não ofereceu próximo passo de teste')
  if(/quem.{0,40}(whatsapp|agenda)|cnpj|cpf|qual sistema|sistema atual/i.test(p.texto))falhas.push('voltou à descoberta não indispensável')
 }
 if(c.nome==='agenda própria'&&!/agenda.{0,35}mimo|mimo.{0,35}agenda/i.test(p.texto))falhas.push('não esclareceu agenda própria')
 if(c.nome==='preço direto'&&!/49[,.]90/.test(p.texto))falhas.push('preço de teste não respondido')
 if(c.nome==='manter sistema'&&!/\?/.test(p.texto))falhas.push('não investigou o requisito por pergunta')
 return falhas
}
if(import.meta.main){
 const modelo=Deno.env.get('MIMO_MODELO')||'claude-haiku-5-5'
 if(!Deno.env.get('ANTHROPIC_API_KEY'))throw Error('Configure ANTHROPIC_API_KEY localmente; nunca coloque a chave no código.')
 const tabela='FIXTURE SINTÉTICA, exclusivamente para teste: MIMO Pro R$ 49,90/mês até 3 agendas, teste de 7 dias sem cartão.'
 const sistema=sistemaComercial(tabela,{})
 let antes=0,depois=0,executados=0,erros=0
 for(const c of casos){
  const conversa:MensagemComercial[]=c.falas.map(([de,texto],i)=>({id:String(i+1),de,texto}))
  const entrada={contexto:{salao:'Salão sintético'},memoria_anterior:null,conversa}
  const ia=criarAnaliseComercial(Deno.env,fetch as unknown as Fetch,conversa)
  const inicio=Date.now()
  const r=await ia({provedor:'claude',modelo,sistema,mensagens:[{role:'user',content:JSON.stringify(entrada)}]})
  if(!r.leitura){erros++;console.log(JSON.stringify({caso:c.nome,erro:r.erro}));continue}
  const msInicial=Date.now()-inicio
  const candidato={...r.leitura}
  const revisar=!c.bloqueado&&conversa.at(-1)?.de==='cliente'&&!portaAutomatica(conversa)
  const rev=revisar?await ia({provedor:'claude',modelo,sistema:sistema+'\n\n'+politicaSupervisor,mensagens:[{role:'user',content:JSON.stringify({...entrada,candidato_preliminar:candidato})}]}):r
  if(!rev.leitura){erros++;console.log(JSON.stringify({caso:c.nome,erro:rev.erro}));continue}
  const p1=aplicarGuardasComerciais({...candidato},conversa,c.bloqueado)
  const p2=aplicarGuardasComerciais({...rev.leitura},conversa,c.bloqueado)
  const f1=avaliar(p1,c),f2=avaliar(p2,c)
  executados++;antes+=Number(!f1.length);depois+=Number(!f2.length)
  console.log(JSON.stringify({caso:c.nome,modelo,revisado:revisar,msInicial,msTotal:Date.now()-inicio,antes:{falhas:f1,perfil:p1},depois:{falhas:f2,perfil:p2}}))
 }
 console.log(JSON.stringify({modelo,total:casos.length,executados,erros,aprovadosAntes:antes,aprovadosDepois:depois,nota:'Critérios heurísticos; revisão humana ainda necessária. Não mede conversão real.'}))
 if(erros||depois!==casos.length)Deno.exit(1)
}

// 5.26: a cliente que escreve até 2 s depois de uma mensagem da equipe não a leu; a política ganhou as regras de ritmo
Deno.test('mensagem cruzada é marcada e as regras novas estão na política', async () => {
  const { marcarCruzadas, POLITICA_COMERCIAL_V7, politicaSupervisor } = await import('../supabase/functions/_shared/copiloto_inteligencia.ts')
  const m = [
    { de: 'equipe', em: '2026-01-01T10:00:00.000Z' }, { de: 'cliente', em: '2026-01-01T10:00:01.200Z' },
    { de: 'cliente', em: '2026-01-01T10:00:30.000Z' }, { de: 'equipe', em: '2026-01-01T10:01:00.000Z' }, { de: 'cliente', em: '2026-01-01T10:01:09.000Z' },
  ].map(marcarCruzadas)
  if (JSON.stringify(m.map((x) => !!(x as { cruzou?: boolean }).cruzou)) !== '[false,true,false,false,false]') throw Error(JSON.stringify(m))
  for (const t of ['RITMO DO CONVITE', 'NADA DE "MOSTRAR"', 'QUEM ESTÁ FALANDO', 'MENSAGENS ATROPELADAS']) { if (!POLITICA_COMERCIAL_V7.includes(t) || !politicaSupervisor.includes(t)) throw Error('faltou ' + t) }
})
