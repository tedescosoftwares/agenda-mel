#!/usr/bin/env bash
#
# MIMO — mudar de servidor (5.76.0). Leva a Evolution (os WhatsApps), o site e as tarefas agendadas de uma máquina para
# outra. Quem comanda é o Mudar_MIMO_de_servidor.bat, no PC: ele chama este script nas duas máquinas e carrega o pacote
# de uma para a outra. Nada aqui imprime chave, senha ou conteúdo do .env.
#
# Na máquina ANTIGA:
#   ./mudar-de-servidor.sh retrato              só lê: disco, memória, containers, números conectados
#   ./mudar-de-servidor.sh empacotar config     o .env, o estado e os certificados do site (nada é desligado)
#   ./mudar-de-servidor.sh empacotar ensaio     cópia do banco e das chaves dos WhatsApps com tudo ligado, para ensaiar
#   ./mudar-de-servidor.sh empacotar virada     DESLIGA a Evolution daqui, tira as tarefas agendadas e faz a cópia final
#   ./mudar-de-servidor.sh religar              volta atrás: liga a Evolution daqui de novo, com as tarefas agendadas
#
# Na máquina NOVA:
#   ./mudar-de-servidor.sh instalar             Docker, cron, rsync e swap se a máquina for pequena
#   ./mudar-de-servidor.sh receber config       põe o .env e os certificados no lugar e sobe tudo com o banco VAZIO
#   ./mudar-de-servidor.sh receber ensaio       restaura num banco de rascunho, compara as contagens e apaga o rascunho
#   ./mudar-de-servidor.sh receber virada       restaura de verdade e liga a Evolution com os WhatsApps
#   ./mudar-de-servidor.sh conferir             o estado de cada número agora, comparado com o de antes da virada
#   ./mudar-de-servidor.sh crons ligar|desligar as três tarefas agendadas
#   ./mudar-de-servidor.sh dns                  o que trocar no painel do DNS depois da virada
#   ./mudar-de-servidor.sh teste-ip ligar|desligar  um endereço de teste pelo IP, para abrir o site no navegador antes do DNS
#   ./mudar-de-servidor.sh desligar             volta atrás: a Evolution daqui para e não liga sozinha
#
# Nas duas:
#   ./mudar-de-servidor.sh limpar               apaga a pasta ~/mudanca (o pacote tem as sessões dos WhatsApps)
#
# Por que o Redis vai junto: a Evolution guarda as credenciais de cada número no Postgres e as chaves de conversa no
# Redis (CACHE_REDIS_ENABLED). Sem as duas partes o número fica "conectado" e não decifra as mensagens.
#
# A regra que não pode quebrar: as duas Evolutions NUNCA ficam ligadas ao mesmo tempo com as mesmas sessões (o WhatsApp
# derruba os números). Por isso a máquina que sai fica com a Evolution trocada por um container parado de propósito
# (docker-compose.override.yml): nem um "docker compose up" por engano liga a de verdade.

set -euo pipefail
cd "$(dirname "$0")"
AQUI=$(pwd)
RAIZ=$(cd .. && pwd)
PASTA="$HOME/mudanca"
PACOTE="$PASTA/pacote"
TAR="$PASTA/pacote.tar"
TRAVA="$AQUI/docker-compose.override.yml"
MARCA_TRAVA='# mudar-de-servidor.sh: a Evolution desta máquina está desligada de propósito'

azul()    { printf '\033[1;34m%s\033[0m\n' "$*"; }
verde()   { printf '\033[1;32m%s\033[0m\n' "$*"; }
amarelo() { printf '\033[1;33m%s\033[0m\n' "$*"; }
vermelho(){ printf '\033[1;31m%s\033[0m\n' "$*"; }
morrer()  { vermelho "$*"; exit 1; }

dc() { docker compose "$@"; }
# o mesmo, calado: o andamento do compose só aparece se der erro
dcq() { local saida; if ! saida=$(docker compose "$@" 2>&1); then printf '%s\n' "$saida" | tail -n 15; return 1; fi; }
tem_docker() { command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; }
carregar_env() { [ -f "$AQUI/.env" ] || morrer 'Não achei o evolution/.env nesta máquina.'; set -a; . "$AQUI/.env"; set +a; }

# uma consulta no banco da Evolution; vazio se o banco não responder
pgq() { dc exec -T postgres psql -U evolution -d "${2:-evolution}" -Atc "$1" 2>/dev/null | tr -d '\r' || true; }

