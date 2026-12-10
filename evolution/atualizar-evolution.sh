#!/usr/bin/env bash
#
# MIMO — atualiza a Evolution para a versão que está no docker-compose.yml.
#
#   ./atualizar-evolution.sh          mostra o que vai fazer, pergunta e faz
#   ./atualizar-evolution.sh --sim    faz sem perguntar
#
# O que faz, nesta ordem:
#   1. mostra a versão que está rodando e a que o docker-compose.yml pede;
#   2. guarda uma cópia do banco da Evolution (se houver espaço em disco);
#   3. baixa a imagem nova e recria SÓ o container da Evolution;
#   4. espera ela responder e mostra o estado de cada número.
# Os números NÃO precisam ser pareados de novo: a sessão fica no banco e eles reconectam sozinhos.
# Para voltar atrás: troque a versão no docker-compose.yml para a anterior e rode este script de novo.
set -euo pipefail
cd "$(dirname "$0")"
azul()    { printf '\033[1;34m%s\033[0m\n' "$*"; }
verde()   { printf '\033[1;32m%s\033[0m\n' "$*"; }
amarelo() { printf '\033[1;33m%s\033[0m\n' "$*"; }
vermelho(){ printf '\033[1;31m%s\033[0m\n' "$*"; }

[ -f .env ] || { vermelho 'Não achei o .env. Rode o ./bootstrap.sh primeiro.'; exit 1; }
# shellcheck disable=SC1091
set -a; . ./.env; set +a
[ -n "${DOMINIO:-}" ] && [ -n "${API_KEY:-}" ] || { vermelho 'Falta DOMINIO ou API_KEY no .env.'; exit 1; }

PEDIDA=$(grep -E '^\s*image:\s*evoapicloud/evolution-api:' docker-compose.yml | head -1 | sed -E 's/.*image:\s*//; s/\s+$//')
ATUAL=$(docker inspect evolution --format '{{.Config.Image}}' 2>/dev/null || echo 'não está rodando')
[ -n "$PEDIDA" ] || { vermelho 'Não achei a imagem da Evolution no docker-compose.yml.'; exit 1; }

azul '== 1/4  Versões =='
echo "  rodando agora:           ${ATUAL}"
echo "  o docker-compose pede:   ${PEDIDA}"
if [ "$ATUAL" = "$PEDIDA" ]; then verde '  Já está na versão pedida. Nada a fazer.'; exit 0; fi

if [ "${1:-}" != '--sim' ]; then
  echo
  echo '  Todos os números de WhatsApp ficam fora do ar por cerca de 1 minuto e reconectam sozinhos.'
  read -rp '  Atualizar agora? (s/N) ' ok
  [ "${ok:-n}" = 's' ] || { echo '  Nada foi feito.'; exit 0; }
fi

azul '== 2/4  Cópia do banco da Evolution =='
LIVRE_MB=$(df -Pm . | awk 'NR==2 {print $4}')
BANCO_MB=$(docker compose exec -T postgres psql -U evolution -d evolution -Atc "select pg_database_size('evolution')/1024/1024" 2>/dev/null | tr -d '\r' || echo '')
if [ -n "$BANCO_MB" ] && [ "${LIVRE_MB:-0}" -gt $(( BANCO_MB + 1024 )) ]; then
  COPIA="copia-evolution-$(date +%Y%m%d-%H%M).sql.gz"
  if docker compose exec -T postgres pg_dump -U evolution evolution | gzip > "$COPIA"; then
    chmod 600 "$COPIA"
    verde "  guardada em $(pwd)/${COPIA} ($(du -h "$COPIA" | cut -f1)). Pode apagar daqui a alguns dias."
  else
    rm -f "$COPIA"; amarelo '  a cópia falhou; sigo sem ela (a atualização não mexe nas tabelas).'
  fi
else
  amarelo "  pulei a cópia: banco com ${BANCO_MB:-?} MB e ${LIVRE_MB:-?} MB livres em disco."
fi

azul '== 3/4  Baixando e trocando =='
docker compose pull -q evolution
docker compose up -d evolution >/dev/null
printf '  esperando a Evolution responder'
SUBIU=0
for _ in $(seq 1 36); do
  sleep 5; printf '.'
  if [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 8 "https://${DOMINIO}/" || echo 000)" = '200' ]; then SUBIU=1; break; fi
done
echo
if [ "$SUBIU" != 1 ]; then
  vermelho '  A Evolution não respondeu em 3 minutos.'
  echo    '  Veja o que ela diz:   docker compose logs evolution --tail 40'
  echo    "  Para voltar atrás:    troque a imagem no docker-compose.yml para ${ATUAL} e rode este script de novo."
  exit 1
fi
verde "  no ar: $(docker inspect evolution --format '{{.Config.Image}}')"

azul '== 4/4  Os números (pode levar 1 a 2 minutos para todos voltarem) =='
sleep 25
curl -s --max-time 20 "https://${DOMINIO}/instance/fetchInstances" -H "apikey: ${API_KEY}" | python3 -c '
import json, sys
try: d = json.load(sys.stdin)
except Exception: sys.exit("  não li a lista de números")
for i in (d if isinstance(d, list) else []):
    n = i.get("name") or (i.get("instance") or {}).get("instanceName") or "?"
    s = i.get("connectionStatus") or (i.get("instance") or {}).get("state") or "?"
    print("  %-46s %s" % (n, {"open": "conectado", "connecting": "conectando…", "close": "desconectado"}.get(s, s)))'
echo
echo '  Quem estava conectado antes e aparece "conectando…" volta sozinho; rode de novo o diagnóstico em 2 minutos.'
echo '  Quem já estava desconectado antes continua desconectado (precisa parear pela Plataforma).'
