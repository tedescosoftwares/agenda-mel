#!/usr/bin/env bash
#
# MIMO — manda mensagens de teste por um número e mostra o que o WhatsApp respondeu.
#
#   ./teste-envio.sh mimo-disparo-2
#
# Para quando o número está "conectado", a Evolution aceita o envio e a mensagem não chega.
# Manda direto pela Evolution (sem passar pelo app):
#   teste A: para o NÚMERO de telefone;
#   teste B: para o código interno do contato (@lid), se o app já conhece esse código.
# Depois procura no log da Evolution a resposta do WhatsApp a cada uma (inclusive a recusa, com o código do erro).
# O número de destino é digitado escondido e nunca aparece na saída: pode colar tudo.
set -uo pipefail
cd "$(dirname "$0")"
azul()    { printf '\033[1;34m%s\033[0m\n' "$*"; }
verde()   { printf '\033[1;32m%s\033[0m\n' "$*"; }
amarelo() { printf '\033[1;33m%s\033[0m\n' "$*"; }
vermelho(){ printf '\033[1;31m%s\033[0m\n' "$*"; }

[ -f .env ] || { vermelho 'Não achei o .env.'; exit 1; }
# shellcheck disable=SC1091
set -a; . ./.env; set +a
# shellcheck disable=SC1091
[ -f .supabase ] && { set -a; . ./.supabase; set +a; }
[ -n "${DOMINIO:-}" ] && [ -n "${API_KEY:-}" ] || { vermelho 'Falta DOMINIO ou API_KEY no .env.'; exit 1; }
INST=${1:-mimo-disparo-2}
EVO="https://${DOMINIO}"
estado() { curl -s --max-time 15 "${EVO}/instance/connectionState/${INST}" -H "apikey: ${API_KEY}" | python3 -c 'import sys,json
try: print(json.load(sys.stdin).get("instance",{}).get("state",""))
except Exception: print("")' 2>/dev/null; }

azul "== 1/4  A Evolution registra as recusas do WhatsApp? =="
if docker inspect evolution --format '{{range .Config.Env}}{{println .}}{{end}}' 2>/dev/null | grep -qx 'LOG_BAILEYS=warn'; then
  verde '  sim'
else
  amarelo '  ainda não: reiniciando só a Evolution para ligar isso (os números voltam sozinhos em 1 a 2 minutos)…'
  docker compose up -d evolution >/dev/null 2>&1 || { vermelho '  não consegui reiniciar a Evolution.'; exit 1; }
  printf '  esperando'
  for _ in $(seq 1 36); do sleep 5; printf '.'; [ "$(estado)" = 'open' ] && break; done; echo
fi
E=$(estado)
[ "$E" = 'open' ] || { vermelho "  O número '${INST}' não está conectado (estado: ${E:-sem resposta}). Conecte pela Plataforma e rode de novo."; exit 1; }
verde "  '${INST}' conectado"

azul '== 2/4  Destino =='
read -rsp '  Número de destino com DDD (só dígitos; não aparece na tela): ' N; echo
N=$(printf '%s' "$N" | tr -cd '0-9'); case "${#N}" in 10|11) N="55${N}";; esac
case "$N" in 55??????????|55???????????) : ;; *) vermelho '  Número inválido.'; exit 1;; esac
echo "  final ${N: -4}"
curl -s --max-time 20 -X POST "${EVO}/chat/whatsappNumbers/${INST}" -H "apikey: ${API_KEY}" -H 'Content-Type: application/json' -d "{\"numbers\":[\"${N}\"]}" | python3 -c '
import json, sys
try: d = json.load(sys.stdin)
except Exception: sys.exit("  a Evolution não respondeu à consulta do número")
x = (d[0] if isinstance(d, list) and d else {}) or {}
jid = str(x.get("jid") or "")
print("  o WhatsApp conhece esse número:", x.get("exists"), "· endereço devolvido:", "código interno" if jid.endswith("@lid") else "número" if jid.endswith("@s.whatsapp.net") else (jid.split("@")[-1] or "nenhum"), "· veio código interno junto:", "sim" if x.get("lid") else "não")'

