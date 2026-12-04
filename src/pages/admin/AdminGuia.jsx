import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { BookOpen, Search, PlayCircle, Clock3, ChevronRight, Sparkles, CalendarDays, Users, Scissors, QrCode, MessageCircle, Settings2, Smartphone, Monitor } from 'lucide-react'
import AdminShell from '../../components/AdminShell'
import { MEL_PADRAO } from '../../lib/mel'
import { urlDoVideo } from '../../lib/videos'

const GUIAS = [
  { id:'boas-vindas', titulo:'Boas-vindas à MIMO: por onde começar', categoria:'Comece por aqui', duracao:'3:09', descricao:'O que precisa ser feito primeiro (categorias, serviços e profissionais) e o que você vai poder fazer no painel.', Icon:Sparkles, destaque:true, video:'/videos/boas-vindas.mp4', capa:'/videos/boas-vindas.jpg', thumb:'/videos/boas-vindas-capa.jpg', passos:['Coloque a MIMO na tela de início do celular','Categorias: o que o salão oferece','Serviços: preço e duração de cada um','Profissionais: a sua agenda ou a da equipe','Faça um agendamento de teste','Compartilhe o link do salão e conecte o WhatsApp'] },
  { id:'instalar-iphone', titulo:'Como instalar no iPhone', categoria:'Como instalar o aplicativo', duracao:'1:31', descricao:'Coloque a MIMO na tela de início do iPhone, pelo Safari ou pelo Chrome, e ligue os avisos.', Icon:Smartphone, video:'/videos/instalar-iphone.mp4', capa:'/videos/instalar-iphone.jpg', thumb:'/videos/instalar-iphone-capa.jpg', passos:['Abra a MIMO no Safari (ou no Chrome)','Toque em Compartilhar: no Safari fica embaixo, no Chrome fica em cima, ao lado do endereço','Role e escolha Adicionar à Tela de Início','Toque em Adicionar','Não apareceu no Chrome? Abra pelo Safari e siga os mesmos passos','Abra pelo ícone MIMO Pro e toque em Ligar avisos'] },
  { id:'instalar-android', titulo:'Como instalar no Android', categoria:'Como instalar o aplicativo', duracao:'1:30', descricao:'Coloque a MIMO na tela inicial do Android, pelo Chrome ou pelo navegador da Samsung, e ligue os avisos.', Icon:Smartphone, video:'/videos/instalar-android.mp4', capa:'/videos/instalar-android.jpg', thumb:'/videos/instalar-android-capa.jpg', passos:['Abra a MIMO no Chrome (ou no navegador da Samsung)','Chrome: toque nos três pontinhos, ao lado do endereço','Escolha Adicionar à tela inicial (em alguns celulares, Instalar app) e confirme em Instalar','Samsung: toque nas três linhas, embaixo, depois em Adicionar página a, Tela inicial e Adicionar','Abra pelo ícone MIMO Pro, toque em Ligar avisos e em Permitir'] },
  { id:'instalar-computador', titulo:'Como instalar no computador', categoria:'Como instalar o aplicativo', duracao:'1:30', descricao:'A MIMO numa janela própria, com atalho no computador, pelo Chrome ou pelo Edge.', Icon:Monitor, video:'/videos/instalar-computador.mp4', capa:'/videos/instalar-computador.jpg', thumb:'/videos/instalar-computador-capa.jpg', deitado:true, passos:['Abra a MIMO no Chrome ou no Edge','Chrome: clique no ícone de instalar, no fim da barra de endereço, e confirme em Instalar','Não apareceu? Três pontinhos, Transmitir, salvar e compartilhar, Instalar página como app','Edge: clique em App disponível e depois em Instalar','Fixe na barra de tarefas: botão direito no ícone, Fixar na barra de tarefas','No Mac com Safari: menu Arquivo, Adicionar ao Dock','Com a MIMO instalada, clique em Ligar avisos e em Permitir'] },
  { id:'agenda-dia', titulo:'Usando a agenda no dia a dia', categoria:'Agenda', duracao:'2:54', descricao:'O resumo do dia, os pedidos, a confirmação automática, a baixa dos atendimentos e o encaixe, com cliente nova ou já cadastrada.', Icon:CalendarDays, video:'/videos/agenda-dia-a-dia.mp4', capa:'/videos/agenda-dia-a-dia.jpg', thumb:'/videos/agenda-dia-a-dia-capa.jpg', passos:['Agenda: o resumo do dia, o dia e a profissional','Pedidos esperando: toque em Ver e confirme ou recuse','Menu, Ajustes, Pedidos de horário: quem confirma, o prazo e o que acontece no silêncio','Toque num horário para remarcar, mandar WhatsApp ou cancelar','Já passaram: concluir ou marcar que não veio (sem resposta, conclui sozinho em 3 horas)','Encaixar num horário livre: cliente já cadastrada ou Nova cliente','Escolha a profissional e o serviço, confira o horário e toque em Encaixar'] },
  { id:'servico', titulo:'Cadastrando serviços e categorias na MIMO', categoria:'Serviços', duracao:'2:22', descricao:'Do Cadastrar novo serviço ao serviço na lista: categoria, subcategoria, descrição pela IA, duração e preço. No final, como criar uma categoria nova.', Icon:Scissors, video:'/videos/servicos-categorias.mp4', capa:'/videos/servicos-categorias.jpg', thumb:'/videos/servicos-categorias-capa.jpg', passos:['Menu, Serviços, Cadastrar novo serviço','Escolha a categoria e, se quiser, crie uma subcategoria','Escreva o nome (a MIMO sugere os mais pedidos)','Sem ideias? Gerar com IA escreve a descrição, no jeito que você escolher','Confira quem faz, a duração e o preço (zerado, a cliente vê “a combinar”)','Salve; para editar depois, toque na setinha do serviço','Categoria nova: em Cadastrar novo serviço, Criar nova categoria'] },
  { id:'profissional', titulo:'Adicionando uma profissional na MIMO', categoria:'Equipe', duracao:'2:07', descricao:'O plano já inclui 3 agendas. Veja os quatro passos do cadastro e como mandar o convite para ela ativar o acesso.', Icon:Users, video:'/videos/adicionando-profissional.mp4', capa:'/videos/adicionando-profissional.jpg', thumb:'/videos/adicionando-profissional-capa.jpg', passos:['Menu, Equipe, Adicionar profissional','Dados: nome, WhatsApp dela e e-mail (foto, função e apresentação são opcionais)','Serviços: marque o que ela atende','Horários: o do salão ou um só dela','Salve: ela já entra na agenda','Acesso: mande o convite por WhatsApp, e-mail ou copiando o link'] },
  { id:'ativar-acesso', titulo:'Ativando o seu acesso à MIMO', categoria:'Equipe', duracao:'1:30', descricao:'Para a profissional: do convite que chega no WhatsApp até a agenda dela aberta. Mande este vídeo para quem você adicionou.', Icon:Users, video:'/videos/ativando-acesso.mp4', capa:'/videos/ativando-acesso.jpg', thumb:'/videos/ativando-acesso-capa.jpg', passos:['Ela toca no link do convite (WhatsApp ou e-mail)','Confere o e-mail e cria a senha','Entra com o e-mail e a senha e já vê a agenda','Em Conta, Instalar a MIMO, tem o vídeo de cada aparelho'] },
  { id:'link-qr', titulo:'O link e o QR Code do seu salão', categoria:'Link e QR', duracao:'2:36', descricao:'Onde divulgar o endereço do salão e o que a cliente vê ao tocar nele: a página, os serviços e o pedido de horário chegando no seu aplicativo.', Icon:QrCode, video:'/videos/link-qr.mp4', capa:'/videos/link-qr.jpg', thumb:'/videos/link-qr-capa.jpg', passos:['Menu, Link e QR: o endereço que você escolheu na configuração','Copie o link e ponha na bio do Instagram e nas respostas do WhatsApp','Baixe o QR Code para imprimir e deixe no balcão, no espelho ou na recepção','Cada profissional tem o próprio link, direto na agenda dela','A cliente abre a página, escolhe o serviço, o dia e o horário','O pedido chega na sua Agenda, com aviso na hora'] },
  { id:'whatsapp-pratica', titulo:'A assistente de WhatsApp na prática', categoria:'Assistente de WhatsApp', duracao:'3:07', descricao:'O que a cliente consegue fazer pela conversa (marcar, tirar dúvida, remarcar) e como isso chega na sua agenda, sem o atendimento do salão virar coisa de robô.', Icon:MessageCircle, video:'/videos/whatsapp-na-pratica.mp4', capa:'/videos/whatsapp-na-pratica.jpg', thumb:'/videos/whatsapp-na-pratica-capa.jpg', passos:['Ela responde na hora, no número do salão, a qualquer hora','Consulta a sua agenda e só marca depois do sim da cliente','O horário chega na Agenda como qualquer outro, com aviso','Tira dúvidas de preço, duração e funcionamento com o que você cadastrou','A cliente remarca ou cancela sozinha pela conversa','Quando só gente resolve, ela avisa você e para de responder','O nome, o tom, os emojis e as regras da casa são você quem define','Para ativar: Menu, WhatsApp, e conecte o número do salão'] },
  { id:'conectar-whatsapp', titulo:'Como conectar o seu WhatsApp na MIMO', categoria:'Assistente de WhatsApp', duracao:'1:23', descricao:'Do Início do painel ao WhatsApp conectado e a assistente ligada, em uns 2 minutos.', Icon:MessageCircle, video:'/videos/conectar-whatsapp.mp4', capa:'/videos/conectar-whatsapp.jpg', thumb:'/videos/conectar-whatsapp-capa.jpg', passos:['Abra WhatsApp no painel','Digite o número do salão e gere o código','No celular: Aparelhos conectados › Conectar com número de telefone','Digite o código e ligue a assistente'] },
  { id:'configurar-assistente', titulo:'Como configurar a assistente de WhatsApp', categoria:'Assistente de WhatsApp', duracao:'5:23', descricao:'O nome e o jeito dela, o que ela faz sozinha, quem confirma os horários e como acompanhar as mensagens.', Icon:MessageCircle, video:'/videos/configurar-assistente.mp4', capa:'/videos/configurar-assistente.jpg', thumb:'/videos/configurar-assistente-capa.jpg', passos:['Aba Assistente: nome, tom, emojis e saudação','O que ela pode fazer sozinha e quando responde','As regras da casa, o teste e Salvar','Aba Pedidos: quem confirma o horário','Aba Mensagens: o que saiu e o que chegou'] },
  { id:'ajustes', titulo:'Horários e configurações do salão', categoria:'Configurações', duracao:'1:35', descricao:'Altere horários, dados do salão e preferências depois do onboarding.', Icon:Settings2, passos:['Abra Ajustes','Escolha a seção','Salve suas alterações'] },
]