# as contagens que provam que a cópia chegou inteira
contagens() {
  local banco="${1:-evolution}"
  echo "instancias=$(pgq 'select count(*) from evolution_api."Instance"' "$banco")"
  echo "sessoes=$(pgq 'select count(*) from evolution_api."Session"' "$banco")"
  echo "mensagens=$(pgq 'select count(*) from evolution_api."Message"' "$banco")"
}
# a cópia bate se cada contagem restaurada está entre a de antes e a de depois da cópia (no ensaio a Evolution segue
# recebendo mensagens enquanto o banco é copiado; na virada ela está parada e as três são iguais)
bate() { # bate <antes> <depois> <restaurado>
  awk -F= 'FNR==1 {arq++} arq==1 {a[$1]=$2} arq==2 {d[$1]=$2} arq==3 {r[$1]=$2}
    END { for (k in a) { if (a[k]=="" || r[k]=="" || r[k]+0 < a[k]+0 || r[k]+0 > d[k]+0) { ruim=1; print "    " k ": antes " a[k] ", depois " d[k] ", restaurado " r[k] } } exit ruim+0 }' "$1" "$2" "$3"
}
chaves_redis() { dc exec -T redis redis-cli -n 6 dbsize 2>/dev/null | tr -d '\r' | grep -Eo '[0-9]+' | head -1 || true; }

# o estado de cada número AGORA, perguntado à Evolution (não o que ficou escrito no banco). Uma linha "nome estado".
estados() {
  local n r
  pgq 'select name from evolution_api."Instance" order by 1' | while IFS= read -r n; do
    [ -n "$n" ] || continue
    r=$(curl -sk --noproxy '*' -m 8 --resolve "${DOMINIO}:443:127.0.0.1" -H "apikey: ${API_KEY}" "https://${DOMINIO}/instance/connectionState/${n}" 2>/dev/null \
          | grep -o '"state":"[a-z]*"' | head -1 | cut -d'"' -f4 || true)
    echo "$n ${r:-sem_resposta}"
  done
}
resumo_estados() { # lê linhas "nome estado" e resume
  awk '{t++; c[$2]++} END {printf "%d números: %d conectados, %d conectando, %d desconectados, %d sem resposta\n", t+0, c["open"]+0, c["connecting"]+0, c["close"]+0, c["sem_resposta"]+0}'
}

# o volume de um container, pelo lugar em que ele é montado (o nome muda com o nome do projeto)
volume_de() { docker inspect "$1" --format "{{range .Mounts}}{{if eq .Destination \"$2\"}}{{.Name}}{{end}}{{end}}" 2>/dev/null; }

# a Evolution desta máquina vira um container parado de propósito, e nenhum "up" a liga de verdade
travar() {
  if [ -f "$TRAVA" ] && ! grep -qF "$MARCA_TRAVA" "$TRAVA"; then
    morrer "Já existe um $TRAVA que não é meu. Não mexi em nada: tire esse arquivo do caminho e rode de novo."
  fi
  dcq stop evolution || true
  cat > "$TRAVA" <<EOF
$MARCA_TRAVA
# (a MIMO mudou de servidor). Para ligar de novo: ./mudar-de-servidor.sh religar
services:
  evolution:
    restart: 'no'
    entrypoint: ['sh', '-c', 'echo "Evolution desligada: a MIMO mudou de servidor"; sleep infinity']
EOF
  dcq up -d --no-deps evolution
  verde '  Evolution desligada e travada nesta máquina (um "docker compose up" não a liga).'
}
destravar() {
  if [ -f "$TRAVA" ]; then
    grep -qF "$MARCA_TRAVA" "$TRAVA" || morrer "O $TRAVA não é meu: não apaguei. Confira o arquivo."
    rm -f "$TRAVA"
  fi
}

crons() {
  local modo="--cron"; [ "$1" = desligar ] && modo="--sem-cron"
  command -v crontab >/dev/null || { amarelo '  sem crontab nesta máquina.'; return 0; }
  local s
  for s in republicar-se-mudou.sh cutucar-ociosas.sh limpar-mensagens.sh; do
    "$AQUI/$s" "$modo" >/dev/null 2>&1 || amarelo "  não consegui mexer no cron de $s"
  done
  echo "  tarefas agendadas da MIMO agora: $(crontab -l 2>/dev/null | grep -c 'agenda-mel' || true) linha(s)"
}

