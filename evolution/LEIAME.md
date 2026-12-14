# Subir a Evolution numa EC2 Ubuntu

Do zero até o lembrete saindo sozinho. Uns 40 minutos, e a maior parte
é esperar download.

---

## 0. Antes de tocar no servidor

Duas coisas fora dele.

### O chip

Compre um **pré-pago dedicado**. Nunca o número comercial de ninguém —
se der ban, você perde o chip, não a agenda de uma profissional.

E **esquente o número por uns 3 dias antes**: use como WhatsApp normal
no celular, converse com gente de verdade, mande e receba áudio, entre
num grupo. Número que nasce mandando mensagem para desconhecido é
exatamente o padrão que a Meta caça. Esse passo é chato e é o que mais
importa.

### O domínio

O Supabase precisa alcançar a sua Evolution, e por HTTPS — senão a
chave de API viaja em texto puro pela internet.

Tem domínio? Crie um registro **A** apontando para o IP público da EC2
(ex.: `wa.seudominio.com.br` → `18.230.x.x`).

> **Aloque um Elastic IP antes.** O IP público de uma EC2 muda toda vez
> que a instância é parada e ligada de novo — e aí o domínio aponta para
> o vazio, o certificado quebra e o Supabase não alcança mais a
> Evolution. Elastic IP anexado à instância é gratuito e resolve isso
> para sempre. EC2 → Elastic IPs → Allocate → Associate.

