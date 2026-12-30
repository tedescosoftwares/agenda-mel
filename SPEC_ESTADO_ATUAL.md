# MIMO — o que existe hoje

Documento de passagem para quem vai olhar produto, UX/UI, navegação e evolução.
Retrato da versão **5.19.6-mimo** (migração **314**, commit `b4a1d4e`, 05/12/2026).

Tudo aqui foi lido no código deste repositório. O que depende de valor gravado no
banco de produção (chaves ligadas ou desligadas, número conectado) está marcado
como **"depende do banco"**: o código mostra o padrão, não o que está no ar.

A versão anterior deste arquivo descrevia o produto de antes do rebatismo (cerca
da migração 048) e foi substituída por inteiro.

---

## LEIA ISTO PRIMEIRO

**O produto se chama MIMO.** Para o salão e a profissional, **MIMO Pro**. O nome
antigo, "Agenda Mel", sobrou em pontos isolados (lista na seção 9).

**O que a MIMO é hoje**, em cinco frentes que convivem no mesmo repositório:

1. **App da cliente** (`mimo.com.vc`): ela entra pelo link ou QR do salão, marca,
   remarca, cancela, avalia e recebe avisos.
2. **MIMO Pro** (`pro.mimo.com.vc`): o painel do salão (dona, administração,
   recepção) e o app da profissional.
3. **Página pública de cada salão** (`nome.mimo.com.vc`): vitrine com serviços,
   equipe, promoções e avaliações, de onde a cliente marca.
4. **Assistente de WhatsApp por salão**: uma IA que atende no número do próprio
   salão, consulta a agenda e marca, remarca e cancela.
5. **Plataforma** (`/plataforma`): o painel interno da equipe MIMO, que inclui o
   **guia público de salões** (`/saloes`), o site, o blog e a operação comercial.

**O que está construído mas desligado** (detalhes na seção 9):

- **Pagamento da cliente pelo app (sinal por PIX)**: todo o código existe, e está
  desligado por decisão de produto (`PIX_LIGADO = false` e todos os salões em
  `pagamento_modo = 'nao'`).
- **Contrato de parceria e repasse com dinheiro**: o repasse é só relatório; o
  contrato está atrás de `PARCERIA_LIGADA = false`.
- **Plano gratuito de autônoma no cadastro**: `AUTONOMA_NO_CADASTRO = false`; hoje
  todo cadastro novo é salão.
- **Cobrança recorrente no cartão e Pix Automático**: a mensalidade do salão é só
  por Pix avulso.

**Regra de ouro para quem for mexer:** a lógica de negócio mora no banco (funções
SQL `security definer`), não no front. O front chama RPCs.

---

## 1. VISÃO GERAL

| Item | Como é hoje |
|---|---|
| Front | React 19 + Vite, JavaScript (sem TypeScript no app web), PWA com Workbox |
| Dependências do app | 9, entre elas `lucide-react`, `leaflet`, `qrcode`, `jsqr`, `pdf-lib` |
| Banco e servidor | Supabase: Postgres, Auth, Storage e 26 Edge Functions (Deno) |
| Migrações | 314 arquivos numerados em `supabase/`, aplicados por `supabase/aplicar.sh` |
| WhatsApp | Evolution API v2.3.7 numa VPS própria; canal Meta Cloud existe, incompleto |
| IA | Claude Haiku (`claude-haiku-5-5`) como padrão do agente; Groq de reserva; Gemini opcional no guia |
| Pagamentos | Asaas (Pix). Mensalidade do salão ativa; sinal da cliente desligado |
| E-mail | Resend, por fila (`email_outbox`) |
| Push | Web Push (VAPID) para o PWA e Expo Push para o app nativo |
| Hospedagem | VPS EC2 (São Paulo) com Docker e Caddy; site estático gerado no build |
| Domínios | `mimo.com.vc`, `pro.mimo.com.vc`, `*.mimo.com.vc` (um por salão), `img.mimo.com.vc` (fotos do guia) |
| App nativo | `apps/mobile` (Expo 57), só para a cliente; não foi lido a fundo |

**Como o ambiente é decidido** (`src/lib/ambiente.js`):

- `mimo.com.vc` é o ambiente **cliente**; `pro.mimo.com.vc` é o ambiente **pro**.
- `nome.mimo.com.vc` é o **endereço do salão**: ali só existem a página do salão e
  a página de cada profissional; qualquer outro caminho volta ao domínio raiz.
- `?ambiente=pro|cliente` força o ambiente em qualquer host. No localhost,
  `?endereco=nome` simula o subdomínio.
- A sessão é uma só entre os hosts: cookie em `.mimo.com.vc`.

---

## 2. ESTRUTURA DAS PASTAS

```
src/
  App.jsx                 rotas públicas e entrada das áreas
  rotas/                  RotasCliente, RotasPro, RotasAdmin, RotasPlataforma, entrada
  pages/
    cliente/              18 telas do app da cliente
    pro/                  20 telas do app da profissional
    admin/                25 telas do painel do salão (+ pasta configuracao)
    plataforma/           17 telas do painel interno
    publico/              30 páginas públicas (vitrine, guia, site, links com token)
  components/             shells, agenda, guia, plataforma, salão, instalar
  context/                AuthContext, NotificacoesContext, DialogoContext
  lib/                    regras do front, ambiente, demo (16 arquivos demo*.js)
  conteudo/               páginas SEO, artigos e textos legais de reserva
  *.css                   27 arquivos de estilo
  sw.js                   service worker (push e precache)
supabase/
  NNN_*.sql               314 migrações
  functions/              26 Edge Functions + _shared
  aplicar.sh, publicar.sh aplicar migrações e publicar funções
  catalogo/               catálogo de serviços sugeridos e briefing de imagens
evolution/                tudo da VPS: docker-compose, Caddyfile, scripts, .bat
scripts/                  geração do site estático, sitemaps, IndexNow, guia
packages/core/            lógica JS compartilhada (planos, guia, pagamento, fone)
apps/mobile/              app Expo da cliente
public/                   logos, ícones, fontes, manifestos, vídeos do guia
docs/                     roteiro da Mel do guia e modelo de e-mail
```

---

## 3. QUEM USA

### Papéis no banco

- `profiles.role`: `cliente`, `profissional`, `admin`, `plataforma`.
- Dentro de um salão (`salon_members.papel` e `salons.owner_id`): **dona**,
  **administração** e **recepção**.
- Profissional pode ser **da equipe** (vinculada a um salão) ou **autônoma** (dona
  do próprio negócio).

### Cliente

Marca horário, acompanha a agenda, avalia, indica. Só vê os salões a que está
vinculada. Chega sempre por um salão (link, QR, WhatsApp ou guia).

### Profissional da equipe

Vê a própria agenda em linha do tempo, **sem valores em reais**, os avisos e a
conta. Só ganha a aba **Pedidos** quando o salão escolhe "cada profissional
decide". Permissões por pessoa existem no banco (`confirmar`, `bloquear`,
`servicos`, `clientes`, `ver_repasse`, `telefone`), mas a tela que as edita está
escondida (seção 9).

### Profissional autônoma

Tem o negócio inteiro no app pro: encaixe, serviços, horários, números, clientes
sumidas, fila de mensagens, recados, promoções, local e a assistente. Não entra
mais por cadastro novo.

### Dona e administração

Painel completo. O front **não distingue** dona de administração; a diferença
está só em quem é o `owner_id`.

### Recepção

Abre só agenda, clientes, comanda (PDV), fechar o dia, guia e link. Não vê
Início, faturamento, assinatura nem a Mel do painel.

### Equipe MIMO (plataforma)

Entra em `/plataforma`. Pode abrir o painel de qualquer salão em **modo master**:
uma aba própria (`/admin?mestre=<id>`), com faixa de aviso no topo, em que tudo
que salva vale para o salão. Quem autoriza cada gravação é o banco.

---

## 4. O CAMINHO DA CLIENTE

### Como chega

- **Endereço do salão**: `nome.mimo.com.vc`. Salão sem endereço próprio usa
  `/v/CODIGO`.
- **Link da profissional**: `nome.mimo.com.vc/profissionais/<slug>` ou `/p/<slug>`.
- **QR Code**: é o mesmo endereço com `?via=qr`. Conta a leitura, mostra "Você
  está no {salão}" e abre a folha de entrada sozinha.
- **WhatsApp**: conversando com a assistente do salão, ou por link recebido.
- **Guia de salões**: botão "Agendar pela MIMO" na página do lugar.

### Como se identifica

Há **três regimes**, e qual vale depende de duas chaves no banco:

1. **Código de 6 dígitos** (`entrar_por_codigo`): nome, sobrenome, WhatsApp e o
   código que chega no WhatsApp. Entra sem senha. Padrão na migração: desligado.
2. **Marcar sem cadastro** (`agendar_sem_cadastro`): nome, sobrenome e WhatsApp,
   sem código nem senha. Padrão na migração: ligado.
3. **Conta clássica**: e-mail e senha, ou Google.

Regra em todos: **um WhatsApp, uma conta**. Número que já tem conta é levado a
entrar, não a cadastrar de novo.

Como a página do salão fica em outro subdomínio, a sessão criada ali viaja para
o app pela rota `/visita`.

### Como marca (`src/pages/cliente/Agendar.jsx`)

1. **Serviço**: até 6 de uma vez; vários viram um atendimento só, com duração e
   preço somados.
2. **Profissional**: escolhida, ou "quem tem horário mais perto".
3. **Data**: calendário com os dias abertos e três "datas disponíveis".
4. **Hora**: só os horários livres. Horários que cruzam com outro compromisso
   dela aparecem riscados, com o motivo.
5. **Confirmar**: resumo, sugestões de "aproveita e adiciona" (mesma
   profissional) e "no salão, aproveita e faz também" (outras profissionais em
   sequência), observação opcional.
6. **Sucesso**: "Pedido enviado!" quando o salão confirma, ou "Agendamento
   confirmado!" quando entra direto.

### Depois de marcar

- **Aguardando**: o pedido tem prazo. Sem resposta do salão, o sistema decide
  sozinho conforme a regra do salão (seção 12).
- **Remarcar**: é um pedido de troca; o horário atual fica guardado até a
  resposta. Some se o salão não permite remarcar.
- **Cancelar**: direto, sem checar prazo. Cancelar ou faltar com menos de 24
  horas abre uma tela de ciência que cobre o app até ela ler e concordar.
- **Avaliar**: estrelas e comentário depois do atendimento; o convite sobe
  sozinho.
- **Vir mais cedo**: o salão pode oferecer adiantar o horário.

### O que mais a cliente tem

Agenda (próximos e histórico), perfil, avisos, indicação com créditos, posição
na fila de espera, comprovante da comanda fechada no balcão e o convite para
instalar o app.

### Telas da cliente

| Rota | Arquivo | Para que serve |
|---|---|---|
| `/cliente/home` | ClienteHome | Início: próximos horários, promoções, salões, destaques |
| `/cliente/salao/:id` | ClienteSalao | Página do salão em modo logado |
| `/cliente/salao/:id/categoria/:cat` | ClienteCategoria | Serviços da categoria |
| `/cliente/servico/:id` | ClienteServico | Detalhe do serviço e "com quem" |
| `/cliente/profissional/:id` | ClienteProfissional | Serviços, avaliações e sobre |
| `/cliente/profissionais` | ClienteProfissionais | Lista de profissionais (sem link, ver seção 9) |
| `/cliente/agendamento/...` | Agendar | Data, hora, confirmar e sucesso |
| `/cliente/agendamento/:id` | ClienteAgendamento | Detalhe e ações de um horário |
| `/cliente/meus-agendamentos` | ClienteAgenda | Próximos e histórico |
| `/cliente/fila-espera` | FilaEspera | Posição na fila e sair |
| `/cliente/perfil` | ClientePerfil | Dados, agendas, avisos, instalar, privacidade |
| `/cliente/indicacao` | Indicacao | Código, amigas e créditos |
| `/cliente/notificacoes` | Notificacoes | Central de avisos |
| `/cliente/pagamento/:appt` | ClientePagamento | PIX do sinal (desligado, rota ainda existe) |
| `/cliente/comanda/:id` | ClienteComanda | Comprovante do balcão |
| `/cliente/entrar` | Entrar | Entrar numa agenda por QR, código ou link |
| `/cliente/completar` | CompletarPerfil | Falta o WhatsApp (conta Google) |

Navegação no celular: Início, Agenda, botão central de QR, Avisos, Perfil.

---

## 5. O CAMINHO DO SALÃO

### Cadastro (`/comecar` e `/onboarding`)

Três passos:

1. **Seu plano.**
2. **Seus dados**: CNPJ ativo (consultado na Receita) ou CPF de maior de 18,
   endereço fiscal, e-mail, WhatsApp, senha e termos.
3. **Seu espaço**: identidade, contato, localização, horários e regras.
   Obrigatório: nome, logo ou uma foto, **endereço próprio** (`nome.mimo.com.vc`,
   checado ao vivo), WhatsApp, cidade com pino no mapa e ao menos um dia aberto.

Regras sugeridas no cadastro: antecedência de 60 minutos, cancelamento
"moderado" (12 horas), remarcar permitido, sinal desligado, a casa confirma os
pedidos, 120 minutos para responder.

### Ativação

Tela sem saída até escolher:

- **Tamanho da equipe**: até 3 agendas ou mais de 3.
- **Pagar agora por Pix**: mensal (20% de desconto na primeira), semestral (10%)
  ou anual (15%).
- **Ou 7 dias grátis**, sem cartão.

### Configuração inicial (`/admin/configurar`)

Categorias → Serviços → Profissionais → Quem faz o quê → WhatsApp (opcional) →
Revisão. As etapas travam por dependência. Na revisão, serviço sem profissional
bloqueia; serviço sem preço só avisa.

Enquanto a configuração não termina, o Início é a "home de primeiro acesso"
(quatro passos, link com QR, horário de teste). Depois vira a home do dia.

### Plano e teste

| Plano | Preço | Inclui |
|---|---|---|
| MIMO Pro | R$ 49,90 por mês | até 3 agendas; da 4ª à 10ª, R$ 9,90 cada |
| MIMO Pro+ | R$ 149,90 por mês | até 11 agendas; da 12ª em diante, R$ 7,90 cada |
| Autônoma | R$ 0 | fora do cadastro novo |

- **Teste**: 7 dias, e o relógio só começa com serviços e equipe cadastrados.
- **Depois do teste**: 7 dias em modo leitura, e então o painel pausa (só a tela
  de assinatura fica acessível).
- **Cobrança**: nada é recorrente. O Pix da próxima mensalidade aparece dias
  antes do vencimento; só existe um Pix em aberto por vez.
- **Acessos de administração e recepção**: até 3 por salão, não contam como
  agenda.

---

## 6. O PAINEL DO SALÃO

### Navegação

- **Barra de baixo (celular)**: Início, Agenda, botão "+" (novo horário ou nova
  cliente, conforme a tela), Clientes, Menu.
- **Folha "Menu"**: Equipe, Serviços, Link e QR, WhatsApp, Marketing, Números,
  Horários, Assinatura, Ajustes, Ajuda.
- **Lateral (computador)**: Início, Agenda, Clientes, Serviços, Profissionais,
  Marketing, Relatórios, Configurações.
- **Menu do avatar**: Guia MIMO, Página do salão, Plano e assinatura, Avisos.
- **Topo**: busca, tema claro/escuro, sino, clima.

### Telas

| Rota | Arquivo | Para que serve |
|---|---|---|
| `/admin` | AdminDashboard | Início: faturamento do mês, hoje, ocupação, o que pede resposta, equipe |
| `/admin/agenda` | AdminAgenda | Semana, Dia, Profissional; pedidos; encaixe |
| `/admin/clientes` | AdminClientes | Carteira da casa, nova cliente, ficha |
| `/admin/equipe` | AdminProfissionais | Equipe, convite, acessos ao painel |
| `/admin/servicos` | AdminServices | Cardápio, categorias, combos |
| `/admin/horarios` | AdminHours | Horário padrão do salão |
| `/admin/numeros` | AdminNumeros | O mês por profissional e o QR do mês |
| `/admin/whatsapp` | AdminWhatsapp | Assistente, Pedidos, Mensagens |
| `/admin/promocoes` | AdminPromocoes | Promoções |
| `/admin/recados` | AdminRecados | Recado para a carteira ou a equipe |
| `/admin/ajustes` | AdminAjustes | Central de configuração |
| `/admin/salao` | AdminSalao | Página pública do salão |
| `/admin/link` | AdminLink | Link, QR e link de cada profissional |
| `/admin/assinatura` | AdminAssinatura | Plano, Pix e histórico |
| `/admin/pdv` | AdminPdv | Comanda e caixa (tela de computador) |
| `/admin/repasses` | AdminRepasses | Soma por profissional (só relatório) |
| `/admin/fechar-dia` | AdminFecharDia | Baixa do dia |
| `/admin/guia` | AdminGuia | Guia de vídeos |
| `/admin/configurar` | Configurar | Configuração inicial |
| `/admin/receber` | AdminReceber | Só com PIX ligado |
| `/admin/equipe/:id/parceria` | AdminParceria | Só com parceria ligada |
| `/admin/bancada` | AdminBancada | Só em desenvolvimento |

### Agenda do dia

- **Visões**: Semana, Dia (uma coluna por profissional) e Profissional; lista no
  celular. Arrastar remarca.
- **Pedidos esperando**: faixa no topo, com Confirmar e Recusar.
- **Ações num horário**: concluir (só depois que começou), não veio (só 15
  minutos depois do início), remarcar, mandar WhatsApp, cancelar.
- **Serviço "a combinar"**: ao concluir, pergunta "Quanto ficou?".
- **Encaixe**: primeiro "para quem" (cliente cadastrada ou nova, com nome e
  WhatsApp; dá para marcar "sem WhatsApp"), depois profissional, serviço e hora.
- **Fechar o dia**: veio, não veio, remarcamos.

### Equipe

- **Cadastro em passos**: Dados, Serviços, Horários e, depois de salvar, Acesso.
  WhatsApp e e-mail são únicos na MIMO; cada conta atende em um salão só.
- **Convite**: por WhatsApp (sai pelo número da MIMO), por e-mail ou copiando o
  link `/ativar/:token`. O e-mail dela é obrigatório nos três casos.
- **Ativação**: ela cria a senha no próprio link e aceita os termos.
- **Situações**: dados recebidos, na agenda mas falta ativar, ativa, inativa.
- **Saída**: desativar ou excluir, cancelando ou remarcando os horários futuros.

### Serviços

- Categoria → subcategoria opcional → nome, com sugestões do catálogo.
- **Preço nasce 0,00**: a cliente vê "a combinar". Existe "a partir de".
- **Descrição por IA**: botão "Gerar com IA" em três tons (Elegante,
  Descontraída, Ousada).
- **Combo**: dois ou mais serviços com preço fechado.
- Serviço sem profissional não aparece para a cliente. Serviço com histórico não
  é apagado, só desativado.
- A região do corpo vem da categoria, não é mais pedida no serviço.

### Assistente de WhatsApp (`/admin/whatsapp`)

- **Conectar**: digita o número do salão e recebe um código de pareamento (QR
  como reserva). Sem número próprio conectado, a assistente não liga.
- **Aba Assistente**:
  - nome (padrão Mel; sugestões Mel, Bia, Luna, Clara, Lia, Sofia);
  - tom (Acolhedora, Profissional, Descontraída);
  - emojis, tratamento, tamanho das respostas e saudação;
  - o que faz sozinha (marcar, remarcar, cancelar, em chaves separadas);
  - como fala de preço;
  - quando responde (sempre, só fora do horário, ou se a equipe não responder em
    X minutos);
  - "O que ela precisa saber da casa";
  - números dos últimos 30 dias.
- **Números que ela não responde**: a equipe por padrão, mais os adicionados à
  mão ou por "Puxar das últimas conversas".
- **Testar de verdade**: conversa com a agenda real, sem marcar nada.
- **Aba Pedidos**: quem confirma os horários (a mesma regra dos Ajustes).
- **Aba Mensagens**: o que saiu e o que chegou.
- **Limites**: 200 respostas por dia; pacotes extras por Pix que não vencem.

### Guia de vídeos (`/admin/guia`)

13 guias, 12 com vídeo (arquivos em `public/videos`, 69 MB no repositório):

| Guia | Duração |
|---|---|
| Boas-vindas à MIMO | 3:09 |
| Como instalar no iPhone | 1:31 |
| Como instalar no Android | 1:30 |
| Como instalar no computador | 1:30 |
| Usando a agenda no dia a dia | 2:54 |
| Cadastrando serviços e categorias | 2:22 |
| Adicionando uma profissional | 2:07 |
| Ativando o seu acesso (para a profissional) | 1:30 |
| O link e o QR Code do seu salão | 2:36 |
| A assistente de WhatsApp na prática | 3:07 |
| Como conectar o seu WhatsApp | 1:23 |
| Como configurar a assistente | 5:23 |
| Horários e configurações do salão | **sem vídeo** |

Os vídeos saem do próprio app. A troca para uma CDN está preparada em
`src/lib/videos.js` (`BASE_DOS_VIDEOS`, vazia hoje).

---

## 7. O APP DA PROFISSIONAL

| Quem abre | Rotas |
|---|---|
| Toda profissional | `/pro/agenda`, `/pro/horarios`, `/pro/link`, `/pro/ajustes`, `/pro/avisos`, `/pro/conta`, `/pro/pedidos`, `/pro/fechar-dia` |
| Só autônoma | `/pro/encaixe`, `/pro/servicos`, `/pro/numeros`, `/pro/retorno`, `/pro/enviar`, `/pro/recados`, `/pro/promocoes`, `/pro/local`, `/pro/configurar`, `/pro/assistente` |
| Por chave desligada | `/pro/receber` (PIX), `/pro/contrato` (parceria) |

- **Abas da equipe**: Agenda, Avisos, Conta (e Pedidos, quando o salão deixa).
- **Abas da autônoma**: Agenda, Volta, O mês, Serviços, Ajustes.
- **Telas de espera**: "Aguardando" (cadastro em rascunho ou inativa) e "Sem
  ficha".
- A dona que também atende tem ficha própria e abre a área pro.

---

## 8. A PLATAFORMA E O QUE É PÚBLICO

### Painel interno (`/plataforma`)

| Tela | Para que serve |
|---|---|
| Visão Geral | Indicadores, atividade e saúde da operação (filas e relógio) |
| Salões | Lista, novo cadastro completo, ficha do salão, Pix aguardando com baixa manual, "Entrar no painel" (modo master) |
| Montar salão | A equipe cadastra no lugar da cliente, com as telas do painel dela |
| Cadastros | Quem se cadastrou e o que já montou |
| Pessoas | Lista única, filtros, apagar em lote, números de teste |
| Convites/Vínculos | Por qual canal cada cliente entrou |
| Filas | WhatsApp e e-mail, logs, reprocessar |
| Mensagens | Textos, Bot, Push, IA e Código de entrada (inclui o **número da MIMO**) |
| Recados | Aviso manual para um público |
| Promoções | Criativo da plataforma; pausar as dos salões |
| Catálogo | Categorias, famílias, serviços e técnicas sugeridos aos salões |
| Mel | Frases da Mel do painel |
| Métricas | Séries de 12 semanas |
| SEO e Conteúdo | Páginas, artigos, redirecionamentos, leads |
| Termos e privacidade | Quatro documentos versionados |
| Configurações | Relógio, promover conta, WhatsApp de suporte, "marcar sem cadastro" |
| Guia de salões | 12 abas (abaixo) |

### Guia público de salões (`/saloes`)

- **O que é**: uma página pública por salão, aprovada uma a uma pela equipe.
- **De onde vêm os lugares**: planilha gerada a partir do Google Places
  (scripts locais), cadastro manual, ou espelho de um salão que já usa a MIMO.
- **Texto**: montado a partir dos dados, sem IA; a IA é opcional e nada vai ao ar
  sem aprovação.
- **Endereços**: `/saloes`, `/saloes/regiao/:regiao`, `/saloes/:cidade`,
  `/saloes/:cidade/:categoria`, `/saloes/:cidade/:salão`, coleções por bairro e
  por horário.
- **Página do lugar**: fotos, informações, sobre, dicas, perguntas frequentes,
  "É o seu salão?", outros lugares por perto. O botão principal é sempre o da
  MIMO ("Agendar pela MIMO" ou "Quero marcar aqui").
- **Sem nota nem avaliação** na página pública; a nota do Google só serve à
  triagem interna.
- **Convite para seguir o Instagram da MIMO**: abre antes de qualquer saída da
  página do salão (WhatsApp, ligar, rota, Instagram do salão, site,
  compartilhar), em todo toque, até a pessoa tocar em "Seguir". No computador,
  abre também quando o mouse sai pelo topo, mesmo para quem já seguiu.
- **Dono do salão**: "Sou responsável" registra o interesse; ao confirmar, ele
  recebe um link para enviar até 8 fotos, sem login. Também pode pedir correção
  ou remoção.
- **Operação comercial** (abas do guia na Plataforma): Revisar, Desempenho, Ao
  vivo, Abordagem (mini-CRM), WhatsApp do guia (a Mel), Onboarding por WhatsApp,
  Comercial (a Lia), Instagram, Publicadas, Importar, Páginas da cidade e
  Interesses.

### Site, blog e legal

- **Landing** em `/` para quem não está logado; fala com o salão.
- **18 páginas por intenção de busca** (`src/conteudo/paginasSeo.js`), que o
  banco pode sobrescrever.
- **Blog**: `/blog`, com artigos editados na Plataforma.
- **Institucional**: `/planos`, `/sobre`, `/contato`.
- **Legal**: `/termos` (cliente, profissional, salão) e `/privacidade`,
  versionados; versão nova obriga novo aceite.
- **Site estático**: o build gera um HTML por rota, com título, canonical, Open
  Graph e sitemaps por cidade. Republica sozinho quando o conteúdo muda.
- **AdSense**: só a identificação do site (`ads.txt` e meta); não há anúncio.
- **Search Console**: sincronizado pela função `gsc-sincronizar`.

### Links públicos com token

| Rota | Para que serve |
|---|---|
| `/v/:codigo` | Link/QR antigo do salão |
| `/p/:slug` | Página da profissional |
| `/ativar/:token` | Profissional ativa o acesso |
| `/acesso-painel/:token` | Administração ou recepção ativa o acesso |
| `/equipe/:codigo` | Coleta de dados de quem vai entrar na equipe |
| `/s/:token` | Criar senha (cadastro feito pelo WhatsApp) |
| `/visita` | Passa a sessão do subdomínio para o app |
| `/r/:token`, `/c/:token` | Links rastreados (pedido e disparo) |
| `/instagram` | Conta o toque e leva ao Instagram |

---

## 9. O QUE ESTÁ DESLIGADO, QUEBRADO OU DESALINHADO

### Construído e desligado por decisão

| O quê | Como está desligado |
|---|---|
| Sinal por PIX da cliente | `PIX_LIGADO = false` esconde as telas do salão; a migração 264 pôs todos os salões em `pagamento_modo = 'nao'` |
| Contrato de parceria | `PARCERIA_LIGADA = false` |
| Vínculo, Repasse e Permissões no cadastro da profissional | `ETAPAS_COMPLETAS = false` |
| Autônoma no cadastro novo | `AUTONOMA_NO_CADASTRO = false` |
| Mensalidade no cartão e Pix Automático | travados no banco; a função ainda expõe as ações |
| Bancada | só em ambiente de desenvolvimento |

### Riscos e defeitos encontrados na leitura

- **O PIX da cliente depende só de um dado.** Nenhuma tela da cliente lê
  `PIX_LIGADO`. Um salão alterado no banco reativaria o pagamento para a cliente
  com as telas do salão escondidas. A rota `/cliente/pagamento/:appt` continua
  acessível.
- **Fila de espera sem porta de entrada.** O formulário de entrar na fila
  (`ListaEsperaForm.jsx`) não é usado por nenhuma tela; a cliente vê a posição,
  mas não tem como entrar.
- **Busca do topo do painel não funciona.** Leva a `/admin/clientes?busca=…`,
  que não lê o parâmetro. O "Ctrl + K" é só rótulo.
- **"Proprietário" e "Online" são textos fixos** no topo do painel, para
  qualquer papel.
- **Recepção sem caminho para a comanda.** A rota é permitida, mas o único link
  fica em Ajustes, que ela não abre.
- **`/cliente/profissionais` órfã**: nenhuma tela leva a ela, e ela lista
  profissionais sem filtrar pelos salões da cliente.
- **"Manter conectado" no login não tem efeito**: o valor é gravado e nunca lido.
- **Indicação frágil**: o código fica guardado só na aba e se perde no salto
  para o subdomínio do salão.
- **Três regimes de identificação da cliente convivem** (código, sem cadastro,
  senha). Cliente criada só por código não tem senha para trocar o e-mail.
- **Atalho "Compartilhar" pode sumir no guia**: os atalhos são cortados em 4.
- **Texto contra a regra do guia**: frases prontas prometem "os salões mais bem
  avaliados", e o guia declara não publicar nota.
- **Disparo da Plataforma depende da aba aberta**: fechou, para.
- **Canal Meta Cloud incompleto**: sem modelo aprovado, lembrete fora da janela
  de 24 horas não sai.
- **Sino da Plataforma sem ação** e abas vazias em Mel (Estatísticas, Avatares).

### Sobras do nome antigo e de outras fases

- **"Agenda Mel" ainda aparece em**: nome do PWA da cliente
  (`vite.config.js`, "MIMO — Agenda Mel"), assinatura sob o logo no login da
  cliente, nome do aparelho conectado no WhatsApp (`docker-compose.yml`),
  `package.json`, cabeçalhos de scripts e de migrações antigas, título do README.
- **`setup_completo.sql` parou na migração 270.**
- **`supabase/functions/LEIAME.md` e o topo do README** descrevem passos
  antigos.
- **`vercel.json` e `public/_redirects`**: restos de hospedagem anterior.
- **Arquivos sem uso**: `Topbar.jsx`, `ListaEsperaForm.jsx`, `CategoriaCard.jsx`
  e três arquivos de arte em `src/assets`.
- **Três gerações de CSS de onboarding** carregadas juntas (7.410 linhas).
- **`base.css` é cópia manual de trechos do `app.css`.**
- **Tabelas sem tela**: afiliados (`affiliate_*`), `platform_transactions`,
  `client_nudges`, `caixa_movimentos`.
- **Produção roda numa branch de trabalho** fixada no `.bat`
  (`claude/aesthetic-services-booking-app-b327z0`).

---

## 10. O QUE DEPENDE DO BANCO, NÃO DO CÓDIGO

Chaves em `config_publica` que mudam o comportamento sem novo deploy:

| Chave | O que controla |
|---|---|
| `entrar_por_codigo` | Cliente entra pelo código de 6 dígitos |
| `agendar_sem_cadastro` | Cliente marca só com nome e WhatsApp |
| `whatsapp_instancia_casa` | O número da MIMO (convites, código, reserva) |
| `ia_agente`, `ia_provedor`, `ia_modelo` | Agente ligado, provedor e modelo |
| `guia_instagram` | Convite do Instagram: ligado, textos, dias |
| `whatsapp_suporte` | WhatsApp de suporte da MIMO |
| `instagram` | O @ da MIMO |

Por salão: `aceite_modo`, `minutos_para_aceitar`, `ao_expirar`,
`antecedencia_min_minutos`, `permite_remarcar`, `politica_cancelamento`,
`pagamento_modo`, limites por cliente e as opções da assistente.

---

## 11. IDENTIDADE VISUAL HOJE

- **Nome**: MIMO e MIMO Pro. Slogan "Beleza na palma da mão".
- **Logo**: coração em traço rosa (`#FF2F73`) e nome em vinho (`#65142f`).
  Arquivos `public/mimo-logo.svg` e `public/mimo-pro-logo.svg`.
- **Tema**: claro, com cartões brancos e sombra suave. Botão principal em
  gradiente rosa; pílulas; cabeçalho da home do painel em gradiente ameixa.
- **Cores da interface** (`src/base.css`):

| Uso | Cor |
|---|---|
| Rosa principal | `#ff2d7a` |
| Rosa claro | `#ff7baa` |
| Rosa escuro | `#e0155f` |
| Ameixa | `#3d0c4e` |
| Roxo / violeta | `#aa4cff` / `#b8a7f7` |
| Texto | `#1f2026`, apoio `#6b6f7a` |
| Fundo | `#f8f7fa` |
| Verde / azul / vermelho | `#12a06a` / `#3a6fd8` / `#b3123c` |

- **Desalinho de cor**: o logo usa `#FF2F73` e `#65142f`; a interface usa
  `#ff2d7a` e `#3d0c4e`.
- **Tipografia**: Poppins (400 a 700) em tudo. No site e no cadastro, Anton nos
  títulos e Caveat em detalhes manuscritos. Fontes locais em `public/fontes`.
- **Ícones**: `lucide-react` e alguns SVGs próprios.
- **Tema escuro**: opcional, só no painel do salão e na página pública do salão.
  App da cliente, área pro, Plataforma e site são só claros.
- **Vitrine de estilo**: a página `/estilo` mostra os componentes, sem banco.
- **Raios**: cartão 16 px, controle 12 px.

---

## 12. AS REGRAS QUE O SISTEMA APLICA

### Quem confirma um pedido

`salons.aceite_modo`:

- **automatico**: entra confirmado na hora.
- **casa** (padrão): o salão confirma.
- **profissional**: cada profissional decide.

Prazo para responder de 5 minutos a 2 dias (padrão 120 minutos). No silêncio,
`ao_expirar` decide: **confirma** (padrão) ou **cancela e avisa**. Pedido cujo
horário já passou é cancelado.

### Regras de agenda

- **Antecedência mínima**: padrão 60 minutos.
- **Remarcar**: permitido por padrão; a troca feita pela cliente passa pela
  confirmação.
- **Cancelamento**: a política (6, 12 ou 24 horas) só tem efeito financeiro, e o
  financeiro está desligado. Hoje a cliente cancela a qualquer momento.
- **Limites por cliente**: horários futuros e faltas, de 1 a 5 (padrão 2).
- **Primeiro horário de cliente nova**: igual às outras, a casa confirma, ou só
  a equipe marca.
- **Um WhatsApp, uma conta**; cada profissional atende em um salão só.

### Regras de mensagem

- **Silêncio** das 21h às 8h para envios automáticos.
- **Teto** de 300 mensagens por dia por salão.
- **Um lembrete por atendimento**; novas tentativas em 2, 8 e 32 minutos.
- A cliente desliga com `SAIR` ou pela preferência de lembretes.
- **Sem número próprio conectado, nada sai sozinho** pelo número da MIMO em nome
  do salão.

### Regras da assistente

- **Só marca depois do "sim"** da cliente.
- **Ferramentas**: listar serviços, listar profissionais, horários livres,
  marcar, cancelar, remarcar, chamar uma pessoa, encerrar a conversa.
- **Chamar uma pessoa** pausa a assistente por 2 horas naquela conversa.
- **Equipe respondeu pelo celular**: ela silencia 2 horas com aquela cliente.
- **Encerrar**: 6 horas para assunto fora do salão, 24 horas para ofensa.
- **Tetos**: 200 respostas por dia por salão e 10 por número.