fechar_pacote() {
  ( cd "$PACOTE" && sha256sum -- * > somas.sha256 )
  tar cf "$TAR" -C "$PASTA" pacote
  chmod 600 "$TAR"
  verde "  pacote pronto: $(du -h "$TAR" | cut -f1)"
}
abrir_pacote() {
  [ -f "$TAR" ] || morrer "Não achei $TAR nesta máquina: o bat ainda não trouxe o pacote."
  rm -rf "$PACOTE"
  tar xf "$TAR" -C "$PASTA"
  chmod 700 "$PACOTE"
  ( cd "$PACOTE" && sha256sum -c --quiet somas.sha256 ) || morrer 'O pacote chegou corrompido (as somas não batem). Refaça o passo.'
  [ "$(cat "$PACOTE/tipo" 2>/dev/null)" = "$1" ] || morrer "O pacote que está aqui é de \"$(cat "$PACOTE/tipo" 2>/dev/null)\", e este passo precisa do de \"$1\"."
}

case "${1:-}" in

# =====================================================================================================================
retrato)
  azul '== Retrato desta máquina (só leitura) =='
  echo "  sistema:   $(. /etc/os-release && echo "$PRETTY_NAME") · $(uname -m)"
  echo "  IP:        $(curl -s -m 5 https://checkip.amazonaws.com 2>/dev/null | tr -d ' \n' || echo '?')"
  free -h | awk 'NR==2 {print "  memória:   " $2 " no total, " $7 " disponível"}'
  df -h / | awk 'NR==2 {print "  disco:     " $2 " no total, " $4 " livres (" $5 " em uso)"}'
  if ! tem_docker; then amarelo '  Docker:    não instalado (ou esta sessão ainda não o enxerga)'; exit 0; fi
  echo "  Docker:    $(docker --version | cut -d, -f1)"
  echo '  containers:'; docker ps --format '{{.Names}}  {{.Status}}' | sed 's/^/    /' || true
  if [ ! -f .env ]; then amarelo '  .env:      ainda não está aqui'; exit 0; fi
  carregar_env
  echo "  Evolution em:  ${DOMINIO:-?}"
  echo "  site em:       ${DOMINIO_SITE:-?} (e pro., www. e os endereços dos salões)"
  [ -f "$TRAVA" ] && grep -qF "$MARCA_TRAVA" "$TRAVA" && amarelo '  ATENÇÃO: a Evolution desta máquina está travada (desligada de propósito).'
  contagens | sed 's/^/  banco: /'
  echo "  redis: $(chaves_redis) chave(s)"
  echo "  $(estados | resumo_estados)"
  echo "  tarefas agendadas da MIMO: $(crontab -l 2>/dev/null | grep -c 'agenda-mel' || true) linha(s)"
  ;;

# =====================================================================================================================
instalar)
  azul '== 1/3  Pacotes básicos =='
  sudo apt-get update -qq
  sudo apt-get install -y -qq ca-certificates curl gnupg cron rsync >/dev/null
  verde '  ok'

  azul '== 2/3  Swap =='
  RAM_MB=$(free -m | awk '/^Mem:/{print $2}')
  if [ "$RAM_MB" -lt 2048 ] && [ "$(swapon --show | wc -l)" -eq 0 ]; then
    sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile >/dev/null && sudo swapon /swapfile
    grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
    verde '  criei 2 GB de swap'
  else
    echo "  ${RAM_MB} MB de memória: não precisa"
  fi

  azul '== 3/3  Docker =='
  if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
    echo "  já instalado: $(docker --version)"
  else
    # o mesmo caminho do bootstrap.sh: o repositório oficial (o docker.io do Ubuntu vem velho)
    sudo install -m 0755 -d /etc/apt/keyrings
    if [ ! -f /etc/apt/keyrings/docker.gpg ]; then
      curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
      sudo chmod a+r /etc/apt/keyrings/docker.gpg
    fi
    echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
      | sudo tee /etc/apt/sources.list.d/docker.list >/dev/null
    sudo apt-get update -qq
    sudo apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin >/dev/null
    verde "  instalado: $(sudo docker --version)"
  fi
  sudo usermod -aG docker "$USER"
  # a pasta do site existe antes do Caddy subir; criada pelo Docker, seria de root e a publicação não escreveria nela
  mkdir -p "$RAIZ/site" "$RAIZ/dist"
  if sudo ufw status 2>/dev/null | grep -q '^Status: active'; then
    amarelo '  O firewall (ufw) está ligado nesta máquina: libere as portas 80 e 443 (sudo ufw allow 80,443/tcp).'
  fi
  verde 'Pronto. O grupo do Docker vale a partir da próxima conexão (o bat abre uma nova a cada passo).'
  ;;