const CATEGORIAS = ['Todos','Comece por aqui','Como instalar o aplicativo','Agenda','Serviços','Equipe','Link e QR','Assistente de WhatsApp','Configurações']

export default function AdminGuia() {
  const [busca, setBusca] = useState('')
  const [categoria, setCategoria] = useState('Todos')
  // /admin/guia?guia=servico abre direto aquele tutorial (a agenda vazia manda pra cá)
  const [busca_] = useSearchParams()
  const [aberto, setAberto] = useState(() => GUIAS.find((g) => g.id === busca_.get('guia')) ?? null)

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase()
    return GUIAS.filter((g) => (categoria === 'Todos' || g.categoria === categoria) && (!q || [g.titulo,g.categoria,g.descricao,...g.passos].join(' ').toLowerCase().includes(q)))
  }, [busca,categoria])

  const destaque = GUIAS.find((g) => g.destaque)

  return (
    <AdminShell amplo>
      <div className="guia-mimo">
        <section className="guia-hero">
          <div>
            <span className="guia-selo"><BookOpen size={13}/> Guia MIMO</span>
            <h1>Aprenda quando precisar.<br/><strong>Sem depender de ninguém.</strong></h1>
            <p>Vídeos rápidos, gravados dentro da própria MIMO, para você resolver uma dúvida e voltar ao trabalho.</p>
          </div>
          <div className="guia-lado">
            <div className="guia-mel">
              <span className="guia-mel-balao">Oi! Me diz o que você quer fazer que eu acho o guia. 💗</span>
              <img src={MEL_PADRAO} alt="Mel, assistente da MIMO" />
            </div>
            <div className="guia-busca">
              <Search size={18}/>
              <input value={busca} onChange={(e)=>setBusca(e.target.value)} placeholder="O que você quer aprender?" />
            </div>
          </div>
        </section>

        {destaque && !busca && categoria === 'Todos' && (
          <button type="button" className="guia-destaque" onClick={()=>setAberto(destaque)}>
            <span className="guia-destaque-play"><PlayCircle size={28}/></span>
            <span><em>Comece por aqui</em><strong>{destaque.titulo}</strong><small>{destaque.descricao}</small></span>
            <span className="guia-duracao"><Clock3 size={13}/>{destaque.duracao}</span>
          </button>
        )}

        <div className="guia-categorias">
          {CATEGORIAS.map((c)=><button key={c} type="button" className={categoria===c?'ativa':''} onClick={()=>setCategoria(c)}>{c}</button>)}
        </div>

        <div className="guia-topo-lista">
          <div><span>Biblioteca</span><h2>{categoria === 'Todos' ? 'Todos os guias' : categoria}</h2></div>
          <small>{filtrados.length} {filtrados.length === 1 ? 'guia' : 'guias'}</small>
        </div>

        <div className="guia-grid">
          {filtrados.map((g)=>(
            <button key={g.id} type="button" className={'guia-card' + (g.thumb ? ' com-thumb' : '')} onClick={()=>setAberto(g)}>
              {g.thumb
                ? <span className="guia-card-thumb"><img src={urlDoVideo(g.thumb)} alt="" loading="lazy" /></span>
                : <span className="guia-card-icone"><g.Icon size={19}/><i><PlayCircle size={13}/></i></span>}
              <span className="guia-card-conteudo"><em>{g.categoria}</em><strong>{g.titulo}</strong><small>{g.descricao}</small></span>
              <span className="guia-card-rodape"><span><Clock3 size={12}/>{g.duracao}</span><span>{g.video ? 'Assistir' : 'Ver passos'} <ChevronRight size={13}/></span></span>
            </button>
          ))}
          {filtrados.length === 0 && <div className="guia-vazio"><Search size={22}/><strong>Nada com esse nome.</strong><span>Tente procurar por “agenda”, “profissional”, “QR” ou outra tarefa.</span></div>}
        </div>

        <section className="guia-ajuda card">
          <div><span className="guia-card-icone pequeno"><MessageCircle size={18}/></span><span><strong>Não achou o que precisava?</strong><small>Essa biblioteca vai crescer junto com a MIMO. Enquanto isso, use a busca ou volte para o painel.</small></span></div>
          <Link to="/admin" className="btn btn-ghost">Voltar ao painel</Link>
        </section>

        {aberto && <GuiaModal guia={aberto} fechar={()=>setAberto(null)} />}
      </div>
    </AdminShell>
  )
}