### Limites contra abuso

| O quê | Limite |
|---|---|
| Entrar com senha | 8 tentativas a cada 15 minutos por número |
| Pedir link de acesso | 3 por hora por número |
| Marcar sem cadastro | 3 por hora por número |
| Código de 6 dígitos | vale 10 minutos |
| Convite da equipe por e-mail | 3 por hora por profissional |
| Convite da equipe por WhatsApp | 3 por dia por número; o que não saiu não conta |
| Convites por salão | 20 por hora |
| Descrição por IA | 5 a cada 10 minutos por salão |

### Regras de produto (privacidade e tom)

- **Nada vai a um salão sem o "sim" da cliente** depois do resumo (guia).
- **Sem IP e sem cookie** na contagem de visitas do site.
- **Sem "responda SAIR"** nos textos de disparo.
- **Sem nota ou avaliação** nas páginas públicas do guia.
- **Sem linguagem de barbearia.**
- **Termos publicados não se editam**; versão nova pede novo aceite.

---

## 13. OS ESTADOS DE UM AGENDAMENTO

Os estados são texto com validação no banco (não há tipo enumerado).

| Estado | Rótulo para a cliente | Como chega |
|---|---|---|
| `pendente` | Aguardando confirmação | pedido novo, quando o salão confirma |
| `confirmado` | Confirmado | salão confirmou, entrou direto, ou o prazo venceu com "confirma" |
| `concluido` | Concluído | baixa do salão, ou conclusão automática |
| `faltou` | Não compareceu | sempre manual |
| `cancelado` | Cancelado | cliente, salão, profissional ou prazo vencido |
| `aguardando_pagamento` | Aguardando pagamento | só com PIX ligado; hoje não acontece |

**O que acontece sozinho:**

- **Pedido sem resposta**: confirma ou cancela, conforme a regra do salão.
- **"Fulana veio?"**: pergunta 5 minutos depois do fim, nunca entre 22h e 7h.
- **Conclusão automática**: 3 horas depois da pergunta; sem pergunta, 24 horas
  depois do fim.
- **Correção**: "não veio" pode desfazer uma conclusão automática por 72 horas.
- **Falta contestada**: a cliente pode responder "Eu compareci".

**Remarcação**: o pedido de troca é um `pendente` ligado ao horário antigo, que
fica guardado até a resposta.

**Relógio** (pg_cron no banco): fila de WhatsApp, e-mail e push a cada minuto;
rotinas de agenda a cada 5 minutos.

---

## 14. ENDEREÇO, MAPA E LOCALIZAÇÃO

- Cada salão tem endereço, cidade, bairro, CEP e um pino no mapa (obrigatório no
  cadastro).
- A página do salão mostra o mapa e o botão de rota.
- O guia tem "perto de você", regiões e coleções por bairro.
- **A cliente vai ao salão.** Não existe atendimento em domicílio nem endereço
  da cliente.

---

## 15. WHATSAPP EM UMA PÁGINA

- **Número do salão**: conectado pela dona na tela, por código de pareamento.
  Por ele saem lembretes, confirmações, recusas, "Remarcado!", ofertas de vaga,
  convites para avaliar e as respostas da assistente.
- **Número da MIMO ("número da casa")**: escolhido em Plataforma › Mensagens ›
  Código de entrada. Por ele saem o convite de acesso da profissional, o código
  de 6 dígitos, o link de criar senha e a reserva quando o número de um salão
  cai. **Sem ele definido, o convite da equipe por WhatsApp não sai.**
- **Outros números na mesma Evolution**: a Mel do guia, a Lia (comercial) e os
  chips de disparo.
- **Canal manual**: salão sem número conectado; a equipe envia com um toque.

---

## 16. COMO SE PUBLICA

Tudo pelo `evolution/Conectar_MIMO_VPS.bat`:

| Opção | O que faz |
|---|---|
| B | Aplica as migrações que faltam |
| 9 | Publica as 26 funções |
| 2 | Publicação completa: código, banco, app e guia |
| A | Publicação rápida: só o app |
| 1 | Terminal na VPS |
| 3, 4, 5 | Estado dos serviços e logs |
| 6, 7 | Empurrar a fila e diagnóstico |
| 8, W | Conectar e religar o WhatsApp |
| P | Configurar push |
| N | Trocar o número da casa |
| V, R | Pôr outra branch no ar e voltar |

Ordem segura depois de mudança com migração: **B**, depois **9**, depois **A**.

A VPS roda Evolution, Postgres e Redis da Evolution, e o Caddy, que serve o site
estático, os subdomínios dos salões (certificado curinga) e encaminha robôs para
a função `pagina-publica`.

---

## 17. MODO DEMONSTRAÇÃO

- Liga só no build com `VITE_DEMO=1`; nunca vai para produção.
- `?demo=` escolhe a persona: `cliente`, `profissional`, `admin`, `plataforma`,
  `google`, `google-dona`, `sair`.
- O salão de exemplo é o "Studio Mel", em Santos.
- Nada é gravado de verdade: as escritas "dão certo" e somem ao recarregar.
- É o modo usado para gravar os vídeos do guia.

---

## 18. LINHA DO TEMPO

| Versões | O que entrou |
|---|---|
| 2.x | Dois ambientes, sessão por cookie, endereço próprio do salão |
| 3.2–3.16 | Site separado do app; guia de salões; HTML estático |
| 3.17–3.50 | Guia em escala: IA opcional, regiões, "Publicar agora", site ao vivo, WhatsApp do guia |
| 3.60–3.78 | Google, promover salão do guia, assistente comercial, só salão no cadastro |
| 3.79–3.94 | Página pública do salão, ativação por Pix, área da equipe, planos e mensalidade |
| 3.95–3.99 | Assistente de WhatsApp por salão, no número do salão; limites e respostas extras |
| 4.0–4.18 | Agenda nova, fotos na AWS, disparo, marcar sem conta, push por conta |
| 4.19–4.32 | Redesenho do painel, tema escuro, barra de baixo com Menu |
| 4.33–4.66 | Convite de instalar, convite da profissional, administração e recepção, cadastro pela Plataforma |
| 4.67–4.91 | Link e QR, entrada pelo QR, código de 6 dígitos, passe de instalação |
| 4.92–4.99 | Modo master, categorias com capa e subcategoria |
| 5.0–5.9 | Encaixe com cliente do salão, privacidade do WhatsApp, mensagens do salão |
| 5.10–5.19.6 | Vídeos do guia, descrição por IA, puxar das conversas, Instagram em todas as saídas, número da MIMO pela tela |

O histórico detalhado, versão a versão, está no `README.md`.

---

## 19. ARQUIVOS PARA OLHAR PRIMEIRO

| Para entender | Abra |
|---|---|
| Rotas e travas de acesso | `src/App.jsx`, `src/rotas/*`, `src/components/ProtectedRoute.jsx` |
| Ambiente e papéis | `src/lib/ambiente.js`, `src/context/AuthContext.jsx` |
| Fluxo de marcar | `src/pages/cliente/Agendar.jsx` |
| Página pública do salão | `src/pages/publico/VitrineDoSalao.jsx`, `src/components/salao/PaginaSalao.jsx` |
| Navegação do painel | `src/components/AdminShell.jsx`, `src/components/ProShell.jsx` |
| Agenda do salão | `src/pages/admin/AdminAgenda.jsx`, `src/lib/acoesDoHorario.js` |
| Equipe e convites | `src/pages/admin/AdminProfissionais.jsx`, `src/lib/equipe.js`, `supabase/functions/acesso/index.ts` |
| Planos e preços | `packages/core/planos.js`, `src/lib/acesso.js` |
| Assistente (IA) | `supabase/functions/_shared/agente.ts`, `supabase/functions/whatsapp-webhook/index.ts` |
| Fila de mensagens | `supabase/functions/enviar-whatsapp/index.ts` |
| Regras de confirmação | `supabase/111_aceite_da_casa.sql`, `supabase/270_quem_fica_sabendo.sql` |
| Guia público | `src/components/guia/PaginaDoLugar.jsx`, `packages/core/guiaTexto.js` |
| Plataforma | `src/rotas/RotasPlataforma.jsx`, `src/components/plataforma/Shell.jsx` |
| Chaves desligadas | `src/lib/pixLigado.js`, `src/lib/contratoParceria.js` |
| Cores e fontes | `src/base.css`, página `/estilo` |
| Publicação | `evolution/Conectar_MIMO_VPS.bat`, `evolution/Caddyfile`, `supabase/aplicar.sh`, `supabase/publicar.sh` |

---

## HANDOFF PARA DESIGN/PRODUTO

**O que está forte:**

- O caminho da cliente até o horário marcado, pelo link, pelo QR ou pelo
  WhatsApp, tudo caindo na mesma agenda.
- A assistente no número do próprio salão, com o jeito que a dona escolhe.
- A regra de confirmação com prazo, que nunca deixa pedido sem resposta.
- O guia de vídeos dentro do painel.

**Onde a experiência pede decisão:**

1. **Como a cliente se identifica.** Três regimes convivem; escolher um e
   aposentar os outros simplifica a entrada e resolve a conta sem senha.
2. **Pagamento pelo app.** Está inteiro e desligado, à espera da regra do saque.
   Enquanto isso, a política de cancelamento não tem efeito prático.
3. **Fila de espera.** Falta a porta de entrada para a cliente.
4. **Permissões da profissional.** Existem no banco e não têm tela.
5. **Navegação do painel.** Celular e computador usam nomes diferentes para a
   mesma coisa (Equipe/Profissionais, Números/Relatórios, Ajustes/Configurações),
   e WhatsApp, Link e QR e Horários não estão na lateral do computador.
6. **Recepção.** Tem permissão para a comanda, mas não tem caminho até ela.
7. **Busca do painel.** Está na tela e não funciona.
8. **Guia para a profissional.** Os vídeos vivem no painel do salão; a
   profissional só recebe o de ativação por encaminhamento.

**O que não foi verificado neste levantamento:**

- Os valores reais das chaves em produção (seção 10).
- As políticas de acesso linha a linha no banco.
- O app nativo em `apps/mobile`.
- Se as tabelas listadas como "sem tela" são usadas só por função no banco.

---

## Evolução pós-5.19.6: instalação do MIMO Pro (migração 315)

A Plataforma › Salões mostra a instalação identificada da dona e a proporção das fichas profissionais ativas; a ficha do salão mostra os sistemas por profissional. A dona que atende aparece também na equipe. `instalacoes_pro` guarda uma evidência por conta e sistema (Android, iOS, computador). A RPC `registrar_instalacao_pro` usa `auth.uid()` e aceita apenas donas ou profissionais ativas com papel pro; a leitura `plataforma_instalacoes_pro` exige `eh_plataforma()`. O modo master e a demo não registram. No ambiente pro, `AuthContext` observa `appinstalled` ou a abertura standalone, sem registrar acessos comuns. Instalações antigas são identificadas ao abrir o app; ausência de evidência não significa desinstalação. Não se registra cliente, IP ou identificador físico. Aplicar 315 antes do build do app.


## Evolução: Pessoas (migração 316)
A lista de Pessoas mostra a instalação identificada do MIMO Pro e filtros de adoção. A RPC `plataforma_pessoas_detalhes(uuid[])`, restrita à Plataforma, retorna dados por ID e destinos reais de dona, profissional, administração, recepção e cliente. Nome clicável leva à ficha do salão para dona com um único salão ou à equipe com a profissional destacada; demais contas têm ficha própria com os vínculos. Não presume instalação de clientes ou outros papéis não elegíveis.


## Evolução: Central de Push Pro (migração 317)
Plataforma › Mensagens › Push mantém os modelos automáticos e ganha público de donas e profissionais ativos por salão, instalação histórica e número de assinaturas Web Push por conta. Filtros e seleção deduplicada por usuário; envio manual confirmado (até 500) insere notificações apenas para contas ainda elegíveis com assinatura, sem WhatsApp/e-mail, e aciona a fila atual. Resultado é enfileiramento, não entrega. Pessoas passa a exibir disponibilidade e link direto à central. A RPC não expõe tokens ou endpoints; leitura e envio exigem eh_plataforma(). Não identifica a origem exata da assinatura Web Push.


## Evolução: rastreamento Web Push (migração 318)
`push_entregas` guarda tentativa por notificação e assinatura, com token aleatório de escopo limitado (30 dias) e datas de aceite, falha, recebimento, exibição, clique e carregamento web. A Edge `enviar-push` gera o token e registra o aceite; `sw.js` registra eventos sem sessão e leva o token ao app no clique; `main.jsx` confirma carregamento e remove o parâmetro. RPC de eventos aceita apenas token e evento permitido; histórico restrito à Plataforma, últimas 50 campanhas manuais, contagem por conta. Web Push automático também coleta eventos; Expo não. Sem retroatividade, confirmação de leitura ou garantia de entrega. Publicar migração 318, Edge Functions e app (B, 9, A).


Correção do rastreio: histórico atualiza automaticamente enquanto visível e ao recuperar foco; mostra número de tentativas e distingue aceite sem rastreio. RPC anônima usa somente apikey para chave publishable e Bearer para JWT legado; abertura tenta novamente em falha de rede e SW tenta abrir janela se a navegação falhar. Edge registra erros das RPCs de rastreamento sem registrar tokens. Publicar 9 e A; nenhuma migração nova.


Correção 319 (5.19.7): token também no fragmento do destino Web Push para SW antigo; abertura v2 só com documento visível e focado durante 2 s. Clique inferido via link fica separado do clique direto. Aberturas anteriores são mantidas como legado não validado. Publicar B, 9, A. Não confirma leitura nem garante atualização do SW Android.


Correção 320 (5.19.8): push_subscriptions ganha ambiente nullable, sem inventar origem das assinaturas antigas. O PWA registra o ambiente com registrar_celular_ambiente, só após perfil compatível; assinaturas sem ambiente não entram na fila. A fila também separa variante dos tokens Expo, preserva formato das RPCs e usa rota/papel para o destino. Central Pro e Pessoas contam apenas Web Push Pro. Abrir os apps atualizados para reclassificar assinaturas já concedidas. Publicar B e A; Edge não mudou.


Migração 321: Histórico de campanhas Push Pro ganha exclusão com confirmação. `push_campanhas_ocultas` guarda o pedido e autor/data da exclusão; a RPC restrita à Plataforma oculta antes do limite de 50 campanhas. Não apaga notifications, push_entregas ou cancela a fila. A exclusão é global para a Plataforma. Publicar pela opção A.


Migração 322: compatibilidade temporária para assinaturas Web Push sem ambiente. Usa legado apenas se não houver assinatura confirmada no ambiente requerido; nunca seleciona assinatura confirmada oposta. Central e Pessoas identificam legado como disponível, sem fingir que é Pro confirmado. Edge aponta link legado ao domínio correto e SW abre destino entre domínios. A notificação legada ainda pode aparecer no app de origem até reclassificação. Publicar B, 9, A. Sem backfill por suposição.


Migração 323: Abordagem possui envio manual individual por chips próprios cadastrados em Disparo, seleção, estado e conexão QR. Edge disparo ações abordagem_estado e abordagem_enviar, reserva idempotente por pedido, valida salão e preferência de contato, registra abordagem após aceite. Não utiliza instâncias de terceiros nem a Mel/comercial automatizada. Respostas no WhatsApp habitual. Publicar B, 9, A. Teste real pendente.


Abordagem: gerador Claude no editor, catálogo igual ao painel IA (Haiku/Sonnet/Opus 5.5), objetivos comerciais e instrução livre, contexto real consultado na fila, rascunho editável/restaurável. Ações abordagem_modelos e abordagem_escrever na Edge disparo, acesso Plataforma e exclusão de contatos bloqueados. Não envia automaticamente. Sem migração nova; publicar 9 e A após atualizar checkout. Disponibilidade real dos modelos depende da chave Anthropic.


Abordagem: gerador Claude ampliado para 27 objetivos agrupados (primeiro contato, benefícios, guia, retorno e estilo); instrução em textarea; modal com corpo rolável, gerador sem encolhimento e ações fixas no rodapé. Sem migração. Atualizar checkout, Edge disparo e site (B → 9 → A). Teste visual em produção pendente.


324: Copiloto Comercial na Abordagem. Caixa de conversas por chip próprio e telefone, registro do envio aceito e eventos textuais do webhook (inclusive fromMe), deduplicação por ID, análise Claude sob demanda, rascunho editável e aprovação humana. Não envia nem muda status automaticamente. Histórico anterior não importado, mídia não interpretada. B → 9 → A. Testes reais pendentes.


325: copiloto contextual e memória comercial persistida por conversa. Perfil salvo somente se última mensagem ainda corresponde à análise, com temperatura heurística, etapa, sinais, necessidades, objeções, responsável, sistema atual, lacunas e próximo passo. Contexto do guia + últimas 60 mensagens + memória anterior; instrução autenticada da equipe separada de conteúdo externo. Sonnet padrão; sem envio ou alteração de status automáticos. B → 9 → A. Validação de API, SQL e build pendente.


Copiloto: som de novas respostas (Web Audio desbloqueado por interação), contagem de conversas novas e monitor único a cada 4 s enquanto Abordagem está montada; sem som no primeiro carregamento. Preferências locais de som e geração automática, esta apenas para conversa aberta, após 1,8 s de estabilidade, uma tentativa por ID de mensagem, preserva edição humana e permite regeneração manual. Nenhum envio automático. Sem migração ou Edge nova. Publicar A. Navegador pode suspender polling/áudio em segundo plano. Validação real pendente.


326: Copiloto com treinamento comercial global editável, controle otimista de revisão, base injetada na análise, regra inicial de não oferecer demonstração inexistente. Registro das análises a partir desta migração (prompt comercial, contexto, modelo, revisão, resultado ou erro); exportação JSON da conversa registrada e diagnósticos, sem telefone explícito no cabeçalho, com limites declarados e aviso de revisão de dados pessoais. Interface em três colunas, compositor fixo, busca, navegação por abas em telas menores. Não altera envio manual. B → 9 → A. Testes de build, SQL e navegador pendentes.


Copiloto: correção de prazo HTTP no navegador. fetchResiliente antes abortava todas as chamadas em 15 s, inclusive Claude com até duas chamadas de 25 s. Ações de geração e exportação da Edge disparo passam a ter 95 s; demais chamadas mantêm 15 s, sem retry automático de POST de envio. Mensagens de falha de transporte mais claras e log de duração da IA sem conteúdo da conversa. Hipótese de timeout baseada no código, não confirmada por logs de produção. B → 9 → A para incluir diagnóstico Edge; sem migração nova.


Copiloto qualificação v2: separa score de interesse, compatibilidade, necessidade, intenção de compra e viabilidade operacional; objetivo comercial, lacuna crítica e risco. Estratégia distingue qualificação de cadastro, não reduz interesse por limitação interna, prioriza benefício declarado e correção transparente de promessas. IA max 3800 tokens e timeout de 40 s por tentativa só neste fluxo, diagnóstico de saída incompleta com stop_reason e tamanho. Sem migração (perfil JSONB). Não altera direção histórica sem evidência de provedor. Sem envio automático. B → 9 → A. Teste real pendente.


327: reconciliação de autoria no Copiloto por ID do provedor, chip e destinatário, inclusive registros antigos comprovados; webhook exige fromMe explícito. Indicador de digitação opcional no envio aprovado via delay nativo da Evolution (1,2 a 9 s, depende do provedor); não sinaliza durante geração. Divisão manual do rascunho em duas partes, segunda exige novo clique de aprovação; sem envio automático. Timeout HTTP de abordagem_enviar 60 s, sem retry de envio. B → 9 → A. Build e teste real da presença e autoria pendentes.


Copiloto: SPEC_COMERCIAL_MIMO v1 em docs/SPEC_COMERCIAL_MIMO.md e módulo Edge compartilhado, injetada no gerador inicial e no copiloto. Planos consultados pela RPC comercial_planos e formatados pelo mesmo helper da Lia; corrige oferta antiga de autônoma grátis e demonstração. Treinamento editável complementar. Sem migração; B → 9 → A. Não verificado banco de produção/build.


Proteção comercial: PITCH_AGENDA compartilhado entre guiaMetricas e Abordagem; guardas de oferta antiga na geração e envio direto, saudação automática reconhecida por padrões conservadores e resposta fixa sem preço, segunda saudação na sequência aguarda humano. Não é detecção infalível. Sem migração. B → 9 → A.


328: transferência manual da Abordagem para onboarding existente no mesmo chip. Consentimento revisado pelo operador e confirmação da cliente; lead vinculado à conversa, separado do roteamento original; sugestões revisáveis de serviços/equipe/horários confirmadas pelo agente. Modo persistente, lease de processamento, pausa/retomada na próxima mensagem, bloqueio de envio comercial enquanto ativo, captura de bolhas enviadas, tutoriais em links públicos por etapa. A implantação atual coleta e prepara cadastro; ainda não configura integralmente serviços com preços/duração, equipe, regras, assistente e fotos. Não confundir cadastro concluído com salão configurado. Sem simulação isolada nesta versão. B → 9 → A. Testes reais pendentes; URLs de vídeos não verificadas em produção.


329: guia_onboarding_conferir respeita telefone_e_de_teste (lista telefones_que_repetem, Plataforma > Pessoas > Números de teste); implantação permite fichas distintas em outros chips para números de teste, sem duplicar a ficha da própria conversa. Mantém validação de e-mail, documento, nome, consentimento e opt-out. Números ficam no banco, nunca no Git público. Ensaio SQL com rollback disponível; execução pendente. Publicação: B.


330: exceção de duplicidade do CNPJ institucional da MIMO somente com telefone autorizado em telefones_que_repetem; o motor envia o telefone do remetente ao consultar documento. Mantém dígito verificador, Receita ativa, CPF, e-mail, nome, consentimento e opt-out. Documento já utilizado não encerra a coleta; permite correção/ajuda. Retomada manual reabre somente lead encerrado por ja_cadastrado na etapa documento antes de gerar link, preservando dados comerciais. Requer B → 9 → A. Ensaio SQL incluído, não executado; não altera unicidade do cadastro final ou regras de cobrança.


331: reinício de conversa apenas para números autorizados em telefones_que_repetem. Operador confirma, RPC verifica sessão ativa, última mensagem e envio/implantação em andamento; arquiva sessão original e cria nova ID no mesmo chip/telefone, com ficha comercial e onboarding vazios. Histórico exportável (últimos 50 testes anteriores), link pendente invalidado, nenhum salão/conta removido e nenhum envio automático. Caixa mostra teste vazio, permite gerar primeira abordagem. Captura ignora ecos já registrados em sessão arquivada; reserva de envio bloqueia sessão arquivada. CRM, métricas do guia, opt-out e mensagens no aparelho não são zerados. B → 9 → A. Build/SQL em produção pendentes.


SPEC comercial v2: treinamento a partir de simulação de venda com sistema e bot existentes. Deixa clara agenda própria desde cedo; evita escolha binária e encerramento prematuro; separa interesse de compatibilidade, esclarece requisito indispensável, avalia teste sem sugerir operação simultânea em produção. Recusa clara continua encerrando. Regresso manual documentado em docs/testes/REGRESSAO_COMERCIAL_SISTEMA_ATUAL.md; sem migração; B → 9 (A opcional, sem frontend). Não executado com Claude em produção.


## Revisão 5.20.0 (migração 344)
**Revisão das entregas 315 a 343 (5.20.0, migração 344; B, 9 e A).** Revisão de código das três frentes que entraram entre 05/12 e 07/12 (instalação e push; Abordagem e Copiloto; implantação pela Clara), com as 343 migrações aplicadas do zero num Postgres local (duas vezes, para provar que repetir não quebra), auditoria de permissões das 53 funções e 11 tabelas novas, e checagem de tipos das 26 funções. O que foi corrigido:
- **Copiloto não via a resposta da dona.** A conversa era procurada por igualdade exata de telefone; o WhatsApp entrega muitos números sem o nono dígito. `abordagem_capturar`, `abordagem_abrir_conversa` e `implantacao_pegar` passam a comparar por `guia_whats_chave`.
- **IA repetindo chamada paga.** Em `_shared/ia_json.ts` (usado por Copiloto, Clara, Mel do guia e Lia): esforço de raciocínio baixo com reserva para modelo que não aceita o parâmetro, piso de 4096 tokens, texto fixo do sistema em cache, e sem repetir a chamada quando a resposta foi cortada por tamanho ou recusada.
- **Travas de envio na Abordagem.** O servidor recusa mandar quando a última fala da cliente pede para não receber contato (antes só o rascunho era zerado), e segura um segundo texto para o mesmo contato enquanto houver envio não confirmado nos últimos 15 minutos; quem conferiu no WhatsApp confirma e segue (`src/lib/abordagemEnvio.js`).
- **Tela do Copiloto.** Rascunho digitado não se perde mais quando chega mensagem nova ("mantenha o texto que está escrito"); leitura a cada segundo ignora resposta velha e pausa com a aba escondida; fechar pelo fundo pede confirmação; sem a tabela de personas a tela não trava mais em silêncio. Só o primeiro nome do dono vai para a IA.
- **Push.** Rastreio de entrega só para a campanha manual da Plataforma (aviso comum de cliente não gera mais linha); conta sem ambiente de destino recebe também em assinatura antiga; token inválido não fica tentando por 2 minutos; abertura conta com o app já aberto; `conferirPush` para depois de 5 falhas até a aba voltar; seleção da Central não se perde ao atualizar.
- **Implantação.** Endereço escolhido na conversa e tomado antes da senha vira pendência em vez de derrubar o cadastro para sempre; leitura de mídia com deduplicação por mensagem e teto de 20 por hora por número; volta a limpeza de retenção das fichas (teste com mais de 1 dia, encerradas com mais de 180), que a 335 tinha tirado.
- **Base de conhecimento.** `mimo-068` dizia "Pro até 10 agendas"; o certo é 3 incluídas e adicional da 4ª à 10ª (só troca se o texto não foi editado).

**Ficou para decisão, sem mexer:** (1) o relógio do teste grátis de salão vindo da Clara só começa sem nenhuma pendência ou quando a dona decide: com uma pendência aberta, a agenda funciona sem prazo; (2) o link de criar senha fica em texto puro no banco e no histórico da conversa, visível à equipe, por 7 dias; (3) o e-mail informado no WhatsApp, sem verificação, vira o e-mail do salão; (4) dona que conversa por um número e informa outro como WhatsApp do salão aparece duas vezes na equipe; (5) conta criada pela metade (queda entre criar a conta e finalizar) trava a nova tentativa; (6) a Base de conhecimento promete "suporte humano 24h", "implantação em até 24h" e admite apresentação por vídeo "mediante combinação", contra a SPEC comercial. Nada disso foi testado em produção: as verificações foram em banco local e por leitura de código.

Observação: este apêndice vai além do que os parágrafos acima registram. Entre a 332 e a 343 também entraram personas do Copiloto, a Academia Comercial (15 módulos), o laboratório de simulação, a Base de conhecimento V7 e a implantação assistida pela Clara (rascunho privado, link de uso único em `/finalizar-cadastro`, pendências em `/admin/implantacao`, escolha do endereço na conversa, verificação de e-mail por código e leitura de foto e áudio). O corpo deste documento ainda descreve a 5.19.6 (314 migrações); os números de migrações e as telas da Plataforma precisam de nova passada.


## Evolução 5.20.1 (migração 345)
**Implantação pela Clara: teste, link, dona e conta pela metade (5.20.1, migração 345; B, 9 e A).** Quatro pontos que a revisão 5.20.0 tinha deixado para decisão:
- **Relógio do teste.** `salao_configurado`, para salão vindo da Clara, passa a valer assim que a agenda pode receber horário (serviço ativo, profissional com WhatsApp e horário que cabe o serviço). Antes só valia sem nenhum rascunho pendente ou quando a dona clicava em iniciar: com uma pendência aberta, a agenda funcionava sem prazo. A migração chama `teste_relogio` para os salões que já estavam nessa situação. Os textos de `/admin/implantacao` foram ajustados.
- **Link de criar senha.** O banco guarda só o hash (`guia_onboarding_leads.token_hash`); a coluna `token` das fichas de implantação recebe um valor de descarte. Cada envio gera um link novo e invalida o anterior. O texto guardado da conversa (ficha do onboarding e caixa do Copiloto) troca o link por "[link enviado]", inclusive o histórico já gravado. A função `acesso` lê a ficha por `implantacao_v1_ficha_do_link`. Links já enviados continuam valendo. O fluxo antigo (`/comecar?c=`) mantém o token como estava; só o texto guardado é mascarado.
- **Dona duplicada.** Em `implantacao_v1_finalizar`, a ficha montada na conversa (nome da responsável ou WhatsApp do salão) é ligada à conta dela antes de `dona_atender`.
- **Conta pela metade.** Se a criação caiu entre criar a conta e finalizar, `implantacao_v1_conta_orfa` devolve essa conta (a da mesma ficha, sem salão) e a função `acesso` troca a senha e segue, em vez de responder 409 para sempre.

Testado num Postgres local com a cadeia inteira de migrações: finalização de ponta a ponta (uma ficha só para a dona, relógio do teste andando, link sem valor depois de usado), troca do link a cada envio, mascaramento e o fluxo antigo preservado. Não testado em produção nem com WhatsApp real. Ficaram como estão, por decisão: o e-mail informado na conversa sem verificação (a confirmação é opcional, nos Ajustes) e as promessas da Base de conhecimento.


## Evolução 5.20.2 (migração 346)
**Clara: a conversa que travava no fim (5.20.2, migração 346; B e 9).** Correções a partir de uma conversa real de implantação (07/12), em que a dona respondeu "link de acesso" quatro vezes e recebeu o mesmo resumo cinco vezes, sem nunca receber o link. Tudo em `supabase/functions/_shared/implantacao_v1.ts`, salvo indicação:
- **Laço do link de acesso.** A resposta era comparada com uma lista de frases exatas, e "link de acesso" e "receber meu link" (as palavras da própria pergunta) não estavam nela. Agora o pedido de acesso é reconhecido com tolerância ("link de acesso", "receber meu link", "quero receber o link por favor", "pode finalizar"), "conferir os detalhes" mostra os detalhes sem depender da IA, e há uma trava: se o mesmo resumo já foi a última mensagem, ele não é repetido; a Clara pergunta de forma direta com as duas respostas que valem.
- **Intervalo de almoço.** O rascunho guardava um início e um fim por dia; ao ouvir "não atendo das 11:30 às 12:45", a IA dizia que anotou e trocava o início do dia. O rascunho ganhou a lista `pausas` ({weekday, start_time, end_time, profissional}), o resumo mostra "Intervalo sem atendimento", o prompt proíbe mexer no início e no fim por causa de intervalo, e a migração 346 cria `implantacao_v1_aplicar_pausas`: ao finalizar, cada pausa vira um bloqueio semanal em `professional_blocks` (o mesmo de Equipe › Horários). Repetir não duplica.
- **"Você também atende?" três vezes.** "Sim isso" não contava como sim, e a segunda redação da pergunta não era reconhecida como a mesma. As duas redações contam, e "sim isso", "sou eu mesma", "sou apenas eu" valem.
- **Foto da tabela ignorada.** A foto era lida, mas a resposta sobre ela era descartada para dar lugar à pergunta acima; depois a dona precisava reenviar. Agora a Clara diz quantos serviços anotou antes de perguntar, e ao confirmar que é ela não pede a lista de novo.
- **Pergunta sobre o link de agendamento** no meio da revisão: responde que o endereço do salão é a próxima etapa, em vez de devolver o resumo. Não conta como pedido de acesso.
- **Nome.** O prompt manda usar o primeiro nome da responsável cadastrada; antes a Clara usava o nome que apareceu na conversa comercial.
- **Textos** (`guia_onboarding.ts`): na implantação, o pedido de e-mail não diz mais que ele "é o login" nem que "a confirmação chega por ele" (ela entra com o WhatsApp e a senha; a confirmação é opcional, nos Ajustes); e a recusa de CPF ou CNPJ repetido não revela mais que o documento já tem cadastro.

Teste novo em `scripts/implantacao-conversa-regressao.ts` (7 casos que refazem os trechos da conversa): falham todos no código anterior e passam no novo. A finalização com intervalo foi testada de ponta a ponta num Postgres local (6 bloqueios criados, dia de trabalho intacto, repetição sem duplicar). Não testado com a IA real nem com WhatsApp: o comportamento da IA (registrar o intervalo em `pausas`, usar o nome certo) depende de ela seguir a instrução nova.

## Evolução 5.21.0 (migração 347)

Laboratório da Academia refeito.

- **Banco (347):** `abordagem_cenarios` (nome, tipo `venda`|`clara`, descricao, roteiro jsonb até 120 falas, padrao, ativo; único por tipo e nome; RLS `eh_plataforma()`), `abordagem_lab_execucoes` (lote, cenário, tipo, config, conversa, checagens, notas, fim, turnos, erros, alertas, ms; RLS plataforma), RPC `abordagem_lab_guardar(jsonb)`; sementes: 6 cenários de venda e 3 da Clara (um refaz, com dados fictícios, a conversa real que travou em 07/12).
- **Função `guia-whats`:** `simular_onboarding` aceita `clara`, `sessao`, `contexto`, `profissionais`; `reiniciar_onboarding` aceita `sessao`.
- **Front:** `Laboratorio.jsx` (abas Executar, Histórico, Cenários, Venda detalhada), `lib/lab.js` (motor das execuções, cenários, histórico, importação de conversa exportada com dados pessoais trocados), `lib/labChecagens.js` (checagens determinísticas, sem IA). `TreinamentoCopiloto.jsx` abre o `Laboratorio`; `SimuladorComercial.jsx` não trava mais sem personas.
- **Teste:** `scripts/lab-checagens-regressao.ts` (6 casos).
- **Não provado:** execução com IA real e com a função publicada; só banco local, tipos, testes e tela em demonstração.

## Evolução 5.21.1

Laboratório: `simular_onboarding` com `clara` passa `origem: 'cta'` (sem ela a Clara devolvia `passa` e não respondia); execução sem resposta da Clara conta como erro no resumo. Sem migração.

## Evolução 5.21.2

Laboratório: download em JSON da conversa, do lote ou de uma rodada do histórico (`baixar` em `Laboratorio.jsx`). Só front.

## Evolução 5.22.0 (migração 348)

Copiloto: conversa avulsa, aberta direto por um número. Colunas `avulsa` e `nome_avulso` em `abordagem_conversas`; `abordagem_abrir_avulsa`; `abordagem_caixa` com `left join` no guia; `abordagem_enviar` com `novo` e ramo avulso (sem fila do guia, sem `guia_abordagem_registrar`); `implantacao_iniciar` (ação e SQL), `abordagem_escrever` e `copiloto_analisar` aceitam conversa sem salão. Front: `NovaConversaCopiloto.jsx`. Não testado com envio real.

## Evolução 5.23.0 (migração 349)

Copiloto: visto e digitando. `abordagem_mensagens.status`, `abordagem_conversas.digitando_em`, `abordagem_status`, `abordagem_digitando`, gatilho `abordagem_parou_de_digitar`; `abordagem_conversa` devolve `status` e `digitando`. `whatsapp-webhook` trata `presence.update` e repassa entregue/lido dos chips; `disparo` assina `PRESENCE_UPDATE` e envia com atraso mínimo de 0,5 s. "Digitando" não foi provado com WhatsApp real.