# =====================================================================================================================
empacotar)
  TIPO="${2:-}"
  case "$TIPO" in config|ensaio|virada) ;; *) morrer 'Diga o que empacotar: config, ensaio ou virada.' ;; esac
  tem_docker || morrer 'Esta sessão não enxerga o Docker.'
  carregar_env
  rm -rf "$PACOTE"; mkdir -p "$PACOTE"; chmod 700 "$PASTA" "$PACOTE"
  echo "$TIPO" > "$PACOTE/tipo"
  date -u +%Y-%m-%dT%H:%M:%SZ > "$PACOTE/quando"

  if [ "$TIPO" = config ]; then
    azul '== Configuração, estado e certificados (nada é desligado) =='
    cp .env "$PACOTE/env-evolution"
    [ -f "$RAIZ/.env" ] && cp "$RAIZ/.env" "$PACOTE/env-raiz"
    for f in indexnow-ultimo.xml .publicacao-registrada .pedidos-aviso; do [ -f "$f" ] && cp "$f" "$PACOTE/estado-$f"; done
    # só os certificados dos endereços da MIMO; os de outros projetos que usam este Caddy ficam aqui
    dc exec -T caddy sh -c '
      cd /data/caddy/certificates 2>/dev/null || exit 0
      L=""
      for d in */*; do
        [ -d "$d" ] || continue
        b=${d##*/}
        for alvo in "$@"; do
          [ -n "$alvo" ] || continue
          case "$b" in "$alvo"|*".$alvo") L="$L $d"; break ;; esac
        done
      done
      [ -n "$L" ] && tar czf - $L
    ' sh "${DOMINIO:-}" "${DOMINIO_SITE:-}" "${DOMINIO_SITE_ANTIGO:-}" > "$PACOTE/caddy-certs.tgz" 2>/dev/null || true
    if [ -s "$PACOTE/caddy-certs.tgz" ]; then echo "  certificados: $(tar tzf "$PACOTE/caddy-certs.tgz" | grep -c '\.crt$' || true)"
    else amarelo '  não achei certificados para levar: a máquina nova pede os dela (o HTTPS demora uns minutos depois de trocar o DNS).'; fi
    chmod 600 "$PACOTE"/*
    fechar_pacote
    exit 0
  fi

  if [ "$TIPO" = virada ]; then
    azul '== VIRADA: desligando a Evolution desta máquina =='
    if [ -f "$TRAVA" ] && ! grep -qF "$MARCA_TRAVA" "$TRAVA"; then
      morrer "Já existe um $TRAVA que não é meu. Não desliguei nada: tire esse arquivo do caminho e rode de novo."
    fi
    estados > "$PACOTE/estados-antes.txt"
    echo "  antes: $(resumo_estados < "$PACOTE/estados-antes.txt")"
    crons desligar
    travar
  else
    azul '== Ensaio: cópia com tudo ligado =='
    estados > "$PACOTE/estados-antes.txt"
    echo "  agora: $(resumo_estados < "$PACOTE/estados-antes.txt")"
  fi

  echo '  copiando as chaves de conversa (Redis)…'
  dc exec -T redis redis-cli SAVE >/dev/null
  docker cp evolution_redis:/data/dump.rdb "$PACOTE/redis.rdb" >/dev/null
  chaves_redis > "$PACOTE/redis-chaves"
  echo '  copiando o banco da Evolution…'
  contagens > "$PACOTE/contagens-antes"
  dc exec -T postgres pg_dump -U evolution evolution | gzip > "$PACOTE/evolution.sql.gz"
  [ -s "$PACOTE/evolution.sql.gz" ] || morrer 'A cópia do banco saiu vazia.'
  contagens > "$PACOTE/contagens"
  sed 's/^/  /' "$PACOTE/contagens"
  echo "  redis: $(cat "$PACOTE/redis-chaves") chave(s)"
  chmod 600 "$PACOTE"/*
  fechar_pacote
  [ "$TIPO" = virada ] && amarelo 'A Evolution daqui está desligada. Siga com o bat: a máquina nova liga em seguida.'
  exit 0
  ;;

# =====================================================================================================================
receber)
  TIPO="${2:-}"
  case "$TIPO" in config|ensaio|virada) ;; *) morrer 'Diga o que receber: config, ensaio ou virada.' ;; esac
  tem_docker || morrer 'Esta sessão não enxerga o Docker. Rode "instalar" e conecte de novo.'
  abrir_pacote "$TIPO"

  if [ "$TIPO" = config ]; then
    azul '== 1/4  Configuração =='
    if [ -f .env ] && ! cmp -s .env "$PACOTE/env-evolution"; then cp .env ".env.antes-da-mudanca"; amarelo '  já havia um .env diferente aqui: guardei em .env.antes-da-mudanca'; fi
    cp "$PACOTE/env-evolution" .env; chmod 600 .env
    [ -f "$PACOTE/env-raiz" ] && { cp "$PACOTE/env-raiz" "$RAIZ/.env"; chmod 600 "$RAIZ/.env"; }
    for f in indexnow-ultimo.xml .publicacao-registrada .pedidos-aviso; do [ -f "$PACOTE/estado-$f" ] && cp "$PACOTE/estado-$f" "$f"; done
    verde '  .env e estado no lugar'
    carregar_env

    azul '== 2/4  Imagens (a primeira vez demora alguns minutos) =='
    mkdir -p "$RAIZ/site" "$RAIZ/dist"
    dcq pull -q evolution postgres redis
    dcq build --quiet caddy
    dcq up --no-start
    verde '  ok'

    azul '== 3/4  Certificados do site =='
    VOL=$(volume_de evolution_caddy /data)
    if [ -s "$PACOTE/caddy-certs.tgz" ] && [ -n "$VOL" ]; then
      docker run --rm -u 0 -v "$VOL":/data -v "$PACOTE":/p:ro --entrypoint sh redis:7-alpine -c \
        'mkdir -p /data/caddy/certificates && tar xzf /p/caddy-certs.tgz -C /data/caddy/certificates' \
        && verde "  $(tar tzf "$PACOTE/caddy-certs.tgz" | grep -c '\.crt$' || true) certificado(s) no lugar"
    else
      amarelo '  sem certificados no pacote: o Caddy pede os dele quando o DNS apontar para cá.'
    fi

    azul '== 4/4  Subindo tudo, com o banco da Evolution VAZIO =='
    dcq up -d postgres
    for _ in $(seq 1 15); do dc exec -T postgres pg_isready -U evolution -q 2>/dev/null && break; sleep 2; done
    N=$(pgq 'select count(*) from evolution_api."Instance"')
    if [ -n "$N" ] && [ "$N" != 0 ]; then
      morrer "O banco da Evolution desta máquina já tem $N número(s). Não subi nada: confira antes (não é uma máquina nova?)."
    fi
    dcq up -d
    printf '  esperando a Evolution responder'
    OK=0
    for _ in $(seq 1 30); do
      sleep 4; printf '.'
      C=$(curl -sk --noproxy '*' -o /dev/null -w '%{http_code}' -m 6 --resolve "${DOMINIO}:443:127.0.0.1" "https://${DOMINIO}/" 2>/dev/null || true)
      [ "$C" = 200 ] && { OK=1; break; }
    done
    echo
    [ "$OK" = 1 ] && verde '  a Evolution nova responde (sem nenhum número ainda, como deve ser).' \
                  || amarelo '  a Evolution ainda não respondeu. Veja: docker compose ps'
    exit 0
  fi

  carregar_env
  [ -s "$PACOTE/evolution.sql.gz" ] && [ -s "$PACOTE/redis.rdb" ] || morrer 'O pacote não tem o banco e o Redis.'

  if [ "$TIPO" = ensaio ]; then
    azul '== Ensaio: restaurando num banco de rascunho (a Evolution daqui não é tocada) =='
    dc exec -T postgres psql -U evolution -d postgres -qc 'drop database if exists evolution_ensaio' >/dev/null 2>&1
    dc exec -T postgres psql -U evolution -d postgres -qc 'create database evolution_ensaio owner evolution' >/dev/null
    if ! gunzip -c "$PACOTE/evolution.sql.gz" | dc exec -T postgres psql -U evolution -d evolution_ensaio -v ON_ERROR_STOP=1 -q >/dev/null 2>"$PASTA/ensaio-erro.log"; then
      dc exec -T postgres psql -U evolution -d postgres -qc 'drop database if exists evolution_ensaio' >/dev/null 2>&1 || true
      tail -n 5 "$PASTA/ensaio-erro.log" | sed 's/^/    /'
      morrer 'A restauração de ensaio falhou. Nada mudou nesta máquina.'
    fi
    contagens evolution_ensaio > "$PASTA/ensaio-contagens"
    dc exec -T postgres psql -U evolution -d postgres -qc 'drop database if exists evolution_ensaio' >/dev/null 2>&1
    echo '  na máquina antiga:'; sed 's/^/    /' "$PACOTE/contagens"
    echo '  restaurado aqui:';   sed 's/^/    /' "$PASTA/ensaio-contagens"
    if docker run --rm -v "$PACOTE":/p:ro --entrypoint redis-check-rdb redis:7-alpine /p/redis.rdb >/dev/null 2>&1; then
      verde "  arquivo do Redis íntegro ($(cat "$PACOTE/redis-chaves") chave(s) na origem)"
    else
      morrer 'O arquivo do Redis não passou na conferência.'
    fi
    if bate "$PACOTE/contagens-antes" "$PACOTE/contagens" "$PASTA/ensaio-contagens"; then
      verde 'ENSAIO OK: o banco restaura inteiro e as contagens batem. O rascunho foi apagado; nada aqui foi ligado.'
    else
      morrer 'As contagens não batem. Não siga para a virada: mande este resultado para análise.'
    fi
    exit 0
  fi

  # ---- virada -------------------------------------------------------------------------------------------------------
  azul '== 1/4  Parando a Evolution e o Redis daqui =='
  destravar
  dcq stop evolution redis
  verde '  ok'

  azul '== 2/4  Banco da Evolution =='
  dc exec -T postgres psql -U evolution -d postgres -qc 'drop database if exists evolution with (force)' >/dev/null 2>&1
  dc exec -T postgres psql -U evolution -d postgres -qc 'create database evolution owner evolution' >/dev/null
  if ! gunzip -c "$PACOTE/evolution.sql.gz" | dc exec -T postgres psql -U evolution -d evolution -v ON_ERROR_STOP=1 -q >/dev/null 2>"$PASTA/virada-erro.log"; then
    tail -n 5 "$PASTA/virada-erro.log" | sed 's/^/    /'
    morrer 'A restauração falhou. A Evolution daqui ficou PARADA. Use "voltar atrás" no bat para religar a máquina antiga.'
  fi
  contagens > "$PASTA/virada-contagens"
  if ! bate "$PACOTE/contagens-antes" "$PACOTE/contagens" "$PASTA/virada-contagens"; then
    morrer 'As contagens não batem. A Evolution daqui ficou PARADA. Use "voltar atrás" no bat para religar a máquina antiga.'
  fi
  sed 's/^/  /' "$PASTA/virada-contagens"
  verde '  banco restaurado, contagens iguais às da máquina antiga'

  azul '== 3/4  Chaves de conversa (Redis) =='
  VOL=$(volume_de evolution_redis /data)
  [ -n "$VOL" ] || morrer 'Não achei o volume do Redis.'
  docker run --rm -u 0 -v "$VOL":/data -v "$PACOTE":/p:ro --entrypoint sh redis:7-alpine -c \
    'rm -rf /data/appendonlydir /data/dump.rdb && cp /p/redis.rdb /data/dump.rdb && chown redis:redis /data/dump.rdb'
  dcq up -d redis
  sleep 3
  echo "  $(chaves_redis) chave(s) aqui, $(cat "$PACOTE/redis-chaves") na origem"

  azul '== 4/4  Ligando a Evolution com os WhatsApps =='
  dcq up -d
  cp "$PACOTE/estados-antes.txt" "$PASTA/estados-antes.txt"
  ANTES=$(awk '$2=="open"{n++} END{print n+0}' "$PASTA/estados-antes.txt")
  printf '  esperando os números reconectarem'
  for _ in $(seq 1 24); do
    sleep 8; printf '.'
    AGORA=$(estados | awk '$2=="open"{n++} END{print n+0}')
    [ "$AGORA" -ge "$ANTES" ] && [ "$ANTES" -gt 0 ] && break
  done
  echo
  crons ligar
  echo "  antes da virada: $(resumo_estados < "$PASTA/estados-antes.txt")"
  echo "  agora:           $(estados | resumo_estados)"
  verde 'Evolution nova ligada. Agora troque o DNS (o bat mostra o que trocar) e rode "conferir".'
  ;;

# =====================================================================================================================
conferir)
  tem_docker || morrer 'Esta sessão não enxerga o Docker.'
  carregar_env
  azul '== Os números, agora =='
  mkdir -p "$PASTA"; chmod 700 "$PASTA"
  estados > "$PASTA/estados-agora.txt"
  [ -f "$PASTA/estados-antes.txt" ] && echo "  antes da virada: $(resumo_estados < "$PASTA/estados-antes.txt")"
  echo "  agora:           $(resumo_estados < "$PASTA/estados-agora.txt")"
  if [ -f "$PASTA/estados-antes.txt" ]; then
    FALTAM=$(awk 'NR==FNR {if ($2=="open") a[$1]=1; next} ($1 in a) && $2!="open" {print "    " $1 "  (" $2 ")"}' "$PASTA/estados-antes.txt" "$PASTA/estados-agora.txt")
    if [ -n "$FALTAM" ]; then amarelo '  estavam conectados antes e não estão agora:'; echo "$FALTAM"
    else verde '  todos os que estavam conectados antes estão conectados.'; fi
  fi
  azul '== Daqui de dentro =='
  echo "  Evolution: http $(curl -sk --noproxy '*' -o /dev/null -w '%{http_code}' -m 8 --resolve "${DOMINIO}:443:127.0.0.1" "https://${DOMINIO}/" 2>/dev/null || true)"
  [ -n "${DOMINIO_SITE:-}" ] && echo "  site:      http $(curl -sk --noproxy '*' -o /dev/null -w '%{http_code}' -m 8 --resolve "${DOMINIO_SITE}:443:127.0.0.1" "https://${DOMINIO_SITE}/" 2>/dev/null || true)"
  azul '== Pela internet (depende do DNS já ter trocado) =='
  # a máquina antiga responde 502 na Evolution (está desligada lá); 200 quer dizer que o endereço já chega aqui
  C=$(curl -s -o /dev/null -w '%{http_code}' -m 10 "https://${DOMINIO}/" 2>/dev/null || true)
  case "$C" in
    200) verde "  https://${DOMINIO}/ responde 200: o endereço da Evolution já chega na máquina nova." ;;
    502) amarelo "  https://${DOMINIO}/ responde 502: o DNS ainda aponta para a máquina antiga." ;;
    *)   amarelo "  https://${DOMINIO}/ respondeu $C." ;;
  esac
  echo "  tarefas agendadas da MIMO: $(crontab -l 2>/dev/null | grep -c 'agenda-mel' || true) linha(s)"
  ;;

# =====================================================================================================================
dns)
  carregar_env
  IP=$(curl -s -m 5 https://checkip.amazonaws.com 2>/dev/null | tr -d ' \n' || true)
  azul '== O que trocar no painel do DNS (Cloudflare) =='
  echo "  Mude para ${IP:-o IP desta máquina} os registros que hoje apontam para a máquina antiga:"
  echo "    ${DOMINIO}                 (a Evolution)"
  if [ -n "${DOMINIO_SITE:-}" ]; then
    echo "    ${DOMINIO_SITE}            (o site)"
    echo "    pro.${DOMINIO_SITE}        (o ambiente do salão)"
    echo "    www.${DOMINIO_SITE}"
    echo "    *.${DOMINIO_SITE}          (os endereços dos salões)"
  fi
  [ -n "${DOMINIO_SITE_ANTIGO:-}" ] && echo "    ${DOMINIO_SITE_ANTIGO}     (o endereço antigo, no painel de quem cuida dele)"
  echo '  Mantenha o modo de proxy (nuvem laranja ou cinza) como está em cada um.'
  amarelo '  NÃO troque: img. (as fotos, que ficam na AWS) nem os domínios de outros projetos (AuthNow e parceiros).'
  ;;

# =====================================================================================================================
# Um endereço que não depende do domínio: <IP-com-hifens>.sslip.io é um nome público que aponta para o IP desta máquina.
# O Caddy pede um certificado para ele e repassa tudo para o site de verdade, daqui de dentro. Serve para abrir o site no
# navegador antes de trocar o DNS. É um arquivo em sites/ (que só existe na máquina); "desligar" apaga.
teste-ip)
  tem_docker || morrer 'Esta sessão não enxerga o Docker.'
  carregar_env
  [ -n "${DOMINIO_SITE:-}" ] || morrer 'Sem DOMINIO_SITE no .env: o site ainda não foi publicado nesta máquina.'
  IP=$(curl -s -m 5 https://checkip.amazonaws.com 2>/dev/null | tr -d ' \n' || true)
  echo "$IP" | grep -Eqx '[0-9]{1,3}(\.[0-9]{1,3}){3}' || morrer 'Não consegui descobrir o IP público desta máquina.'
  NOME="$(echo "$IP" | tr . -).sslip.io"
  ARQ="$AQUI/sites/teste-ip.caddy"
  recarregar_caddy() { dc exec -T caddy caddy reload --config /etc/caddy/Caddyfile >/dev/null 2>&1; }
  case "${2:-}" in
    ligar)
      mkdir -p "$AQUI/sites"
      {
        echo '# mudar-de-servidor.sh teste-ip: endereço de teste pelo IP. Apague com: ./mudar-de-servidor.sh teste-ip desligar'
        echo "${NOME} {"
        printf '\ttls %s\n' "${EMAIL}"
        printf '\treverse_proxy https://127.0.0.1 {\n'
        printf '\t\theader_up Host %s\n' "${DOMINIO_SITE}"
        printf '\t\ttransport http {\n'
        printf '\t\t\ttls_server_name %s\n' "${DOMINIO_SITE}"
        printf '\t\t\ttls_insecure_skip_verify\n'
        printf '\t\t}\n\t}\n}\n'
      } > "$ARQ"
      recarregar_caddy || { rm -f "$ARQ"; recarregar_caddy || true; morrer 'O Caddy não aceitou a regra de teste. Tirei a regra; nada mudou.'; }
      printf '  esperando o certificado do endereço de teste'
      OK=0
      for _ in $(seq 1 20); do
        sleep 4; printf '.'
        C=$(curl -s --noproxy '*' -o /dev/null -w '%{http_code}' -m 8 "https://${NOME}/" 2>/dev/null || true)
        [ "$C" = 200 ] && { OK=1; break; }
      done
      echo
      if [ "$OK" = 1 ]; then
        verde 'Endereço de teste no ar. Abra no navegador:'
        echo "    https://${NOME}/                  o site, como a cliente vê"
        echo "    https://${NOME}/saloes            o guia"
        echo "    https://${NOME}/?ambiente=pro     o ambiente do salão"
        amarelo '  É a máquina NOVA com o banco de sempre: o que você mudar aí dentro muda de verdade.'
        amarelo '  Os WhatsApps continuam na máquina antiga. Quando terminar, desligue o endereço de teste.'
      else
        amarelo "  Ainda não respondeu 200 (veio ${C:-nada}). Tente abrir https://${NOME}/ daqui a um minuto."
        echo '  Se não abrir: docker compose logs caddy --tail 30'
      fi
      ;;
    desligar)
      rm -f "$ARQ"
      recarregar_caddy && verde "Endereço de teste desligado (https://${NOME}/ não responde mais)." || amarelo 'Apaguei a regra, mas o Caddy não recarregou: docker compose restart caddy'
      ;;
    *) morrer 'Diga: teste-ip ligar ou teste-ip desligar.' ;;
  esac
  ;;

# =====================================================================================================================
crons)
  case "${2:-}" in ligar|desligar) crons "$2" ;; *) morrer 'Diga: crons ligar ou crons desligar.' ;; esac
  ;;

# =====================================================================================================================
desligar)
  tem_docker || morrer 'Esta sessão não enxerga o Docker.'
  azul '== Desligando a Evolution desta máquina =='
  crons desligar
  travar
  ;;

# =====================================================================================================================
religar)
  tem_docker || morrer 'Esta sessão não enxerga o Docker.'
  carregar_env
  azul '== Religando a Evolution desta máquina =='
  destravar
  dcq up -d evolution
  crons ligar
  printf '  esperando os números'
  for _ in $(seq 1 12); do sleep 8; printf '.'; done
  echo
  echo "  $(estados | resumo_estados)"
  verde 'Religada. Se o DNS já tinha sido trocado, volte os registros para o IP desta máquina.'
  ;;

# =====================================================================================================================
limpar)
  rm -rf "$PASTA"
  verde 'Pasta ~/mudanca apagada.'
  ;;

*)
  sed -n '3,26p' "$0" | sed 's/^# \{0,1\}//'
  exit 1
  ;;
esac