# o código interno do contato, se o app já aprendeu (qualquer conversa do Copiloto com esse telefone)
LID=''
if [ -n "${PROJECT_REF:-}" ] && [ -n "${SERVICE_ROLE_KEY:-}" ]; then
  LID=$(curl -s --max-time 10 "https://${PROJECT_REF}.supabase.co/rest/v1/abordagem_conversas?select=lid&lid=not.is.null&telefone=like.*${N: -8}&order=criado_em.desc&limit=1" \
    -H "apikey: ${SERVICE_ROLE_KEY}" -H "Authorization: Bearer ${SERVICE_ROLE_KEY}" | python3 -c 'import json,sys,re
try: d=json.load(sys.stdin)
except Exception: d=[]
l=str((d[0] if isinstance(d,list) and d else {}).get("lid") or "")
print(l if re.fullmatch(r"\d{5,}",l) else "")' 2>/dev/null)
fi

azul '== 3/4  Enviando =='
mandar() { # destino texto -> imprime o id da mensagem (ou nada) e o resumo no stderr
  curl -s --max-time 40 -X POST "${EVO}/message/sendText/${INST}" -H "apikey: ${API_KEY}" -H 'Content-Type: application/json' -d "{\"number\":\"$1\",\"text\":\"$2\"}" | python3 -c '
import json, sys
try: d = json.load(sys.stdin)
except Exception: sys.stderr.write("    a Evolution não respondeu\n"); sys.exit()
if isinstance(d, dict) and d.get("key"):
    sys.stderr.write("    a Evolution aceitou (situação inicial: %s)\n" % d.get("status")); print(d["key"].get("id") or "")
else:
    r = d.get("response") if isinstance(d, dict) else d
    sys.stderr.write("    a Evolution RECUSOU: %s %s\n" % (d.get("status") if isinstance(d, dict) else "", str((r or {}).get("message") if isinstance(r, dict) else r)[:160]))'
}
DESDE=$(date -u +%Y-%m-%dT%H:%M:%SZ)
echo '  teste A — pelo número de telefone:'
IDA=$(mandar "$N" 'teste A (pelo numero)')
IDB=''
if [ -n "$LID" ]; then
  echo '  teste B — pelo código interno do contato:'
  IDB=$(mandar "${LID}@lid" 'teste B (pelo codigo interno)')
else
  amarelo '  teste B não feito: o app ainda não conhece o código interno desse contato.'
fi

azul '== 4/4  O que o WhatsApp respondeu (esperando 15 segundos) =='
sleep 15
LOG=$(docker compose logs evolution --since "$DESDE" 2>/dev/null | grep -viE 'privKey|pubKey|rootKey|chainKey|baseKey|EphemeralKey|IdentityKey|registrationId|wuid:|conversation:|text:|caption:|pushName')
ver() { # rotulo id
  [ -n "$2" ] || { echo "  $1: não saiu da Evolution."; return; }
  ACHOU=$(printf '%s\n' "$LOG" | grep -F "$2" | grep -iE 'error|ack|status' | sed -E 's/[0-9]{8,}([0-9]{4})/…\1/g' | cut -c1-260 | tail -4)
  if printf '%s' "$ACHOU" | grep -qi 'error in ack'; then
    vermelho "  $1: o WhatsApp RECUSOU. Código do erro: $(printf '%s' "$ACHOU" | grep -oE '"error":"?[0-9]+' | grep -oE '[0-9]+' | head -1)"
  elif [ -n "$ACHOU" ]; then echo "  $1: o log fala dela:"
  else echo "  $1: nenhuma recusa no log (ou foi aceita, ou o WhatsApp não respondeu nada)."; fi
  [ -n "$ACHOU" ] && printf '%s\n' "$ACHOU" | sed 's/^/      /'
}
ver 'teste A' "$IDA"
[ -n "$LID" ] && ver 'teste B' "$IDB"
OUTRAS=$(printf '%s\n' "$LOG" | grep -iE 'error in ack|stream errored|rate-overlimit|not-acceptable' | sed -E 's/[0-9]{8,}([0-9]{4})/…\1/g' | cut -c1-260 | tail -6)
[ -n "$OUTRAS" ] && { echo '  outros avisos do WhatsApp neste intervalo:'; printf '%s\n' "$OUTRAS" | sed 's/^/      /'; }
echo
echo '  Agora olhe o celular de destino: chegou "teste A"? chegou "teste B"?'