## Evolução 5.24.0 (migração 350)

Clara, etapa de cadastro: fala livre sempre seguida da pergunta pendente; dado do passo atual aceito mesmo classificado como conversa; repetição do valor confirma; "continuar" sem IA; "sem tempo" lista o que falta; "sim" digitado errado; correção de número mantendo o CEP. `implantacao_pegar` junta as mensagens pendentes da cliente e `seguirImplantacao` espera 3,5 s antes de pegar a vez. Teste `scripts/implantacao-cadastro-conversa-regressao.ts`. Cenário de laboratório "Cadastro com respostas picadas".

## Evolução 5.25.0 (migração 351)

Clara e mensagens atropeladas. `implantacao_espera(instancia_, tel_)` (service_role): verdadeiro enquanto `digitando_em` tem menos de 8 s ou há mensagem pendente da cliente com menos de 3 s; `seguirImplantacao` consulta até 8 vezes, a cada 1,5 s, antes de pegar a vez. `implantacao_pegar` passa a devolver `cruzou`: `tudo` quando todas as mensagens pendentes têm horário anterior à última mensagem `equipe` da conversa mais 2 s, `parte` quando só algumas. `atenderOnboarding` aceita `opcoes.cruzou`: no cadastro, confirmação ou negação curta cruzada devolve a pergunta pendente com `acao: 'cruzada'`, sem IA e sem alterar dados; `interpretarCadastroV1` e `atenderOperacaoV1` recebem o aviso no prompt, e em `atenderOperacaoV1` o "sim" cruzado não aciona os atalhos determinísticos. As bolhas de uma resposta em envio não são interrompidas por mensagem nova.

## Evolução 5.26.0 (migração 352)

Copiloto: quatro regras novas em `POLITICA_COMERCIAL_V7` (ritmo do convite, nada de "mostrar", quem está falando, mensagens atropeladas) e `marcarCruzadas` em `copiloto_inteligencia.ts`, aplicada às mensagens enviadas à IA em `copiloto_analisar`. Presença: `abordagem_conversas.lid`, `abordagem_lid`, `abordagem_presenca(instancia_, jids_, presenca_)`, tabela `abordagem_presenca_diag`; o webhook guarda o par número/`@lid` de `messages.upsert` e aceita `presence.update` pelos dois; `_shared/presenca.ts` (`vigiarPresenca`, `/chat/sendPresence` com `available`, alternativa `paused`); ação `copiloto_presenca` em `disparo`, chamada por `CopilotoAbordagem.jsx` ao abrir a conversa e a cada 40 s; a Clara chama `vigiarPresenca` depois de responder.

## Evolução 5.27.0

`EmailDeAcesso.jsx` substitui o cartão de e-mail embutido em `AdminAjustes.jsx` (mesmas ações de `acesso`, dois passos, classes `aj-email-*` em `app.css`). `FinalizarCadastro.css`: `.fc-page` com rolagem própria e `.fc-card` com `margin: auto 0`.

## Evolução 5.28.0 (migração 353)

Guia com vários números. Tabelas `guia_whats_numeros` (extras e estado de todos) e `guia_whats_rotas` (chave do contato, instância, tipo `entrada`/`saida`). Funções de serviço: `guia_whats_pool`, `guia_whats_instancias`, `guia_whats_rota(tel_, recebida_)`, `guia_whats_numero_estado`, `guia_whats_numero_de_entrada`; da Plataforma: `guia_whats_numeros_listar`, `guia_whats_numero_salvar`, `guia_whats_numero_remover`. `guia_contato_config` usa o número de entrada menos carregado. Borda: `_shared/guia_numeros.ts` (`numerosDoGuia`, `fixarRotaDoGuia`, `enviarDoGuia`); `whatsapp-webhook` reconhece qualquer instância da lista como guia, fixa a rota na mensagem recebida e envia por `enviarDoGuia`; `guia-whats` ganhou as ações `numeros`, `numero_salvar`, `numero_remover` e aceita `instancia` em `estado`, `conectar` e `desconectar`. Tela: `NumerosDoGuia.jsx` dentro de `WhatsAppGuia.jsx`.

## Evolução 5.29.0 (migração 354)

Comercial, etapa 1. Rota `/plataforma/comercial` e item de menu; `Guia.jsx` aceita `modo` (`guia` | `comercial`) e, no modo comercial, usa `ABAS_COMERCIAL` (abordagem como "Salões", interesses como "Solicitações", whatsapp como "Pedidos do guia", numeros), esconde os botões e os números de conteúdo e navega entre os dois itens em `irPara` (variável `salto`). `guia_fila_abordagem(dias, lugar_, cidade_, visao_, busca_, limite, depois, filtros_)`: a versão de 7 parâmetros foi removida; `filtros_` aceita `bairro`, `categoria`, `situacao`, `nota_min`, `zap`, `insta`, `pedido`, `nunca`, `solicitacao`, `sem_clientes`, `ordem` (`contatos`, `visitas`, `pedidos`, `nota`, `antigo`); a resposta inclui `filtros`, `ordem`, `bairros`, `categorias`. `Abordagem.jsx`: `FiltrosFila`, `filtrosLigados`, `mudarFiltros`, filtros em `localStorage` (`mimo:plat:abordagem:filtros`), números por linha (`pa-item-nums`).

## Evolução 5.30.0

Comercial, etapa 2 (só front). `FichaDoSalaoComercial.jsx` exporta `SinaisDoSalao` (quatro números do salão), `DadosDoSalao` e `ConversaDoSalao` (lê `abordagem_conversa` a cada 5 s, últimas 4 mensagens, abre o Copiloto na conversa). `Abordagem.jsx` acha a conversa do salão por `lugar_id` em `avisosCopiloto.lista` e encaixa os três blocos no `Detalhe`. Estilos `pa-sinais`, `pa-dados`, `pa-conversa*` em `guia-abordagem.css`.

## Evolução 5.31.0

Comercial, etapa 3 (só front). `Interesses.jsx`: `abrirSalao(l)` deixa o recado `abordagem` com a busca pelo nome, troca a cidade (`g.escolherCidade`) e vai para a aba; botão nas reivindicações, no ranking e nos pedidos. `FichaDoSalaoComercial.jsx`: `SolicitacoesDoSalao` (até 5, de `g.interesses` filtrado por `lugar_id`), encaixado no `Detalhe` antes dos dados. Estilos `pa-sols*`.

## Evolução 5.32.0

Comercial, etapa 4 (só front). `CopilotoAbordagem.jsx` aceita `pagina`: sem `Portal` nem fundo de janela, moldura `pa-copiloto pa-copiloto-pagina`, sem botão de fechar, no celular começa na lista. `ConversasComercial.jsx` monta o Copiloto com `useCopilotoAvisos`. `ABAS_COMERCIAL` ganha `conversas`.

## Evolução 5.33.0

Comercial, etapa 5 (só front). `NumerosDeVendas.jsx`: junta `disparo('estado').numeros` (tipo `chip`) e `comercial` `estado`; conecta com `disparo('conectar', { instancia, rotulo, numero })` ou `comercial` `conectar`; desconecta pelas mesmas funções. Aparece só no modo comercial, abaixo de `NumerosDoGuia`.

## Evolução 5.34.0

Comercial, etapa 6 (só front). `ConfigurarComercial.jsx`: seletor (lembrado em `mimo-comercial-configurar`) entre `ComercialGuia` e `OnboardingGuia`, sem mudar as duas telas. `ABAS_COMERCIAL` ganha `configurar`. As abas `onboarding` e `comercial` do Guia de salões seguem no ar.

## Evolução 5.35.0

Comercial, etapa 7 (só front). `ComercialGuia` e `OnboardingGuia` aceitam `modo` (`tudo` padrão, `conversas`, `config`): a seção é forçada (`secaoSalva` guarda a escolha da tela antiga), a classe `pg-wa-so-<modo>` esconde topo de conexão, pareamento, números ou a navegação, e `conversas` ganha só o seletor de período. `ConversasComercial.jsx` vira três caixas (Copiloto, `ComercialGuia modo=conversas`, `OnboardingGuia modo=conversas`); `ConfigurarComercial.jsx` usa `modo=config`.

## Evolução 5.36.0 (migração 355)

Comercial, etapa 8. Migração 355: `guia_whats_painel`, `comercial_painel`, `guia_onboarding_painel`, `guia_whats_clientes` e `guia_demanda_sem_dono` passam a calcular `desde` como a meia-noite (America/Sao_Paulo) de N-1 dias atrás (1 = hoje), como `guia_fila_abordagem`. Front: `Guia.jsx` guarda `periodo` (1/7/30/90, `mimo-comercial-periodo`) e mostra o seletor em `Cabecalho` no modo comercial; `Abordagem`, `WhatsAppGuia`, `ComercialGuia`, `OnboardingGuia` aceitam `periodo` (substitui o estado próprio e liga a leitura automática: 20 s nos painéis; 30 s na fila, com `silencio` para não reordenar). `WhatsAppGuia` aceita `modo` (`pedidos`: seções do dia a dia sem topo de conexão nem números; `config`: as demais). `ConfigurarComercial` ganha a parte Mel do guia. Textos com `dias === 1` dizem "hoje".

## Evolução 5.37.0

Só front. Quadros `pg-wa-kpi` refeitos em `guia-plataforma.css` (bloco 5.37 no fim): grade de 3 colunas (2 até 640px, o último ímpar ocupa a linha), linha com ícone à esquerda, rótulo com quebra. A causa era a regra antiga `.pg-wa-kpis div { flex-direction: column }` somada a `white-space: nowrap` no rótulo. Rótulos reescritos em `WhatsAppGuia`, `ComercialGuia` e `OnboardingGuia`.

## Evolução 5.38.0

Só front. `Guia.jsx`: no modo comercial o efeito da lista da cidade grava `carga` vazia em vez de chamar `lerLugares` (e `carregar` idem); `garantirLugar(id)` busca um salão por id para `extras` (a `Abordagem` chama ao abrir a mensagem, para `paginaSemFoto`). `Abordagem.jsx`: estado e primeira leitura já com `periodo`; `custo` guarda fim e duração da última leitura e a automática (tique de 10 s) só roda depois de `max(30 s, 10 x duração)`.

## Evolução 5.39.0 (migração 356)

Responder solicitações. Migração 356: tabela `guia_interesse_contatos` (canal `email`/`whatsapp`, assunto, texto, `email_id`, `conversa_id`, `por`; leitura só para `eh_plataforma()`), `guia_solicitacao_email(interesse_, assunto_, mensagem_)` (valida, monta com `email_layout`, enfileira com `enfileirar_email` kind `solicitacao`, anota), `guia_solicitacao_whats(interesse_, texto_, conversa_)` (anota) e `guia_solicitacao_contatos()` (lista com a situação do e-mail). Função `disparo`: ação `solicitacao_escrever` ({ interesse, canal, instrucao?, atual? } devolve { assunto, texto }), com objetivo por tipo e as regras de honestidade. Front: `ResponderSolicitacao.jsx` (painel; WhatsApp usa `enviarAbordagem` com `novo`, como a conversa por número do Copiloto) e `Interesses.jsx` (botão Responder, etiqueta "respondido", recado `conversas` que `ConversasComercial` lê para abrir a conversa).

## Evolução 5.40.0 (migração 357)

Migração 357: em `guia_fila_abordagem`, os CTEs `ev` e `mel` ganham `cid is null or lugar_id in (select id from guia_lugares where cidade_slug = cid)`; índice `guia_lugares_cidade_slug`. Front: `resumoVivo` devolve `resumo` no modo comercial; `SeletorCidade.jsx` (botão + lista com busca por região) substitui o `select` no Comercial; `Abordagem.ler` usa `base = false` quando o total da cidade em `g.resumo` passa de `POR_PAGINA`.

## Evolução 5.41.0

Só front. `PedidosDoGuia.jsx` substitui o cartão `Pedido` de `WhatsAppGuia.jsx` (removidos `Pedido`, `STATUS`, `VOTO`, `RESGATE`, `FILTROS`, `PROBLEMAS` e o estado de filtro). `situacaoDoPedido(p)` devolve `{ grupo: acao|espera|ok, rotulo, explica, passo }`; abas por grupo; linha em grade (situação, cliente e salão, pedido, quando) com o botão do próximo passo e detalhe ao abrir. Estilos `pd-*` em `guia-plataforma.css`. Os `data-teste` `wa-pedidos`, `wa-pedido`, `wa-filtros`, `wa-busca` e `wa-thread` continuam.

## Evolução 5.42.0

Só front. `PedidosDoGuia.jsx`: `situacaoDoPedido` passa a devolver `grupo` pela resposta do salão (`sim`, `nao`, `quer`, `espera`, `semzap`, `problema`), `sub` (como e quando), `cliente` (desfecho da cliente) e `passo` (`abordar`, `tirar`, `reenviar`). `WhatsAppGuia.jsx`: `irParaAbordagem(nome, lugarId)` troca para a cidade do salão; `falarComCliente` deixa o recado `conversas` com `novo`; `tirarDoGuia` usa `g.salvarLugar` (status `removido`). `CopilotoAbordagem` aceita `novaInicial` e `NovaConversaCopiloto` aceita `inicial`. `SeletorCidade` ganha `semTodas` e exporta `EscolherCidade`, que a aba Salões mostra quando `cidade === ''` no modo comercial.

## Evolução 5.43.0

Só front. `Abordagem.jsx`: `selecionar` liga `folha` também no computador; `fichaAberta = largo && folha && atual` mostra o mesmo `detalhe` num `Portal` (`pa-ficha-fundo` > `pa-ficha`), e a coluna lateral fica com o vazio enquanto o modal está aberto (uma instância só da ficha). Esc já fechava `folha`.

## Evolução 5.44.0 (migração 358)

Migração 358: `comercial_numeros_uso(dias_)` devolve `{ dias, instancia_comercial, chips: { <instancia>: { enviadas, recebidas, hoje_enviadas, hoje_recebidas, conversas, novas, disparos, ultima } } }` a partir de `abordagem_mensagens`, `disparo_envios` e `comercial_conversas.mensagens` (campo `q`: `lead`/`ia`/`equipe`). Front: `NumerosDeVendas.jsx` ganha adicionar (`disparo('conectar', { rotulo, numero })`), remover (`disparo('remover')`), `periodo` e o bloco de movimento; `PecasLista.jsx` (`ListaPd`, `LinhaPd`) é usado em `WhatsAppGuia` (clientes, conversas, sem resposta), `ComercialGuia` e `OnboardingGuia` (os `Lead`). Vídeos: `src/lib/guiasMimo.jsx` (dados), `pages/publico/Tutoriais.jsx` + `.css`, rotas `/tutoriais` e `/tutoriais/:id` em `App.jsx`, e `CopiarLinkPublico` no modal de `AdminGuia.jsx`.

## Evolução 5.45.0

Só front. `Guia.jsx`: `lerBaseComercial()` (allSettled de `guia_resumo`, `guia_interesses` e regiões; `base.falha` com o primeiro erro) e `lerBaseDe(comercial)`; `aplicarBase(base)` mantém o que já havia quando uma parte vem `null` e não recalcula a cidade sem o resumo; `falhouLeitura` no modo comercial não põe `resumo = false` nem `cidade = ''`; `cidade` começa da lembrada no modo comercial; a aba Salões só monta `Abordagem` com cidade (senão `EscolherCidade` ou carregando/tentar de novo). `Abordagem.jsx`: o efeito da primeira leitura sai sem cidade quando há `periodo`. `NumerosDeVendas.jsx`: pareamento sem cartão, leitura parcial preserva chips, erros com causa.

## Evolução 5.46.0 (migração 359)

Tema de época do guia. Migração 359: `site_tema` (uma linha: `tema` ∈ {natal} ou nulo, `ate`), `site_tema_publico()` (anon; devolve o tema vigente hoje em São Paulo), `site_tema_salvar(tema_, ate_)` e `site_tema_plataforma()` (só plataforma). Front: `useTemaDoSite()` (`?tema=` força; cache de 30 min em `mimo-tema-do-site`), `NavGuia` põe a classe `tema-natal` e monta `EnfeiteNatal` (`natal-luzes` em três camadas de fundo SVG, `natal-pendente` a partir de 1420px, `natal-neve`) e `Arvorezinha`; `TemaDoGuia.jsx` no cabeçalho do Guia de salões da Plataforma. Para um tema novo: acrescentar ao `check` da tabela, a `TEMAS` e um componente de enfeite.

## Evolução 5.47.0

Só front. `CopilotoAbordagem.jsx` no modo `pagina`: `caixaRef` + `altura` (janela menos o topo do bloco, mínimo 520), `cheia` (`mimo-copiloto-cheia`; `pa-copiloto-cheia` fixa na janela; Esc sai), cabeçalho só no modal e os botões em `pa-copiloto-botoes` dentro de `pa-copiloto-preferencias`. `Guia.jsx`: `pc-enxuto` em `pg-topo` na aba Conversas. `tema-natal.css`: `natal-luzes` vira fio dourado com microluzes (duas camadas alternando), `natal-pendente` 92x116.

## Evolução 5.48.0 (migração 360)

Retirada do tema de época. Removidos `src/components/guia/TemaNatal.jsx`, `tema-natal.css`, `src/lib/temaDoSite.js`, `src/components/plataforma/guia/TemaDoGuia.jsx`, os usos em `NavGuia.jsx` e `Guia.jsx` e os estilos `tg-*`. Migração 360: `drop` de `site_tema_publico`, `site_tema_salvar`, `site_tema_plataforma` e da tabela `site_tema`.

## Evolução 5.49.0 (migrações 361 e 362)

Migração 361: `site_eventos_dia (lugar_id, dia, tipo, n)` (PK nessa ordem; índices `(dia, lugar_id)` e `(lugar_id, dia) include (tipo, n)`), `site_eventos_dia_controle (ate_id, preenchido_em)` e o gatilho `site_eventos_dia_contar` (after insert or delete em `site_eventos`). Migração 362: soma os eventos com `id <= ate_id` no resumo (uma vez; `statement_timeout = 0`) e recria `guia_fila_abordagem` com os CTEs `ev` (lateral por salão em `site_eventos_dia`, com `tipos_contato` lido uma vez), `ev_tipo` e `ev_sem` vindos do resumo; `ev_pag` e `mel_pag` seguem em `site_eventos` (só os 100 da página, pelo índice). Front: `BarraDeCidades` (em `SeletorCidade.jsx`) na aba Salões no lugar do seletor do topo; aviso `pc-todas-cidades` nas abas que não filtram por cidade; `useCopilotoAvisos` a cada 10 s e só visível; leitura automática da fila no mínimo a cada 120 s.

## Evolução 5.50.0 (migração 363)

Migração 363: `guia_whats_painel` devolve, por conversa, `cliente_nome`, `ultima_de`, `dona`, `lugar_id`; por pedido, `cidade_slug`, `lugar_slug`, `lugar_status`. Front: `PedidosDoGuia.jsx` (props `onAbordarAgora`, `onPorNaLista`, `naLista`; `outros` = outros salões da mesma cliente; link da página); `WhatsAppGuia.jsx` (`abordarAgora` deixa o recado `abordagem` com `mensagem: lugar_id`; `porNaLista` chama `guia_abordagem_registrar` com `acao_ = 'lembrete'` para hoje; lista de conversas com cliente, salões e autor); `Abordagem.jsx` abre `ModalMensagem` do salão em `recado.mensagem` quando ele chega na lista.

## Evolução 5.51.0 (migração 364)

Migração 364: `guia_cidades_resumo()` (mesmo formato de `guia_resumo`, com `gerar`/`revisar`/`nova` zerados; só `fases` por status e `nomes`). Front (`Guia.jsx`): `lerCidadesDoComercial()` usa a função nova com queda para `lerResumo()` e guarda em `mimo-comercial-cidades`; `resumo` começa de `cidadesGuardadas()` no modo comercial; o efeito inicial repete `lerBaseDe` em 6 s e 20 s quando `base.falha`; barra reduzida `barra-de-cidades-esperando` quando não há cidades conhecidas.

## Evolução 5.52.0 (migração 365)

Migração 365: `guia_fila_abordagem` lê `filtros_.cidades` (array de slugs) em `cids` e filtra `ev`, `mel` e `cand` por `cidade_slug = any(cids)`. Front: `Guia.jsx` guarda `regiaoSel` (`mimo-comercial-regiao`), calcula `gruposComercial` e `regiaoAtual` (só vale com `cidade` vazia) e passa `g.regiao`; `BarraDeCidades` ganha `regiaoSel`, `onRegiao` e o botão "Toda a região"; `Abordagem.jsx` usa `regiaoRef`, `chaveLugar` (cache e dependência de `ler`), junta `cidades` ao filtro, esconde `DemandaSemDono`, mostra a cidade na linha (`comCidade`) e recusa a resposta se vier salão de fora da região (banco sem a 365).

## Evolução 5.53.0

Só front. `PedidosDoGuia.jsx`: a lista ganha a classe `pd-ped` e cinco colunas (resposta, salão, cliente, pedido, recebido); a linha separa `pd-quem` (salão: nome, cidade, telefone) de `pd-cli` (cliente: nome, telefone, `pd-tambem`), e `pd-oque` mostra observação e `pd-desfecho`. Estilos `pd-ped *` no fim de `guia-plataforma.css` (sem reticências; botão neutro só com ícone abaixo de 1500px; rótulos `em` no celular).

## Evolução 5.54.0 (migração 366)

Migração 366: `guia_lista_para_abordar()` (salões com `guia_abordagens.proximo_contato` marcado, fora removidos, clientes, `sem_interesse` e `nao_abordar`; traz `motivo`/`origem` da última ação `lembrete`). Front: `ListaParaAbordar.jsx`; `Guia.jsx` guarda `paraAbordar`, `verLista`, expõe `g.lerParaAbordar` e `g.abrirLista`, e passa `lista` à `BarraDeCidades` (botão `bc-lista`); `WhatsAppGuia.porNaLista` grava `dados.motivo` e relê a lista; `PedidosDoGuia` mostra "na lista · ver".

## Evolução 5.55.0

Só front. `Abordagem.jsx`: o efeito de troca de cidade/região liga `carregando`, e `pa-carregando-tela` (fixo, sem capturar cliques) aparece enquanto `carregando`. `CopilotoAbordagem.jsx`: componente `Esperando` (`pa-esperando`, com contador de segundos) aparece para qualquer `busy` (`ia`, `enviar`, `implantacao`, `reiniciar`).

## Evolução 5.56.0

Só front. `Guia.jsx` expõe `g.paraAbordar`; `WhatsAppGuia` deriva `naLista` dela (mais `mudouLista`, o que acabou de mudar na tela) e ganha `tirarDaLista` (lembrete nulo); `PedidosDoGuia` troca "na lista · ver" pelo botão `pd-na-lista` (liga e desliga; no hover vira "Tirar da lista") e põe "ver a lista" e "Tirar da lista" no detalhe. `ListaParaAbordar.jsx`: blocos `pd-bloco` (recentes = `marcado_em` nas últimas 48 h; o resto), abas por origem e busca. Demonstração: `guia_lista_para_abordar` em `demoAbordagem.js` (o desvio em `Guia.lerParaAbordar` saiu).

## Evolução 5.57.0 (função `disparo`)

Função `disparo`: ações `perfis` (`{instancias?}` → `{perfis: {[instancia]: {foto, nome}}}`, via `/instance/fetchInstances` e `/chat/fetchProfilePictureUrl`) e `foto_trocar` (`{instancia, imagem}` em base64 → `/chat/updateProfilePicture`). Só instâncias da MIMO (chips de `disparo_painel`, a do guia, as de `guia_whats_instancias` e a de `comercial_config`; `comercial` é apelido da última) e só com o número conectado. Front: `FotoDoChip.jsx` (`usePerfisDosChips`, corte quadrado em canvas, prévia em modal `pg-fchip-*`), usado em `NumerosDeVendas` e `NumerosDoGuia`.

## Evolução 5.58.0

Só front. `src/lib/filaDaRegiao.js`: `partesDaRegiao` (grupos de até 2.000 salões pelos totais de `g.resumo`), `compararNaFila` (o mesmo `order by` da CTE `pagina` de `guia_fila_abordagem`) e `criarLeitorDaRegiao` (`primeira(aoProgredir)` e `mais()`: junta as páginas dos grupos e só entrega um salão quando nenhum grupo com mais páginas tem a fronteira antes dele; soma `resumo` e `total`; grupo que falha é refeito cidade por cidade; `cidadesFalhas`). `Abordagem.jsx`: com região, `ler` usa o leitor (`leitorRef`), `aplicar` aceita `parcial`, estado `andamento` no aviso de carregando, `lerMais` continua pelo leitor. Teste: `scripts/fila_da_regiao.teste.mjs`.

## Evolução 5.59.0

Só front. `src/lib/caixaComercial.js`: `juntarConversas` (abordagem_caixa + comercial_painel.conversas + guia_onboarding_painel.leads numa lista), baldes `responder`/`retorno`/`assistente`/`encerradas`, `filtrarConversas`, `contarPorBalde`. `ConversasComercial.jsx` reescrito: caixa `cx-*` (lista, conversa, painel ao lado), `ConversaComercial` (comercial_conversa, assumir/devolver/pausar/situação/enviar), `ConversaCadastro` (guia_onboarding_lead, só leitura, "Chamar pelo chip de vendas"), `NumerosDoPeriodo` (os painéis antigos `ComercialGuia modo="conversas"` e `OnboardingGuia modo="conversas"`). `CopilotoAbordagem` ganha `embutido` (sem a lista própria, uma instância por conversa pela `key`; editor enxuto com `pa-ed-extra` em "Mais opções"). Estilos em `src/guia-conversas.css`. Demonstração: `abordagem_caixa` e `abordagem_conversa` em `demoAbordagem.js`; `useCopilotoAvisos` lê a lista também na demonstração. O aviso "todas as cidades" saiu da aba Conversas. Teste: `scripts/caixa_comercial.teste.mjs`.

## Evolução 5.60.0 (migração 367)

Migração 367: `abordagem_caixa()` devolve também `cidade`, `bairro`, `implantacao_estado` (concluída quando o lead concluiu), `implantacao_passo` e `implantacao_cadastro` (junta `guia_onboarding_leads` por `implantacao_lead`). Front: `caixaComercial.js` ganha `ORIGENS_ANTIGAS = false` (a caixa só junta as conversas do Copiloto; baldes `assistente` = em implantação, `encerradas` = conta criada); `ConversasComercial.jsx` com `cx-acoes` (Treinamento e simulador, Preferências com `Chave`), sem seletor de origem nem "ver números" enquanto `ORIGENS_ANTIGAS` for falso; `CopilotoAbordagem` embutido sem a barra de preferências, com `digitacaoFora`, `aoAbrirSalao` e Exportar no cabeçalho; `PainelDoCopiloto.jsx` (próximo passo, `Salao` via `guia_fila_abordagem(dias, lugar_)`, Inteligência agrupada em `pp-grupo`); `ConfigurarComercial.jsx` com Copiloto (`TreinamentoCopiloto`) e Mel do guia. `haQuanto`: "há 1 hora".

## Evolução 5.60.1

Só front. `filaDaRegiao.js`: `simultaneas = 1`, `TETO_DA_PARTE = 1500`, cidade sem total vai sozinha, `cancelar()` (interrompe `emLotes` e `tirar`). `Abordagem.jsx`: `emRegiao` cancela a leitura em andamento ao começar outra e ao desmontar. `ConversasComercial.jsx`: `atual` só com conversa escolhida (sem abrir a primeira da lista).

## Evolução 5.60.2

`scripts/paginas-estaticas.mjs`: `buscarNoBanco` (fetch com `AbortSignal.timeout(60_000)`) nas três leituras do banco. `evolution/publicar-site.sh`: recuperação do que ficou em `.guia-anterior` de uma rodada interrompida antes do `rm -rf`; `trap` em INT/TERM durante o build (devolve o guia e os assets), desligado depois que o guia volta.

## Evolução 5.60.3 (migração 368, função `whatsapp-webhook`)

`whatsapp-webhook`: `jidDoContato(key, data)` troca `…@lid` pelo número de `remoteJidAlt`/`senderPn`/`participantAlt` quando existe; `Recebida` ganha `lid` e `semNumero`; antes de `disparo_evento`, mensagem só com o identificador pede o número a `abordagem_tel_do_lid`; captura que devolve `false` vira `console.error('copiloto: resposta sem conversa no chip', …)`. Migração 368: `abordagem_tel_do_lid(instancia_, lid_)` (só `service_role`), `abordagem_reiniciar_teste` copia `lid`, e as conversas reiniciadas abertas herdam o `lid` da anterior.

## Evolução 5.60.4

Só front. `Abordagem.jsx` › `ModalMensagem`: o fundo não fecha mais; `fechar` (X e Esc, via `fecharRef`) confirma quando o texto difere do modelo de `montarMensagem`. `ResponderSolicitacao.jsx`: o fundo não fecha mais (o X já confirmava).

## Evolução 5.60.5 (funções `whatsapp-webhook` e `disparo`)

`whatsapp-webhook`: o par número/`@lid` vai a `abordagem_lid` também em `messages.upsert` com `fromMe` (só `remoteJid`/`remoteJidAlt`) e em `messages.update` (`data.remoteJid`/`remoteJidAlt`). `disparo` › `copiloto_presenca`: sem `lid` na conversa, consulta `/chat/whatsappNumbers` e guarda o `lid` devolvido, quando houver.

## Evolução 5.60.6

Só front. `CopilotoAbordagem.jsx`: componente `Selo` (`pa-selo enviado|entregue|lido`) em cada mensagem da equipe; faixa `pa-situacao` acima do editor quando a última mensagem é da equipe e tem status; `pa-cab-digitando` no cabeçalho (embutido) e balão `pa-digitando` com `pa-pontos`. Estilos no fim de `guia-abordagem.css`. Demonstração: a conversa 2 vem com `digitando`.

## Evolução 5.60.7

- **Problema**: respostas dos salões paravam de chegar no Copiloto. A Evolution recebia a mensagem; o app descartava. O WhatsApp entrega o contato ao número de vendas só pelo identificador interno (`@lid`), sem `remoteJidAlt`/`senderPn`, e nenhuma conversa aberta tinha o identificador guardado (o par só era aprendido quando um evento trazia número e identificador juntos).
- **Migração 369**: `abordagem_lid_pela_mensagem(instancia_, lid_, msgs_, textos_, minutos_)` (service_role) acha a conversa pelo id de uma mensagem enviada (`abordagem_mensagens.msg_id`, direção `equipe`) e, sem id, pelo texto enviado, sem empate entre conversas e sem tomar o identificador de outra; guarda o `lid` e devolve `{telefone, novo, pelo}`. `abordagem_recuperar(instancia_, telefone_, msg_, texto_, em_)` grava como `cliente`, com a hora original, a resposta posterior ao início da conversa aberta que ainda não existe no app.
- **whatsapp-webhook** (`_shared/identificador_interno.ts`): nos números de vendas, (1) eco do envio (`messages.upsert` fromMe) e aviso de entregue/lida (`messages.update`) que chegam só com `@lid` ensinam o par pelo id (o eco tenta de novo após 1,5 s, pois pode chegar antes de o envio ser gravado); (2) resposta só com `@lid` e sem par consulta `/chat/findMessages` da Evolution por aquele identificador e pareia pelo que foi enviado a ele; (3) par novo: as respostas guardadas na Evolution e ausentes no app são recuperadas. A mensagem própria (`fromMe`) só com `@lid` também resolve o telefone por `abordagem_tel_do_lid`.
- **Diagnóstico** (`evolution/diagnostico.sh`, opção 7): parte 9 por número de vendas: conexão, webhook, últimas mensagens na Evolution e no app, conversas com identificador, presença e log; aponta o trecho em que a mensagem recebida se perde. Só leitura; telefones pelos 4 últimos dígitos.
- **Limite conhecido**: as mensagens recuperadas entram no fim da conversa (a ordem é pela gravação), com a hora original no selo.

## Evolução 5.60.8

- **Buscar respostas perdidas** (Comercial › Conversas, botão ao lado de Preferências): ação `copiloto_recuperar` da função `disparo`. Para cada número de vendas, lê `/chat/findMessages` da Evolution em páginas de 100 (até 30 páginas ou 30 dias), agrupa por contato e: no contato pelo identificador interno, pareia com a conversa pelo que foi enviado a ele (`abordagem_lid_pela_mensagem`); no contato pelo número, considera só os que têm conversa aberta. As respostas com texto ausentes no app entram por `abordagem_recuperar`, com a hora original.
- Não envia mensagem, não mexe em conversa arquivada e é idempotente. O resultado aparece abaixo dos botões ("N respostas recuperadas em M conversas" ou "Nenhuma resposta perdida").
- **Limites**: só texto (mídia não é recuperada); só o que é posterior ao início da conversa aberta; depende do que a Evolution ainda guarda.

## Evolução 5.60.9

- **Problema**: em "Escrever com IA" (mensagem ao salão), o texto não seguia o que o operador pedia e saía sempre como primeiro contato. Três causas somadas: (1) o contexto enviado à IA não tinha o histórico do salão (resposta QUERO à Mel, pedidos de clientes, contatos anteriores), e o sistema proibia citar relacionamento fora do contexto; (2) o objetivo do seletor (padrão "Primeiro contato pelo guia") pesava mais que a "instrução adicional"; (3) o texto da caixa ia como `rascunho_atual` e ancorava o resultado.
- **Mudança** (`disparo` › `abordagem_escrever`, `_shared/abordagem_contexto.ts`): `contexto.historico` com fatos registrados (`historicoDoSalao`: só o que existe; zero e vazio não entram); `REGRAS_DA_INSTRUCAO` no sistema: a instrução manda no assunto quando diverge do objetivo, fatos afirmados pelo operador valem, o histórico pode ser citado e impede escrever como primeiro contato, e o texto da caixa só é reescrito em objetivo de reescrita ou a pedido. Objetivos `retorno` e `sem_resposta` deixam de proibir a menção ao que está no histórico.
- **Privacidade**: a nota interna da equipe não é enviada; do pedido de contato vai só o recado (até 300 caracteres) e o primeiro nome, como antes.
- **Não verificado com a IA real**: a montagem do contexto e as regras têm teste; a qualidade do texto gerado só se confirma em uso.

## Evolução 5.60.10

- **Problema**: no Copiloto, "Gerar resposta" (manual ou automático) deixava a caixa vazia em conversas em que o salão respondeu com mensagem automática. Não era falha de leitura: `portaAutomatica` devolve `aguardar` quando a resposta automática se repete, e `aplicarGuardasComerciais` zera o rascunho; o mesmo quando a última mensagem é da equipe. O motivo só aparecia no painel lateral ("Próximo passo").
- **Tela**: com a análise da conversa atual sem texto, um aviso acima da caixa mostra o motivo (`risco_operacional`, `proximo_passo` ou `estrategia`) e o botão "Escrever mesmo assim".
- **`copiloto_analisar` com `forcar: true`**: acrescenta à instrução o pedido de rascunho, roda o supervisor e chama `aplicarGuardasComerciais(..., forcar)`: nas regras de espera o texto da IA é mantido (sem texto, no caso do robô, entra `TEXTO_PEDIR_HUMANO`). Não vale para contato bloqueado, pedido de não contato, recusa nem oferta antiga.
- **Relacionado**: mensagens recuperadas pela busca (5.60.8) entram no fim da conversa; duas respostas automáticas recuperadas em sequência caem nessa regra de espera.