function GuiaModal({ guia, fechar }) {
  return (
    <div className="guia-modal-fundo" onClick={fechar}>
      <div className={guia.deitado ? 'guia-modal guia-modal-deitado' : 'guia-modal'} onClick={(e)=>e.stopPropagation()}>
        <button type="button" className="guia-modal-fechar" onClick={fechar}>×</button>
        {guia.video ? (
          <div className={guia.deitado ? 'guia-video deitado' : 'guia-video'}>
            <video src={urlDoVideo(guia.video)} poster={urlDoVideo(guia.capa)} controls playsInline preload="metadata" autoPlay />
          </div>
        ) : (
          <div className="guia-video-placeholder">
            <span><PlayCircle size={42}/></span>
            <strong>Vídeo em produção</strong>
            <small>Aqui entra a gravação de tela narrada pela voz da MIMO.</small>
          </div>
        )}
        <div className="guia-modal-conteudo">
          <span className="guia-selo">{guia.categoria}</span>
          <h2>{guia.titulo}</h2>
          <p>{guia.descricao}</p>
          <div className="guia-modal-meta"><Clock3 size={13}/> {guia.duracao}</div>
          <div className="guia-passos">
            <strong>Em poucos passos</strong>
            <ol>{guia.passos.map((p)=><li key={p}>{p}</li>)}</ol>
          </div>
        </div>
      </div>
    </div>
  )
}