Não tem? [duckdns.org](https://duckdns.org) dá um de graça em dois
minutos, e funciona com Let's Encrypt.

---

## 1. Abrir as portas no Security Group

**Esta é a etapa que todo mundo esquece.** É no console da AWS, não na
máquina: EC2 → sua instância → Security → Security groups → Inbound
rules → Edit.

| Tipo | Porta | Origem | Para quê |
| --- | --- | --- | --- |
| SSH | 22 | **Meu IP** | você entrar |
| HTTP | 80 | 0.0.0.0/0 | Let's Encrypt validar o certificado |
| HTTPS | 443 | 0.0.0.0/0 | o Supabase falar com a Evolution |

A porta **8080 fica fechada**. Ninguém fala com a Evolution direto — só
o Caddy, por dentro do Docker.

> As Edge Functions do Supabase não saem de um IP fixo, então não dá
> para restringir a origem do 443. Quem protege é a chave de API.

---

## 2. O caminho curto: um script só

Se preferir não digitar nada, o `bootstrap.sh` faz os passos 2 e 3
inteiros — Docker, swap, chaves, stack no ar — e no fim imprime tudo
que você precisa colar no Supabase:

```bash
git clone https://github.com/tedescosoftwares/agenda-mel.git
cd agenda-mel/evolution
./bootstrap.sh
```

Ele pergunta só o domínio e o e-mail; as chaves ele gera sozinho. Se
algo falhar, ele mesmo imprime os logs e aponta os suspeitos.

Pode rodar de novo à vontade: o que já está feito é pulado.

O resto desta página é o mesmo caminho na mão, para quando você quiser
entender ou consertar alguma coisa.

---

## 3. Instalar o Docker (na mão)

Entre na máquina (`ssh -i sua-chave.pem ubuntu@SEU_IP`) e rode:

```bash
sudo apt update && sudo apt upgrade -y

# repositório oficial — o docker.io do Ubuntu vem velho
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg \
  | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
sudo chmod a+r /etc/apt/keyrings/docker.gpg

echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] \
https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo $VERSION_CODENAME) stable" \
  | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io \
  docker-buildx-plugin docker-compose-plugin

# usar docker sem sudo
sudo usermod -aG docker $USER
newgrp docker

docker --version && docker compose version
```

Se a instância for `t2.micro` / `t3.micro` (1 GB de RAM), crie swap —
o Postgres e a Evolution juntos apertam:

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

---

## 4. Subir a Evolution

```bash
git clone https://github.com/tedescosoftwares/agenda-mel.git
cd agenda-mel/evolution

cp .env.exemplo .env
nano .env        # preencha DOMINIO, EMAIL, API_KEY, POSTGRES_SENHA
```

Gere a chave com `openssl rand -hex 32` — não invente na mão.

```bash
docker compose up -d
docker compose logs -f evolution
```

Espere aparecer que o servidor subiu, e saia com `Ctrl+C`.

Teste:

```bash
curl https://SEU_DOMINIO/
```

Respondeu JSON com a versão? Está no ar, com HTTPS.

> **Deu erro de variável faltando?** Os nomes das variáveis da Evolution
> mudaram entre versões. O log diz qual falta — confira contra a
> documentação da versão que subiu e ajuste o `docker-compose.yml`.
> Quando estiver funcionando, troque `:latest` pela versão exata que o
> `docker compose images` mostra, para não quebrar num deploy futuro.

---

## 5. Conectar o WhatsApp

Abra **`https://SEU_DOMINIO/manager`** no navegador. Entre com a
`API_KEY`.

1. **Create instance** → nome `espaco-mel` (o mesmo que vai no banco)
2. Aparece o QR code na tela
3. No celular do chip: WhatsApp → **Aparelhos conectados** → Conectar

A instância fica verde. O número **continua funcionando no celular** —
ela é um aparelho vinculado a mais, como o WhatsApp Web.

---

## 6. Apontar o webhook para o app

Ainda no Manager, na instância → **Webhook**. Ou por linha de comando:

```bash
curl -X POST https://SEU_DOMINIO/webhook/set/espaco-mel \
  -H 'Content-Type: application/json' \
  -H 'apikey: SUA_API_KEY' \
  -d '{
    "webhook": {
      "enabled": true,
      "url": "https://SEU-PROJETO.supabase.co/functions/v1/whatsapp-webhook?token=SEGREDO_DA_URL",
      "byEvents": false,
      "base64": false,
      "events": ["MESSAGES_UPSERT", "MESSAGES_UPDATE"]
    }
  }'
```

Invente o `SEGREDO_DA_URL` (outro `openssl rand -hex 32`). É ele que
impede qualquer um de postar no seu webhook fingindo ser o WhatsApp — a
Evolution não assina os eventos como a Meta faz.

---

## 7. Ligar no Agenda Mel

**Publique as funções** (da sua máquina, onde está o repo):

```bash
# de dentro de ~/agenda-mel
./supabase/publicar.sh

supabase secrets set \
  EVOLUTION_URL=https://SEU_DOMINIO \
  EVOLUTION_API_KEY=SUA_API_KEY \
  EVOLUTION_WEBHOOK_TOKEN=SEGREDO_DA_URL
```

O `--no-verify-jwt` no webhook é obrigatório: quem chama é o WhatsApp,
que não tem JWT do Supabase. A função se protege pelo segredo da URL.

**Troque o canal do salão** (SQL Editor do Supabase):

```sql
update public.whatsapp_channels
set canal = 'evolution',
    identificador = 'espaco-mel',
    numero_exibicao = '+55 13 99999-0000'
where salon_id = (select id from public.salons where slug = 'espaco-mel');
```

**Faça a fila andar** — o bloco comentado no fim de
`supabase/024_resposta_whatsapp.sql` liga o `pg_cron` de minuto em
minuto. Enquanto não ligar, chame na mão:

```bash
curl -X POST https://SEU-PROJETO.supabase.co/functions/v1/enviar-whatsapp \
  -H "Authorization: Bearer SUA_SERVICE_ROLE_KEY"
```

---

## 8. O teste que prova tudo

Com o seu celular pessoal como cliente:

1. Entre no app como `cliente@exemplo.com`, ponha o **seu número** no
   perfil e marque um horário para amanhã.
2. Rode `select public.enviar_lembretes();` no SQL Editor.
3. Dispare a fila (curl acima, ou espere o cron).
4. **A mensagem chega no seu WhatsApp.**
5. Responda **1**.
6. Volte ao app: o agendamento está **confirmado** — e chegou a
   confirmação de volta no WhatsApp.

Fechou o ciclo. Se responder **2**, cancela e a vaga já é oferecida
para quem estiver na fila de espera.

---

## 9. Onde o bot pensa: a decisão, com os números

**Decidido: API do Groq, modelo `openai/gpt-oss-20b`.** O modelo local ficou
montado e funciona, mas está desligado. Isto aqui é o registro de por quê, para
ninguém refazer a investigação daqui a seis meses.

A prova foi a mesma nos quatro: as dez frases do `bancada-ia.sh`, o mesmo
prompt, o mesmo esquema, o mesmo gabarito.

| Onde | Modelo | Acertos | Tempo por mensagem |
|---|---|---|---|
| VPS (t3.large, 1 núcleo físico) | `qwen3:4b-instruct` | 9/10 | ~20.000 ms |
| VPS | `qwen3:1.7b` | 4/10 | ~10.000 ms |
| Groq | `qwen/qwen3.6-27b` | 3/3 | ~1.400 ms |
| **Groq** | **`openai/gpt-oss-20b`** | **10/10** | **375 ms** |

Cinquenta vezes mais rápido que a melhor opção local, e de graça no volume
deste projeto.

O que o caminho ensinou, e vale para qualquer troca de modelo:

- **Modelo de raciocínio é armadilha para classificar.** `qwen3:4b` e
  `gpt-oss` pensam antes de responder e esse pensamento sai do mesmo
  orçamento de tokens. No primeiro teste foram 168 s para não terminar uma
  frase. Use a variante `-instruct`, ou `reasoning_effort: low`, e deixe
  folga no `max_tokens`.
- **Velocidade local acompanha núcleo FÍSICO, não vCPU.** A `t3.large` tem
  2 vCPU mas 1 núcleo. Nenhum ajuste conserta isso.
- **Modelo menor não é só mais rápido, é mais burro.** O `1.7b` ganhou
  metade do tempo e perdeu metade dos acertos, inventando serviço e horário
  que ninguém falou.
- **`max_tokens` é reserva, não teto.** O Groq desconta o número inteiro da
  cota por minuto mesmo que o modelo escreva 30 tokens.
- **Nome de modelo no código tem prazo de validade.** O `llama-3.1-8b-instant`
  que eu tinha fixado já não existia. A lista vem de `GET /v1/models`.
- **Grátis não é tudo igual.** O Gemini gratuito treina com o que recebe e
  admite revisor humano; o termo pede para não enviar dado pessoal. Mensagem
  de cliente tem nome e telefone. O Groq não treina nem no plano grátis.

### O que sobrou montado

A rota `/ia` no Caddy, o container do Ollama atrás do profile e os scripts
continuam no lugar. Trazer o modelo para dentro de novo é `docker compose
--profile ia up -d`. Vale se um dia o requisito virar "nada sai da máquina",
ou se a conta do Groq mudar de regra.

Enquanto isso, desligue e devolva a RAM:

```bash
docker compose --profile ia down
```

## 10. Rodar um modelo de linguagem na própria máquina (opcional)

Isto é **opcional** e só faz sentido se você quiser que a cliente escreva
solto no WhatsApp ("dá pra quinta de tarde?") em vez de responder um menu
numérico. O menu numérico não usa modelo nenhum e não precisa de nada disto.

### O que realmente limita

Quase todo mundo acha que o problema é disco. Não é.

| Recurso | Papel | Dá para aumentar? |
|---|---|---|
| **Disco** | guarda o arquivo do modelo | sim, fácil e barato — `./crescer-disco.sh` |
| **RAM** | o modelo inteiro fica carregado nela enquanto responde | só trocando o tipo da instância |
| **CPU** | é ela que gera o texto, token por token | só trocando o tipo da instância |

Se faltar disco, o download falha. Se faltar RAM, o kernel mata a Evolution
e o WhatsApp cai junto. Swap não substitui RAM aqui: evita o processo morrer,
mas a resposta passa de segundos para minutos.

### Quanto a máquina precisa ter

A Evolution, o Postgres e o Redis já consomem uns 1,2 GB em regime. O que
sobra é o que o modelo tem para trabalhar.

| RAM total | Modelo que cabe | Como costuma se sair |
|---|---|---|
| 1 – 2 GB | nenhum | nem tente |
| 4 GB | `qwen3:1.7b` | entende frase simples, erra com frequência |
| 8 GB | `qwen3:4b` | é o primeiro tamanho que atende cliente decentemente |
| 16 GB | `qwen3:8b` | bom, mas aí a conta da AWS já passou do custo da API |

Disco: aqui a surpresa. O arquivo do modelo é a parte pequena — a imagem do
Ollama passa de **10 GB** descompactada, porque traz as bibliotecas de CUDA,
ROCm e MLX para acelerar em GPU. Numa VPS sem placa de vídeo nada disso roda,
mas vai para o disco do mesmo jeito, e não existe tag só-CPU publicada (as
variantes são a padrão, 3,4 GB comprimidos com CUDA, e a `-rocm`, 1,4 GB para
GPU AMD).

| Item | Disco |
|---|---|
| Imagem do Ollama | ~12 GB |
| Modelo `qwen3:4b` | ~3 GB |
| Swap de 4 GB | 4 GB |
| Folga | 2 GB |
| **Total livre necessário** | **~20 GB** |

O `subir-ia.sh` faz essa conta e recusa antes de baixar, em vez de encher o
disco no meio do download.

### O que decide a velocidade: núcleo físico, não vCPU

Gerar texto é sequencial — cada palavra depende da anterior — então a
velocidade acompanha os núcleos **físicos** e a banda de memória, não a
contagem de vCPU.

Uma `t3.large` mostra 2 vCPU, mas é **1 núcleo físico com 2 threads**. O
llama.cpp, que roda por baixo do Ollama, usa uma thread por núcleo físico de
propósito: as duas threads do mesmo núcleo disputam o mesmo caminho até a RAM
e quase não somam. Por isso o `docker stats` mostra ~104% de CPU e parece que
metade da máquina está de férias.

| Instância | vCPU | Núcleos físicos | Velocidade relativa |
|---|---|---|---|
| `t3.large` | 2 | 1 | referência |
| `c7i.xlarge` | 4 | 2 | ~2x |
| `c7i.2xlarge` | 8 | 4 | ~4x |

Antes de gastar com máquina maior, meça as duas coisas de graça:

```bash
./bancada-ia.sh qwen3:1.7b     # modelo menor, ~2x mais rápido
IA_THREADS=2 ./bancada-ia.sh   # força as 2 threads e compara o tempo médio
```

### Instância burstable: o que muda na prática

`t2`, `t3`, `t3a` e `t4g` são burstable. Elas usam 100% da CPU quando precisam,
mas só sustentam uma média menor: acima dela a AWS gasta um saldo de créditos,
e se o saldo zerar ela te segura no baseline e tudo fica lento.

Isso assusta mais do que deveria. O modelo **só** usa CPU nos segundos em que
está escrevendo a resposta; parado, é 0%, e depois de 10 minutos sem uso ele
nem fica carregado na memória.

A conta numa `t3.large` (36 créditos por hora, 2 vCPU, banco de até 864):

| | |
|---|---|
| Uma resposta de 5 s | custa ~0,17 crédito |
| Sustentável, sem o saldo cair | ~200 respostas por hora |
| Um salão com 100 mensagens por dia | usa uns 2% disso |

Onde morde de verdade é teste em rajada ou várias clientes escrevendo ao mesmo
tempo. As T3 já vêm em **Unlimited** de fábrica, que cobra por hora excedente
em vez de limitar — confira em Actions → Instance settings → Change credit
specification. Se quiser CPU cheia sem crédito nenhum para acompanhar, o
equivalente x86 é `m7i`/`c7i` (`m7g`/`c7g` são ARM e não servem para um disco
x86 já instalado).

### Passo a passo

**1. Aumentar o disco, se precisar.** No console da AWS: EC2 → Volumes →
marque o volume → Actions → Modify volume → troque o Size → Modify. Espere o
State voltar de `optimizing` para `in-use`. Depois, na máquina:

```bash
cd agenda-mel/evolution && git pull
./crescer-disco.sh
```

**2. Trocar a instância, se precisar de RAM.** Não faça na mão. Rode antes:

```bash
./trocar-de-maquina.sh antes
```

Ele anota IP, tipo, RAM e disco, confere a arquitetura (uma máquina x86 não
vira Graviton trocando o tipo — o disco não dá boot) e imprime o passo a passo
já com os números desta máquina.

O que mais quebra nessa troca é o IP: **parar a instância troca o IP público
se você não tiver Elastic IP**, e o seu domínio aponta para ele. Sem domínio
resolvendo, o certificado não renova, o webhook do Supabase para de chegar e o
WhatsApp cai. Aloque um Elastic IP antes (é grátis enquanto associado a uma
instância ligada).

Depois que a máquina voltar:

```bash
./trocar-de-maquina.sh depois
```

Compara com o retrato, avisa se o IP mudou (com o comando do DuckDNS pronto),
sobe os containers e roda o diagnóstico.

**3. Subir o modelo.**

```bash
./subir-ia.sh
```

Ele mede a máquina, recusa subir se não couber, escolhe o modelo, gera o
`IA_TOKEN`, sobe o container e baixa o modelo. O container fica atrás de um
profile do Compose, ou seja: `docker compose up -d` normal **não** sobe o
modelo. Só `docker compose --profile ia up -d`.

**Detalhe que muda tudo: desligue o "pensamento".** O Qwen3 é um modelo de
raciocínio e vem com isso ligado de fábrica — antes de responder, ele escreve
centenas de tokens de monólogo interno. Numa CPU de 2 núcleos isso transforma
uma resposta de 5 segundos em vários minutos. Toda chamada tem que mandar
`"think": false` no corpo do JSON. Os scripts daqui já mandam; se você escrever
outro cliente, não esqueça. Em modelo que não pensa, o campo é ignorado.

**4. Ver se ele serve.**

```bash
./bancada-ia.sh
```

Manda dez frases que uma cliente escreveria de verdade, com abreviação e sem
acento, e mostra um placar. Este é o número que decide, não benchmark de
internet. Abaixo de 8/10 ou acima de 6 segundos por resposta, não use.

### Comparar com API, com a mesma prova

Escolher entre máquina própria e API por intuição é como escolher por
propaganda. A bancada roda as mesmas dez frases, o mesmo gabarito e o mesmo
prompt nos dois:

```bash
./bancada-ia.sh                     # o modelo local
./bancada-ia.sh groq                # a API do Groq
```

Para o segundo, pegue uma chave grátis em console.groq.com (sem cartão) e
ponha `GROQ_API_KEY=gsk_...` no `.env`.

Por que Groq e não Gemini na comparação gratuita:

| | Groq | Gemini gratuito |
|---|---|---|
| Requisições por dia | 14.400 | ~1.000 |
| Treina com o que você manda | não | **sim** |
| Revisor humano pode ler | não | **sim** |

O termo do Gemini gratuito diz, com essas palavras, para não enviar informação
pessoal. Mensagem de cliente tem nome, telefone e horário — é dado pessoal, e
com LGPD no meio isso decide a questão para produção. Para brincar com frases
inventadas, tudo bem.

### Como o Supabase fala com ele

Pela mesma porta 443 do Caddy, com token:

```
POST https://SEU-DOMINIO/ia/api/chat
Authorization: Bearer <IA_TOKEN do .env>
```

A porta 11434 do Ollama **não** é publicada, de propósito: o Ollama não tem
autenticação nenhuma, quem alcança a porta manda o que quiser na sua máquina.

### Desligar e devolver a RAM

```bash
docker compose --profile ia down
```

O modelo baixado fica no volume `ollama_modelos`, então subir de novo é rápido.
Para apagar de vez: `docker volume rm evolution_ollama_modelos`.

## Manutenção

```bash
docker compose logs -f evolution     # ver o que está acontecendo
docker compose restart evolution     # sessão travada
docker compose pull && docker compose up -d   # atualizar
```

**Se a sessão cair** (acontece: atualização do WhatsApp, reinício), a
instância fica vermelha no Manager e é só escanear o QR de novo. As
mensagens não se perdem — voltam para a fila e saem quando reconectar.

**O celular do chip precisa entrar na internet de vez em quando.** O
WhatsApp desconecta os aparelhos vinculados se o aparelho principal
ficar umas duas semanas offline. Não deixe o chip na gaveta.

---

## Conferir a saúde pelo banco

```sql
-- o que está esperando, o que falhou
select status, count(*), max(erro) as ultimo_erro
from public.message_outbox
group by status;

-- as últimas respostas das clientes
select recebido_em, telefone, texto, acao
from public.whatsapp_inbox
order by recebido_em desc
limit 20;
```

## Atualizar o banco sem colar SQL (080)

O `.bat` tem a opção **B**: roda `supabase/aplicar.sh` na VPS, que aplica só
as migrações que ainda não rodaram (o banco anota em `migracoes_aplicadas`).
Cada uma roda numa transação só (deu erro, nada fica), menos as que trazem
`-- aplicar: sem-transacao` nas primeiras linhas (3.38.4, a 185): essas rodam
comando a comando, para uma carga longa não segurar as tabelas do site até o fim;
se pararem no meio, rodar de novo continua de onde parou. O que a migração avisa
(o andamento de uma carga, por exemplo) aparece na tela.
A opção **2** (publicar o site) também atualiza o banco antes do build.

Uma vez só, na primeira vez, ele pede a conexão com o banco: no Supabase,
botão **Connect** → **Session pooler** → copie a URI, troque
`[YOUR-PASSWORD]` pela senha do banco. Fica em `evolution/.env` como
`SUPABASE_DB_URL`. Se você já tinha colado o `atualizacao_040_em_diante.sql`
no editor, diga até onde: `./supabase/aplicar.sh --ja-rodei 079`.


## Endereço próprio por salão (2.80): studiomel.mimo.com.vc

O salão escolhe o nome no onboarding, junto com o nome do salão (e
troca em Ajustes → Endereço do salão); não depende de ativar e só
pausa se a assinatura parar. Para isso
funcionar, uma vez só:

1. **Cloudflare → DNS**: registro `A`, nome `*`, conteúdo = IP desta
   máquina, mesmo modo de proxy dos registros `mimo.com.vc` e `pro`.
2. **Cloudflare → Meu perfil → Tokens de API → Criar token**, modelo
   "Editar DNS da zona", só na zona mimo.com.vc. Copie o token e, na VPS:
   `nano evolution/.env` → `CLOUDFLARE_API_TOKEN=...` (nunca cole em chat).
3. **Supabase → Authentication → URL Configuration → Redirect URLs**:
   adicione `https://*.mimo.com.vc/**`.
4. Rode a opção **2** do Conectar_MIMO_VPS.bat: o publicar-site.sh compila o
   Caddy com o plugin da Cloudflare (a primeira vez demora uns minutos) e
   o certificado curinga `*.mimo.com.vc` sai sozinho. Depois **B**
   (migrações 131 e 132) e **9** (a edge function pagina-publica mudou).

Conferir: `docker compose logs caddy --tail 30` deve mostrar o
certificado de `*.mimo.com.vc` obtido. Sem o token, o resto do site
segue normal e só os endereços por salão ficam sem certificado.


## Google Maps (2.82.1): o pino e a busca de endereço

Opcional. Sem a chave o app usa OpenStreetMap. Para ligar:

1. Google Cloud → APIs ativadas: **Maps JavaScript API** e **Geocoding API**.
2. Credenciais → chave de API restrita por **site** (`mimo.com.vc/*`,
   `pro.mimo.com.vc/*`, `*.mimo.com.vc/*`) e por **API** (só as duas acima).
3. Na VPS: `nano evolution/.env` → `VITE_GOOGLE_MAPS_KEY=...` (nunca cole em chat).
4. Opção **2** do bat: o build passa a usar o Google.

## A Mel (2.87 e 2.88)

- Migrações 139 e 140 (bat **B**): biblioteca de frases, catálogo de
  momentos, fatos do salão, feriados, datas comerciais, ações e conciliação.
- Edge Functions `mel` e `clima` (bat **9**).
- Na Plataforma, menu **Mel**: importe as frases por JSON. Sem frases a Mel
  continua falando só do tempo.
- O ramo do salão (barbearia, unhas, estética…) é deduzido das categorias;
  a dona pode fixar com `salao_definir_ramo`.

## Republicar sozinho (3.14): a Plataforma publica, o Google vê

O HTML estático e o sitemap (o que o robô do Google lê) são gerados por
`scripts/paginas-estaticas.mjs` a partir do banco. Até a 3.13 isso só
acontecia no `publicar-site.sh`: um artigo publicado na Plataforma, ou um
salão aprovado no guia, aparecia no site na hora, mas só entrava no sitemap
no próximo publicar.

Agora o banco tem `site_conteudo_versao()` (migração 164), um carimbo que
muda sempre que algo publicado muda. O script `republicar-se-mudou.sh`
compara com o carimbo da última geração e, se for outro, regenera as
páginas em segundos, sem build e sem mexer no Caddy:

```bash
cd ~/agenda-mel/evolution
./republicar-se-mudou.sh          # confere e regenera se mudou
./republicar-se-mudou.sh --cron   # instala no cron: de hora em hora, sozinho, e a cada minuto o "Publicar agora" (log em republicar.log)
./republicar-se-mudou.sh --forcar # regenera mesmo sem mudança
./republicar-se-mudou.sh --pedidos # só atende o "Publicar agora" da Plataforma, se houver pedido (é o que o cron roda a cada minuto)
```

**Publicar agora (3.41, migração 189).** O botão no topo do Guia, na
Plataforma, mostra o que se acumulou desde a última publicação e pede para
publicar já. O cron do minuto (`--pedidos`) pega o pedido em até um minuto,
regenera e registra; a tela acompanha até "no ar". A rodada da hora, o
`--forcar` e o build do `publicar-site.sh` também ficam registrados, e uma
trava deixa uma rodada por vez. Precisa da `GUIA_CHAVE_GERADOR` no `.env`
(a mesma do gerador). O `publicar-site.sh` liga o cron sozinho (3.42).

Se a janela do "Publicar agora" disser que o servidor não está conferindo,
rode `./republicar-se-mudou.sh --forcar` (publica na hora e mostra o erro,
se houver) e `./republicar-se-mudou.sh --cron`; o motivo de o cron do minuto
não conseguir conferir (sem a chave, chave errada, banco sem a migração) fica
no `republicar.log`, uma vez só.

Ele lê as mesmas chaves do `publicar-site.sh` (`VITE_SUPABASE_URL` e a
chave anon, no `.env` da Evolution ou da raiz) e precisa do `dist/` de um
publicar anterior. Quando o CÓDIGO muda (git pull), continua sendo o
`publicar-site.sh`.

## Publicação atômica (3.74.3): o site nunca aparece pela metade

Até a 3.74.2 o Caddy servia a pasta `dist` diretamente. O build (vite) esvazia
essa pasta, e a regeneração do guia apaga `/saloes` antes de regravar as 18 mil
páginas: por alguns minutos, qualquer página pedida nesse intervalo saía como a
casca do app (o `index.html` com noindex). O Google caiu nisso centenas de vezes
(Search Console: "excluída por noindex" em páginas indexáveis e em páginas de
bairro, que nunca levam noindex), e uma página já indexada, rastreada dentro de
uma janela dessas, sai do índice.

Agora o `dist` é só a oficina. O que vai ao ar é uma foto dele em
`../site/versoes/<carimbo>`, e `../site/atual`, um link que o Caddy serve
(`root * /srv/site/atual`; o docker-compose monta `../site`), passa a apontar
para a foto nova num único rename. Nenhum pedido vê o site pela metade. As
fotos usam hard links entre si (`rsync --link-dest`): o que não mudou não ocupa
disco de novo, e ficam guardadas as duas últimas. O `publicar-site.sh` e o
`republicar-se-mudou.sh` chamam isso sozinhos no fim; na mão:

```bash
cd ~/agenda-mel/evolution
./publicar-versao.sh            # põe no ar uma foto do dist de agora
./publicar-versao.sh --estado   # o que está no ar e as versões guardadas
./publicar-versao.sh --voltar   # volta para a versão anterior, em um segundo
```

Na primeira publicação depois da 3.74.3 o `docker compose up -d caddy` recria o
container (a montagem mudou de `../dist` para `../site`): alguns segundos fora
do ar, uma vez. Se `../site` tiver sido criada pelo Docker antes (dona root), o
script avisa e diz o `chown` a rodar.

## O guia para o Google (3.75): sitemap por cidade, 404 de verdade, listas mais leves

Quatro mudanças vindas do relatório de indexação do Search Console:

- **Sitemap por cidade.** `/sitemap.xml` virou um índice que aponta para
  `/sitemaps/site.xml` (a home, o produto, o blog), `/sitemaps/guia.xml` (o
  índice do guia e as regiões) e um `/sitemaps/guia-<cidade>.xml` por cidade
  (`scripts/sitemaps.mjs`). No Search Console, em Sitemaps, envie de novo o
  `sitemap.xml`: ele passa a listar cada parte com as URLs enviadas e as
  indexadas, e o relatório de Páginas filtra por parte (uma cidade de cada vez).
- **404 de verdade.** No Caddy, endereço de `/saloes/...` ou `/blog/...` sem
  página gerada (salão que saiu do ar, cidade com letra maiúscula, bairro
  escrito errado) responde 404 com o app, que mostra "página não encontrada";
  antes saía 200. A página de fotos do dono (`/saloes/<cidade>/<salão>/fotos/<token>`)
  é do app e fica de fora. O `publicar-site.sh` confere no fim: página que não
  existe → 404, `/saloes` → 200.
- **Lista grande em páginas.** Bairro ou horário com mais de 100 salões sai
  em `/bairro/<b>`, `/bairro/<b>/2`..., `/horario/cedo/2`,
  `/horario/noite/estetica/2` (3.75.1), cada uma com a sua canônica, 100
  salões e a navegação entre elas; a busca e o filtro da página procuram na
  lista inteira.
- **Listas sem o salão em noindex e horário pequeno em noindex.** O salão com
  página fina (pouco dado, que já ia ao ar sem indexar) aparece nas listas sem
  link rastreável: no HTML, só o nome; no site, o cartão abre a página pelo
  app. E a página de horário numa categoria com menos de 10 salões
  (`/horario/domingo/unhas`) vai ao ar com noindex, fora do sitemap.

O aviso ao Bing (IndexNow) lê as URLs das partes do índice e sai depois da
troca da versão no ar; o arquivo da chave vai na foto antes da troca.

## Bing na hora (3.21): IndexNow

O Google lê o sitemap e vem quando quer. O Bing (e o Yandex, o Seznam e o
Naver, que dividem o protocolo) aceita um aviso na hora, o IndexNow: uma
página que a Plataforma publicou entra na fila do Bing em minutos, não em
semanas, e o DuckDuckGo e o Ecosia, que bebem do índice do Bing, vêm junto.

Como funciona: `scripts/indexnow.mjs` compara o `dist/sitemap.xml` com o
último sitemap avisado (`evolution/indexnow-ultimo.xml`, fora do git) e manda
ao `api.indexnow.org` só as URLs novas, mudadas (`lastmod`) ou que sumiram, em
lotes de até 10.000. A chave que prova que o site é seu fica em `INDEXNOW_KEY`
no `.env` da Evolution, e o script regrava `dist/<chave>.txt` a cada rodada,
que é o que o Bing confere em `https://mimo.com.vc/<chave>.txt`. O
`republicar-se-mudou.sh` chama o script depois de regenerar as páginas (e, de
hora em hora, se um aviso anterior ficou pendente) e o `publicar-site.sh`
depois do build, conferindo no fim que a chave responde no ar.

Para ligar, uma vez:

```bash
cd ~/agenda-mel && git pull --ff-only
node scripts/indexnow.mjs --gerar-chave             # grava INDEXNOW_KEY no evolution/.env
cd evolution && ./republicar-se-mudou.sh --forcar   # regrava a chave no dist e avisa o Bing de todas as páginas
curl -s "https://mimo.com.vc/$(grep ^INDEXNOW_KEY= .env | cut -d= -f2).txt"; echo   # tem de devolver a chave
```

No Bing Webmaster Tools (bing.com/webmasters), com o site já cadastrado: em
**Sitemaps**, envie `https://mimo.com.vc/sitemap.xml` uma vez; em **IndexNow**,
os avisos aparecem em algumas horas. Para ver o que seria mandado sem mandar:
`node scripts/indexnow.mjs --simular` (na raiz do repositório; ele lê a chave
do `.env` sozinho); para avisar tudo de novo: `--tudo`. Na primeira vez o Bing
pode responder 403 enquanto confere a chave nova: o script espera meio minuto e
tenta de novo, e, se ainda assim falhar, o republicar da próxima hora repete
sozinho (o sitemap no ar fica diferente do último avisado até dar certo).
O Google não participa do IndexNow: lá continua o sitemap e o Search Console.

## O guia cidade a cidade, com cache (3.23, migração 171)

Com milhares de salões, o republicar não lê mais o guia inteiro numa consulta.
O gerador pede uma cidade por vez à função `guia_publicadas`, em fatias de
200 salões (a cidade grande inteira numa resposta passava dos 4 segundos que o
Supabase dá a uma consulta pública), só o que mudou desde a última rodada, e guarda cada cidade em
`~/agenda-mel/.cache/guia/<cidade>.json` (fora do git). Uma rodada sem novidade
lê alguns KB por cidade; uma vez por dia cada cidade vem inteira. Se o Supabase
falhar e houver cache, a rodada segue com o cache e avisa no log; sem cache, o
guia fica de fora da rodada, mas as páginas que já estão no ar continuam, e o
sitemap guarda as URLs delas.

O gerador também grava os dados do guia em `dist/dados/guia/` (um JSON por
cidade, por categoria, as coleções e um por salão). O site lê daí, pelo Caddy,
e só vai ao Supabase quando o arquivo não existe. É isso que mantém o guia no
plano gratuito: 5 GB de saída por mês.

```bash
cd ~/agenda-mel && node scripts/paginas-estaticas.mjs --refazer   # ignora o cache e lê tudo de novo
ls -la .cache/guia/                                                 # um arquivo por cidade, com a hora da última leitura
```

A função que entrega o guia ao gerador exige uma chave desde a 3.24 (migração
173), para ninguém queimar a saída do Supabase chamando as funções pesadas com
a chave pública do site. A chave nasce com a migração; leia no SQL Editor do
Supabase e ponha no `.env` da Evolution:

```sql
select valor from public.guia_segredos where nome = 'gerador';
```

```bash
cd ~/agenda-mel/evolution && nano .env      # GUIA_CHAVE_GERADOR=<o valor>
./republicar-se-mudou.sh --forcar
```

Sem a chave, o log diz "chave do gerador inválida" e o guia que está no ar fica
como está.

Ordem para atualizar: bat **B** (a 171) antes do bat **2**. O gerador novo num
banco sem a 171 cai na função antiga e avisa; o gerador antigo num banco com a
171 continua funcionando, só sem a seção "Perto dali" até o bat 2.

## A Plataforma por cidade e a página da cidade por partes (3.25, migração 174)

A Plataforma abre com os totais por cidade (`guia_resumo`, alguns KB) e lê só a
cidade escolhida no alto da tela. No site, o JSON da cidade leva só a primeira
parte da lista (48 cartões) e os totais; o resto fica em
`dist/dados/guia/<cidade>/lista/` e cada página de bairro ou de horário em
`dist/dados/guia/<cidade>/colecao/`, lidos só quando a pessoa pede.

Ordem: bat **B** (a 174) e bat **2**. O bat 2 publica o site novo e o gerador
grava os arquivos por partes na mesma rodada; a republicação de hora em hora
segue igual (`republicar-se-mudou.sh`). Sem a 174 no banco, a Plataforma lê tudo
de uma vez, como antes.

Depois, em Guia → Importar → **Miniaturas das fotos antigas**, rode uma vez por
cidade: gera a cópia pequena das fotos enviadas antes da 3.24, que as listas
usam no lugar da foto inteira.

## Site ao vivo (3.44): a base de IP

A aba Ao vivo da Plataforma mostra a cidade aproximada de quem não autorizou a
localização pela base gratuita DB-IP Lite (só o Brasil, ~42 MB no banco). O
`aplicar.sh` (bat B) carrega sozinho quando ela está vazia ou tem mais de 45
dias. Para carregar na mão:

```bash
cd ~/agenda-mel && ./supabase/geo-ip.sh
```

O IP de quem visita nunca é guardado: a base só diz a cidade de uma faixa de IP.

## O número do guia (3.48)

O WhatsApp do guia de salões (a Mel pré-atende quem veio de um salão fora da MIMO e passa o pedido ao salão) é **outra
instância na mesma Evolution**, criada pela Plataforma (Guia → WhatsApp → Conectar): ela cria a instância com o nome
configurado (`mimo-guia`), aponta o mesmo webhook (`whatsapp-webhook?token=...`) e mostra o código de pareamento e o QR.
Use um **chip só para isso**, nunca o número principal da MIMO nem o dos salões: a primeira mensagem para quem não tem
o nosso contato pesa, e um bloqueio não pode derrubar o resto. Os limites que ajudam: poucos envios por dia (o limite
da Plataforma), mensagem com os dados de cada pedido (nunca idêntica) e SAIR respeitado na hora.

### O relógio do ocioso da Mel (3.52)

A Mel só fala quando chega mensagem. Para ela encerrar sozinha uma conversa que ficou parada — primeiro perguntando
"posso encerrar?", depois, sem resposta, mandando o encerramento e fechando —, algo precisa cutucá-la de tempos em
tempos. Esse relógio é o `cutucar-ociosas.sh`, que chama o `whatsapp-webhook?tarefa=ociosas`. Os tempos (em minutos),
os textos e o liga/desliga ficam na aba **WhatsApp** da Plataforma (seção "O ciclo da conversa"); com o ocioso
desligado lá, o relógio não faz nada.

```bash
cd evolution
# precisa de VITE_SUPABASE_URL e EVOLUTION_WEBHOOK_TOKEN no .env (o mesmo segredo do webhook, já no Supabase)
./cutucar-ociosas.sh            # roda uma vez (mostra quantas perguntou/encerrou)
./cutucar-ociosas.sh --cron     # instala no cron: a cada 5 minutos (log em cutucar.log)
./cutucar-ociosas.sh --sem-cron # tira do cron
```

Desde a 3.57 a mesma chamada também varre os **pedidos parados** (o salão recebeu o pedido e não abriu o link, não votou
na enquete "vai atender?" nem respondeu): avisa a equipe (`aviso_demora_min`) e/ou cutuca o salão (`cutucar_salao_min`),
uma vez por pedido. Os tempos (0 = desligado) e os textos ficam na mesma aba WhatsApp, no bloco "O retorno do salão".
Com o cron já instalado, não precisa fazer nada na VPS.

Enquanto esse cron não estiver no ar, deixe o ocioso desligado na Plataforma; o resto do ciclo (quantas dúvidas depois
do envio, encerrar por "sem avançar", esquecer a conversa parada) não depende do relógio e continua valendo.

Desde a 3.77 o relógio também faz o **resgate da cliente** (o salão não deu sinal em `resgate_min`, 30 de fábrica: a Mel
oferece outros salões perto, só entre `resgate_inicio` e `resgate_fim`), carimba a passada (a aba WhatsApp mostra "o
relógio passou há X min") e **o bat 2 liga o cron sozinho** se ele não estiver lá.

### A Evolution guarda as mensagens (3.77) e a limpeza de 90 dias

A Evolution só decifra o **voto de uma enquete** se tiver a enquete guardada no banco dela. Até a 3.76 ela não guardava
nada (`DATABASE_SAVE_DATA_NEW_MESSAGE: 'false'`), e o voto do salão no "vai atender?" chegava cifrado e se perdia. Agora
guarda (`'true'` no `docker-compose.yml`), e o `limpar-mensagens.sh` apaga o que passou de 90 dias (o prazo da política
de privacidade) e cria o índice que deixa rápida a busca da enquete. O bat 2 faz as duas coisas: reinicia só a Evolution
se ela ainda não guardava (uns segundos; os números reconectam sozinhos) e liga a limpeza no cron (todo dia às 4h17).
As enquetes enviadas antes disso continuam ilegíveis: quando chega um voto assim, a Mel pede ao salão para responder 1
ou 2 por texto.

```bash
cd evolution
./limpar-mensagens.sh            # roda uma vez (mostra quantas apagou)
./limpar-mensagens.sh --cron     # todo dia às 4h17 (log em limpar-mensagens.log)
./limpar-mensagens.sh --sem-cron # tira do cron
```


## O número do próprio salão (3.95)

Além do número da casa (todas as agendas) e dos números do guia e do comercial, cada salão pode conectar **o próprio
WhatsApp** pela tela Ajustes › Assistente do WhatsApp: a Edge Function `assistente` cria a instância `salao-<id>` nesta
mesma Evolution, aponta o webhook de sempre e mostra o código de pareamento (e o QR). O celular do salão continua
funcionando normalmente; ele só precisa entrar na internet de vez em quando (o WhatsApp desconecta aparelhos
vinculados que ficam semanas sem o celular principal).

- **Quanto pesa**: cada instância conectada usa uns 50–80 MB de memória com movimento. Nesta máquina (7,6 GB, a
  Evolution hoje com ~200 MB para 3 instâncias) cabem com folga 50–100 salões; acima disso, outra VPS de Evolution.
- **O número da casa é só reserva (3.95.1, migração 236)**: nenhum salão manda pelo nosso WhatsApp; cada um conecta o
  dele. O da casa só entra quando o salão que tem número próprio não consegue mandar por ele (o aviso sai pelo nosso
  até reconectar). O `trocar-numero.sh` só grava `whatsapp_instancia_casa` (a reserva) e o número de suporte.
- **"Se a equipe não responder em X min"** usa o mesmo relógio do `cutucar-ociosas.sh` (a cada 5 min): a resposta sai
  entre X e X+5 minutos depois da primeira mensagem sem resposta.


## As fotos do guia na AWS (4.3): img.mimo.com.vc

As fotos do guia saem do Storage do Supabase (plano gratuito: 1 GB e 5 GB de tráfego por mês) e vão para o
bucket `mimo-guia-fotos` (S3, São Paulo), servidas pelo CloudFront em `https://img.mimo.com.vc/`. A agenda
continua no Supabase. Uma vez só:

1. **AWS:** o bucket (acesso público bloqueado; CORS só com PUT de `https://mimo.com.vc` e
   `https://pro.mimo.com.vc`), o certificado de `img.mimo.com.vc` em us-east-1, a distribuição do CloudFront
   (origem privada, SimpleCORS, todos os locais da borda) e o usuário IAM `mimo-guia-fotos`, que só lê,
   grava, apaga e lista nesse bucket.
2. **Cloudflare → DNS:** o CNAME de validação do certificado e o CNAME `img` → `d….cloudfront.net`, os dois
   em **DNS only** (nuvem cinza).
3. **Chaves**, nunca no chat: `AWS_FOTOS_CHAVE_ID` e `AWS_FOTOS_CHAVE_SECRETA` nos secrets do Supabase
   (Edge Functions → Secrets) e no `evolution/.env` (`nano evolution/.env`).
4. Bat **B** (migração 253), **9** (as funções `guia-fotos` e `guia-fotos-dono`) e **2**. A partir daqui,
   foto nova já vai para o S3.

As fotos que já existem, pela opção **1** do bat (cai nesta pasta):

    ./fotos-s3.sh teste       grava, lê por img.mimo.com.vc e apaga um arquivinho
    ./fotos-s3.sh copiar      copia tudo em segundo plano (pode fechar o terminal; rodar de novo pula o que já foi)
    ./fotos-s3.sh andamento   como vai a cópia
    ./fotos-s3.sh trocar      confere que nada falta e troca os links no banco (pede SIM)

Depois do `trocar`, a opção **2** do bat de novo: as páginas do guia saem com os links novos. Nada é
apagado do Supabase nesses passos; esvaziar o bucket `guia` fica para depois de conferir o site. Os
registros ficam em `~/fotos-s3.log` e, se faltar alguma foto, em `~/fotos-s3-falhas.txt` ou
`~/fotos-s3-faltam.txt`.


### Esvaziar o bucket antigo e enxugar o banco (5.78.0)

Depois do `trocar` e da opção 2 do bat, as cópias do Supabase não servem mais para nada:

    ./fotos-s3.sh limpar            conta o que pode sair (não apaga)
    ./fotos-s3.sh limpar --apagar   apaga do Supabase o que já está no S3 e nenhum link do banco aponta (pede SIM)

A chave de serviço do Supabase é a mesma do `./disparar.sh` (`evolution/.supabase`); se a máquina ainda não tem, o script pergunta (o que se cola não aparece na tela) e guarda. O que ainda é apontado no Supabase, ou não tem cópia no S3, fica.

O banco também guardava a linha bruta de cada planilha importada (`guia_lugares.origem`), que ninguém lê:

    cd ../supabase
    ./enxugar-banco.sh medir        o tamanho do banco e das maiores tabelas
    ./enxugar-banco.sh guia         guarda num arquivo em ~/, esvazia e compacta a tabela (pede SIM)

O guia fica sem responder por alguns segundos enquanto a tabela é compactada: rode num horário parado.

## O disparo (4.4): chips só para disparar

Em Plataforma › Guia › WhatsApp › Disparo, os chips de disparo se conectam ali mesmo (Conectar outro número:
nome e número, e o QR ou o código no celular do chip). Cada chip vira uma instância da mesma Evolution
(`mimo-disparo`, `mimo-disparo-2`…) com o webhook de sempre; ninguém responde por ela (a conversa fica no
celular do chip). A Mel do guia também pode disparar, e aí quem responde fala com ela.

Depois da 4.4, o bat **2** confere o Caddyfile novo antes de trocar: se aparecer "o Caddyfile novo tem erro",
o site segue no ar com o antigo; mande o trecho que ele mostra. O `/c/<token>` (o link de cada pessoa) só
mostra a prévia da campanha com o Caddy novo.

## Mudar de servidor (5.76.0)

Para levar a MIMO (os WhatsApps e o site) para outra máquina. Quem comanda é o `Mudar_MIMO_de_servidor.bat`, no PC;
ele chama o `mudar-de-servidor.sh` nas duas máquinas e carrega o pacote de uma para a outra.

Ordem, no menu do bat:

1. **Conferir** as duas máquinas (só lê).
2. **Preparar a nova**: usuário `ubuntu`, Docker, repositório, `.env` e certificados. Sobe tudo lá com o banco da
   Evolution vazio. Nada é desligado na antiga.
3. **Publicar o site na nova**. O site no ar continua sendo o da antiga até o DNS mudar.
4. **Ensaio**: copia o banco e o Redis com tudo ligado, restaura num banco de rascunho na nova, compara as contagens e
   apaga o rascunho.
5. **Virada**: desliga e trava a Evolution antiga, faz a cópia final, restaura e liga a nova. É o único passo que tira
   os WhatsApps do ar (alguns minutos). Em seguida, troque o DNS (o bat mostra quais registros).
6. **Conferir depois**: compara cada número com o estado de antes da virada e diz se o DNS já chega na máquina nova.

O que vai: `evolution/.env`, o `.env` da raiz, o banco da Evolution, o Redis e os certificados dos endereços da MIMO.
O que **não** vai: outros projetos que usam o Caddy desta máquina (AuthNow, sites de parceiros em `sites/*.caddy` e
`~/sites`). Eles continuam na máquina antiga, que segue com o Caddy ligado.

A regra que não pode quebrar: duas Evolutions nunca ficam ligadas com as mesmas sessões. Por isso a máquina que sai
fica com um `docker-compose.override.yml` que troca a Evolution por um container parado; `./mudar-de-servidor.sh
religar` desfaz (é o "voltar atrás" do bat, que antes desliga a nova).

Depois de alguns dias estável: opção 8 do bat (apaga os pacotes) e aponte o `Conectar_MIMO_VPS.bat` para a máquina nova.