## Evolução 5.61.0

- **Aviso de número caído**. Antes, a queda de um número (restrição do WhatsApp, sessão encerrada) só era percebida ao abrir a aba Números ou quando um envio falhava.
- **Migração 370**: tabela `numeros_vigia` (estado, passadas seguidas fora, última vez visto conectado, se já avisou); `numeros_vigia_lista()` devolve os números a conferir (vendas: `disparo_numeros`; guia: `guia_whats_pool()` ativos), com rótulo e os 4 últimos dígitos; `numeros_vigia_anotar(leituras_)` aplica a regra e cria os avisos com `notificar` para cada perfil `plataforma` (`numero_caiu`, `numero_voltou`). `email_regras` ganha `numero_caiu`.
- **Regra**: avisa a queda quando o número já foi visto conectado, está fora em 2 passadas seguidas, ainda não avisou esta queda e o último aviso dele tem mais de 2 horas. Avisa a volta só se a queda foi avisada. Estado desconhecido é ignorado. O motivo `401` (sessão encerrada pelo WhatsApp) e `403` (conta bloqueada) entram no texto quando a Evolution informa.
- **whatsapp-webhook** (`tarefa=ociosas`): chama `vigiarNumeros` (`/instance/fetchInstances` da Evolution, uma chamada para todos); com avisos e `guia_whats_config.numero_avisos` preenchido, manda cada aviso por WhatsApp via `enviarDoGuia`. A resposta da tarefa ganha `numeros: {conferidos, caiu, voltou}`.
- **Limites**: depende do relógio de 5 minutos estar instalado na VPS; o atraso típico é de 5 a 10 minutos; se o único número do guia de pé for justamente o que caiu, o aviso por WhatsApp não sai (sino, push e e-mail saem). Não verificado contra a Evolution real: o formato de `fetchInstances` foi lido como o diagnóstico já lê (`name`, `connectionStatus`); o campo do motivo é opcional.

## Evolução 5.61.1

- **Correção de escopo da 5.61.0**: o aviso de número caído fica só dentro da Plataforma. Saem o e-mail (`email_regras`), o push (`push_regras` com `envia = false` para `numero_caiu` e `numero_voltou`) e o WhatsApp para o número de avisos (bloco removido do `whatsapp-webhook`).
- **Migração 371**: `numeros_vigia_anotar` reescrita: títulos "O WhatsApp do guia caiu: …" / "O número de vendas caiu: …" e texto com quem está de pé no lugar, tirado da mesma leitura; para o guia, chama `guia_whats_numero_estado` a cada passada (a rota do guia para de escolher o número caído sem esperar um envio falhar); número que sai das listas deixa de ser acompanhado na hora. `numeros_vigia_situacao()` (só Plataforma): os caídos agora e os números de pé do mesmo tipo.
- **Tela** (`AvisosDaPlataforma.jsx`, `Shell.jsx`): `FaixaDeNumeros` lê a situação a cada minuto e mostra uma faixa por número caído, com "Ver os números" e fechar (lembrado na sessão, por queda). `SinoDaPlataforma` substitui o sino decorativo: lista os 20 últimos avisos do usuário, marca como lidos ao abrir, bolinha só com não lidos.
- **Vendas não tem troca automática**: as conversas pertencem ao número; a faixa diz isso e aponta por onde saem as novas abordagens.

## Evolução 5.61.2

- **Aba de situação × filtro "Situação"** (`Abordagem.jsx`): `semConflito(filtros, visao)` tira `situacao` (diferente da aba) e `nunca` (em aba que não seja "A abordar") quando a pessoa troca de aba; `mudarFiltros` leva a aba para "Todos" quando o filtro escolhido contradiz a aba de situação aberta; com `recado.busca` o estado inicial ignora o filtro de situação lembrado. Lista vazia: `filtrosEmTexto` nomeia os filtros ligados e oferece limpar; "Nenhum salão no ar ainda" só sem filtro, nas abas Fila/Todos e com a contagem zerada.
- **Pedidos do guia**: `guia_whats_painel` (372) acrescenta `abordagem_status` e `abordado_em` (de `guia_abordagens`) a cada pedido; `PedidosDoGuia` mostra a marca (abordado, respondeu, negociando, cliente, sem interesse) no lugar de "Abordar agora"; clicar abre a ficha em Salões.
- **Solicitações** (`ResponderSolicitacao.jsx`, `disparo` › `abordagem_enviar`): para `sou_dono` e `corrigir`, o envio manda `novo.lugar`; a função abre a conversa com `abordagem_abrir_conversa` (ligada ao salão, `para = dono`) e segue para `guia_abordagem_registrar` (`dados.origem = 'solicitacao'`). Se o número já tem conversa de outro salão no chip, ou o lugar foi removido, vale o caminho por número de antes. `quero_marcar` (cliente) e `remover` continuam por número.
- **Migração 372 (retroativo)**: conversas avulsas abertas que constam em `guia_interesse_contatos` de uma solicitação `sou_dono`/`corrigir` passam a `avulsa = false` com o `lugar_id` do salão; para cada salão, uma ação `whatsapp` no histórico (`dados.retroativo = true`) e `guia_abordagens` em `abordado` quando estava `a_abordar` (situação mais avançada é preservada).

## Evolução 5.61.3

- **Guia de salões** (`src/pages/plataforma/Guia.jsx`): as abas Abordagem, WhatsApp, Onboarding, Comercial e Interesses saem da lista (`ABAS_ANTIGAS_DO_GUIA = false`; os componentes e a renderização continuam no arquivo). Ficam Revisar, Desempenho, Ao vivo, Instagram, Publicadas, Importar e Páginas da cidade.
- `irPara` já saltava para o outro item do menu quando a aba pedida não existe na página: "interesses novos" abre Comercial › Solicitações; os atalhos para abordagem e WhatsApp abrem Comercial › Salões e Pedidos do guia.
- **Consequência**: a configuração da assistente comercial antiga e do cadastro antigo pelo WhatsApp não tem mais tela (voltam com `ABAS_ANTIGAS_DO_GUIA` ou `ORIGENS_ANTIGAS`). Se a assistente antiga estiver ligada no banco, os botões do site que abrem o número dela continuam apontando para ele (`comercial_publico`): pendente decidir para qual número de vendas devem ir.

## Evolução 5.61.4

- **Sintoma**: números de vendas "open" que não enviavam (a Evolution aceitava e guardava o envio; nada chegava ao celular do número nem ao contato; sem confirmação) e, dias antes, que não recebiam. Reiniciar a instância e parear do zero não resolveram. No log: `stream errored out` com `reasonNode` `ack class="status"`; as instâncias reiniciavam sozinhas a cada ~50 minutos.
- **Causa provável (documentada pelo fornecedor)**: a nota de versão da Evolution v2.3.8 descreve exatamente esse erro: a v2.3.7 não confirmava os avisos de status de contatos que o WhatsApp passou a enviar; a conexão caía a cada ~50 minutos e a instância ficava "open" sem receber. A correção é um patch no Baileys 7.0.0-rc.9.
- **Mudança**: `evolution/docker-compose.yml` de `v2.3.7` para `v2.3.8`; `evolution/atualizar-evolution.sh` (cópia do banco, pull, recria só o container, confere os números). `.gitignore` ignora a cópia do banco.
- **Não confirmado**: se a 2.3.8 também resolve o envio que falha depois de parear de novo. Há um relato aberto no repositório da Evolution (envio para o número falha após novo pareamento, envio para o identificador interno funciona). Se persistir, o próximo passo é enviar pelo identificador interno quando ele foi aprendido por um caminho seguro (id da mensagem), nunca pelo aprendido por texto.
- **Diagnóstico**: situação de cada envio (`status` / `MessageUpdate`) quando a Evolution devolve; filtro de log sem chaves de sessão.

## Evolução 5.61.5

- `disparo` › `copiloto_presenca`: removida a chamada a `/chat/whatsappNumbers` que rodava a cada ciclo (40 s) para conversas sem `lid`. O par telefone + identificador vem do eco do envio e do aviso de entregue (5.60.7). O ciclo fica só com `ouvirPresenca` e `vigiarPresenca`.
- **Contexto**: um envio direto pela API da Evolution (sem o código do app) pelo chip afetado também não foi entregue; o caminho de envio do app não é a causa. A consulta repetida era a única chamada do app àquela conta que não tinha função e foi retirada por higiene.

## Evolução 5.61.6

- **Contexto**: depois da v2.3.8, com o painel fechado, o envio direto pela API da Evolution pelo chip afetado continuou sem ser entregue; o guia, na mesma Evolution, envia. A recusa do WhatsApp (se há) não aparecia: o Baileys registra `received error in ack` em nível de aviso, e o padrão da Evolution é só erro.
- `evolution/docker-compose.yml`: `LOG_BAILEYS: warn`.
- `evolution/teste-envio.sh <instância>`: confere e liga o registro (recria o container se preciso), consulta `/chat/whatsappNumbers`, envia "teste A" ao número e "teste B" ao `<lid>@lid` quando `abordagem_conversas` tem o identificador daquele telefone, e procura no log, pelo id de cada mensagem, a resposta do WhatsApp. Filtra chaves de sessão e conteúdo; mascara telefones.

## Evolução 5.62.0

- **Causa confirmada da pane de envio**: o WhatsApp respondeu `463` aos envios do número de vendas (visto com `LOG_BAILEYS: warn` e `teste-envio.sh`), e o aplicativo do chip mostrava "sua conta está restringida nos dispositivos conectados" com contagem regressiva. O celular envia normalmente; pelos aparelhos conectados não é possível iniciar conversa. Não era defeito do envio do app nem da versão da Evolution.
- **Migração 373**: `disparo_numeros.teto_dia`; `abordagem_mensagens.status` aceita `recusada`; `abordagem_status` grava `recusada` só em mensagem ainda sem confirmação; `abordagem_chips_dados()` (por número: dias no sistema, teto, se é automático, abordagens novas hoje, se está recusando, última recusa); `abordagem_chips_situacao()` (a tela); `abordagem_pode_abordar(instancia_, conversa_)` (freia só conversa sem mensagem: `recusando` ou `teto`); `disparo_numero_teto`.
- **Regras**: abordagem nova = conversa (não reiniciada) cuja primeira mensagem é da equipe e saiu hoje. Teto automático por idade (10, 20, 30, 40). `recusando` = recusa nos últimos 60 minutos sem envio confirmado depois.
- **Funções**: `whatsapp-webhook` converte o status `falhou` (ERROR da Evolution) em `recusada` nos números de vendas; `disparo` › `abordagem_enviar` consulta `abordagem_pode_abordar` e devolve 409 com o texto do freio.
- **Tela**: selo "Recusada pelo WhatsApp" / "Sem confirmação do WhatsApp" (derivado: 3 min a 48 h sem status) com Reenviar; faixa da última mensagem; aviso `cx-recusando` em Conversas; em Números, barra "N de [teto] abordagens novas hoje", teto editável e alerta de recusa.
- **Não verificado em produção**: se a Evolution v2.3.8 entrega o aviso de erro (`messages.update` com `ERROR`) ao webhook. Se não entregar, a mensagem fica como "Sem confirmação" após 3 minutos e o freio por recusa não arma (o teto diário vale de qualquer forma).

## Evolução 5.63.0

- **"Restrito até"** (migração 374): `disparo_numeros.restrito_ate`; `disparo_numero_restrito(instancia_, ate_)` (Plataforma; de agora até 30 dias; nulo tira a marca); `abordagem_chips_dados()` devolve `restrito_ate` só enquanto está no futuro; `abordagem_pode_abordar` freia a conversa nova com `motivo = restrito` antes de olhar recusa e teto. A função `disparo` não muda (já repassa o texto do freio).
- **Tela**: `NumerosDeVendas` (marcar por dias/horas/minutos que faltam, alerta com contagem, tirar a marca); `ConversasComercial` (o aviso do topo mostra o prazo; sem prazo marcado, sugere marcar em Números); `src/lib/restricao.js` (`faltam`, `ateQuando`, `prazoDaRestricao`).
- **Por que é manual**: a Evolution v2.3.8 embute o Baileys 7.0.0-rc.9, que não lê o prazo; a leitura entrou no Baileys na rc10 e a Evolution não expõe endpoint para isso. Quando houver, o campo passa a ser preenchido sozinho.

## Evolução 5.64.0

- **Migração 375**: `abordagem_chips_do_lugar(lugar_)` (Plataforma): as conversas abertas do salão que já têm mensagem, da mais recente para a mais antiga, com `instancia`, `rotulo`, `ultima_em`, `mensagens` e `no_ar` (o número ainda existe em `disparo_numeros`).
- **Tela** (`Abordagem.jsx`): `ModalMensagem` lê `abordagem_chips_do_lugar` ao abrir e passa `jaFala` a `RemetenteAbordagem`, que (1) seleciona o número da conversa mais recente enquanto a pessoa não escolher outro, sem mexer no número preferido da sessão; (2) mostra o aviso `pa-ja-fala` em três estados: mesmo número e conectado (verde), mesmo número e desconectado, outro número ("Quer chamar por esse mesmo?", com o botão). Não bloqueia.
- **`disparo` › `abordagem_enviar`**: o erro de número desconectado nomeia o número e aponta os dois caminhos (conectar em Números; ou abrir a mensagem pela aba Salões e escolher outro número).
- **Fica como está**: a conversa não muda de número; enviar por outro número abre uma segunda conversa do mesmo salão.

## Evolução 5.65.0

- **Migração 376**: `abordagem_chips_do_lugar` acrescenta, por conversa, `implantacao_estado` (concluída quando o cadastro terminou), `implantacao_passo`, `implantacao_desde` (criação da ficha de implantação) e `implantacao_ultimo_contato`.
- **Tela** (`ModalMensagem`): com alguma conversa do salão em `ativa` ou `iniciando`, mostra o aviso `pa-em-implantacao`, desliga "Enviar pela MIMO" e, em `ativa`, oferece "Interromper e chamar" (`disparo` › `implantacao_controle`, modo `pausar`); depois relê a situação e mostra "Implantação pausada: pode enviar". Em `iniciando` só orienta a aguardar (não há pausa nesse instante).
- A regra do servidor não mudou: `abordagem_enviar` continua recusando envio manual com a implantação ativa.

## Evolução 5.65.1

- **`Abordagem.jsx`**: saiu a janela do Copiloto aberta por cima de Comercial › Salões (estado `copiloto`/`conversaCopiloto` e o `CopilotoAbordagem` solto). `irParaConversa(id)` deixa o recado `conversas` com a conversa e chama `g.irPara('conversas')`; é usado depois do envio (`envioDiretoConcluido`), em "Abrir a conversa" da ficha e no botão ao lado da busca, agora "Conversas".
- **`ConversasComercial.jsx`**: quem chega com a conversa escolhida cai, uma vez, na lista em que ela está (para responder, aguardando retorno, em implantação), sem mudar a lista lembrada.
- **`FichaDoSalaoComercial.jsx`**: "Responder no Copiloto" virou "Responder na conversa".
- Sem migração e sem função: só o aplicativo.

## Evolução 5.66.0

- **Migração 377**: `plataforma_dona_email_conferir(salao, email_)` (só a Plataforma; recusa e-mail incompleto, e-mail de outra conta, salão sem dona, dona que é conta da equipe e o endereço de entrada pelo WhatsApp; devolve `dona`, `atual`, `novo`, `igual`, `criar_senha`, `outros_saloes`) e `plataforma_dona_email_trocado(salao, antigo, link, criar_senha)` (o e-mail do negócio igual ao antigo acompanha, a fila de e-mails pendente muda de endereço, `cadastro_plataforma.email_conferido` volta a falso e o e-mail `troca_email` entra na fila com o link).
- **Função `plataforma-cadastrar`**, ação `trocar_email`: confere, troca o login pela API de administração (sem marcar como confirmado), gera o link (`recovery` para `/senha` quando a conta foi criada pela Plataforma e nunca entrou; `magiclink` para `/email-confirmado` do Pro nos outros casos) e chama a arrumação. Com o mesmo e-mail, só reenvia.
- **Tela** (`Saloes.jsx`, painel Dona): campo "E-mail de acesso (trocar por outro)", "Trocar e mandar a confirmação", "Mandar a confirmação de novo", resultado com "Copiar o link de confirmação"; "Trocar a dona" virou "Passar para outra conta", com o erro ao lado do campo.
- O e-mail antigo não recebe aviso da troca.

## Evolução 5.67.0

- **Migração 378**: `plataforma_equipe()` (quem tem `role = 'plataforma'`, com último acesso), `plataforma_equipe_por(email_)` (dá o acesso a uma conta existente; devolve `existe: false` quando não há conta), `plataforma_equipe_tirar(pessoa)` (nunca a própria conta; o papel volta a `admin`, `profissional` ou `cliente` conforme os dados dela) e `plataforma_equipe_convite(pessoa, link)` (cancela o boas-vindas de cliente e põe na fila o e-mail `equipe_plataforma` com o link).
- **Função `plataforma-cadastrar`**, ação `equipe_incluir`: conta existente só ganha o acesso; sem conta, pede o nome, cria a conta confirmada com senha aleatória, dá o acesso, gera o link `recovery` para `/senha` e manda o convite.
- **Tela**: `EquipeDaPlataforma.jsx` substitui o campo "Promover a plataforma" em `Configuracoes.jsx`. `promover_plataforma` continua no banco, sem uso na tela.
- Primeiro item do plano de produtividade do Comercial: os nomes já gravados em `guia_abordagens.atualizado_por_nome` e `guia_abordagem_acoes.por_nome` passam a distinguir as pessoas.

## Evolução 5.67.1

- **Migração 379**: `plataforma_equipe_por(email_, confirma)` substitui a de um argumento. Conta ligada a salão (papel `admin` ou `profissional`, dona, `salon_members` ou `professionals`) é recusada com `de_salao`; conta só de cliente devolve `confirmar` e só recebe o acesso com `confirma = true`.
- **Função `plataforma-cadastrar`**, ação `equipe_incluir`: aceita `confirma` e repassa `confirmar`/`de_salao`; depois de criar a conta chama a função com `confirma = true`.
- **Tela** (`EquipeDaPlataforma.jsx`): bloco "Novo usuário" com nome completo e e-mail sempre visíveis e botão "Criar usuário"; aviso com "Usar essa conta" quando o e-mail já é de cliente.

## Evolução 5.68.0

- **Migração 380**: nada novo é gravado. `abordagem_conversa` devolve `por_nome` em cada mensagem da equipe (casando `abordagem_mensagens.msg_id` com `guia_abordagem_envios.msg_id` do mesmo número e contato) e `abordagem_caixa` devolve `ultima_por`, `enviou_por` e `enviou_em` (último envio `enviado` daquele contato por aquele número). Dois índices em `guia_abordagem_envios`: por `msg_id` e por `(instancia, telefone, criado_em desc)`.
- **Telas**: `CopilotoAbordagem.jsx` (rótulo da bolha), `caixaComercial.js` + `ConversasComercial.jsx` (`ultimaPor` na linha da conversa) e `Abordagem.jsx` (`falouCom`, a partir da caixa que a tela já lê; `pa-falou` na `Linha`). Sem consulta nova.
- Segundo item do plano de produtividade do Comercial.

## Evolução 5.69.0

- **Migração 381**: `abordagem_caixa` devolve também `enviou_id` (a conta de quem fez o último envio da equipe).
- **`caixaComercial.js`**: cada linha ganha `atendenteId` e `atendente`; `doAtendente(linhas, atendente)` filtra e `atendentesDe(linhas)` monta as opções (primeiro nome; o nome inteiro quando dois começam igual).
- **`ConversasComercial.jsx`**: seletor `cx-atendente` no cabeçalho da lista, lembrado em `mimo-comercial-conversas-atendente`; contadores e lista usam as linhas já filtradas; a conversa aberta é procurada em todas as linhas, e quem chega com uma conversa de outro atendente volta para "Todos".

## Evolução 5.70.0

- **Migração 382**: tabela `abordagem_trocas` (conversa, de, para, telefone, lid_antigo, fria, por, em). `abordagem_trocar_numero(conversa_, para_, por_, so_conferir)` (só `service_role`) confere e move a conversa (`abordagem_conversas.instancia`); recusa com `motivo` em `mesmo`, `numero`, `implantacao`, `ja_existe` (devolve a conversa), `restrito`, `recusando` e `teto` (este só quando o salão nunca respondeu). `abordagem_capturar` e `abordagem_tel_do_lid` passam a achar a conversa também pelo número antigo (`abordagem_conversa_trocada`). `abordagem_chips_dados` atribui recusa e envio confirmado ao número por onde a mensagem saiu (`abordagem_numero_da_mensagem`) e soma ao teto as conversas frias trazidas hoje. `abordagem_conversa` devolve `rotulo` e `trocas`; ela e `abordagem_caixa` deixam de depender do número atual para achar quem enviou.
- **Função `disparo`**, ação `abordagem_trocar_numero` (`modo: 'conferir'` só confere): exige o número de destino conectado na Evolution. O erro de número caído em `abordagem_enviar` agora aponta para "Trocar número".
- **Tela** (`CopilotoAbordagem.jsx`, embutido em Conversas): botão `copiloto-trocar` no cabeçalho, painel `copiloto-troca` com o aviso e a confirmação, marca `copiloto-troca-marca` na linha do tempo; o cabeçalho lê o número de `c.rotulo`.

## Evolução 5.71.0

- **Migração 383**: `abordagem_mensagens.origem` (`'fora'` quando a sincronização grava uma mensagem nossa que não saiu pela MIMO); tabela `whats_api_envios` + `whats_api_envio(instancia_, msg_)`; `abordagem_mensagem_de_fora(msg_, origem_, em_, telefone_)`; `abordagem_sincronizar_contato(instancia_, telefone_, itens_, nome_, so_de_fora_)` (abre a conversa que falta, ligada ao salão quando o telefone é de um único lugar do guia, grava as mensagens com a hora original, marca o salão como abordado sem rebaixar status; com `so_de_fora_` o eco de um envio da própria MIMO não abre conversa); `abordagem_conversa` devolve `fora` em cada mensagem.
- **Funções**: `_shared/api_envios.ts` (`registrarEnvioDaApi`, chamada em `canais.ts › enviarPelaEvolution` e em `disparo › mandar`, só para instâncias `mimo-disparo*`); `whatsapp-webhook` chama `abordagem_sincronizar_contato` quando a captura não acha conversa (na mensagem nossa, depois de 2,5 s, para a anotação do envio chegar); `disparo`, ação `copiloto_sincronizar`, com `sincronizarHistorico` em `_shared/identificador_interno.ts` (30 páginas de 100, 30 dias, limite de tempo com `parcial`).
- **Telas**: `ConversasComercial.jsx` (o botão `cx-perdidas` virou "Sincronizar conversas") e `CopilotoAbordagem.jsx` (marca `copiloto-fora`).
- **Teste**: `scripts/sincronizar-conversas-regressao.ts`.

## Evolução 5.71.1

- **`sincronizarHistorico`** (`_shared/identificador_interno.ts`): para registros `@lid`, o telefone sai de `key.remoteJidAlt` (e, só nas recebidas, de `senderPn`/`participantAlt`) ou do mesmo `key.id` guardado também num registro `@s.whatsapp.net`; depois vêm `abordagem_tel_do_lid` e `parearPelaEvolution`. As mensagens são juntadas por telefone antes de `abordagem_sincronizar_contato`, e o par vai para `abordagem_lid`. Novos contadores `pelo_numero_ao_lado` e `pelo_mesmo_envio`; `parcial` também quando o limite de páginas acaba com histórico dentro do prazo.
- **`disparo` › `copiloto_sincronizar`**: devolve `por_numero` (rótulo, lidas, trazidas, criadas, sem número, erro) e segue para o próximo número quando um falha.
- **Tela**: o resultado mostra a linha "Por número".
- Sem migração.

## Evolução 5.72.0

- **Causa**: na Evolution 2.3.8, cada evento de QR faz `requestPairingCode` de novo e o socket usa `qrTimeout: 45_000`; o código e o QR devolvidos por `/instance/create` ou `/instance/connect` valem só até o QR seguinte.
- **Função `assistente`**, ação `estado`: com a instância em `connecting`, chama `/instance/connect/<inst>` (nesse estado a Evolution só devolve o `qrCode` atual, sem reiniciar) e devolve `pairingCode` e `qr`.
- **`ConectarWhatsapp`** (`AssistenteWhatsapp.jsx`): a consulta de 4 s troca o código e o QR quando mudam, a linha `as-validade` conta o tempo, a espera vai a 10 minutos, o QR abre sozinho em tela de 900 px ou mais, e há a dica de preparar o WhatsApp antes de gerar.
- As telas de conectar número da Plataforma (números de vendas e do guia) continuam mostrando o QR recebido uma vez.

## Evolução 5.72.1

- **`ConectarWhatsapp`**: componente `Relogio` (anel em SVG, `as-relogio`) ao lado do código. O primeiro código conta 45 s a partir do toque (`inicio` guardado antes da chamada); os códigos seguintes, vistos com até 4 s de atraso, contam 40 s. A linha `as-validade` virou a instrução do relógio.
- Só o aplicativo.

## Evolução 5.72.2

- **Função `assistente`**, ação `conectar`: recomeça do zero (logout, delete, `esperarSumir`, create) também quando a instância existe em `close` com `disconnectionReasonCode` 401, 402, 403 ou 406, ou quando o `connectionState` vem sem estado (registro sem conexão na memória da Evolution). `create` é repetido até 2 vezes em "already in use". `/instance/connect` com `{ error: true }` vira erro para a tela.
- Base: na Evolution 2.3.8 esses códigos não reconectam, a sessão é apagada (`logout.instance` › `cleaningUp`) e a instância fica em `close`; `deleteInstance` emite `remove.instance` sem aguardar; `connectToWhatsapp` em `close` espera só 2 s antes de devolver o `qrCode`.

## Evolução 5.73.0

- **Migração 384**: tabela `whats_pareamento` (por instância: `codigo`, `qr`, `codigo_em`, `estado`, `motivo`, `estado_em`, `abriu_em`) e as funções `whats_pareamento_codigo` e `whats_pareamento_estado` (só `service_role`).
- **`whatsapp-webhook`**: eventos `qrcode.updated` e `connection.update` de instâncias `salao-<id>` são anotados nessa tabela e respondidos na hora (não seguem para o resto do fluxo).
- **`assistente`**: o webhook do salão passa a assinar `QRCODE_UPDATED` e `CONNECTION_UPDATE` (`EVENTOS_DO_SALAO`, em `conectar` e `reapontar`). `estado` não chama mais `/instance/connect`: devolve o código e o QR anotados há menos de 70 s, `motivo` e `caiu_ao_conectar` (fechou por 401/403 menos de 2 min depois de abrir, nos últimos 15 min), e só grava `assistente_numero_conectado` quando `anotar` não é `false`. `conectar` (ao criar) e `desconectar` limpam a linha da instância.
- **`ConectarWhatsapp`**: consulta com `anotar: false` até a conexão ficar 12 s em `open`; se cair, fase `erro` com `caiu` e os passos `as-caiu`. `AdminAssistente`: a mensagem de "Desconectado" manda conferir o aparelho "Mac OS".
- Não corrige o defeito da Evolution (issue 2498, aberta): só evita que a MIMO o esconda.

## Evolução 5.73.1

- **`assistente` › `conectar`**: quando `connectionState` vem sem estado, só recomeça se o registro da instância (`fetchInstances`) não estiver `open` nem `connecting`; se estiver, devolve 503 "o servidor do WhatsApp está reiniciando".
- Nenhuma das entregas 5.72.0 a 5.73.1 mexe em conexão já aberta: B cria tabela e funções, 9 publica funções (nenhuma chama a Evolution ao ser publicada) e A publica o aplicativo. A conexão de um salão só é apagada por "Desconectar" ou por "Gerar código" sobre uma conexão que já não está aberta.

## Evolução 5.74.0

- **Migração 385**: `encaixar_cliente` (o resto igual à 303) procura um `encaixe_convite` do mesmo salão e telefone ainda `na_fila`, sem tentativa e com menos de 15 minutos. Se achar, reescreve o `corpo` com a lista dos horários da ficha criados desde que aquele aviso nasceu (ordenados por data e hora) e empurra `liberado_em` para daqui a 60 s; se não, insere o aviso já com 60 s de espera. Não chama mais `chutar_agora` (o aviso não está liberado na hora): quem envia é a batida de minuto da fila.
- **`EncaixeModal.jsx`**: o recado de "encaixe feito" avisa que a mensagem sai em cerca de 1 minuto e que os horários seguintes vão juntos.

## Evolução 5.74.1

- **Migração 386**: em `encaixar_cliente`, o link do aviso é `https://<subdominio>.mimo.com.vc` quando `salons.subdominio` está preenchido; senão `https://mimo.com.vc/v/<codigo>`. Sem login, as duas URLs mostram a mesma `VitrineDoSalao` com o convite do salão guardado.

## Evolução 5.75.0

- **Migração 387**: `abordagem_conversas` ganha `encerrada_em/motivo/por`, `adiada_ate/em/por`, `excluida_em/por`. `abordagem_conversas_marcar(ids_, acao_, motivo_, ate_)` (Plataforma; até 200 por vez; pula conversas em implantação) faz encerrar, adiar, excluir e reabrir. O gatilho `abordagem_reabrir` em `abordagem_mensagens` limpa as marcas quando entra mensagem mais nova que a marca (a mensagem antiga trazida pela sincronização não reabre). `abordagem_marcar_salao` grava o status (`sem_interesse`, `nao_abordar`) ou o lembrete em `guia_abordagens` com registro em `guia_abordagem_acoes` (`dados.origem = 'conversa'`); reabrir à mão devolve o status anterior e tira o lembrete da data. `abordagem_caixa` devolve as marcas, `marcada_por` e `salao_status`; a excluída sai da caixa depois de 30 dias; limite de 400 conversas.
- **`disparo`**: ação `abordagem_arquivar` (`POST /chat/archiveChat/{instancia}` pelo telefone e, se falhar, pelo identificador interno; só para conversas com `excluida_em`). `foraQueBarra`: `sem_interesse` e `nao_abordar` deixam de bloquear `abordagem_escrever`, `abordagem_enviar` e o rascunho do Copiloto; `remover`, `cliente`, `na_mimo` e SAIR continuam bloqueando.
- **`caixaComercial.js`**: baldes `adiadas` e `fechadas` (rótulo "Encerradas"; o id `encerradas` continua sendo "Contas criadas"); `marca` em cada linha; a adiada cujo dia chegou cai em `responder` com a etiqueta "Adiada: voltou".
- **`ConversasComercial.jsx`**: `Organizar` (menus Encerrar, Adiar, Excluir), `BarraDaConversa` (os botões ou o que foi feito e por quem, com Reabrir), modo Selecionar com ação em massa, aviso de resultado com Desfazer; trocar de lista no celular volta para a lista.
- **`Abordagem.jsx`**: no envio para salão marcado como sem interesse ou não abordar, aviso em vez de botão desligado.

## Evolução 5.75.1

- **`CopilotoAbordagem.jsx`** (modo `embutido`): prop `acoesCab` (os botões de organizar vindos de `ConversasComercial`); Trocar número, Exportar conversa, Reiniciar conversa de teste e Exportar teste anterior ficam no menu `pa-cab-menu` (botão `copiloto-cab-mais`). A linha de ajudas ganhou a classe `pa-ed-ferramentas`; o rótulo do envio tem versão curta ("Enviar") até 1500 px.
- **`ConversasComercial.jsx`**: `Organizar compacto` no cabeçalho; `BarraDaConversa` só aparece com marca, "chegou o dia" ou aviso de status do salão.
- **`guia-conversas.css`**: editor enxuto em flex (texto, depois ajudas e envio na mesma linha); listas e ações do topo com 36 px e rótulos curtos até 1800 px; colunas laterais de 310/250 px até 1500 px; ajustes para altura até 960 px.

## Evolução 5.76.0

- **`evolution/mudar-de-servidor.sh`**: subcomandos `retrato`, `instalar`, `empacotar config|ensaio|virada`, `receber config|ensaio|virada`, `conferir`, `dns`, `crons ligar|desligar`, `desligar`, `religar`, `limpar`. O pacote fica em `~/mudanca/pacote.tar` (modo 600, com `somas.sha256` e o `tipo`). `config`: `.env` da Evolution e da raiz, arquivos de estado e os certificados do Caddy só dos endereços de `DOMINIO`, `DOMINIO_SITE` (e subdomínios) e `DOMINIO_SITE_ANTIGO`. `ensaio`/`virada`: `pg_dump` do banco `evolution`, `dump.rdb` do Redis (depois de `SAVE`), contagens de `Instance`, `Session` e `Message` antes e depois da cópia e o estado em memória de cada instância (`/instance/connectionState`). O ensaio restaura em `evolution_ensaio` e apaga; a virada recria `evolution`, confere as contagens e só então liga.
- **Trava**: `travar` escreve `docker-compose.override.yml` trocando o `entrypoint` da Evolution por um `sleep` com `restart: 'no'`; `destravar` apaga o arquivo (só se tiver a marca do script). O Caddy da máquina que saiu continua no ar para os outros projetos e responde 502 no endereço da Evolution, que é como `conferir` sabe se o DNS já trocou.
- **`evolution/Mudar_MIMO_de_servidor.bat`**: menu de 9 opções; o pacote vai da antiga para o PC (`%TEMP%\mimo-mudanca`) e do PC para a nova por `scp`, e é apagado do PC em seguida. Na nova cria o usuário `ubuntu` (mesmos caminhos da máquina antiga) e clona o repositório; se o clone direto falhar, traz o `.git` da antiga.
- **`.gitignore`**: `evolution/docker-compose.override.yml` e `evolution/.env.antes-da-mudanca`.
- Depois da virada, falta apontar o `Conectar_MIMO_VPS.bat` para a máquina nova (HOST e chave).

## Evolução 5.77.0

- **`src/components/agenda/FecharHorario.jsx`** (novo): `FecharHorario` (insere em `professional_blocks`: `kind` `data` ou `semanal`, `all_day`, `start_time`, `end_time`, `reason`; avisa quantos horários marcados caem no período) e `HorarioFechado` (mostra o bloqueio e apaga pelo `id`).
- **`EncaixeModal.jsx`**: prop `onFecharHorario`; no passo "Para quem é o encaixe?" aparece a opção "Fechar este horário".
- **`QuadroDoDia.jsx`**: props `onFecharHorario` (botão no rodapé de "Novo horário com…") e `onAbrirBloqueio` (o rótulo da faixa fechada vira clicável; o resto da faixa segue aceitando encaixe).
- **`AgendaSemana.jsx`** e **`AgendaLista.jsx`**: prop `onAbrirBloqueio` (rótulo clicável na aba Profissional; botão "Reabrir" na linha de pausa da lista do celular).
- **`agendaComum.js`**: `bloqueiosDoDia` devolve também `id` e `kind`. **`AdminAgenda.jsx`**: lê o `id` dos bloqueios, guarda `fechando` e `blocoAberto`, e relê os bloqueios depois de fechar ou reabrir.
- Faixas com menos de 22 px de altura não têm rótulo: essas continuam sendo reabertas pelo cadastro da profissional.

## Evolução 5.77.1

- **`evolution/Conectar_MIMO_VPS.bat`**: `HOST` é a VPS nova; `CHAVE` é `%USERPROFILE%\.ssh\mimo-hostinger`; saiu a busca pelas chaves `.pem` da AWS.
- **`evolution/mudar-de-servidor.sh`**: subcomando `teste-ip ligar|desligar` (escreve `sites/teste-ip.caddy` com um `reverse_proxy https://127.0.0.1` que troca o `Host` para `DOMINIO_SITE`, e recarrega o Caddy). No bat da mudança, o usuário `ubuntu` usa `BatchMode=yes` (não pede senha) e há a opção T.
- A máquina antiga segue com `docker-compose.override.yml` (Evolution travada), o Caddy e os outros projetos. Os containers do Postgres e do Redis da MIMO ainda estão ligados lá; os pacotes em `~/mudanca` saem com a opção 8 do bat da mudança.

## Evolução 5.78.0

- **`supabase/enxugar-banco.sh`** (novo): `medir`, `guia [--sim]`, `restaurar ARQUIVO`. O `guia` copia `id, origem` para `~/copia-origem-guia-<data>.tsv.gz` (confere o número de linhas), troca por `{}` o valor das chaves `google`, `receita` e `manual` com mais de 120 bytes (a marca do cadastro à mão e `fotos_dono` ficam), em lotes de 4000 com `guia.sem_carimbo = '1'` e `VACUUM` entre os lotes, e termina com `VACUUM (FULL, ANALYZE) public.guia_lugares` sob `lock_timeout` de 30 s. Rodar de novo pula o que já foi feito.
- **`src/pages/plataforma/Guia.jsx`**: a chamada de `guia_importar` tira `bruto` de cada item (o banco grava só a marca `{"google": {}}`).
- **`scripts/guia/fotos-s3.mjs`**: comando `limpar [--apagar] [--sim]`. Fica o que `guia_fotos_links_antigos` ainda acha em alguma coluna e o que não existe no S3; o resto sai pela API do Storage (`DELETE /storage/v1/object/guia`, lotes de 100, `SERVICE_ROLE_KEY`). Registra o que apagou em `~/fotos-supabase-apagadas-<data>.txt` e o que não tem cópia em `~/fotos-supabase-sem-copia.txt`.
- Medição de 14/12/2026: banco 475 MB; `guia_lugares` 279 MB (origem 109 MB, conteudo 61 MB); `geo_ip_br` 43 MB; `storage.objects` 39 MB; registros de visita (`site_buscas`, `site_eventos`, `site_presencas`, `site_eventos_dia`) 44 MB, ainda sem prazo de retenção.
- O plano gratuito do Supabase tem disco fixo de 2 GB e entra em modo só leitura a 95% do disco; os 500 MB são cota de uso, não o disco.

## Evolução 5.78.1

- **`evolution/fotos-s3.sh`**: carrega `evolution/.supabase` além do `.env`. No `limpar --apagar`, sem chave de serviço válida (`eyJ…` ou `sb_secret_…`), pergunta com `read -rs`, deduz o `PROJECT_REF` de `VITE_SUPABASE_URL` ou `SUPABASE_DB_URL` (pergunta se não der) e grava `.supabase` com permissão 600. Sem terminal, sai com erro em vez de travar.
- `evolution/mudar-de-servidor.sh` não leva o `.supabase` de uma máquina para a outra; na VPS nova ele nasce na primeira vez que um script pergunta a chave.

## Evolução 5.79.0

- **Site sem plano grátis de autônoma.** `Landing.jsx` perde a seção `#autonomas` e o cartão "Autônoma" dos planos (a grade volta para duas colunas); `Secoes.jsx` troca o cartão "Autônoma / Plano grátis" por "Estúdio / MIMO Pro"; `Pecas.jsx` tira "Para autônomas" do menu e o rodapé passa a dizer "Por especialidade"; `Institucional.jsx` (`/planos`) e `PaginaSeo.jsx` (bloco de planos, chamada final) ficam só com Pro e Pro+; `Artigo.jsx`, `GuiaCidade.jsx` e `PaginaDoLugar.jsx` trocam "Autônoma grátis" pelo teste de 7 dias.
- **Conteúdo** (`src/conteudo/paginasSeo.js`, `home.js`, `artigos.js`, `index.html`, `scripts/site-estatico.mjs`): toda página por profissão tem `cta: { rotulo: 'Testar 7 dias grátis', tipo: 'salao' }`; `autonomaItens` e a oferta `MIMO Autônoma` do JSON-LD saíram; a chamada de WhatsApp `autonoma` saiu de `packages/core/contato.js` e de `Whats.jsx`.
- **`supabase/388_site_sem_plano_de_autonoma.sql`**: troca `seo_title`, `meta_description`, `og_title` e `og_description` em `seo_pages` (26 textos de 12 rotas) e oito trechos em `blog_posts` (`content`, `excerpt`, `faq`), cada um só se o valor no banco ainda for o antigo. Idempotente.
- **Não mudou**: `tipo = 'autonoma'` no app (contas que já existem), `AUTONOMA_NO_CADASTRO = false`, o vínculo "Autônoma vinculada" (`src/lib/equipe.js`) e `src/conteudo/legal.js` (Termos de uso para profissionais, seção 2).
- Em produção nenhuma página tinha `conteudo` salvo pela Plataforma em 14/12/2026; se alguém salvar depois, o texto salvo vale sobre o do código.

## Evolução 5.80.0

- **Home (`src/pages/publico/Landing.jsx`)**: 13 blocos. Âncoras: `#assistente` (e `#como-funciona` no mesmo bloco, para links antigos), `#saloes`, `#planos` (com `#simulador` dentro), `#funcionalidades`, `#conteudos`, `#duvidas`, `#quero-ver`. `GRUPOS` aceita item `[nome, etiqueta]` para marcar "em breve".
- **Mocks novos** em `src/components/site/Mocks.jsx`: `MockAssistente` (conversa em que a assistente oferece horários e marca) e `MockGuia` (resultado do guia com "Agendar pela MIMO"). São ilustrações com o salão fictício da home.
- **Texto** (`src/conteudo/home.js`): `lead` cita a assistente; FAQ ganha "A assistente de WhatsApp responde sozinha?" e a resposta do sinal vira "ainda não, em breve". `scripts/site-estatico.mjs` (`corpoDaHome`) segue os blocos novos.
- **Menu** (`Pecas.jsx`): "Como funciona" → "Assistente" (`/#assistente`). `Logo` aceita `pro` e `claro`; topo e rodapé do site usam `pro`; o guia (`NavGuia`) segue sem.
- **Logo**: `public/mimo-logo.svg`, `public/mimo-pro-logo.svg` e as variantes `-claro` (letras brancas, rosa #FF4D85), `-branco` e `-vinho`; viewBox `37.7 93 349.7 181.7` (220.8 com "pro"), formas preenchidas dentro de `translate(0,432) scale(0.01,-0.01)`. Cores: vinho `#53071A`, rosa `#F8195E` (`LOGO_VINHO`, `LOGO_ROSA`). `LogoMimo` mantém as props (`pro`, `altura`, `claro`). `LOGO_CORACAO` e `LOGO_RABO` (coração em traço dos ícones, de `MarcaIcon`, `MontandoSalao` e `scripts/gerar-icones.mjs`) não mudaram.
- `landing.css`: `.ld-captura > * { min-width: 0 }` corrige um corte de 17 px que o formulário de contato tinha no celular.
- Componentes que a home deixou de usar e continuam em `Secoes.jsx`/`Mocks.jsx`: `RotinaCartas`, `Historias`, `AntesDepois`, `ProdutoReal`, `Tamanhos`, `PorQue`, `MockProfissional`, `MockWhats`, `MockPagamento`.

## Evolução 5.81.0 (migração 389)

- **`supabase/389_assistente_mais_certeira.sql`**: `bot_contexto` devolve `proximos` com os horários da conta e os de `guest_phone` (campo `pelo_salao`), `convidada` (nome, quando não há conta), `ja_falou` (mensagem `agente` nos últimos 30 dias) e `feitos` (soma de `ia_chamadas.acoes` das últimas 6 h). `bot_cancelar(salao, cliente, appt, tel default null)` cancela também por telefone (a versão de três argumentos é removida). `assistente_fromme`: pausa de 12 h. `numero_da_plataforma(tel, salao)` entra em `numero_sem_resposta`. Novas: `bot_silenciar`, `bot_voltar_a_ouvir`, `assistente_chegou_outra`. `assistente_limites` classifica `quieta:%` como `conversa_pessoal`.
- **`supabase/functions/_shared/agente.ts`**: ferramenta `ficar_quieta` (nona); `tipoDeMensagem`, `deveCalar`, `temAssuntoDoSalao`; `afirmouSemFazer(texto, acoes, antes)` ignora negação e conta `ctx.feitos`; `textoSalao` com apresentação única e com os horários marcados pelo salão; regras novas em `textoNucleo` ("Para não perder a cliente"). `Acoes` ganhou `calou`. `conversar` devolve `motivo: 'sem_assunto'` (sem chamar modelo) ou `'quieta'`; no ensaio, a resposta é `NOTA_DO_SILENCIO`.
- **`supabase/functions/whatsapp-webhook/index.ts`**: `ESPERA_DA_RAJADA = 7000`; `chegouOutra` antes de enviar (só quando ela não mexeu na agenda); `bot_voltar_a_ouvir` quando a mensagem tem assunto do salão; `sem_assunto` e `quieta` não deixam sair nem a resposta pronta antiga.
- **Testes**: `agente.teste.ts` com 44 casos (14 novos, com textos fictícios); `supabase/ensaio_assistente_certeira.sql` (8 cenários, desfaz no fim).
- **Ordem de publicação**: B (389) antes de 9. Com a função nova e o banco antigo, cancelar falha com erro (ela diz que não conseguiu) e `ficar_quieta` não silencia.
- **Não coberto**: a máscara do comando de exportação deixa passar nome de salão nas frases da assistente, endereço e nome de quem não tem cadastro; `ensaio_assistente.sql` falha no caso Q (lista de horários de uma data fixa), sem relação com esta entrega.

## Evolução 5.81.1 (migração 390)

- **`supabase/390_apresentacao_por_conversa.sql`**: `bot_contexto.ja_falou` = mensagem `agente` para o número hoje (data em America/Sao_Paulo) ou nas últimas 3 h. Substitui a janela de 30 dias da 389.
- **`agente.ts`**: `deveCalar` só devolve `true` quando a última fala é nossa, tem menos de 12 h e já era cortesia (`ehCortesia`: sem "?", e despedida, gentileza declarada ou até 90 caracteres); para "sim/ok/pode ser" exige despedida ou gentileza declarada (`fechouMesmo`), nunca só o tamanho. Sem fala nossa antes, ou com fala de outro dia, ela responde. Regra nova no texto fixo: "Educação sempre" (uma frase, sem apresentação, sem oferta, sem pergunta). `ficar_quieta` com `conversa_pessoal` ou `nao_e_cliente` segue para uma rodada de despedida (`DEPOIS_DE_CALAR`; se o modelo cair, `despedidaPessoal`); com `mensagem_automatica` nada sai (`motivo: 'quieta'`).
- **`whatsapp-webhook`**: `acoes.calou` conta como ação feita (a despedida não é descartada quando chega mensagem nova).
- **Testes**: `agente.teste.ts` com 47 casos; `ensaio_assistente_certeira.sql` cobre a apresentação por dia (D2b, D3).

## Evolução 5.81.2

- **`supabase/publicar.sh`**: `CLI_VERSAO=v2.72.7` e `instalar_cli` (baixa de `github.com/supabase/cli/releases/download/<versão>/supabase_linux_<amd64|arm64>.tar.gz` para `/usr/local/bin`, com `sudo -n`). Instala quando falta a CLI ou quando `supabase --version` não começa com 1. ou 2. A CLI 3.x devolve `HostedMutationConsentRequiredError` sem `--yes` e avisa que `--project-ref` sai na 4.
- `evolution/mudar-de-servidor.sh` não instala a CLI na máquina nova; a opção 9 resolve na primeira vez.

## Evolução 5.82.0 (migração 391)

- **`supabase/391_novidades_para_os_saloes.sql`**: tabelas `novidades` (titulo 4–70, texto 10–600, icone, publico `donas`|`salao`, botao_rotulo ≤28, botao_destino vazio ou `^/admin/[a-z-]+$`, publicada_em, retirada_em) e `novidades_vistas` (novidade_id, user_id), ambas com RLS e sem acesso direto. `novidades_gente()` (interna): dona de salão e `salon_members` admin/recepção, com `administra` e `desde` (a data mais antiga). Salão: `novidades_para_mim()` (não vistas, no ar, do público dela, publicadas depois de `desde` e há menos de 60 dias; até 3), `novidade_vista(id_)`, `novidades_publicadas(quantas)`. Equipe (`eh_plataforma`): `plataforma_novidades()` (com `alcance` e `vistas`), `plataforma_novidade_publicar(n jsonb)`, `plataforma_novidade_retirar(id_)`.
- **`src/lib/novidades.js`**: ícones, destinos do botão, públicos, limites e `blocosDoTexto` (parágrafos e itens).
- **`src/components/NovidadesDoSalao.jsx`**: `JanelaDeNovidades` (a janela; também é a prévia da Plataforma), `useNovidades({ ativo, quem })` e o componente do painel. O pedido e o "já abriu sozinha" ficam fora do componente (`MEMORIA`), porque o `AdminShell` remonta a cada tela: abre sozinha uma vez por visita; espera a tela livre (olha a cada 1,5 s, até 12 vezes).
- **`AdminShell.jsx`**: botão `nv-menu` no rodapé da barra lateral (com o número das não vistas) e item "Novidades" na folha do menu do celular. Desligado na configuração inicial e no modo mestre.
- **`src/pages/plataforma/Novidades.jsx`** + rota `/plataforma/novidades` + item no menu da Plataforma: formulário, prévia e lista das publicadas ("vista por X de Y", "Tirar do ar").
- **Demonstração**: `demo.js` responde às seis funções com três novidades de exemplo.
- **Teste**: `supabase/ensaio_novidades.sql` (A–G).

## Evolução 5.82.1

- **`src/novidades.css`**: no tema escuro `.modal-caixa.nv` sai do `filter: invert` genérico das janelas (app.css) e ganha cores próprias (fundo `#1d1422`, borda `#3a2a40`, título branco, texto `#d9d2de`, `.btn-primary` com letra branca, `.btn-ghost` transparente com borda). `.nv-menu` no escuro usa o tom do item ativo do menu.

## Evolução 5.83.0

- **`src/components/CascaDeEntrada.jsx`** (novo): a moldura das telas de entrar. `CascaDeEntrada({ pro, teste, pe, simples })`, `TituloDeEntrada({ titulo, sub, selo, Icone })`, `CampoDeEntrada({ Icone, rotulo, ... })`. `CENA` (cliente/pro): foto de `public/imagens`, foco, frase e fichas. A foto entra por `<picture>` com `media` (≥1000px: 1400/2200 na cena; ≤719px: 720 na faixa do alto); fora disso o `<img>` é um pixel. `simples` = só o cartão no centro.
- **`src/entrada.css`** (novo, importado no `main.jsx`): `.ent*` (fundo de manchas e coração do logo em `::before/::after`, cartão, campos, botões com o degradê da marca, `.ent-quem`, pé). ≥1000px: grade de duas colunas, formulário sem cartão e alinhado à esquerda, `.ent-cena` com `.ent-ficha` e `.ent-cena-texto`. ≤719px: `.ent-faixa-foto` no alto e o cartão por cima. No fim, a camada de compatibilidade: `.page-center.login-bg .login-card ...` (as 14 telas que ainda usam o cartão antigo) com seletor mais forte, porque `app.css`/`polish.css` entram depois, por rota.
- **`Login.jsx`**: `passo` (`quem` | `senha`). No passo `quem`, número (`pareceNumero`) → `irParaCodigo()` (`/entrar-codigo?fone=…&enviar=1`); e-mail → `senha`. `?email=…&senha=1` abre direto na senha. `mandarLink()` serve a tela "esqueci" e o link do passo da senha; `?whats=1` abre em "esqueci". Saíram: Google/Apple, `pedirLink`, slogan, `RodapeSocial`, versão no cartão. O campo de quem é fica escondido no passo da senha (`autoComplete="username"`) para o gerenciador de senhas.
- **`EntrarComCodigo.jsx`**: aceita `?fone=` e `?enviar=1` (manda uma vez, `jaMandou`); "Tem senha? Entrar com senha" (`/login?email=<número>&senha=1`); `pro={ehPro}`.
- **`ComCodigo.jsx`** (/entrar): "Criar sua conta" com Escanear o QR, Digitar o código, "Não tem código? Criar conta sem ele" e "Já tem conta? Entrar".
- **`CadastroCliente.jsx`**: sem o botão do Google e sem `RodapeSocial`. **`EntradaDaVisita.jsx`**: usa a moldura (`simples`). `EntrarPorCodigo`, `EnderecoDoSalao`, `EmailConfirmado`: sem o slogan.
- **`supabase/functions/acesso`**: as mensagens de link usado/expirado/inválido e a de "WhatsApp ou senha não conferem" apontam para "Entrar › Esqueci a senha" (publicar com a opção 9).
- O Google continua em `VitrineDoSalao` e `EntrarPorCodigo` (não pedido).

## Evolução 5.84.0

- **`EntrarPeloCodigo.jsx`**: novo `ConviteDoQr({ salao, promo, onComecar, onJaTenho })` (o passo `ola` e a apresentação do `MarcarSemCadastro` usam o mesmo); sem "só quero olhar". `seguirParaOApp` marca `window.__mimoEntrando` antes de ir para `/visita`. Prop nova `promo`; saiu `onFechar`.
- **`VitrineDoSalao.jsx`**: `EntrarParaMarcar` recebe `pg`; `fixa = alvo.presenca && !equipe` tira o X, o toque fora e o Esc, e troca o cabeçalho pelo `.salp-heroi` (primeira foto do salão, logo, `pg.nota`, bairro/cidade). `promo = pg.promocoes[0]`. Leitura do QR de quem não se identifica: `pagehide` → `fetch` com `keepalive` em `rpc/visita_qr_registrar` (uma vez por aba, pula se `__mimoEntrando`; não roda na demonstração).
- **`salao-pagina.css`**: bloco 5.84 no fim: `.salp-folha*` com o cartão, os campos e os botões novos (cores de superfície e texto pelas variáveis da página, por causa do tema escuro), centralizada a partir de 720px; `.salp-heroi*`, `.salp-convite*`.
- Links: `linkDoSalao` devolve `nome.mimo.com.vc/` quando o salão tem endereço próprio e `mimo.com.vc/v/CÓDIGO` quando não tem; o QR é o mesmo link com `?via=qr`. Os dois abrem a mesma página e carregam o código do salão.

## Evolução 5.85.0

- **`src/lib/endereco.js`**: `linkDeConvite(salao)` → `urlDoEndereco(sub, '/convite')` ou `/v/CÓDIGO?via=convite`.
- **`EnderecoDoSalao.jsx`**: no endereço do salão, `/convite` (exato) abre a página do salão com `convite` (o `/convite/<código>` do domínio principal continua redirecionando como antes).
- **`VitrineDoSalao.jsx`**: `veioPorConvite(salao, peloEndereco)` (`?via=convite` ou a prop; guarda em `sessionStorage` por aba). O convite abre sozinho com `viaQr || viaConvite`; `alvo.convite` troca o selo do herói; cliente logada e ainda sem vínculo entra com `jeito` `qr` ou `link`. Faixa de presença e contagem de leitura continuam só no QR.
- **`AdminLink.jsx`** + `app.css` (`.lq-link*`): "Link de convite, para mandar às clientes" (com Compartilhar/Copiar/Abrir e a mensagem pronta) e "Link da página, para a bio do Instagram" (compacto).

## Evolução 5.86.0

- **`CadastroCliente.jsx`** (reescrito): passos `dados` (nome, sobrenome, WhatsApp, aniversário opcional com `formatarData`/`dataParaIso`) e `codigo`. Usa a função `acesso` (`codigo_pedir` com `enviar: true`, `codigo_entrar` com nome e sobrenome, `codigo_pular` na emergência) e segue para `/visita#a,r,c,d,n,b`. Com `?convite=` válido mostra o salão e manda `c` (o vínculo nasce na chegada). Saíram: e-mail, senha, `signUp`, `telefone_disponivel`, a tela "confira seu e-mail", o Google.
- **`EntradaDaVisita.jsx`**: lê `b` (AAAA-MM-DD) e grava `profiles.nascimento` de quem ainda não tem.
- **`/entrar`**: `Navigate` para `/cadastro`; `ComCodigo.jsx` removido (e a entrada em `rotas/entrada.jsx`). Login, menu do site e "endereço não existe" apontam para `/cadastro` ou `/login`.
- **`pages/cliente/Entrar.jsx`** (cliente sem salão, dentro do app): "Encontrar meu salão" (→ `/saloes`), "Ler o QR do salão", "Colar o link do salão".
- **`CascaDeEntrada`**: prop `compacta` (foto mais baixa e campos menores no celular); `entrada.css`: `.ent-dupla`, `.ent-aceite`, `.ent-quem-solta`, `.ent-compacta`.

## Evolução 5.86.1

- **`pages/cliente/Entrar.jsx`**: o invólucro passa a `page-center login-bg entrar-bg`, para a camada de compatibilidade de `entrada.css` valer também aqui.

## Evolução 5.87.0

- **`RotasCliente.jsx`**: `L` (`permitirSemVinculo`) em `home`, `meus-agendamentos`, `perfil` e `notificacoes`. **`ProtectedRoute.jsx`**: cliente sem vínculo vai para `/cliente/home` (antes `/cliente/entrar`).
- **`ClienteHome.jsx`**: com `agendas.length === 0` rende `BoasVindasSemSalao` (o que é a MIMO, "funciona com o seu salão", guia/QR/link, o que ela faz, indicar o salão por `navigator.share` ou `wa.me`). Estilos `.bv*` em `app.css`.
- **`Entrar.jsx`**: `?modo=link` abre direto no campo do link; "Cancelar" da câmera volta à tela anterior.
- **Demonstração**: `?semsalao=1` (guarda em `sessionStorage`) faz `minhas_agendas` devolver vazio.

## Evolução 5.87.1

- **`ClienteHome.jsx` / `app.css`**: `BoasVindasSemSalao` redesenhado: `.bv-heroi` (foto `cliente-720/1400.webp` por `<picture>`), `.bv-oque`, `.bv-cartao` com `.bv-principal`, `.bv-ou` e duas `.bv-opcao` (linhas inteiras com ícone, título, explicação e seta), `.bv-como` em grade de três, `.bv-indicar` com ícone.

## Evolução 5.87.2

- **`pages/cliente/Entrar.jsx`**: sem vínculo e em `modo === 'menu'`, `Navigate` para `/cliente/home`. Os modos `camera` e `codigo` (`?modo=camera|link`) continuam.

## Evolução 5.88.0

- **`supabase/392_cliente_acha_o_salao_pelo_nome.sql`**: `salao_procurar(busca text)` (`security definer`, só `authenticated`): até 6 salões ativos com código cujo nome contém o termo (mínimo 3 letras, `sem_acento`, curingas escapados, quem começa com o termo vem primeiro). Devolve `id, nome, bairro, cidade, logo, codigo, tipo`. Ensaio: `supabase/ensaio_salao_procurar.sql`.
- **`ClienteHome.jsx` / `app.css`**: `BoasVindasSemSalao` com o cartão "Qual salão você frequenta?" (`.bv-busca`, espera de 350 ms, `.bv-achado` com "É este" → `vincular` → `recarregarVinculos` → `/cliente/salao/:id`; `.bv-nao-achou` com "Indicar a MIMO para o meu salão"), QR e link como segundas opções, guia só em `.bv-guia` no fim.
- **Demonstração**: `salao_procurar` de exemplo; `vincular` desfaz o `?semsalao=1` guardado.

## Evolução 5.88.1

- **Desfaz a busca da 5.88.0**: `392_cliente_acha_o_salao_pelo_nome.sql` e `ensaio_salao_procurar.sql` saíram do repositório; **`393_tira_a_busca_de_salao_pelo_nome.sql`** faz `drop function if exists salao_procurar(text)`. A cliente não procura salão por dentro do app.
- **`ClienteHome.jsx` / `app.css`**: `BoasVindasSemSalao` sem campo de busca e sem chamada ao banco: cartão "Peça o link ao seu salão" com `.bv-principal` ("Pedir o link ao meu salão": `navigator.share` ou `wa.me` com a mensagem pronta), `.bv-opcao` "Já recebi o link" (`/cliente/entrar?modo=link`) e "Estou no salão: ler o QR" (`?modo=camera`); `.bv-guia` no fim virou "Seu salão ainda não usa a MIMO? Indicar a MIMO para ele" (sem link para `/saloes`). Saíram `.bv-busca`, `.bv-achado*`, `.bv-nao-achou`.
- **Demonstração**: saiu `salao_procurar`.

## Evolução 5.88.2

- **`components/ClienteShell.jsx`**: saiu o `NavLink` "Guia de salões" (`/saloes`) do menu lateral.

## Evolução 5.88.3

- **`pages/cliente/Entrar.jsx`**: saiu o botão `entrar-guia` (`/saloes`); "Ler o QR do salão" virou `btn-primary`; subtítulo do modo `menu` sem menção ao guia.

## Evolução 5.89.0

- **`evolution/Caddyfile`**: trecho `(sessao_no_servidor)`: `POST /_sessao` responde 204 com `X-Mimo-Sessao: guardada` e um `Set-Cookie` (domínio raiz, `Max-Age` de um ano, `Secure`, `SameSite=Lax`) para cada cookie de sessão recebido (`sb-{$SUPABASE_REF}-auth-token` inteiro ou `.0` a `.7`), só se o valor tiver a forma de `encodeURIComponent`. Importado no bloco do site/painel e no bloco curinga dos salões.
- **`src/lib/supabase.js`**: `armazemEmCookie` grava como antes e chama `firmarNoServidor()` (um pedido por vez; sessão trocada ou apagada com o pedido no ar é regravada/apagada de novo ao voltar; `removeItem` cancela o pedido; sem o cabeçalho `X-Mimo-Sessao` desiste até recarregar). Ao abrir, 4 s depois, firma a sessão que já existia.
- **Motivo**: o WebKit limita a 7 dias os cookies criados por `document.cookie`; os criados por resposta HTTP do próprio servidor não.

## Evolução 5.90.0

- **`supabase/394_retornos.sql`**: tabelas `retornos_config` (uma linha por salão: `ligado`, `dias_antes` 0/3/7, `limite` 1 a 50, `hora`, `segunda`, `rodou_em`) e `retornos_eventos` (`tipo` auto/segunda/manual/marcou, `origem_id` = o atendimento concluído que abriu o prazo; índice único por origem e tipo para auto, segunda e marcou). Sem política de acesso direto.
  - `retorno_chave(tel, cliente, ficha)`: a mesma pessoa pelo WhatsApp, senão pela conta, senão pela ficha.
  - `retornos_base(salao)` (interna): por cliente e serviço com `return_days > 0`, o último concluído, `prazo_em`, `pode`/`motivo` (sem WhatsApp, avisos desligados, SAIR no `whatsapp_inbox`) e `tem_futuro`.
  - `retornos_do_salao(salao)` (só `is_admin_do_salao`): `config` (com `canal_ok`, `assistente`, `servicos_com_prazo`), `resumo`, `para_chamar` (prazo entre hoje − 60 e hoje + 7, sem chamado), `chamadas` (45 dias), `voltaram` (30 dias: `marcou`, ou horário criado depois do chamado).
  - `retornos_config_salvar(salao, cfg)`, `retorno_chamar(retorno)` (fila `message_outbox` com `kind = 'convite_retorno'` quando o canal é evolution/cloud; senão devolve `telefone` e `texto`; uma vez a cada 24 h).
  - `retorno_sugerir(appointment, comanda, dia)` e `retorno_marcar(origem, dia, hora)` (para `atende_no_salao`): a volta é marcada por `encaixar_cliente` / `encaixar_atendimento`, com os avisos de sempre.
  - `retornos_enviar(relogio)` (interna) e `rodar_rotinas` refeita com a chamada no fim, protegida.
- **`src/components/Retorno.jsx`**: `AjudaRetorno`, `JaMarcarRetorno`, `RetornoAoConcluir`. Usados em `FecharComanda`/`AdminPdv`, `agenda/FolhaDoHorario`, `QuadroDoDia`, `AgendaDia`, `FecharDia` (só o da profissional) e `AdminRetornos`.
- **`src/pages/admin/AdminRetornos.jsx`** (`/admin/retornos`, item "Retornos" no menu), **`AdminServices.jsx`** (`PrazoDeVolta`: interruptor, prazos, sugestão pelo nome, grava `return_days`), **`src/retornos.css`** (sem regra própria de modo escuro: o painel escurece por inversão).
- **Demonstração**: `retornos_do_salao`, `retornos_config_salvar`, `retorno_chamar`, `retorno_sugerir`, `retorno_marcar`.

## Evolução 5.90.1

- **`src/lib/novidades.js`**: ícone `retorno` (`RefreshCw`) em `ICONES` e `/admin/retornos` em `DESTINOS`.

## Evolução 5.90.2

- **`supabase/395_agradecimento_pede_avaliacao.sql`**: `montar_texto_whatsapp` (a da 246) lê o nome do salão, troca o `link` de `pos_atendimento` (com horário) por `<app_url>/cliente/agendamento/<id>?avaliar=1` e, sem modelo editado, escreve o agradecimento com o pedido de avaliação; `modelos_de_mensagem.padrao`, `descricao` e `variaveis` de `pos_atendimento` atualizados.
- **`components/ProtectedRoute.jsx`**: sem sessão em `/cliente/agendamento/…`, guarda o destino (`guardarDepois`) antes de mandar ao login.

## Evolução 5.90.3 — a conexão morta dos números da casa

- **Sintoma**: depois de restaurar o celular de um número comercial, o "Conectar" da Plataforma não pareava mais.
- **Causa provável (lida no código, não conferida no servidor)**: `comercial`, `disparo` e `guia-whats` só criavam a instância quando ela não existia; existindo (mesmo fechada pelo WhatsApp com 401/402/403/406), chamavam `/instance/connect` em cima do que sobrou. O `assistente` (salões) já recomeçava do zero nesse caso desde a 5.72.2.
- **`_shared/instancia.ts`**: `recomecarConexao(estado, ficha, novo)` devolve `sim`, `nao` ou `esperar`; `soltarSeMorta(evolution, instancia, estado, novo)` busca a ficha quando precisa, faz logout + delete e espera a instância sumir; `criarComCalma` repete o `create` até 2 vezes em "nome já em uso".
- **Regra**: `open` nunca é apagada; sem estado na memória com ficha `open`/`connecting` devolve "o servidor do WhatsApp está reiniciando" (inclusive com `novo`); `close` só recomeça com motivo 401, 402, 403 ou 406; `connecting` só recomeça com `novo`; se a Evolution não responde pela ficha, nada é apagado.
- **Telas** (`NumerosDeVendas`, `ComercialGuia`, `WhatsAppGuia`, `NumerosDoGuia`, `DisparoGuia`, `Abordagem`): mandam `novo: true` quando a pessoa toca em Conectar com um pareamento daquele número ainda na tela. Nada muda na aparência.
- **O que se perde ao recomeçar**: o que a Evolution guardava daquela instância (a sessão já estava morta). As conversas ficam no banco da MIMO.

## Evolução 5.91.0 — quem instalou o app da cliente

- **Migração 396**: `instalacoes_cliente (user_id, sistema, evidencia, identificada_em)`, chave `(user_id, sistema)`, RLS ligada e sem acesso direto. `registrar_instalacao_cliente(sistema_, evidencia_)` devolve `true` (anotado ou já estava) ou `false` (sem login, papel diferente de `cliente`, valor inválido). `plataforma_pessoas_detalhes` ganhou `sistemas_cliente`: lista para quem é cliente (`[]` = não identificado), nulo para os outros papéis.
- **App**: `src/lib/instalacaoPro.js` tem uma observação só (`observar(conta, funcao)`) com duas saídas, `observarInstalacaoPro` e `observarInstalacaoCliente`. O `AuthContext` liga a segunda no ambiente `cliente`, só para perfil `cliente`.
- **Evidência**: evento `appinstalled` ou app aberto em modo `standalone`. Quem instalou antes desta versão é anotado ao abrir pelo ícone. A primeira evidência de cada sistema não é sobrescrita.
- **Plataforma › Pessoas**: coluna "App" (era "MIMO Pro"); `AppDaPessoa` mostra `sistemas_cliente` quando a pessoa não tem `sistemas` do Pro; filtros `cliente_app` e `cliente_sem_app`. Sem a migração o campo não vem e a coluna mostra o traço de antes. No demo, `plataforma_pessoas_detalhes` passou a responder.
- **Não faz**: não detecta desinstalação, não reconstrói instalações de quem não abriu o app, não guarda IP nem aparelho além do sistema (ios, android, computador).

## Evolução 5.91.1 — rótulos dos dois números de profissionais

- Plataforma › Salões: o cartão soma `professionals` ativas de cada salão (fichas, com ou sem `user_id`, inclusive a da dona). Rótulo: "agendas de profissionais".
- Plataforma › Pessoas: o cartão e o filtro contam `profiles.role = 'profissional'`. Rótulo: "profissionais com login". A dona que atende tem papel `admin`.
- Nenhuma conta mudou.

## Evolução 5.92.0 — Plataforma › Salões: vencidos e cobrança

- **Achado**: `notificar` chama `enfileirar_whatsapp` com `prof` e `appt` tirados da carga; os avisos de assinatura (`teste_acabando`, `modo_leitura`, `painel_bloqueado`, `cobranca_pix`) só levam `salon_id`, então `enfileirar_whatsapp` devolve nulo. Esses avisos saem no app e no push; `email_regras` não tem linha para eles.
- **Migração 397**: tabela `cobrancas_avisos` (fechada); `fase_de_cobranca(salao)` = gratis, configurando, teste, em_dia, vencido (a fase `leitura` do acesso), pausado (`bloqueado`) ou cancelou (`assinaturas.situacao = 'cancelada'`); `telefone_de_cobranca` (dona, depois WhatsApp e telefone do salão); `plataforma_saloes_cobranca()` (um objeto por salão para a lista); `plataforma_cobranca_texto(salao, com_pix)` (texto padrão, `pode` e `motivo`); `plataforma_cobranca_telefone`; `plataforma_cobranca_registrar` (anota e chama `notificar` com `cobranca_lembrete`).
- **`assinatura-metodo`**: `pixDaRenovacao(meses)` concentra o que o `renovar_pix` fazia; ação `cobrar` (só Plataforma): texto do banco ou o enviado, Pix quando `com_pix` (no plano da cobrança aberta, senão mensal), envio pela Evolution (instância comercial se `open`, senão a da casa), segunda mensagem com o copia e cola, registro.
- **Tela**: `components/plataforma/CobrancaDosSaloes.jsx` (`situacaoDoPlano`, `PlanoDoSalao`, `CobrarVencidos`), `cobranca-plataforma.css`. `Saloes.jsx` ordena por `desde` decrescente, filtra por plano e abre a janela. Sem a migração, `plataforma_saloes_cobranca` falha e a lista fica como antes.
- **Limites**: nada é enviado sozinho; o Pix segue a regra da 234 (vale até 3 dias depois do vencimento); se o salão não tem CPF/CNPJ o Pix não é gerado e a tela mostra o erro (dá para mandar sem Pix).

## Evolução 5.93.0 — avisos automáticos de mensalidade pelo WhatsApp

- **Migração 398**: `cobranca_config` (linha única, `whatsapp_auto` falso de início); `cobranca_whats_fila`; gatilho `cobranca_whats_ao_avisar` em `notifications` para `teste_acabando`, `modo_leitura`, `painel_bloqueado` e `cobranca_pix` (função `cobranca_whats_enfileirar`: exige a chave ligada, que o aviso seja da dona do salão da carga, `accepts_reminders` e telefone; libera fora de 21h–8h; para `cobranca_pix` com cobrança `aguardando`, enfileira o copia e cola 3 segundos depois).
- `cobranca_whats_puxar` e `cobranca_whats_resultado` (só `service_role`): resgata o que ficou "enviando", cancela o que passou de 24 horas, não entrega nada com a chave desligada; resultado `enviado`, `esperar` (número desconectado: volta sem gastar tentativa, 10 minutos) ou `falhou` (até 3 tentativas; erro permanente desiste na hora).
- `plataforma_cobranca_config` e `plataforma_cobranca_config_salvar(ligar)`: desligar cancela a fila.
- **Funções**: `_shared/remetente_mimo.ts` (`escolherRemetente` puro e `remetenteDaMimo`: comercial `open`, senão casa `open`, senão nulo); `enviar-whatsapp` drena a fila nova depois da dos salões, dentro de um `try` (sem a migração nada acontece); `assinatura-metodo` usa o mesmo módulo (à mão, sem número conectado, ainda tenta pela casa e mostra o erro).
- **Tela**: `AvisosAutomaticos` em `CobrancaDosSaloes.jsx`, no lado de Plataforma › Salões; o estado da casa vem do `assistente › instancias` que a lista já consulta, o do comercial de `comercial › estado`.

## Evolução 5.94.0 — histórico das cobranças enviadas

- **Migração 399**: `cobrancas_avisos.texto`; `plataforma_cobranca_registrar` ganhou `texto_` (a de 6 argumentos é removida); `plataforma_cobranca_historico(salao default null, quantas default 100)` devolve uma lista única, por `em` decrescente: as linhas de `cobrancas_avisos` (origem `manual`) e as de `cobranca_whats_fila` agrupadas pelo aviso (`automatico`: o texto e o `cobranca_pix_codigo` viram uma linha). Campos: salão, dona, `telefone_final`, tipo, status, erro, remetente, `enviado_por`, texto, código, e da cobrança ligada `valor_cents`, `pix_status`, `pix_vencimento`, `pix_pago_em`.
- **`assinatura-metodo`**: a ação `cobrar` manda `texto_` ao registrar.
- **Tela**: `HistoricoDeCobrancas` em `CobrancaDosSaloes.jsx`; abre pelo quadro "Avisos no WhatsApp" (todos) ou pela linha "Cobrança enviada…" do salão (só ele). O telefone inteiro não vai para a tela.

## Evolução 5.95.0 — os códigos de entrada enviados

- **Migração 400**: `acesso_codigos_log (em, telefone, telefone_chave, codigo, canal, modo, motivo, saiu, erro, usado_em)`. `acesso_codigo_anotar(tel, codigo_, canal_, modo_, saiu_, erro_)`: só `service_role`; ignora código que não seja de 6 dígitos e telefone inválido; calcula o motivo (`entrar` se `conta_para_entrar` ou `cliente_pelo_telefone` acham conta, senão `cadastro`); apaga o código das linhas com mais de 24 horas e as linhas com mais de 30 dias; qualquer erro é engolido. `acesso_codigo_conferir` (mesma assinatura) marca `usado_em` na linha mais recente daquele telefone quando consome o código. `plataforma_codigos_enviados(busca, quantas)` devolve também `valendo` (saiu, menos de 10 minutos, não usado), o rótulo e o número do canal (`codigo_canais`, ou "Número da casa") e o nome e o papel de quem tem conta com aquele telefone.
- **Funções**: `acesso › codigo_pedir` (envio direto) anota depois de guardar o hash, com o erro do último número tentado quando não sai; `whatsapp-webhook` anota a resposta a quem chamou com o pedido (`modo = 'pedido'`). O caminho "ela chama a MIMO" só gera código no webhook, então é lá que ele aparece.
- **Tela**: `components/plataforma/CodigosEnviados.jsx`, abaixo de `CodigoDeEntrada` em Mensagens › Código de entrada.

## Evolução 5.96.0 — os códigos de entrada do histórico

- **Correção de rumo**: os códigos anteriores à 400 existem nas mensagens da Evolution (90 dias). A 400 escondia o código em 24 horas e guardava 30 dias; a 401 mostra sempre e guarda 90.
- **Migração 401**: `acesso_codigos_log.origem` (`registro` ou `historico`) e `mensagem_id` (único); `acesso_codigo_anotar` sem apagar código, com limpeza de 90 dias; `acesso_codigos_importar(linhas)` (Plataforma ou `service_role`): valida código de 6 dígitos, telefone, id e janela de 90 dias; não repete `mensagem_id` nem (telefone, código) a menos de 3 minutos de uma linha existente; motivo = `entrar` se há perfil com aquele telefone criado até a hora do código, senão `cadastro`; `usado_em` fica nulo; `plataforma_codigos_enviados` devolve `origem` e o código sempre, `valendo` só para `registro`.
- **`_shared/codigos_historico.ts`**: `paginaDe` e `codigosDoHistorico` (só `fromMe`, texto `código da MIMO` + 6 dígitos, telefone do `remoteJid` ou de `remoteJidAlt`/`senderPn` quando vem `@lid`, modo pelo texto).
- **`assistente › codigos_recuperar`** (Plataforma): `{ instancia, pagina }`, até 6 páginas de 200 por chamada, devolve `proxima`. A tela percorre as instâncias de `instancias_da_mimo`.

## Evolução 5.96.1 — a etiqueta "Implantação"

- `Saloes.jsx`: `configurado(s)` = `servicos > 0`, `tem_horario` e `profissionais > 0` (campos que `plataforma_saloes` já devolve). Etiqueta: Desativado; Implantação (não configurado); "Pronto · sem atendimento" (configurado, `atendimentos = 0`); Ativo/Ativa. O quadro lateral lista os não configurados.
- Antes a etiqueta e o quadro usavam `atendimentos === 0`.

## Evolução 5.97.0 — sinal por Pix recebido pela MIMO (em teste)

- **Modelo**: `pagamentos.modelo` = `subconta` (o Pix de antes: subconta do salão no Asaas, estorno automático; segue desligado) ou `mimo` (cobrança na conta-pai, saldo do salão na MIMO, saque sob pedido, sem devolução automática). `sinal_modelo_do_salao(salao)` devolve `mimo` quando `sinal_contas` tem `liberado`, `ativo`, `chave_confere` e `termo_aceito_em`; senão `subconta` se houver `contas_de_recebimento.conta_id`; senão nulo.
- **Visibilidade**: `sinal_liberado(salao)` (admin do salão + liberado) controla o item de menu (`useSinalLiberado`, `AdminShell`). A cliente só vê o sinal porque `pagamento_do_salao.modo` deixa de ser `nao` para aquele salão.
- **Taxa**: `sinal_config` (`taxa_modo`, `taxa_pct`, `taxa_fixo_cents`, `saque_tarifa_cents`); `sinal_taxa_de(valor)` é chamada em `pagamento_preparar` e gravada em `pagamentos.mimo_cents`.
- **Saldo**: `sinal_saldo(salao)` = soma de `liquido_cents - mimo_cents` dos pagamentos `mimo` com status `pago`, menos os saques que não falharam nem foram recusados.
- **Saque**: `sinal_saques` com índice único (salão, dia) para os não falhados; `sinal_saque_pedir` leva o saldo inteiro e exige saldo maior que a tarifa; `sinal_saque_travar` evita envio duplo; `sinal_saque_resolver` (Plataforma ou `service_role`) muda a situação e avisa a dona em `pago` e `recusado`.
- **Cancelamento**: `agenda_estorno_ao_cancelar`, para `modelo = 'mimo'`, marca `devolucao_com_salao_em`, mantém `pago` e notifica (`sinal_com_o_salao` para a cliente, `sinal_cancelado` para a dona). A troca de horário (`remarcado_para`) continua levando o sinal.
- **Funções**: `sinal-pix` (`chave_conferir`: `GET /pix/addressKeys/external`; `saque_enviar`: `POST /transfers`; `saque_conferir`: `GET /transfers/{id}`); `pagamento-criar` cria a cobrança com `chavePai()` e `externalReference = sinal:<id>`; `pagamento-webhook` confirma por esse prefixo e trata `TRANSFER_*`; `pagamento-cuidar` usa `chavePai()` para pagamentos `mimo`.
- **Aprovação manual**: a transferência criada pela API fica pendente até ser aprovada no app do Asaas (conta sem IP fixo cadastrado). O automático exigiria IP fixo (a VPS) e o webhook de validação de saque.

## Evolução 5.98.0 — sinal por Pix: valor livre, "não devolvo" e chave com registro formal (em teste)

- **Regras do sinal**: `sinal_regras_salvar(salao, regras jsonb)` (admin do salão liberado) grava `pagamento_modo`, `sinal_modo`, `sinal_pct` (1 a 100; a restrição `salons_sinal_pct_check` deixou de ser 30/50/100), `sinal_fixo_cents` (R$ 1,00 a R$ 10.000,00) e `politica_cancelamento`. A tela não escreve mais direto em `salons` (as colunas `sinal_modo` e `sinal_fixo_cents` não têm `grant update`; era por isso que o valor fixo não gravava na 5.97.0).
- **Política** `sem_devolucao`: aceita em `salons_politica_cancelamento_check`, oferecida só em `POLITICAS_DO_SALAO` (tela do sinal recebido pela MIMO). `horas_da_politica` não mudou (no Pix antigo, que segue desligado, ela cairia na moderada).
- **Textos da cliente** (`packages/core/pagamento.js`): `valorDoSinal(regras, total)` (a conta de `pagamento_preparar`), `textoSinalDe(regras)`, `textoPoliticaDoSalao(politica, nome)`; usados em `Agendar`, `PaginaSalao`, `ClientePagamento` e `ClienteAgendamento`. `SINAL_TERMO_VERSAO = 'sinal-2026-12b'`.
- **Chave Pix**: `sinal_contas` ganhou a proposta (`proposta_*`, `proposta_situacao` = `conferida` | `analise`, `proposta_declarada_em`), `chave_registrada_em/por` e `troca_liberada`. `sinal_chave_preparar` exige a titular (`sinal_eh_titular`: `salons.owner_id`), o termo aceito e nenhuma chave registrada (ou troca liberada). A função `sinal-pix` grava só a proposta (`sinal_chave_propor`, `service_role`; `sinal_chave_guardar` foi removida): `conferida`, `analise` (401/403 do Asaas ou titular não informado: `semConsulta`) ou `recusada` (só histórico). `sinal_chave_registrar(salao, declaro)` efetiva a conferida (vale 30 minutos) ou envia a de análise para a Plataforma; `sinal_chave_desistir` limpa a proposta.
- **Troca**: `sinal_chave_trocas` (um pedido aberto por salão); `sinal_chave_troca_pedir(salao, motivo)`; `plataforma_sinal_troca_resolver(troca, liberar, nota)` (recusa exige motivo). Liberada, vale para um registro; a chave antiga segue valendo até lá; ao registrar, o pedido vira `concluido`.
- **Histórico**: `sinal_chave_eventos` (`registrada`, `recusada`, `em_analise`, `analise_recusada`, `troca_pedida`, `troca_liberada`, `troca_recusada`, `retirada`), lido só por `plataforma_sinal().eventos`. `plataforma_sinal_chave_confirmar(salao, confere)` agora resolve a chave em análise.
- **Avisos** (app + push): `chave_pix_registrada` (para a titular, com a chave escondida), `chave_em_analise` e `chave_troca_pedida` (Plataforma), `chave_analise_recusada`, `chave_troca_liberada`, `chave_troca_recusada`.
- **Migração de quem já usava a 402**: chave conferida vira registrada; chave que não conferia é retirada (com evento) e a titular registra de novo.

## Evolução 5.98.1 — gravação direta do perfil

- `grant execute on function public.telefone_chave(text) to authenticated, service_role` (migração 404). Motivo: `profiles.phone_chave` é coluna calculada (`generated always as (telefone_chave(phone)) stored`, 067) e a tabela tem um gatilho `BEFORE UPDATE` (`aa_perfil_de_teste`, 296). Com qualquer gatilho desse tipo, o Postgres recalcula todas as colunas calculadas em toda atualização (não só quando `phone` muda), verificando a permissão de quem atualiza.
- Gravações diretas afetadas (`supabase.from('profiles').update`): `cpf` (`ClientePagamento`), `nascimento`, `avatar_url`, `accepts_reminders` (`ClientePerfil`, `EntradaDaVisita`), `aceita_email` (`AvisosPorEmail`).
- Regra para o futuro: função usada em coluna calculada ou em índice de tabela que quem está logada atualiza precisa de `execute` para `authenticated`.

## Evolução 5.99.0 — simulador do sinal (em teste)

- `sinal_config.pix_tarifa_cents` (padrão 199): tarifa do Pix de referência. Não entra em conta nenhuma do banco (o saldo usa `pagamentos.liquido_cents`, informado pelo Asaas); serve ao simulador e ao texto "R$ 1,99 por sinal recebido". Sai em `sinal_painel().pix_tarifa_cents` e `plataforma_sinal().config.pix_tarifa_cents`; `plataforma_sinal_config_salvar` aceita o campo (0 a 2000).
- `simularSinal(valorCents, taxa, pixTarifaCents)` em `packages/core/pagamento.js`: a mesma conta de `sinal_taxa_de` para a parte da MIMO; devolve `{ valor, pix, mimo, fica }`.
- `SimuladorDoSinal` em `AdminSinal.jsx`: começa em `valorDoSinal(sinal, 10000)` (o valor fixo, ou a porcentagem de R$ 100,00) e acompanha o que for salvo enquanto a dona não digitar. Sem a migração 405 (campo ausente), o quadro não aparece.

## Evolução 5.99.1 — a Plataforma zera a chave Pix (em teste)

- `plataforma_sinal_chave_zerar(salao, motivo_)`: só a Plataforma; motivo de pelo menos 5 caracteres; recusa se houver saque `solicitado` ou `aguardando_aprovacao`. Limpa a chave e a proposta em `sinal_contas`, põe `ativo = false`, encerra a troca aberta (`concluido`), grava o evento `zerada` e avisa a titular (`chave_pix_zerada`).
- `sinal_painel().chave_zerada` (`{ em, motivo }`): o último evento `zerada` dos últimos 30 dias, só enquanto o salão está sem chave e sem proposta. A tela mostra o motivo acima do formulário de registro.

## Evolução 5.99.2 — a chave Pix pelo modo master (em teste)

- `sinal_eh_titular(salao)` passa a valer para a titular (`salons.owner_id`) **ou** para a Plataforma (`eh_plataforma()`); é ela que guarda `sinal_chave_preparar`, `sinal_chave_registrar`, `sinal_chave_desistir` e `sinal_chave_troca_pedir`. Membros `admin`/`recepcao` continuam recusados.
- `sinal_chave_registrar`: quando quem registra não é a `owner_id`, `chave_conferida_por` = `banco (pela equipe MIMO)` e o evento `registrada` leva esse texto; o aviso `chave_pix_registrada` vai para a titular do mesmo jeito.
- `sinal_painel()`: `eh_titular` = `sinal_eh_titular(salao)`; `pela_plataforma` = Plataforma que não é a titular (a tela troca a declaração e esconde "Pedir a troca da chave").

## Evolução 5.99.3 — o erro no lugar certo e o limite de consultas (em teste)

- `AdminSinal.jsx`: `ChaveDoSaque` tem o próprio estado de erro, mostrado dentro do quadro com `scrollIntoView({ block: 'nearest' })`; o erro da página ganhou `erroEm` (`topo` | `sinal` | `saque`) e aparece no quadro correspondente.
- `sinal_chave_preparar` (408): o limite de 5 consultas por dia e a contagem só valem para quem não é Plataforma. `plataforma_sinal_chave_zerar` zera `sinal_contas.consultas`.

## Evolução 5.99.4 — o banco da chave e o saldo discriminado (em teste)

- **Banco** (409): `sinal_contas.proposta_banco` e `chave_banco`, `sinal_chave_eventos.banco`, `sinal_saques.chave_banco`. `sinal_chave_propor` ganhou a versão de oito argumentos (`banco_`); a de sete continua e repassa sem banco (compatível com a função publicada antes). `bancoDaChave(resposta)` em `_shared/sinal_pix.ts` lê `financialInstitution.name`, `financialInstitution.bank.name` ou `ispbName` da resposta de `GET /pix/addressKeys/external`. O banco sai em `sinal_painel().chave.banco` e `.proposta.banco` e em `plataforma_sinal()` (salões, saques, trocas, eventos).
- **Saldo** (410): `sinal_painel().composicao` = `{ desde, quantos, bruto_cents, pix_cents, mimo_cents, liquido_cents, sinais[] }`, com os pagamentos `mimo` de status `pago` posteriores ao último saque válido (`solicitado_em` do último saque que não falhou nem foi recusado). A tela (`ComposicaoDoSaldo`) mostra `saldo_cents - liquido_cents` como "saldo anterior" quando diferente de zero, e `saldo_cents - saque_tarifa_cents` como "chega na sua conta". Só leitura.

## Evolução 5.99.5 — simulador explicado (em teste)

- `SimuladorDoSinal` (`AdminSinal.jsx`): atalhos de valor, barra proporcional (`.sp-barra`), passo a passo (`.sp-passo-a-passo`) e o bloco do saque (`n × entra no saldo − tarifa do saque`, para 1, 5 e 10 sinais). Mesma conta de `simularSinal`; sem mudança no banco.

## Evolução 5.100.0 — o Sinal por Pix em tela própria na Plataforma (em teste)

- Rota `/plataforma/sinal` (`src/pages/plataforma/Sinal.jsx`, estilos em `src/sinal-plataforma.css`), item "Sinal por Pix" no menu (`Shell.jsx`). Abas pela URL (`?aba=chaves|saloes|taxas|historico`; sem parâmetro, Saques). `SinalPixPlataforma.jsx` (quadro de Salões) virou resumo com `Link` para a tela.
- `plataforma_sinal().resumo` (411): `sinais`, `bruto_cents`, `mimo_cents`, `pix_cents` dos pagamentos `mimo` pagos nos últimos 30 dias e `saques_pagos_cents` dos saques pagos no mesmo período.
- `sinal_avisar_plataforma` e `sinal_saque_pedir` passam a notificar com `action_url = '/plataforma/sinal'`.
- O envio do saque segue manual (`saque_enviar` cria a transferência, a aprovação é no app do Asaas, `saque_conferir` relê). Envio direto exigiria lista de IPs + evento crítico desativado no Asaas, com todas as chamadas saindo de IP fixo: fica para depois.
- Detalhe de estilo: `.switch` dentro de célula de tabela precisa de `display: inline-block` (o rótulo em linha perde largura e altura).

## Evolução 5.100.1 — a tarifa do Pix definida pela MIMO (em teste)

- `pagamentos.pix_cents`: a tarifa do Pix que o salão paga naquele pagamento, gravada em `pagamento_preparar` por `sinal_pix_de(valor)` = `least(valor, sinal_config.pix_tarifa_cents)`. Só para `modelo = 'mimo'`.
- Saldo e telas: `valor_cents − coalesce(pix_cents, valor_cents − liquido_cents) − mimo_cents` em `sinal_saldo`, `sinal_painel` (extrato e composição) e `plataforma_sinal().resumo.pix_cents`. `liquido_cents` (o que o Asaas informa) continua guardado e alimenta `resumo.pix_asaas_cents`.
- `sinal_config.pix_tarifa_cents` deixou de ser só referência do simulador: é o valor cobrado. `simularSinal` limita a tarifa ao valor do sinal, como o banco.
- Retroatividade: pagamentos `mimo` já pagos recebem `pix_cents = valor − liquido` (nenhum saldo muda); os que aguardavam o Pix recebem a tarifa vigente.
- `SINAL_TERMO_VERSAO = 'sinal-2026-12c'` (o item das tarifas do termo foi reescrito).

## Evolução 5.101.0 — enquetes para os salões

- Tabelas `enquetes` (`pergunta`, `texto`, `opcoes` jsonb de 2 a 5 textos, `comentario`, `publico` = `donas` | `salao`, `encerrada_em`), `enquete_respostas` (uma por pessoa: `opcao`, `comentario`, `salon_id`) e `enquete_vistas` (`vezes`). Só pelas funções.
- `enquete_gente()`: quem é do painel (titular de salão ativo, ou membro `admin`/`recepcao`), com `dona` e o salão. `publico = 'donas'` aqui é só a titular (`salons.owner_id`), diferente das novidades (onde inclui admins).
- Salão: `enquete_para_mim()` (a aberta mais antiga ainda sem resposta), `enquete_vista(id)`, `enquete_responder(id, opcao, comentario)` (não altera resposta existente; em enquete encerrada devolve `{ ok: false, encerrada: true }`).
- Plataforma: `plataforma_enquetes()` (com `alcance`, `viram`, `respostas`, `comentarios`, `por_opcao`), `plataforma_enquete(id)` (`respostas` e `faltam`), `plataforma_enquete_publicar(e)` (limpa opções vazias e repetidas), `plataforma_enquete_encerrar(id)`.
- Telas: `src/components/EnqueteDoSalao.jsx` (`useEnquete`, `JanelaDaEnquete`, montada em `AdminShell` ao lado das novidades; uma abertura por visita, espera a tela livre por até um minuto), `src/pages/plataforma/Enquetes.jsx` (rota `/plataforma/enquetes`), `src/enquetes.css`.
- Demo: a janela do salão só aparece com `localStorage mimo-demo-enquete = "1"`; a tela inicial do demo está em configuração inicial, onde a enquete não entra.

## Evolução 5.101.1 — "Serviço inteiro" como opção própria (em teste)

- `ValorDoSinal` (`AdminSinal.jsx`): três jeitos (`pct`, `fixo`, `inteiro`). `inteiro` grava `{ sinal_modo: 'pct', sinal_pct: 100 }`; o estado salvo é lido como `inteiro` quando não é fixo e `sinal_pct >= 100`. Ao voltar para porcentagem, o campo começa em 50.
- Textos: cartões de "Como cobrar" ("Só com Pix", "A cobrança fica pausada"), simulador ("A cliente paga pelo app", "por Pix recebido", "pagamentos").

## Evolução 5.102.0 — O passo do link da implantação pelo WhatsApp

- Passo `subdominio` (implantação v1): sem pergunta. O sistema consulta `subdominio_disponivel` com o nome sugerido antes (se houver) e com o nome do salão, grava `dados.subdominio` e segue; sem nome livre, `dados.subdominio_depois = true` e a dona escolhe em Ajustes. Conversas paradas no passo antigo seguem direto para o link na próxima mensagem.
- Mensagem do link (v1): "Tudo pronto… por este link (vale N dia/dias)", o link sozinho numa bolha, como entrar depois e o **nome** da página (nunca o endereço completo).
- Depois do link (v1), em `estado = 'enviado'`: `PEDIU_LINK` (pedido explícito) sempre gera link novo; `NAO_ABRIU` (reclamação) gera link novo na primeira vez (`dados.reenvios`), avisa a equipe na segunda (`dados.link_com_equipe_em`) e fica em silêncio para novas reclamações por 30 minutos; `CANCELAR_DEPOIS` responde uma vez, avisa a equipe, marca `pediu_cancelar` e `lembrete_optout` e cala. Pergunta sobre cancelar não conta como pedido. O fluxo que não é v1 não mudou.
- "ajuda" com o link já enviado não diz mais "a gente continua o cadastro".
- Não mudou: quando a equipe escreve na conversa, a Clara ainda não lê essa mensagem nem se cala por causa dela (só nos casos acima).

## Evolução 5.103.0 — A Clara lê a equipe; link novo pela Plataforma (migração 414)

- `implantacao_mensagens_com_equipe(conversa, lead)`: memória da ficha + mensagens de `abordagem_mensagens` que a Clara não atendeu nem escreveu, a partir do começo da implantação, em ordem de horário. Uma bolha é "da Clara" quando é um trecho de uma resposta da ficha enviada até 10 minutos antes; uma mensagem da dona foi "atendida" quando está numa leitura da ficha feita até 3 minutos depois. O aviso do tutorial fica de fora. No máximo 40 mensagens de fora.
- `implantacao_contexto` devolve `conversa.mensagens` já com elas. `historico()` marca `q = 'equipe'` com `MARCA_EQUIPE`; `REGRA_EQUIPE` entra nos prompts da operação, do cadastro e da conversa só quando há fala marcada. A "última fala da Clara" usada nas confirmações ignora as falas da equipe.
- `implantacao_link_novo(conversa)` (service role): exige implantação ativa ou pausada, ficha em `enviado`, sem conta criada, sem a Clara respondendo no momento; gera o link, soma `reenvios` e desfaz `pediu_cancelar`. Motivos de recusa: `sem_implantacao`, `ocupada`, `bloqueado`, `ja_criou`, `sem_link`.
- `disparo` › `implantacao_link`: confere o chip conectado, manda o texto em três mensagens (`textoLinkNovo`, versão da equipe), captura no histórico (link mascarado) e grava na memória da Clara.
- `seguirImplantacao`: `link_com_equipe` (com resposta) e `cancelou_depois_do_link` pausam a implantação com o motivo em `implantacao_erro`.
- Tela: `CopilotoAbordagem.jsx`, bloco `impl-link-novo` no cartão da implantação, com confirmação. Os botões do cartão quebram linha no celular.

## Evolução 5.104.0 — O rascunho da Clara num salão que já existe (migração 415)

- `implantacao_salao_combina(dados, telefone, salao)`: por onde o salão combina com a ficha (CNPJ, CPF, WhatsApp do salão ou da dona, e-mail). Sem nenhum, o salão não entra.
- `plataforma_implantacao_rascunho(conversa)`: resumo do rascunho (serviços, completos, equipe, horários) e os salões que combinam, com quantos serviços, profissionais e dias abertos têm hoje.
- `plataforma_implantacao_aplicar(conversa, salao, horarios)`: só Plataforma; recusa com a Clara respondendo, ficha concluída em outro salão, rascunho vazio ou salão que não combina. Age em nome da dona (`request.jwt.claim.sub`, devolvido a quem chamou no fim): liga a ficha (`concluido`, `salao_id`, `aplicado_pela_plataforma`), troca horários se pedido, `implantacao_v1_importar`, liga a agenda da dona quando `dona_atende`, intervalos, endereço se o salão não tem, `teste_relogio`. A conversa fica `concluida`.
- Tela: `PassarRascunho` em `CopilotoAbordagem.jsx`, no cartão da implantação (conversa ativa ou pausada).

## Evolução 5.105.0 — "Pix pelo app" (migração 416)

- Nome do recurso: `NOME_PIX = 'Pix pelo app'`. Rotas (`/admin/sinal`, `/plataforma/sinal`), tabelas e funções mantêm `sinal` no nome.
- `ComoUsar` em `AdminSinal.jsx`: quadro "Como funciona" logo abaixo do título. Aberto enquanto o salão não cobra; recolhido (com "Ver como funciona") quando já cobra. Marca "É o que você usa hoje" no jeito em uso (`sinal_pct >= 100` sem valor fixo = serviço inteiro).
- Textos: estado "Cobrando pelo app"; tarifas "por Pix recebido" e "de cada pagamento"; "Pagamentos recebidos"; política `sem_devolucao` com rótulo "Sem devolução"; `textoPoliticaDoSalao` fala em "valor pago". Termo do salão na versão `sinal-2026-12d` (mesmo conteúdo, dizendo "pagamento, seja sinal ou serviço inteiro"); quem já aceitou não aceita de novo.
- 416: `create or replace` de 9 funções só com o texto trocado; permissões preservadas.

## Evolução 5.105.1 — Categorias: sem escolha gravada não são "todas"

- `escolhidasEfetivas(cats, escolhidas, contagens)`: a escolha gravada quando tem algum id válido; senão, as categorias principais da MIMO com serviço do salão; senão, nenhuma.
- `AdminServices.jsx`: `cats`, `semCategoria`, o contador do botão, a faixa de cartões, a janela "Suas categorias" e `alternarCategoria` usam as efetivas. Desmarcar a última categoria que tem serviço mostra um aviso e não grava.
- `categoriasDoSalao` (a regra "sem escolha, todas as ativas") continua igual para as outras telas.

## Evolução 5.105.2 — "Não veio" no cartão que concluiu sozinho

- `acoesDoHorario.js`: `concluiuSozinho(a)` lê `status`, `baixa_por`, `date` e `end_time` do atendimento e devolve verdadeiro quando está `concluido` por `sistema` há menos de 72 horas; `naoVeioDepois(a, confirmar)` chama `dar_baixa(appt, 'nao_veio')`.
- `QuadroDoDia.jsx` (modo agenda): ao abrir um cartão concluído sem comanda, consulta e mostra o aviso e o botão. O banco confere de novo (avaliação já feita ou indicação creditada continuam barrando).
- Não mudou: no modo master, a tela Fechar o dia lista as baixas pendentes de todos os salões, porque `pendencias_de_baixa()` usa `is_admin_do_salao`, que vale para a Plataforma em qualquer salão.

## Evolução 5.105.3 — Confirmação do "Não veio" depois de concluído

- `naoVeioDepois`: título "Marcar que <cliente> não veio?"; texto com o valor do atendimento (quando há) e o dia; botões "Voltar" e "Marcar falta".
- `QuadroDoDia.jsx`: o botão fica depois do WhatsApp na lista de ações do cartão.

## Evolução 5.106.0 — "Não veio" em atendimento antigo (migração 417)

- `dar_baixa(appt, 'nao_veio')` em atendimento `concluido` por `sistema`: recusa depois de 30 dias, a não ser que quem chama seja da Plataforma; recusa com comanda fechada; as recusas por avaliação feita, indicação creditada e conclusão feita pela própria dona continuam.
- `concluiuSozinho(a, { semPrazo })`: 30 dias (`PRAZO_DE_CORRECAO_DIAS`); `QuadroDoDia` passa `semPrazo` quando `useAuth().mestre` existe.
- `pendencias_de_baixa()` não mudou (72 horas); o título da lista em Fechar o dia diz "dos últimos 3 dias".

## Evolução 5.106.1 — "Não veio" também no que a casa concluiu (migração 418)

- `dar_baixa(appt, 'nao_veio')` em `concluido`: não confere mais `baixa_por`. Valem o prazo (30 dias para o salão, sem prazo para a Plataforma), a comanda fechada, a avaliação e a indicação creditada.
- `concluiuSozinho(a, { semPrazo })` devolve `null` ou `{ sozinho }`; `QuadroDoDia` guarda `{ id, sozinho }` e escolhe o texto do aviso.
- Quando o sistema conclui: `perguntar_se_veio` marca `perguntado_em` 5 minutos depois do fim (entre 7h e 22h) e `concluir_atendimentos_passados` conclui 3 horas depois da pergunta, ou 24 horas depois do fim se não houve pergunta.

## Evolução 5.106.2 — "Não veio" depois de concluído em todas as telas (só app)

- O botão da 5.105.2 só existia em `QuadroDoDia` (visão do Dia, computador). `FolhaDoHorario` (lista do celular, Semana, aba Profissional) e `AgendaDia` (agenda da profissional) não tinham a ação.
- `aindaCorrige(a, dia, { semPrazo, agora })` em `acoesDoHorario.js`: concluído, sem `comanda_id`, dentro de 30 dias (ou sem prazo no modo master). Sem consulta; o banco (`dar_baixa`) confere de novo.
- `FolhaDoHorario`: botão `data-teste="ags-nao-veio-depois"` depois do WhatsApp e a nota "Se ela não veio, dá para corrigir". `AgendaDia`: botão `data-teste="dia-nao-veio-depois"`.

## Evolução 5.107.0 — Pix pelo app redesenhado (só app)

- `AdminSinal.jsx` usa `<AdminShell amplo>` e a raiz `.pxa`; as classes passaram de `sp-` para `px-` (o `sp-` batia com classes de `landing.css`, que fica carregada depois de visitar a página de entrada). `sinal-pix.css` foi reescrito.
- Topo (`.px-heroi`): saldo, "Chegam R$ X na sua chave", `sinal-sacar` e o cartão `sinal-estado` (interruptor `sinal-chave-geral`, quantos pagamentos formam o saldo, atalho para Como cobrar). Enquanto monta (sem termo ou sem chave): a chamada e o anel de passos.
- Abas (`ABAS`, `?aba=resumo|cobrar|conta|ajuda`, botões `pix-aba-*`). Padrão: Resumo se o salão já ligou ou tem movimento; senão Como cobrar. Com tudo pronto e desligado aparece o aviso `sinal-falta-ligar`.
- Resumo: `sinal-extrato` (cada pagamento marcado "no saldo" ou "já sacado", a partir de `composicao.sinais`), `ContaDoSaldo` (`sinal-composicao`, só os totais) e os saques. Como cobrar: `sinal-regras` (quando, `ValorDoSinal`, política) e `SimuladorDoSinal` fixo ao lado. Conta e tarifas: `ChaveDoSaque` e `pix-tarifas`. Como funciona: `ComoFunciona` (ex-`ComoUsar`).
- Montagem: `Passo` (feito, agora, depois); `ChaveDoSaque` aceita `embutida` (sem a moldura de cartão).
- Modo escuro: a página é invertida pelo painel; `.px-heroi` é invertido de volta e `.px-estado` de novo, e o botão principal do topo volta a ter letra branca.
- Nenhuma função do banco mudou; os `data-teste` de antes continuam, menos `pix-guia-abre` (o guia não recolhe mais).

## Evolução 5.108.0 — mensalidade pelo saldo, saques sem limite, saque em processamento (migração 419)

- **Saldo**: `sinal_usos` (`tipo` = `mensalidade`, `valor_cents`, `cobranca_id` único) guarda o que sai do saldo sem ser saque; `sinal_saldo` = pagamentos − saques − usos. `sinal_painel` devolve `usos` (20 últimos, com `meses` e `ate`) e `composicao.usos_cents` (os usos desde o último saque); na tela, "saldo anterior" = `saldo − liquido + usos`.
- **Pagar**: `assinatura_pelo_saldo(salao)` (o saldo, os planos de `planos_do_salao`, `cobre`, `falta_cents` e `ate` de cada um; `disponivel` falso sem liberação, sem assinatura ou em autônoma). `assinatura_pagar_com_saldo(salao, meses_)`: admin do salão; trava `sinal_contas` (a mesma trava do saque); `cobranca_renovacao_preparar(salao, 'saldo', meses)`; recusa se o saldo não cobre (nada fica gravado); grava o uso; confirma por `cobranca_mimo_confirmar_interna`; avisa a Plataforma (`mensalidade_pelo_saldo`).
- **Cobranças**: `cobrancas_mimo.metodo` aceita `saldo` (sem `cobranca_id`). `cobranca_renovacao_preparar` com `saldo` não reaproveita cobrança aberta: cancela as abertas com `apagar_no_asaas` quando já estavam no Asaas (a `assinatura-cuidar` apaga). `cobranca_mimo_confirmar` virou casca (só Plataforma ou serviço) de `cobranca_mimo_confirmar_interna`, que não é executável por `authenticated` nem `anon`.
- **Saques**: sem o índice `sinal_saques_um_por_dia` e sem a recusa "um por dia" em `sinal_saque_pedir` e `sinal_painel`. O saque pedido já sai do saldo, então dois pedidos seguidos não levam o mesmo valor.
- **Tela**: `PagarComSaldo.jsx` (planos, a conta "saldo hoje − mensalidade = fica no saldo", estado de pago); no Pix pelo app, o quadro `pix-mensalidade`, a lista `pix-saidas` (saques e mensalidades) e `SaqueAndando` (`saque-andando`: três marcos e o prazo `PRAZO_DO_SAQUE_MIN` = 15; depois do prazo o texto muda). Em Plano e mensalidade, o botão `assin-pagar-saldo`. Rótulos do saque: "Em análise", "Enviando", "Enviado".
- Termo do salão na versão `sinal-2026-12e` (o item do saque troca "no máximo um por dia" por "passa por uma análise da MIMO antes de ser enviado").
- O envio do saque continua manual (aprovação no app do Asaas); os 15 minutos dependem de a equipe aprovar nesse prazo.

## Evolução 5.108.1 — uma folha de avaliar só no link do WhatsApp (só app)

- `ClienteShell`: `NO_FLUXO` cobre todo `/cliente/agendamento/…` (antes só data, hora, confirmar e sucesso). O `AvaliarConvite` não aparece na tela de um agendamento, que já abre a própria folha com `?avaliar=1`.
- `AvaliarModal`: não envia duas vezes; erro 23505 (avaliação que já existe) chama `onPronto`; 42501 (regra de quem pode avaliar) e os demais têm mensagem em português.

## Evolução 5.108.2 — simulador do Pix pelo app redesenhado (só app)

- `SimuladorDoSinal`: `.px-sim-topo` (valor em campo grande, atalhos de R$ 30, 50, 100 e 200), `.px-sim-fica` (resultado e o anel `.px-sim-anel`, um `conic-gradient` com `--voce` e `--pix` em porcentagem; mantém `data-teste="sinal-simular-barra"`), `.px-sim-saem` (tarifa do Pix e taxa da MIMO) e `.px-sim-saque`. Mesma conta de `simularSinal`; nada mudou no banco.
- Modo escuro: `.px-sim-topo` é invertido de volta, como o topo da página.

## Evolução 5.109.0 — saque conferido no Asaas e avisado em cada etapa (migração 420)

- `sinal_saque_resolver`: `pago` só com `auth.role() = 'service_role'` e com transferência (`transfer` ou `transfer_id`); a Plataforma continua podendo `aguardando_aprovacao`, `solicitado`, `falhou` e `recusado`. Avisa a dona quando a situação muda: `saque_em_envio` ("Saque aprovado"), `saque_pago` ("Saque concluído"), `saque_falhou` ("Seu saque não saiu") e `saque_recusado`; repetir a mesma situação não avisa de novo.
- `sinal_saque_pedir`: além da Plataforma (`saque_pedido`), avisa a dona (`saque_em_analise`, com o prazo de 15 minutos).
- `push_regras`: `saque_em_analise`, `saque_em_envio`, `saque_falhou` (ligados).
- Função `sinal-pix`: quando o Asaas responde `DONE`, grava com o cliente de serviço (`servico`); os outros estados continuam com o token de quem chamou. `pagamento-webhook` já usava o de serviço.
- Plataforma (`Sinal.jsx`): sem "Já paguei por fora"; o passo 3 explica que só o Asaas conclui.
- Salão (`AdminSinal.jsx`): `SaqueNoTopo` no lugar de `SaqueAndando`: `saque-andando` (em análise ou sendo enviado), `saque-concluido` (verde, por `SAQUE_NO_TOPO_H` = 24 h depois de `resolvido_em`) e `saque-nao-saiu` (recusado ou falhou); os resolvidos fecham no x (`localStorage` `mimo-saques-vistos`). A tela relê `sinal_painel` a cada 20 s enquanto há saque em processamento e ao voltar para o app. Rótulo do saque pago: "Concluído".
- Demo: `mimo-demo-sinal` = `saque-enviando`, `saque-pago`, `saque-falhou`.

## Evolução 5.110.0 — pagar pelo app (cliente), "Como funciona" e receita da MIMO (migração 421)

- `ClientePagamento.jsx`: mesma máquina de estados (`carregando`, `resumo`, `cpf`, `gerando`, `aguardando`, `pago`, `devolvido`, `expirado`, `erro`) e mesmas chamadas; só a apresentação mudou. Raiz `.pgc` com `data-estado`; `pgc-passos` (1 Conferir, 2 Pagar, 3 Pronto), `pag-topo`, `pag-conta` (itens, total e `pgc-divisao`), `pag-termos-salao`/`pag-termos` (as condições em `linhas`: ícone, título, texto e, na de cancelar, o destaque `pgc-politica`), `pag-pix` (relógio com barra sobre `RESERVA_SEG`, copia e cola, QR de 200 px, "esperando o pagamento"), `pag-pago` e os comprovantes (`pgc-recibo`). No modelo `mimo` a tela avisa que o recebedor pode aparecer com o nome da MIMO no app do banco. Estilos em `src/pagar.css`; as classes `pag-*` de `app.css` não são mais usadas por esta tela.
- `ComoFunciona` (`AdminSinal.jsx`): `px-roteiro` (quatro passos com ícone), `px-precos` (tarifa do Pix, taxa da MIMO, tarifa do saque) e `px-exemplo` (a conta de `simularSinal(10000, …)`), `px-jeitos`, `px-saber`.
- 421: `plataforma_sinal().resumo` ganha `saques_pagos` e `saques_tarifa_cents` (saques pagos nos últimos 30 dias). `Sinal.jsx` soma `mimo_cents + saques_tarifa_cents` no número e descreve as duas parcelas; sem a migração, mostra como antes.
- Instalação do app da cliente (396): revisado, sem defeito encontrado no código (anota em `appinstalled` ou ao abrir pelo ícone, com a cliente logada). Falta olhar os dados de produção.

## Evolução 5.111.0 — convite de instalar em mais lugares e acabamento do app da cliente (só app)

- `LembreteInstalar({ titulo, texto, lembrar })` (`InstalarApp.jsx`): com `lembrar`, o "Agora não" grava `mimo-instalar-<lembrar>` e esconde por 7 dias. Usos: `inicio` (`ClienteHome`), `avisos` (`Notificacoes`), `horario` (`ClienteAgendamento`, quando `podeMexer`), `pago` (`ClientePagamento`, horário futuro) e o de antes em `AgendarSucesso`. Some sozinho com o app instalado.
- `src/cliente-polimento.css`, importado em `ClienteShell`: `.trilha*`, `.slot`, `.resumo-*`, `.aviso-suave`, `.rodape-fixo`, `.sucesso-check`, `.agdt-topo` (por estado: confirmado/pendente em roxo, concluído em verde, cancelado/faltou em cinza), `.pag-estado`, `.agdt-item`, `.ia-lembrete`. Nenhuma classe foi renomeada.
- `AgendarConfirmar`: o bloco do pagamento virou `cx-pix` (`data-teste="conf-pix"`): título, caixa de marcar no modo opcional, "Agora, pelo app" / "No atendimento" e a política (`textoPoliticaDoSalao` ou `textoPolitica`).
- Revisão do registro de instalação da cliente (396): os dados de produção mostram que grava (iPhone e Android); a adesão é que é baixa.

## Evolução 5.112.0 — Início e Avisos da cliente (só app)

- `ClienteHome`: `section.cx-heroi` (`data-teste="home-heroi"`) envolve `.cl-saudacao` e `.cl-busca`; o `LembreteInstalar` desceu para logo abaixo. A pergunta virou "O que você quer marcar hoje?".
- `cliente-polimento.css`: `.cx-heroi`, altura máxima de `.promo-banner`/`.promo-slide` (260 px), `.notif-row`/`.notif-icone` (as novas com fundo e ícone em rosa).

## Evolução 5.113.0 — Agenda, página da profissional e Perfil da cliente (só app)

- `cliente-polimento.css`: `.abas` (pílula), `.ag-secao`/`.ag-lista`/`.ag-data*`, `.perfil-capa`/`.perfil-capa-ini`/`.perfil-cabeca` (cartão sobre a capa), `.servico-linha*`, `.prof-row`, `.cl-topo-capa`/`.cl-topo-corpo` (retrato com fundo e moldura), `.cl-numeros`, `.ajuste-icone`, `.dado-linha`. Nenhuma tela teve JSX alterado nesta versão.
- `PaginaSalao` (página do salão, também pública) ficou de fora de propósito.

## Evolução 5.114.0 — pedir o sinal de um horário já marcado (migração 422)

- `appointments.sinal_pedido_em` e `sinal_pedido_por`. `pedir_sinal(appt)`: admin do salão ou a profissional do horário; exige `sinal_modelo_do_salao = 'mimo'` e `pagamento_modo <> 'nao'`, status `pendente`/`confirmado`, horário futuro, `pago_cents = 0`, `client_id`, `price_cents > 0` e 12 horas desde o último pedido. Atualiza com `silenciar_gatilho()` e chama `notificar(cliente, 'sinal_pedido', …, '/cliente/pagamento/<id>')`. Devolve `{ ok, valor_cents, pedido_em }`.
- `pagamento_preparar`: o sinal (porcentagem ou valor fixo) vale quando `status = 'aguardando_pagamento'` **ou** `sinal_pedido_em is not null`; nos outros casos continua o valor inteiro. O prazo do pagamento de um horário já marcado segue sendo a hora do atendimento.
- `montar_texto_whatsapp`: `sinal_pedido` leva o link `app_base()/cliente/pagamento/<id>`. `push_regras` e `whatsapp_regras` ganham `sinal_pedido` (ligado; respeita o silêncio).
- Salão: `acoesDoHorario.js` (`pixDoSalao` com cache de 1 minuto, `podePedirSinal`, `sinalPedidoEm`, `pedirSinal`); botões `ags-pedir-sinal` (`FolhaDoHorario`, com a nota `ags-sinal-pedido`) e `quadro-pedir-sinal` (`QuadroDoDia`). A agenda da profissional (`AgendaDia`) não tem o botão.
- Cliente: `ClienteAgendamento` mostra `agdt-sinal-pedido` (e esconde o "Pagar agora pelo app" genérico); `ClientePagamento` lê `sinal_pedido_em` numa consulta à parte (tolerante à falta da coluna) e usa `valorDoSinal`.
- Demo: `pedir_sinal`; `mimo-demo-sinal-pedido=1` marca o pedido no horário `ap1`.

## Evolução 5.115.0: desistir de pagar não é cancelamento, capa do salão e troca de endereço pela Plataforma

**Desistir na tela de pagamento (migração 423).** Com o Pix obrigatório o horário nasce `aguardando_pagamento` e só vira horário marcado quando o Pix cai. "Desistir do horário" gravava `cancelado_por = 'cliente'`; como quase sempre faltavam menos de 24 h, abria a página de ciência ("Sobre o cancelamento em cima da hora"), contava um tardio na ficha e avisava a profissional de um horário que ela nunca viu.
- `marca_quem_cancelou`: saindo de `aguardando_pagamento` para `cancelado` sem `cancelado_por`, grava `sistema` e `motivo_cancelamento = 'desistiu antes de pagar'` (a reserva vencida continua `reserva não paga`). Com isso `cancelou_tarde` é falso: sem ciência e sem marca na ficha.
- `avisa_profissional_do_cancelamento`: sai sem avisar quando `old.status = 'aguardando_pagamento'` (os pedidos de aceite abertos continuam sendo fechados antes).
- Conserto do passado, no fim da 423: reservas de salão com `pagamento_modo = 'obrigatorio'`, nunca pagas, "canceladas pela cliente" em até 20 min da criação, sem remarcação nem pedido de sinal, viram `sistema`, e a ciência aberta delas é anulada.
- Ensaio `ensaio_desistir_de_pagar_nao_e_cancelamento.sql` (A desistência, B cancelamento de verdade continua abrindo a ciência, C reserva vencida, D regra do conserto).

**Capa do salão.**
- Cartão do salão na Início da cliente: com `.cliente-shell .home-salao-capa { height: auto }` a foto mandava na altura; foto em pé levava a moldura de 78 para 277 px. A foto (`.home-salao-foto`) agora é `position: absolute; inset: 0; object-fit: cover`.
- `components/salao/CapaGerada.jsx` + `capa-gerada.css`: capa desenhada para quem não tem foto. Paleta escolhida pelo nome (`paletaDoNome`, 6 paletas), formas em SVG, inicial ao fundo, bairro/cidade em caixa alta e o nome por extenso (tamanho por faixa de comprimento, limitado pela largura e pela altura com `cqw`/`cqh`, até 3 linhas). `mini` mostra só as iniciais. Usada em `PaginaSalao` (página da cliente e página pública) e no cartão da Início.
- Demo: `mimo-demo-sem-capa=1` tira as fotos do salão.

**Trocar o endereço pela Plataforma.** A troca saiu do painel da dona na 4.67. `components/plataforma/TrocarEndereco.jsx` (botão `ficha-trocar-endereco` na ficha cadastral, modal `trocar-endereco`) chama `subdominio_definir`, que já aceitava a plataforma; o endereço antigo fica em `subdominios_antigos` e continua levando para o novo.

## Evolução 5.116.0: telas que carregavam duas vezes, apresentação do Pix e Novidades maiores

**Carregar duas vezes.** `supabase-js` (auth-js 2.112) emite `INITIAL_SESSION` ao assinar e `SIGNED_IN` no `_recoverAndRefresh`, que roda ao iniciar e a cada vez que a aba volta a ficar visível, sempre com a sessão relida do armazenamento (objeto novo). O `AuthContext` fazia `setSession(objeto novo)`, o efeito `[session]` refazia `carregarPerfil` e todos os estados ganhavam identidade nova; quem dependia de `user`, `salao`, `professional`, `vinculos` (a caixa de avisos, as faxinas, várias telas) buscava de novo.
- `firmarSessao(antes, nova)`: mesma conta e mesmos tokens devolve o objeto de antes; token novo com a mesma conta troca a sessão e mantém o `user`.
- `manter(novo)`: os `set` de perfil, ficha, salão, salões, papéis, negócio, vínculos e acesso só trocam o objeto quando o conteúdo muda (comparação por JSON).
- `vez`: a aba voltou depois de mais de 60 s fora, o perfil é conferido de novo em silêncio (efeito `[session, vez]`); antes isso acontecia em todo retorno.
- Demo: `onAuthStateChange` passa a avisar como a biblioteca (sessão inicial, "entrou" logo depois e a cada volta da aba, com cópia nova) e `window.__chamadas` (só quando o teste cria) lista o que cada tela pediu.
- Não mudou: o recarregamento único quando sai versão nova (`controllerchange`) e o de quem ficou mais de 20 min com o app no fundo.

**Apresentação do Pix pelo app.** `components/pix/ApresentacaoPix.jsx` + `pix-apresentacao.css` (classes `pxi-`): 4 passos com desenho em SVG, tarifas lidas do `sinal_painel` (`simularSinal(10000, …)`), setas do teclado e Esc. Abre em `AdminSinal` quando `d.liberado` e `mimo-pix-apresentado-<salão>` não está no `localStorage`; "Rever a apresentação" (`pix-rever-apresentacao`) na aba Como funciona. Sai da inversão do modo escuro.

**Novidades (migração 424).** `DESTINOS` ganha `/admin/sinal` ("Pix pelo app"); `LIMITES.texto` e o banco (`novidades_texto_check`, `plataforma_novidade_publicar`) vão de 600 para 1.200. Salão sem o Pix liberado que tocar no botão vê "Este recurso ainda não está disponível para o seu salão". Ensaio `ensaio_novidade_com_texto_maior.sql`.

## Evolução 5.117.0: quem viu a apresentação do Pix pelo app

- Migração 425: tabela `sinal_apresentacoes (salon_id, user_id, vista_em, concluida_em)`, sem acesso direto; `sinal_apresentacao_vi(salao)` (a pessoa já viu?) e `sinal_apresentacao_marcar(salao, concluiu)` (só quem administra o salão; a Plataforma devolve `contou: false`; a primeira vez e o fim nunca são apagados). `plataforma_sinal().saloes[].apresentacao` = `{ vista_em, concluida_em, pessoas, quem }` ou nulo.
- `AdminSinal`: decide abrir pelo aparelho (`mimo-pix-apresentado-<salão>`: `1` vi aqui, `2` o banco já sabe) e, sem marca no aparelho, pergunta ao banco. Abrir grava `vista`; "Começar a usar" grava `concluida`. Sem a migração, vale só o aparelho.
- Plataforma `Sinal.jsx`: coluna "Apresentação" (`sinal-salao-apresentacao`, componente `ApresentacaoVista`).
- Ensaio `ensaio_quem_viu_a_apresentacao_do_pix.sql` (A–D).

## Evolução 5.118.0: corrigir o valor de um atendimento concluído

- `acoesDoHorario.js`: `podeCorrigirValor(a, dia, opcoes)` = `aindaCorrige` (concluído, sem comanda, dentro de 30 dias; sem prazo no modo master) e não `faltaValor`; `informarValor(…, { corrigindo: true })` troca o título e o texto da janela ("está registrado com R$ X. Qual foi o valor cobrado?").
- Botões: `ags-corrigir-valor` (`FolhaDoHorario`: celular e Semana), `quadro-corrigir-valor` (`QuadroDoDia`, com a mesma consulta `concluiuSozinho` do "Não veio") e `dia-corrigir-valor` (`AgendaDia`, a agenda da profissional).
- Sem migração: `informar_valor` já aceitava concluído sem comanda fechada, para quem administra o salão (a Plataforma inclusive) e para a profissional do horário; não deixa o valor ficar abaixo do sinal já pago.

## Evolução 5.118.1: hora do cadastro na ficha do salão

- `plataforma/Saloes.jsx`: `dataHoraBr` (dia + hora, no fuso do aparelho) em "Cadastrado em", "Cadastro concluído em" e "Ativado em" da `FichaCadastral`. Sem data, a linha mostra o traço de sempre.

## Evolução 5.119.0: a equipe e a configuração do salão, na Plataforma

- Migração 426: `plataforma_salao()` devolve, em cada item de `equipe`: `situacao`, `dona`, `email`, `especialidade`, `vinculo`, `criada_em`, `configurada_em`, `ativada_em`, `excluida_em`, `convite { criado_em, enviado_em, usado_em }` (o último de `acessos_equipe`), `ultimo_acesso` (`auth.users.last_sign_in_at`), `avisos_ligados` (`push_subscriptions`), `servicos` e `servicos_nomes` (até 8), `dias`, `usa_horario_salao`, `tem_foto`, `tem_bio`, `aceite_manual`, `minutos_para_aceitar`, `ao_expirar`, `permissoes`. E `preferencias { servicos, servicos_sem_profissional, dias[], assistente }`. Continua só para `eh_plataforma()`.
- `components/plataforma/EquipeDoSalao.jsx`: `etapaDe(p, temApp)` (inativa, rascunho, configurada, convidada, entrou, app) com `n` de 0 a 5 para a trilha; contagem por etapa; linha que abre com "Acesso ao app" e "O que já está configurado (N de 4: foto, serviços, dias, avisos)". Sem a 426 mostra o que o banco antigo devolve e avisa.
- `components/plataforma/ConfiguracaoDoSalao.jsx`: aba `configuracao` da ficha, 8 blocos lidos de `salao` (linha inteira) + `preferencias` + a equipe.
- `plataforma-salao.css` (`pse-`, `psc-`). Demo: `plataforma_salao` com as cinco etapas e `useInstalacoesPro` com um app identificado.
- Ensaio `ensaio_plataforma_ve_a_equipe_e_as_preferencias.sql` (0 quem não é da MIMO não recebe; A rascunho; B convidada; C quem entrou; D preferências).

## Evolução 5.119.1: a resposta ao lembrete com o número sem o nono dígito

- Causa: `receber_resposta_whatsapp` acha a cliente por `cliente_pelo_telefone` (igualdade de `telefone_chave`) e exige `ultimo_assunto_enviado = 'lembrete_agendamento'` (igualdade de `message_outbox.telefone`). `telefone_e164` não põe nem tira o 9: `558788881234` ≠ `5587988881234`. O resultado era `sem_cadastro`, e o `whatsapp-webhook` passa `nada`, `sem_cadastro`, `fora_de_contexto` e `sem_horario` para a assistente.
- Migração 427: `telefone_variantes(text) returns text[]` (o número e o par; regra `^55DD9[6-9]…` ↔ `^55DD[6-9]…`; fixo, faixa nova 9[1-5] e números de fora ficam sozinhos). Passam a usar `= any(telefone_variantes(tel))`: `cliente_pelo_telefone` (o idêntico ganha na ordenação), `ultimo_assunto_enviado`, `profissional_do_telefone`, `numero_sem_resposta`, `canal_para_responder` e a busca do aceite em `receber_mensagem`. `telefone_chave`/`telefone_e164` e o que está gravado não mudam.
- Ensaio `ensaio_resposta_ao_lembrete_sem_o_nono_digito.sql` (0 variantes; A o idêntico ganha; B o "1" confirma; C o "2" desmarca; D lista "não responder").
- `ensaio_assistente.sql` já falhava antes (passo Q, lista de horários de uma data): mesma falha com as funções antigas.

## Evolução 5.120.0: profissional na agenda sem acesso ao app

- Migração 428: `professionals.sem_app boolean not null default false`. `equipe_salvar_profissional` lê `dados.sem_app` (sem a chave, mantém o gravado; quem já tem `user_id` nunca fica sem app); com `sem_app`, telefone e e-mail são opcionais, o link de acesso não usado é apagado e o retorno traz `sem_app` e `token` nulo. `professionals_token` (gatilho) não gera link para quem é `sem_app`. `equipe_da_casa` e `plataforma_salao` devolvem `sem_app`. Coluna nova segue o padrão das anteriores (119, 146, 280): sem `grant` próprio; `anon` continua vendo só as colunas liberadas na 013/053.
- `lib/equipe.js`: `SEM_APP_LIGADO`, `SEM_APP` (selo), `ficaSemApp(p)`, e `situacaoDe` devolve o selo "Na agenda · sem app".
- `ProfissionalDrawer`: bloco `gv-uso` (`gv-uso-sim` / `gv-uso-nao`) no passo 1 para quem não é a dona e não tem conta; com `semApp` somem WhatsApp e e-mail, as validações deles são puladas, o passo 7 vira "Conferir" e a tela final mostra `gv-sem-app`. Banco sem a 428: a mensagem "Diga o WhatsApp" vira o aviso de rodar o B.
- `AdminProfissionais`: `pendente` e a contagem de pendentes ignoram `sem_app` (sem botões de enviar acesso).
- Plataforma: `etapaDe` ganha `semapp` ("Na agenda, sem app", azul, fora das pendências); `ConfiguracaoDoSalao` lista a contagem.
- Ensaio `ensaio_profissional_sem_app.sql` (A–F). `ensaio_equipe.sql` já falhava no passo 4 antes da 427/428 (mesma falha com as funções antigas).

## Evolução 5.121.0: o código de entrada sai por qualquer número conectado

- Causa: `acesso` (`codigo_pedir`) tentava só `codigo_canais_para_enviar().slice(0, 3)` (os marcados) e, sem nenhum marcado, a instância da casa. Com um único marcado fora do ar, todo pedido terminava em "não saiu".
- `_shared/codigo_reserva.ts`: `instanciasDaMimo(json)` (fetchInstances sem as `salao-<32 hex>`), `vivasNaEvolution(prazo = 4 s)` e `filaDeEnvio(marcados, vivas, maximo = 6)`: marcados com estado `open`, depois as outras `open`, depois até 2 marcados não abertos; `vivas` nulo devolve os 3 primeiros marcados. Quem não tem número no cadastro usa o que a Evolution informa.
- `acesso/index.ts`: a lista e a leitura da Evolution em paralelo; o laço de envio percorre a fila; `console.warn('acesso codigo: saiu pela reserva', instancia)` quando sai por um não marcado. `codigo_canal_resultado` só mexe nos marcados (os da reserva não têm linha).
- Não mudou: o caminho "ela chama a MIMO" (`enviar: false`, que a tela não usa hoje) e o `codigo_canal_e` do webhook; os envios que usam só a instância da casa (`pedir_link`, `convite_whats`).
- Plataforma `CodigoDeEntrada`: texto novo, etiqueta "reserva" nos conectados não marcados e os avisos `plat-codigo-na-reserva` / `plat-codigo-sem-numero`.
- Teste `codigo_reserva.teste.ts` (7 casos). Sem migração.

## Evolução 5.122.0: aviso de mensalidade por qualquer número conectado, e a resposta da dona

- `_shared/remetente_mimo.ts`: `escolherRemetente(comercial, casa, reserva[])` devolve também `{ nome: 'reserva' }`; `remetenteDaMimo(lerComercial, casaDoBanco, vivas)` lê todos os estados numa chamada (`vivasNaEvolution`), usa a casa do banco (`instancia_da_casa()`) antes da do ambiente e cai na pergunta um a um se a leitura falhar.
- Migração 429: `cobranca_whats_fila.instancia` e `cobrancas_avisos.instancia`; `cobranca_whats_resultado(…, instancia_)` e `plataforma_cobranca_registrar(…, instancia_)` (assinaturas antigas removidas; o argumento novo tem padrão, então quem chama sem ele continua servido); tabela `cobranca_whats_respostas`; `cobranca_whats_resposta(tel, instancia_, texto_, id_provedor)` (só `service_role`): acha aviso enviado por aquela instância àquele telefone (`telefone_variantes`) em 72 h, guarda, notifica a Plataforma (`cobranca_resposta`, no máximo a cada 30 min por conversa) e devolve `{ da_cobranca, responder }` (`responder` uma vez a cada 12 h).
- `enviar-whatsapp` e `assinatura-metodo`: passam `instancia_` e, em banco sem a 429, repetem a chamada sem ele.
- `whatsapp-webhook`: logo depois do bloco do código de entrada, para instâncias que não são `salao-…`: se `da_cobranca`, responde (quando `responder`) e dá `continue` antes do comercial, do guia e da cascata.
- Plataforma `AvisosAutomaticos`: lê `instancias_da_mimo` e mostra "Sai por outro número da MIMO: <instância>"; "Nenhum número" só quando não há nenhum aberto. Histórico: remetente `reserva`.
- Testes: `remetente_mimo.teste.ts` (12 casos) e `ensaio_cobranca_por_qualquer_numero_e_resposta.sql` (A–E).
- Fila que esperou: `cobranca_whats_ainda_vale(f cobranca_whats_fila)` (só `service_role`) confere o aviso contra a situação do salão; `cobranca_whats_puxar` cancela como `dispensado: …` o que não vale mais antes de escolher o que sai. Regras: `modo_leitura`/`painel_bloqueado` valem com o fim do período no passado; `teste_acabando` com o fim entre agora e 3 dias; `cobranca_pix` com a mensalidade de `data.cobranca` em `a_criar`/`aguardando` (sem ela amarrada: sem pagamento depois do aviso); `cobranca_pix_codigo` com a mensalidade `aguardando` e o mesmo copia e cola; salão inativo, nada sai. `plataforma_cobranca_config` ganhou `dispensados_7d` e tirou os dispensados de `falhas_7d`. Ensaio: `ensaio_fila_de_cobranca_nao_cobra_quem_pagou.sql` (A–F).
- `src/lib/numeroDosAvisos.js`: a pílula do quadro (comercial, casa, reserva, nenhum, consulta falhou).

## Evolução 5.123.0: aviso ao salão quando o WhatsApp dele desconecta da MIMO (migração 430)

- Aprovado: `QUEDA_WHATS_LIGADO = true` em `src/lib/quedaDeWhats.js` (o quadro aparece na Plataforma). `whats_queda_config.avisar` nasce `false`: até a chave do quadro ser ligada, o vigia só anota.
- Vigia: `_shared/numeros_vigia.ts` `vigiarSaloes` (uma leitura de `/instance/fetchInstances` serve aos dois vigias), chamado no relógio de 5 minutos do `whatsapp-webhook`. Banco: `whats_salao_vigia_lista()` (canais com `numero_proprio`, `evolution`, ativos, salão ativo) e `whats_salao_vigia_anotar(leituras)`: três passadas seguidas fora, de quem já foi visto conectado, chamam `whats_queda_avisar(salao, 1)`; 24 horas depois, `vez = 2`; depois nada. Cinco ou mais fora e mais da metade na mesma passada: segurado (`segurado_em`).
- Aviso: `notificar(dona, 'whats_desconectado', …, '/admin/whatsapp')` e uma linha `kind = 'whats_desconectado'` em `cobranca_whats_fila` (mesmo envio do `enviar-whatsapp`, mesmos números, silêncio das 21h às 8h, 24 horas de validade). `cobranca_whats_ainda_vale` só deixa sair com o salão ainda fora; `cobranca_whats_puxar` e `plataforma_cobranca_config_salvar` separam as duas chaves; `plataforma_cobranca_config` e `plataforma_cobranca_historico` não contam este tipo; `cobranca_whats_resposta` devolve `assunto` (`whatsapp` ou `mensalidade`) e o webhook responde o texto do assunto.
- Plataforma: `plataforma_whats_quedas()` / `plataforma_whats_quedas_salvar(ligar)`; `components/plataforma/QuedasDeWhats.jsx` + `quedas-whats.css` (chave, lista de quem está fora, prévia da mensagem). Demo: `localStorage mimo-demo-quedas` (`vazio`, `massa`) e `mimo-demo-whats-caiu=1` (o aviso no sino do painel).
- Testes: `ensaio_aviso_de_whatsapp_desconectado.sql` (A–J) e `numeros_vigia_saloes.teste.ts` (5 casos).

## Evolução 5.124.0: avisar à mão o salão desconectado (migração 431)

- `whats_queda_avisar(salao, vez)`: `vez = 0` é o aviso à mão (título "está desconectado"); o "desde" só entra quando `fora_desde` existe; o automático (`vez` 1 e 2) continua exigindo `fora_desde`. Marca `avisos = greatest(avisos, greatest(vez, 1))`.
- `plataforma_whats_queda_avisar(salao)` (Plataforma): exige a chave ligada, o salão acompanhado e fora, e nenhum aviso nas últimas 12 horas nem na fila; devolve `{ ok, whatsapp, sai_em, quadro }`.
- `plataforma_whats_quedas()`: cada linha traz `pode_avisar`; o `whatsapp` da linha é o do aviso desta queda (`criado_em >= coalesce(fora_desde, avisado_em - 1 min)`), não o de uma queda antiga.
- Tela: `ofereceAvisar` em `src/lib/quedaDeWhats.js` (não oferece para a queda recente, que o automático cobre); botão `quedas-avisar` e a confirmação em `QuedasDeWhats.jsx`; a lista mostra até 5 linhas.
- Ensaio: `ensaio_avisar_a_mao_o_salao_desconectado.sql` (A–G).

## Evolução 5.125.0: só o salão marca (migração 432)

- Aprovado: `SO_SALAO_MARCA_LIGADO = true` em `src/lib/soSalaoMarca.js` (a opção aparece no painel e na Plataforma). No banco `salons.so_salao_marca` nasce `false`.
- Banco: `so_o_salao_marca(salao)`, `eh_da_casa(salao)` (administra ou atende), `quem_marca(salao, profissional)` (anon e logada; o WhatsApp só sai para quem está logada), `salao_quem_marca(salao, so_salao)` (quem administra ou a Plataforma). O gatilho `limites_da_cliente` barra com `MI003` o horário que a própria cliente insere (marcar e remarcar) quando ela não é da casa; `fila_so_o_salao_marca` faz o mesmo na fila de espera; `bot_marcar` devolve `chamar_equipe` logo na entrada; `pagina_do_salao.salao.so_salao_marca` e `regras_da_cliente.so_salao_marca` contam para as telas.
- Cliente: `PaginaSalao` troca o "Agendar" pelo contato (logada: abre o WhatsApp com o serviço escrito; visitante: pede para entrar) e o rótulo dos serviços vira "Combinar"; `SoSalaoMarca.jsx` entra no lugar do agendamento em `ClienteServico` e em `AgendarServicos` (`useQuemMarca`); `Agendar` mostra a mensagem do `MI003`.
- Painel: `QuemMarca.jsx` em Ajustes > Pedidos de horário, com o aviso explícito (desligado e ligado) e a confirmação ao ligar. Plataforma: linha "Quem marca" na aba Configuração da ficha, com o "ligar/deixar agendar".
- Demo: `localStorage mimo-demo-so-salao=1`. Ensaio: `ensaio_so_o_salao_marca.sql` (A–H).
- Não mexe: os convites automáticos de retorno continuam saindo e levam à página do salão (que mostra o contato).

## Evolução 5.126.0: política de agendamento do salão (migrações 433 e 434)

- Aprovado: `POLITICA_AGENDAMENTO_LIGADA = true` em `src/lib/politicaAgendamento.js` (o editor aparece em Ajustes). Sem texto (`salons.politica_agendamento` nasce nulo) nada muda para ninguém.
- Banco: `politica_do_salao(salao)` (leitura pública), `salao_politica_agendamento(salao, texto)` (quem administra ou a Plataforma; até 600 caracteres; vazio apaga), `com_politica_do_salao(texto, salao, tipo)` acrescenta `📌 *Política de agendamento*` + o texto nos tipos `agendamento_confirmado`, `pedido_aceito`, `remarcacao_aceita` e `encaixe_convite`. `enfileirar_whatsapp` e `encaixar_cliente` chamam; o lembrete de véspera não leva. `pagina_do_salao.salao.politica_agendamento`. `encaixar_cliente` também deixa de prometer "remarcar" onde só o salão marca (432).
- Painel: `PoliticaDeAgendamento.jsx` em Ajustes > Pedidos de horário (texto, frases prontas, contador, prévia do WhatsApp). Cliente: `PoliticaDoSalao.jsx` antes de confirmar o pedido (`AgendarConfirmar`) e na tela do horário (`ClienteAgendamento`); `PaginaSalao` mostra nas informações. Plataforma: linha na aba Configuração da ficha.
- Demo: `localStorage mimo-demo-politica`. Ensaio: `ensaio_politica_de_agendamento.sql` (A–E).
- Migração 434: `com_politica_do_salao` passa a incluir `lembrete_agendamento` (a política vai no fim do lembrete de véspera, depois do "responda 1 ou 2").
- O aviso para a cliente virou destaque (`PoliticaDoSalao.jsx`, classe `pol-cli`): cartão âmbar, uma regra por linha (`regrasDe` quebra o texto nas quebras de linha), título por contexto (`confirmar`: "Leia antes de confirmar", com a frase "ao confirmar o pedido, você concorda"; `horario`; `salao`: "Antes de agendar, leia", recolhido em 2 regras com "Ler tudo"). Em `AgendarConfirmar` é o último bloco antes do botão; em `ClienteAgendamento` fica logo abaixo do cartão do horário (só para horário que ainda vai acontecer); em `PaginaSalao` fica antes dos serviços. Tem versão para o tema escuro da página do salão.
- O editor do painel mostra a prévia das duas mensagens (confirmação e lembrete da véspera).
- O app da loja (`apps/mobile`) não foi alterado: nele a política não aparece nas telas (as mensagens de WhatsApp levam a política do mesmo jeito).

## Evolução 5.127.0: apagar a ficha da cliente sem conta (migração 435)

- `salao_cliente_apagar(salao, ficha)` (quem administra o salão): recusa ficha com conta (`client_id` ou `conta_da_ficha`) e ficha com horário `pendente`/`confirmado`/`aguardando_pagamento` para a frente; cancela o `encaixe_convite` que esperava na fila para o telefone; apaga a linha de `salao_clientes` (os horários antigos ficam, com `ficha_id` nulo e o `guest_name`). Devolve `{ ok, nome, atendimentos_guardados }` ou `{ ok: false, motivo }`.
- `FichaDoSalao.jsx`: botão `ficha-apagar` ("Apagar cliente"), só quando a ficha é do salão e sem conta; confirmação com `useDialogo`.
- Ensaio: `ensaio_apagar_a_ficha_da_cliente_sem_conta.sql` (A–E).
- 5.127.1: o mesmo apagar na lista (`AdminClientes.jsx`, botão `cli-apagar` nas linhas sem conta); quando o banco recusa, o motivo abre numa janela (`avisar`), porque a lista pode estar rolada.

## Evolução 5.128.0: clientes na Plataforma (migração 436)

- `plataforma_clientes(busca, tipo_, salao_, pagina, por_pagina)` (só `eh_plataforma()`, senão `42501`): junta `profiles` com papel `cliente` (tipo `conta`) e `salao_clientes` sem `client_id` (tipo `ficha`); busca por nome, e-mail e dígitos do telefone; filtro por tipo e por salão; devolve `{ total, contas, fichas, pagina, por_pagina, linhas }` com salões, atendimentos, faltas, último e próximo de cada linha. Ficha já ligada a uma conta não aparece duas vezes.
- `plataforma_cliente(tipo_, id_)`: `{ cadastro, resumo, saloes, agendamentos (até 300), agendamentos_total, mensagens (até 80), mensagens_total, mesmo_telefone }`. Para `conta`, os horários são os de `client_id` e os das fichas ligadas à conta; para `ficha`, só os de `ficha_id`, e as mensagens por telefone só do salão da ficha. Ficha com `client_id` devolve a ficha da conta. Não saem: CPF (só `cpf_informado`), endereço e observações de `salao_clientes`.
- Telas: `pages/plataforma/Clientes.jsx` (`/plataforma/clientes`, aceita `?salao=` e `?q=`) e `pages/plataforma/Cliente.jsx` (`/plataforma/clientes/:tipo/:id`, abas Cadastro, Agendamentos, Mensagens, Salões); estilo em `plataforma-clientes.css`; rótulos em `lib/clientesNaPlataforma.js` (`CLIENTES_NA_PLATAFORMA = true`).
- Ligações: item "Clientes" no menu (`Shell.jsx`), fichas sem conta na busca do topo, `linkPessoa` e `Pessoa.jsx` levam a cliente para a ficha nova, atalho na aba Clientes do salão (`Saloes.jsx`).
- Ensaio: `ensaio_ficha_da_cliente_na_plataforma.sql` (A–E). Demo: `plataforma_clientes` e `plataforma_cliente` em `demo.js`, com gente fictícia.

## Evolução 5.129.0: avaliações da cliente na Plataforma (migração 437)

- `plataforma_cliente` (a da 436, inteira, com campos a mais): `avaliacoes` (até 100: `nota`, `comentario` sem espaços nas pontas ou nulo, `salao`, `salao_id`, `profissional`, `servico`, `atendimento`, `quando`), `avaliacoes_total`, `nota_media` (1 casa), `avaliacoes_por_nota` (`{ "5": n, ... }`) e `avaliacoes_a_fazer` (concluídos com `avaliacao_pedida_em` e sem linha em `reviews`). Só para `conta`: `reviews.client_id` é obrigatório, ficha sem conta vem zerada.
- `plataforma_clientes`: cada linha ganha `avaliacoes` e `nota_media`.
- `Cliente.jsx`: aba `avaliacoes` (só quando o banco devolve o campo), selo com a média no topo, destaque para nota até 2. `Clientes.jsx`: coluna Avaliações.
- Ensaio: `ensaio_avaliacoes_da_cliente_na_plataforma.sql` (A–D); o da 436 segue passando.

## Evolução 5.130.0: ficha da cliente completa, filtros e ações de suporte (migrações 438, 439 e 440)

- **438** `plataforma_clientes_registro` (`por`, `por_nome`, `acao` em `abriu|corrigiu|juntou|separou|avisos|reenviou|exportou`, `tipo`, `alvo`, `alvo_nome`, `detalhe`, `em`; RLS ligada e sem política; não guarda IP) e `plataforma_cliente_anotar` (interna, sem `grant`). `plataforma_cliente` deixa de ser `stable`: grava `abriu` uma vez por pessoa a cada 30 minutos e devolve a mais `pagamentos` (até 100) com `pagamentos_resumo`, `recebidas` (o que ela escreveu, de `whatsapp_inbox`, até 80) com `recebidas_total`, `retornos` (de `retornos_eventos`), `fila` (de `waitlist_entries`, só conta) e `acessos` (20 últimos do registro daquela ficha). Na ficha sem conta, mensagens recebidas por telefone valem só para o salão da ficha.
- **439** `plataforma_clientes` troca de assinatura (a de cinco parâmetros é apagada antes): ganha `filtro_` (`nota_baixa`, `com_falta`, `com_horario`, `sumida` = último concluído há mais de 60 dias e nada para a frente), devolve `por_filtro` e aceita `por_pagina` até 500. Os números por cliente saem de uma passada só em `appointments` (o horário é da conta, direto ou pela ficha ligada, ou da ficha sem conta). `plataforma_clientes_exportou(quantas, filtros)` grava a exportação no registro.
- **440** `plataforma_cliente_juntar(ficha_, conta_)` (só mesmo `telefone_chave`; recusa ficha já ligada e conta que já tem ficha ligada no mesmo salão; só preenche `salao_clientes.client_id`, sem tocar em horários nem criar vínculo), `plataforma_cliente_separar(ficha_)`, `plataforma_cliente_corrigir(tipo_, id_, nome_, telefone_)` (telefone repetido em outra conta ou em outra ficha do salão é recusado; telefone novo da conta zera `phone_verificado_em`), `plataforma_cliente_avisos(tipo_, id_, lembretes, emails, ofertas, whatsapp)` (`ofertas = true` é recusado; na ficha, `whatsapp` mexe em `sem_whatsapp`) e `plataforma_mensagem_reenviar(mensagem_, tipo_, id_)` (só `falhou`, até 7 dias, não `codigo_whatsapp`, e com horário ainda para a frente quando há horário). Todas devolvem `{ ok, motivo }` e gravam no registro.
- Telas: `Cliente.jsx` virou a casca (topo, números, abas e as ações com confirmação) e cada aba é um arquivo em `components/plataforma/cliente/` (`AbaCadastro`, `AbaLinhaDoTempo`, `AbaAgendamentos`, `AbaMensagens`, `AbaPagamentos`, `AbaAvaliacoes`, `AbaSaloes`, `CorrigirDados`). `linhaDoTempo(d)` e `csvDasClientes(linhas)` ficam em `lib/clientesNaPlataforma.js` (a linha do tempo é montada no navegador com o que a ficha já traz). `Clientes.jsx`: botões de filtro com contagem e Exportar (até 5.000 linhas, CSV com ponto e vírgula).
- Banco sem as migrações novas: abas Pagamentos e as ações não aparecem (a tela olha se os campos vieram); a lista só manda `filtro_` quando há filtro escolhido.
- Ensaio: `ensaio_clientes_na_plataforma_completa.sql` (A–H); os das 436 e 437 seguem passando.
- 5.130.1 (**441**): em `plataforma_cliente`, as mensagens recebidas e as enviadas sem destinatária com conta passam a casar pelo telefone com `telefone_variantes` (com e sem o 9), não mais pela chave idêntica; e as enviadas deixam de entrar só por estarem ligadas a um horário dela: entra o que tem `client_id` dela, o telefone dela ou o `guest_phone` daquele horário (o aviso para a profissional fica de fora). Ensaio: `ensaio_conversa_da_cliente_com_e_sem_o_nove.sql` (A–C).

## Evolução 5.131.0: quem tem conta e quem tem o app (migração 442)

- `plataforma_clientes` troca de assinatura de novo (a de seis parâmetros é apagada antes): ganha `app_` (`com` = tem app; `sem` = conta sem app), devolve `app_loja` (plataformas em `push_tokens_app` com `variante = 'cliente'`) e `app_web` (sistemas em `instalacoes_cliente`) em cada linha, e as contagens `com_app` e `conta_sem_app` (com o filtro de atenção aplicado, antes do filtro de app). Token do app Pro não conta.
- `plataforma_cliente` (a da 441, inteira): `cadastro.app_loja` com `plataforma`, `aparelho` e `visto` de cada aparelho.
- `lib/clientesNaPlataforma.js`: `appDaCliente(loja, web)` e `nomeDoAparelho`. `Clientes.jsx`: os botões de cima viram um recorte só (`RECORTE`: tipo e app), o número "com o app", a etiqueta na linha, a coluna App na planilha; saiu a coluna "Abrir" (o nome já abre). `Cliente.jsx` e `AbaCadastro.jsx`: o selo "Com conta" e o do app, e a linha App do cadastro.
- Ensaio: `ensaio_quem_tem_conta_e_quem_tem_app.sql` (A–C); os anteriores seguem passando.

## Evolução 5.132.0: quem está logada (migração 443)

- `sessoes_abertas()` (interna, sem `grant`, `execute` dinâmico e guarda de `to_regclass('auth.sessions')` para o banco de ensaio): por conta, `aparelhos` (linhas em `auth.sessions` com `not_after` nulo ou futuro) e `vista_em` (o maior entre `created_at`, `updated_at` e `refreshed_at`, este lido como UTC). Não lê `ip` nem `user_agent`.
- `plataforma_acessos(contas_)` (até 1000 ids): `{ id: { logada, aparelhos, vista_em, ultimo_login } }`. `plataforma_saloes_acesso()`: `{ salao: { dona: { logada, vista_em, ultimo_login }, com_login, logadas, vista_em } }`, contando a dona, as profissionais ativas com `user_id` e `salon_members` com papel `admin` ou `recepcao`.
- `plataforma_clientes` (a da 442, inteira, mesma assinatura): cada linha ganha `logada`, `aparelhos`, `vista_em` e `ultimo_login`; `filtro_` aceita `logada`, `deslogada` e `nunca_entrou` (só contas); `por_filtro` traz as três contagens. `plataforma_cliente`: `cadastro.logada`, `cadastro.aparelhos`, `cadastro.vista_em`.
- Telas: `acessoDaConta`, `haQuantoTempo` e `FILTROS_DE_ACESSO` em `lib/clientesNaPlataforma.js`; `Clientes.jsx` (marca na linha, botões, planilha), `Cliente.jsx` e `AbaCadastro.jsx` (selo e linha Acesso), `Saloes.jsx` (linha da dona e da equipe, botão "Ninguém logado"), `Pessoas.jsx` (coluna Acesso e três botões). Banco sem a 443: nada disso aparece e as telas seguem como eram.
- Ensaio: `ensaio_quem_esta_logada.sql` (A–E; cria `auth.sessions` de mentira dentro da transação quando o banco não tem).

## Evolução 5.133.0: espaço publicitário no guia de salões (migração 444)

- `guia_anuncios` (`anunciante`, `titulo` até 70, `texto` até 160, `imagem_url` e `link` só https, `botao`, `cidades` e `categorias` nulos = todas, `posicoes` em `lista|salao`, `inicio`, `fim`, `ativo`) e `guia_anuncios_vistos` (uma linha por anúncio, dia e visitante, com `clicou`; o visitante e a rede são o resumo com o sal do dia de `site_sal`, como em `site_evento`). As duas com RLS e sem política.
- Públicas (anon): `guia_anuncios_da_pagina(cidade_, categoria_, posicao_)` devolve até 6 anúncios no ar (`guia_anuncio_no_ar`), só com os campos do cartão; anúncio de categoria só entra na página daquela categoria e na dos salões dela. `guia_anuncio_contar(anuncio_, o_que, pagina_)` com `o_que` em `visto|clique`: ignora robô (`site_eh_robo`, inclusive user-agent vazio), anúncio fora do ar, mais de 200 linhas por rede no dia e 100 mil no dia; nunca dá erro.
- Plataforma: `plataforma_guia_anuncios()` (situação `no_ar|agendado|pausado|encerrado`, `vistas`, `cliques` e os dois de 7 dias), `plataforma_guia_anuncio_salvar(id_, dados)` (valida e devolve `{ ok, motivo }`), `_ligar(id_, ligado)` e `_apagar(id_)` (os números vão junto).
- Telas: `lib/guiaAnuncios.js` (`ANUNCIOS_NO_GUIA = true`, `carregarAnuncios` com memória por página, `anuncioDaVez` por hora, `contarAnuncio` que respeita `podeContar`), `components/guia/Publicidade.jsx` (o cartão e o espaço, com `IntersectionObserver` e `data-sem-convite`), `comPublicidade.jsx` (encaixe depois de sete itens da lista), `components/plataforma/guia/Anuncios.jsx` (lista, números e formulário com prévia), `guia-anuncios.css`. A imagem vai para o balde `guia`, em `anuncios/`.
- Encaixes: `GuiaCidade.jsx`, `GuiaColecao.jsx`, `PaginaDoLugar.jsx` (antes do bloco da dona; não na prévia da Plataforma) e a aba `anuncios` em `pages/plataforma/Guia.jsx`.
- Textos que dependem da chave: `AvisoCookies.jsx`, `BemVinda.jsx` e `BarraLocal.jsx` trocam "sem anúncio" por "sem cookie de anúncio" ou "sem uso em anúncio".
- Ensaio: `ensaio_publicidade_no_guia.sql` (A–E).
- 5.133.1: em `PaginaDoLugar.jsx` o espaço saiu de antes do bloco da dona e foi para logo depois do topo (`gd-heroi`), antes das fotos e do corpo, com o embrulho `gd-wrap ga-topo` (imagem um pouco menor). Sem migração.
- 5.133.2: formato compacto do cartão (`.ga-salao`: foto de 64 px, selo, título em até duas linhas, texto em uma linha e o botão à direita). Na página do salão ele é sempre compacto e fica dentro do topo, depois das migalhas e antes do nome (`ga-acima`); até 640 px de largura a faixa da lista também vira compacta, com a seta no lugar do texto do botão (`.ga-botao-txt` fica só para leitor de tela). A prévia da Plataforma ganhou a opção "Na página do salão". Sem migração.
- 5.133.3: três lugares nas páginas de lista (`GuiaCidade.jsx` e `GuiaColecao.jsx`). No alto, dentro do topo e depois das migalhas, em formato compacto (`ga-acima`); no meio da grade, depois do sexto salão, ou logo depois da lista quando ela tem até sete (`ga-fim`); e mais abaixo, depois do décimo oitavo salão, ou antes das perguntas frequentes quando a lista tem até dezenove (`ga-entre`). A regra está em `lugaresNaLista(saloes)`. `Publicidade` ganhou `compacto` e `vez` (0, 1 e 2): com mais de um anúncio no ar, cada lugar mostra um; com um só, ele se repete. A contagem segue uma por pessoa, anúncio e dia. Sem migração.
- 5.133.4: a tira presa da página do salão, só até 640 px de largura (`Publicidade` com `grudar`, usado em `PaginaDoLugar.jsx`). Um `IntersectionObserver` no espaço do alto liga a tira (`.ga-grudado.on`, 50 px, `position: fixed` logo abaixo de `.ld-nav`, cuja altura é medida) quando ele rola para cima da tela e desliga quando volta. Sai por `Portal`, com `data-sem-convite`. O X fecha para a visita (`sessionStorage`, chave `mimo-anuncio-fechado`). É o mesmo anúncio do alto: não conta outra visualização; o toque conta clique. A barra "Quero marcar aqui" segue embaixo. Mudança no guia: publica com a opção 2 (a rápida não regenera as páginas do guia). Sem migração.
- 5.133.5: a tira presa ficou sem o botão de fechar (saíram o X, o estado `fechada` e a chave `mimo-anuncio-fechado` do `sessionStorage`). Ela aparece sempre que o espaço do alto sai da tela. Sem migração; publica com a opção 2.
- 5.133.6: destaque e tira nas páginas de lista. `CartaoAnuncio` passa a ter `formato` (`faixa`, `compacto`, `mini`) no lugar de `compacto`; o `mini` é escolhido por `useCelular()` (`matchMedia` até 640 px), não mais por regra de mídia, e a prévia da Plataforma usa o mesmo componente. O cartão tem contorno em degradê (rosa ao roxo), fundo rosado, selo "Publicidade" escuro, título em negrito e botão maior com o texto também no celular. `TiraAnuncio` é a tira presa, agora com fundo em degradê cheio e botão "Ver"; `grudar` aceita `topo` (página do salão, abaixo do menu) e `base` (cidade, categoria e coleções: flutua embaixo, porque no alto dessas páginas já ficam presos a busca e os bairros). Sem migração; publica com a opção 2.
- 5.133.7: tamanhos. `mini` (celular) vira grade de quatro linhas com `.ga-corpo` em `display: contents`: selo, foto de 104 px com título (até 3 linhas) e texto (até 2) ao lado, e botão na largura toda; cerca de 246 px de altura. `compacto` com foto de 128 px e título de 1,55rem; `faixa` com foto em 40% da largura, altura mínima de 250 px e título de 1,9rem. `.ga-tira` com 84 px, foto de 62 px e título em duas linhas. `contarAnuncio` deixa de usar `supabase.rpc` e manda por `fetch` com `keepalive: true`, como `registrarEvento`: o toque abre outra aba e, no celular, o pedido sem `keepalive` podia ser largado antes de chegar ao banco. Sem migração; publica com a opção 2.

## Evolução 5.134.0: anúncio em tela cheia na página do salão (migração 445)

- `components/guia/AvisoAnuncio.jsx`: `AvisoAnuncio` (a folha, reaproveitando `.gd-folha-fundo`/`.gd-folha`) e `useAvisoAnuncio({ salao, cidade, categoria })`, usado em `GuiaLugar.jsx` no mesmo `onClickCapture` do convite do Instagram. `aoClicar` devolve `true` quando segurou o toque; o convite só é consultado quando ele devolve `false`.
- Dois momentos, cada um uma vez por visita (marca em `sessionStorage`, chave `mimo-anuncio-aviso`; sem armazenamento, não mostra): `contato` (toque em qualquer saída de `SAIDAS`, agora exportado de `SigaInstagram.jsx` junto com `tipoDaSaida` e `tamanho`) e `saida` (`mouseout` pelo alto da janela; não existe no celular).
- A folha tem dois botões sempre à vista: o do anúncio (abre em outra aba, `rel="sponsored nofollow noopener noreferrer"`) e o que segue o caminho da pessoa (o link de verdade, ou a ação do botão `data-saida`). Depois do toque no anúncio a folha troca para "Agora é só chamar…", com o botão do caminho; a troca espera o clique terminar (`setTimeout 0`).
- Ligar e desligar: `config_publica`, chave `guia_anuncio_avisos`, JSON `{ contato, saida }` (`lerAvisos`; sem a chave, os dois desligados). As chaves ficam no alto de Plataforma › Guia › Publicidade, com confirmação ao ligar. `useConviteAntes` ganhou `semToque` e `semSaida`: o aviso só cala o convite quando está ligado **e** há anúncio no ar para a página.
- Migração 445: `guia_anuncios_vistos` ganha `viu_aviso` e `clique_origem`; `guia_anuncio_contar(anuncio_, o_que, pagina_, origem_)` aceita `o_que = 'aviso'` e grava a origem do primeiro clique do dia (`alto`, `lista`, `tira`, `aviso_contato`, `aviso_saida`; outra coisa fica sem origem). A assinatura de três parâmetros é removida antes (o PostgREST não escolhe entre duas). `plataforma_guia_anuncios` devolve `avisos`, `cliques_aviso` e `cliques_tira`.
- Ordem de publicação: a migração entra antes do site (a opção 2 já faz nessa ordem). Página antiga em cache chamando com três parâmetros continua funcionando, porque `origem_` tem padrão.
- `ensaio_publicidade_no_guia.sql` passou a usar o dia de São Paulo em vez de `current_date` (falhava entre 21h e meia-noite de Brasília, quando o relógio do banco já virou o dia).
- 5.134.1: o aviso de contato deixa de ter dois botões e ganha contagem (`SEGUNDOS_DO_AVISO = 5`): cabeçalho `.ga-aviso-indo` com o número, o destino (`INDO[tipo]`), a frase dos anunciantes, o "Ir agora" (o link de verdade, aba nova) e a barra que esvazia. No zero, `window.location.assign(destino.href)`: mesma aba, porque depois de 5 s o navegador não abre aba nova sem toque. A contagem espera com a página em segundo plano (`document.hidden`) e para quando a pessoa toca no anúncio (a tela troca para a fase `viu`, com o botão do salão). O X fecha sem levar a lugar nenhum. O aviso de contato passa a valer só para links: o botão Compartilhar (`data-saida`) segue direto. O aviso de saída não mudou.
- 5.134.2: (a) a foto do aviso no celular deixa de ser cortada: a caixa toma a proporção da foto (`--ga-razao`, medida no `onLoad`), com teto de `32dvh` e `object-fit: contain`; quando sobra lado, o fundo é a própria foto desfocada (`--ga-foto` no `::before`). No computador segue `cover`, na coluna da esquerda. A prévia da Plataforma usa a mesma regra do celular. (b) `guia_anuncio_avisos` ganha `repetir`: `sempre` (padrão, e o que vale para quem já tinha gravado só `contato`/`saida`), `salao` ou `visita`. `avisoJaVisto(tipo, repetir)` e `marcarAviso(tipo)` guardam em `sessionStorage` a marca do tipo e a do tipo na página (`tipo@caminho`). Em `sempre`, a saída ainda aparece só uma vez por página aberta (`saiu`, um `ref`). Escolha em Plataforma › Guia › Publicidade (`REPETIR`).
- 5.134.3: a foto pequena do celular sem corte. `Foto` (em `Publicidade.jsx`) mede a foto e dá à caixa a proporção dela, limitada a 0,72–1,6, com a área parecida com a do quadrado antigo: `mini` com base 104 (132×82 para foto deitada, 96×113 para foto em pé) e a tira com base 58 e teto de 58 de altura. `object-fit: contain`, com a própria foto desfocada onde sobra (`.ga-foto-inteira`). `faixa` e `compacto` (computador) seguem com `cover`.

## Evolução 5.135.0: bot do WhatsApp dos anúncios do guia (migração 446)

- Migração 446: `anuncios_bot_config` (uma linha: `ligado`, `nome`, `numero`, `instancia` = `mimo-anuncios`, `numero_avisos`, `provedor`, `modelo`, `orientacao`, `silencio_min`, `teto_dia`); `guia_anuncios` ganha `bot_ligado`, `bot_frase` e `bot_contexto`; `anuncios_bot_conversas` (uma por telefone, pela `guia_whats_chave`; `anuncio_id`, `teste`, `pausada`, `humano_ate`, `pediu_humano_em`, contador do dia) e `anuncios_bot_mensagens` (`de`: cliente, bot, equipe). Tudo com RLS e sem policy.
- `plataforma_guia_anuncio_salvar`: com `bot_ligado`, exige o número do bot, a frase (8 letras normalizadas ou mais, sem conter nem estar contida na frase de outro anúncio com bot) e o contexto (20 a 6000); monta o link com `anuncios_bot_link(numero, frase)` (wa.me com a frase codificada). `plataforma_anuncios_bot_salvar` refaz o link dos anúncios quando o número muda. O link é lido pela página em tempo de execução (`guia_anuncios_da_pagina`), então vale na hora.
- Só `service_role`: `anuncios_bot_entrada(tel_, texto_, nome_, teste_, anuncio_)` acha ou abre a conversa, descobre o anúncio (o do simulador; senão a frase contida no texto, pela `anuncios_bot_norma`; senão o único anúncio com bot no ar), grava a mensagem e devolve config, conversa (`primeira`, `calada`, `teto`, `pediu_humano`), anúncio com contexto, ofertas no ar e as últimas 24 mensagens. `anuncios_bot_saida` grava a resposta, conta e diz se avisa a equipe (uma vez a cada 12 h). `anuncios_bot_fromme` separa o eco do próprio bot (mesmo texto em 5 min) de alguém da equipe no celular do chip (grava como equipe e cala o bot por `silencio_min`). `anuncios_bot_equipe_mensagem`, `anuncios_bot_apagar`.
- Plataforma (`eh_plataforma`): `plataforma_anuncios_bot()` (config, números, anúncios com bot, 120 conversas), `_conversa(id)`, `_salvar(dados)`, `_pausar(id, pausada)` (devolver ao bot limpa `humano_ate`), `_apagar(id)`. `plataforma_guia_anuncios` devolve os campos do bot e `conversas`.
- `_shared/anuncios_bot.ts`: `atenderAnuncio(deps, entrada, { teste, anuncio })`. Sem IA: bot desligado, conversa calada, teto, "apagar meus dados", resposta de reserva quando a IA falha (e a equipe assume). Com IA (`iaJsonDe`, esquema `{ resposta, nome, quer_humano }`): sistema = orientação geral + A OFERTA do anúncio identificado; sem anúncio identificado, lista só os títulos no ar e manda perguntar qual. O aviso à equipe sai pela instância do bot para `numero_avisos`.
- `whatsapp-webhook`: reconhece a instância de `anuncios_bot_config` antes da comercial, nas recebidas (responde em bolhas) e nas próprias (`fromMe`). `comercial/index.ts`: com `canal: 'anuncios'`, as ações `estado`, `conectar`, `desconectar`, `simular` (com `anuncio`), `reiniciar` e `enviar` valem para o bot.
- Tela: `Anuncios.jsx` ganha as partes Anúncios | Bot do WhatsApp e, no formulário, "Para onde o botão leva" (link ou bot, com frase sugerida por `fraseSugerida(titulo)` e o campo de contexto). `BotDosAnuncios.jsx`: Conversas, Número, Como ela atende, Testar. Demo em `lib/demoAnunciosBot.js`.
- Publicação: B (446), 9 (as duas funções) e 2 (site). Depois: cadastrar o número, conectar o chip, ligar o bot, marcar o anúncio.

## Evolução 5.136.0: trava de acesso do salão, pela Plataforma (migração 447)

- `salons.travado_em`, `travado_recado` (até 400), `travado_por`; histórico em `salao_travas` (`travou`/`destravou`).
- `acesso_do_salao_real(salao)` é o corpo antigo da `acesso_do_salao_cru`, sem mudança. A nova `acesso_do_salao_cru` põe a trava por cima: `fase = 'leitura'`, `fase_real`, `travado`, `travado_em`, `travado_recado`. `acesso_do_salao` tira esses campos para quem não é do salão (a página pública vê só `leitura`). `fase_de_cobranca` lê a fase de verdade.
- Como a fase vira `leitura`, o link para de receber agendamento pelo que já existia (`zz_modo_leitura` e as páginas públicas).
- `barrar_salao_travado()` (gatilho `zz_salao_travado`, antes de insert, update e delete) em 29 tabelas: appointments, appointment_services, services, categorias_de_servico, capas_de_categoria, professionals, professional_hours, professional_blocks, professional_services, servicos_juntos, business_hours, feriados_locais, salao_clientes, salon_members, comandas, comanda_itens, caixa_movimentos, promocoes, recados, retornos_config, parcerias, vinculos, assistentes, assistente_nao_responder, bot_pausas, contas_de_recebimento, sinal_contas, reviews e salons. O argumento diz por onde achar o salão da linha. Recusa só quando `auth.uid()` é da equipe do salão (`eh_equipe_do_salao`: dona, `salon_members`, profissional); passam o que roda sem usuária, a Plataforma e a cliente. Em `salons`, só as colunas de cadastro e regras ficam travadas (lista `cadastro` na função); assinatura, aceites e dados de quem paga mudam em outras colunas. Erro: `MIMO_TRAVADO: …`.
- De fora, de propósito: `assinaturas`, `cobrancas_mimo`, `pagadores`, `aceites`, `acessos_painel`, `notifications`, caixas de mensagem. Limite conhecido: o que passa por função Edge com a chave de serviço não é barrado.
- Plataforma: `plataforma_salao_travar(salao_, recado_)`, `plataforma_salao_destravar(salao_)`, `plataforma_travas(salao_)` (os travados agora e, com o salão, o histórico). `components/plataforma/TravaDoSalao.jsx`: `useTravas`, `SeloTravado`, `BotaoDaTrava` (na lista, para vencidos e travados) e `TravaNaFicha`.
- Salão: `components/AcessoTravado.jsx` nos dois cascos (Admin e Pro). O aviso abre ao entrar (uma vez por visita, `sessionStorage`) e quando o cliente do banco solta `mimo-travado` (`lib/supabase.js` lê o corpo das respostas 4xx que não são GET; os 2 primeiros segundos de cada tela não contam). A faixa vai por Portal, presa embaixo. `avisoDoAcesso` devolve nulo com a trava; `AdminAssinatura` usa `fase_real`.
- Demo: `localStorage['mimo-demo-acesso'] = 'travado'`.
- 5.136.1 (migração 448): o bloqueio sai sozinho com o pagamento. Gatilho `zz_destravar_ao_pagar` em `cobrancas_mimo` (depois de insert ou de update de `status`): quando a cobrança vira `pago`, limpa a trava do salão e grava `destravou` no histórico, sem autor e com o recado "Liberado sozinho: o pagamento da mensalidade caiu.". Vale para o webhook (`cobranca_mimo_confirmar_interna`) e para a baixa da Plataforma (`plataforma_dar_baixa`). Cobrança que falha, expira ou é cancelada não libera. `plataforma_travas` passa a desempatar o histórico pelo id. Na tela do salão, `AcessoTravado` chama `recarregarAcesso` de minuto em minuto e quando a aba volta a ficar visível, então a faixa some sem recarregar a página.
- 5.137.0 (migração 449): o bloqueio deixa de ser "ver sem alterar". `AcessoTravado` passa a embrulhar o miolo dos dois cascos: bloqueado e fora de `/admin/assinatura`, monta só `.trava-tela` (Portal, `position: fixed`, `z-index: 2000`, fundo opaco, sem fechar; `Pagar a mensalidade` e `Sair da conta`; a equipe só tem sair) e o miolo nem é montado; em `/admin/assinatura`, monta a página com a tarja `.trava-tarja` (sair). O acesso é conferido para todo painel aberto, travado ou não: a cada 60 s, em `visibilitychange`, a cada troca de rota (no máximo uma vez a cada 15 s) e no evento `mimo-travado`, que `lib/supabase.js` solta quando uma resposta 4xx que não é GET traz `MIMO_TRAVADO`. Em modo mestre (a Plataforma dentro do painel), a tela ganha "Sou da equipe MIMO: entrar mesmo assim" (`sessionStorage['mimo-travado-equipe']`) e, lá dentro, uma tarja escura avisando. Migração 449: `barrar_salao_travado` deixa de liberar toda conta da Plataforma; passa quem não tem usuária e quem não é da equipe do salão, então a dona que também é da Plataforma é recusada e o suporte continua passando. Demo: `localStorage['mimo-demo-travou-agora'] = '1'` trava com o painel aberto.
- 5.137.1 (migração 450): `guia_anuncios.bot_contexto` até 40 mil letras (era 6 mil) e `anuncios_bot_config.orientacao` até 12 mil; os dois `check` e os dois limites das funções de salvar. `LIMITES.bot_contexto = 40000`. O contexto vai inteiro no `system` a cada mensagem; `CONTEXTO_LONGO = 15000` liga um aviso no formulário (o Groq gratuito tem teto de tokens por minuto baixo). Em Testar, quando `acao = 'reserva'`, aparece o motivo em palavras simples (`erroDaIa`).
- 5.137.2 (migração 451): `anuncios_bot_config.provedor` tem padrão `claude`, e a linha que ainda estava em `groq` sem modelo escolhido passa para `claude`. O modelo padrão é o de `MODELO_PADRAO.claude`; o campo Modelo troca. O aviso de contexto longo no formulário do anúncio só aparece com `provedor = 'groq'`.
- 5.137.3 (migração 452): a função `comercial`, no canal dos anúncios, devolve `canal: 'anuncios'` em toda resposta. `pede()` em `BotDosAnuncios.jsx` só faz `conectar`, `desconectar`, `simular`, `reiniciar` e `enviar` depois de ver esse sinal no `estado` (que só lê); sem ele, a conexão aparece como `sem_funcao` ("Falta a opção 9") e as ações param com a mensagem. Motivo: a função publicada antes da 5.135.0 ignora `canal` e agia sobre a assistente e o número comerciais (o teste respondia como a Lia). Textos da tela sem gênero para o nome de quem atende; migração 452 troca as duas frases no feminino da orientação padrão, se ainda estiverem lá. Demo: `localStorage['mimo-demo-funcao-velha'] = '1'`.
- 5.138.0: `guia_anuncio_avisos` ganha `segundos` (um de `SEGUNDOS_DO_AVISO = [3, 5, 8, 10, 15]`; fora disso ou sem a chave, `SEGUNDOS_PADRAO = 5`). `AvisoAnuncio` recebe `segundos` (a contagem e a duração da barra). Em Plataforma › Guia › Publicidade, a linha "Quantos segundos fica na tela"; `mudarOpcao(chave, valor)` grava `repetir` e `segundos`. Sem migração; como é página do guia, publica com a opção 2.
