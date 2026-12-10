#!/usr/bin/env bash
#
# Testa a corrente inteira e diz onde quebrou.
#
#   ./diagnostico.sh
#
# Não muda nada. Só olha. Pode colar a saída — os segredos saem
# mascarados.

cd "$(dirname "$0")"

ok()    { printf '  \033[1;32m[ok]\033[0m    %s\n' "$*"; }
falha() { printf '  \033[1;31m[FALHA]\033[0m %s\n' "$*"; PROBLEMAS=$((PROBLEMAS+1)); }
nota()  { printf '          %s\n' "$*"; }
titulo(){ printf '\n\033[1;34m%s\033[0m\n' "$*"; }
PROBLEMAS=0

mascara() { printf '%s' "${1:0:6}…${1: -4}"; }

[ -f .env ] || { echo 'Sem .env. Rode ./bootstrap.sh'; exit 1; }
set -a; . ./.env; set +a
[ -f .supabase ] && { set -a; . ./.supabase; set +a; }

# ---------------------------------------------------------------
titulo '1. Os containers'
for c in evolution evolution_postgres evolution_redis evolution_caddy; do
  if docker ps --format '{{.Names}}' | grep -qx "$c"; then ok "$c de pé"; else falha "$c fora do ar"; fi
done

# ---------------------------------------------------------------
titulo '2. A Evolution responde'
CODIGO=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "https://${DOMINIO}/" || echo 000)
if [ "$CODIGO" = '200' ]; then ok "https://${DOMINIO} responde"
else falha "https://${DOMINIO} devolveu HTTP ${CODIGO}"; nota 'DNS, Caddy ou o container.'; fi

NO_CONTAINER=$(docker compose exec -T evolution printenv AUTHENTICATION_API_KEY 2>/dev/null | tr -d '\r\n')
if [ "$NO_CONTAINER" = "$API_KEY" ]; then ok 'a chave do .env é a que o container usa'
else falha 'chave do .env diferente da do container'; nota 'docker compose up -d --force-recreate evolution'; fi

# ---------------------------------------------------------------
titulo '3. A instância do WhatsApp'
INST=$(curl -s --max-time 15 "https://${DOMINIO}/instance/fetchInstances" -H "apikey: ${API_KEY}")
NOME=$(printf '%s' "$INST" | python3 -c '
import json,sys
try: d=json.load(sys.stdin)
except Exception: sys.exit()
for i in (d if isinstance(d,list) else []):
    n=i.get("name") or (i.get("instance") or {}).get("instanceName")
    if n: print(n); break' 2>/dev/null)
STATUS=$(printf '%s' "$INST" | python3 -c '
import json,sys
try: d=json.load(sys.stdin)
except Exception: sys.exit()
for i in (d if isinstance(d,list) else []):
    s=i.get("connectionStatus") or (i.get("instance") or {}).get("state")
    if s: print(s); break' 2>/dev/null)

if [ -n "$NOME" ]; then ok "instância \"${NOME}\" · estado: ${STATUS:-?}"
  [ "$STATUS" = 'open' ] || { falha 'a instância NÃO está conectada'; nota "Escaneie o QR em https://${DOMINIO}/manager"; }
else falha 'nenhuma instância'; nota "Resposta: ${INST:0:200}"; fi

# ---------------------------------------------------------------
titulo '4. O webhook aponta pro app'
WH=$(curl -s --max-time 10 "https://${DOMINIO}/webhook/find/${NOME}" -H "apikey: ${API_KEY}")
URL_WH=$(printf '%s' "$WH" | python3 -c '
import json,sys
try: d=json.load(sys.stdin)
except Exception: sys.exit()
print((d.get("webhook") or d).get("url",""))' 2>/dev/null)
ATIVO=$(printf '%s' "$WH" | python3 -c '
import json,sys
try: d=json.load(sys.stdin)
except Exception: sys.exit()
print((d.get("webhook") or d).get("enabled",""))' 2>/dev/null)

if [ -n "$URL_WH" ]; then
  ok "url: $(printf '%s' "$URL_WH" | sed 's/token=.*/token=***/')"
  [ "$ATIVO" = 'True' ] || [ "$ATIVO" = 'true' ] || falha "webhook DESLIGADO (enabled=${ATIVO})"
  case "$URL_WH" in
    *"${PROJECT_REF:-XXNADAXX}"*) ok 'aponta para o projeto certo' ;;
    *) falha 'a URL não tem o ref do projeto que está no .supabase' ;;
  esac
else falha 'nenhum webhook configurado'; nota "Resposta: ${WH:0:200}"; fi

# ---------------------------------------------------------------
titulo '5. O Supabase'
if [ -z "${PROJECT_REF:-}" ] || [ -z "${SERVICE_ROLE_KEY:-}" ]; then
  falha 'sem .supabase — rode ./disparar.sh uma vez para gravar'
else
  API="https://${PROJECT_REF}.supabase.co/rest/v1"
  H1="apikey: ${SERVICE_ROLE_KEY}"
  H2="Authorization: Bearer ${SERVICE_ROLE_KEY}"

  CH=$(curl -s --max-time 10 "${API}/whatsapp_channels?select=canal,identificador,ativo" -H "$H1" -H "$H2")
  case "$CH" in
    \[*)
      ok "canais: ${CH}"
      case "$CH" in
        *'"canal":"evolution"'*) ok 'algum salão está no canal evolution' ;;
        *) falha 'nenhum salão no canal evolution — a fila nunca sai'
           nota "update public.whatsapp_channels set canal='evolution', identificador='${NOME}' where salon_id=(select id from public.salons where slug='espaco-mel');" ;;
      esac
      case "$CH" in
        *"\"identificador\":\"${NOME}\""*) ok "identificador bate com a instância (${NOME})" ;;
        *) falha "o identificador no banco não é \"${NOME}\"" ;;
      esac ;;
    *) falha "não li whatsapp_channels: ${CH:0:200}" ;;
  esac

  titulo '6. A fila'
  OUT=$(curl -s --max-time 10 "${API}/message_outbox?select=status,canal,kind,erro,criado_em&order=criado_em.desc&limit=5" -H "$H1" -H "$H2")
  echo "  ${OUT:0:900}"
  case "$OUT" in
    '[]') nota 'fila vazia — nenhum aviso virou mensagem ainda' ;;
    *'"status":"falhou"'*) falha 'tem mensagem com falha — veja o campo erro acima' ;;
    *'"status":"na_fila"'*) nota 'tem mensagem esperando: rode ./disparar.sh' ;;
  esac

  titulo '7. As respostas que chegaram'
  IN=$(curl -s --max-time 10 "${API}/whatsapp_inbox?select=recebido_em,texto,acao&order=recebido_em.desc&limit=5" -H "$H1" -H "$H2")
  echo "  ${IN:0:700}"
  [ "$IN" = '[]' ] && nota 'nenhuma resposta registrada — se você respondeu no WhatsApp, o webhook não chegou'

  titulo '8. A função de envio'
  RESP=$(curl -s --max-time 30 -X POST \
    "https://${PROJECT_REF}.supabase.co/functions/v1/enviar-whatsapp" \
    -H "$H2" -H 'Content-Type: application/json' -d '{}')
  echo "  ${RESP:0:300}"
  case "$RESP" in
    *puxadas*) ok 'a função respondeu' ;;
    *) falha 'a função não respondeu como esperado' ;;
  esac

  # ---------------------------------------------------------------
  # Os números de vendas (Copiloto) têm instância própria. O resto deste diagnóstico só olha a primeira instância;
  # aqui cada número de vendas é seguido de ponta a ponta: conexão, webhook, o que a Evolution guardou, o que chegou
  # ao app e o que o log dela reclamou. Só os 4 últimos dígitos de cada telefone aparecem; nenhum texto de mensagem.
  titulo '9. Os números de vendas (Copiloto)'
  nota 'Para valer: mande um "oi" de OUTRO celular para o número de vendas, espere 15 segundos e rode de novo.'
  TMPD=$(mktemp -d)
  curl -s --max-time 10 "${API}/disparo_numeros?select=instancia,rotulo" -H "$H1" -H "$H2" > "$TMPD/chips.json"
  CHIPS=$(python3 -c '
import json,sys,re
try: d=json.load(open(sys.argv[1]))
except Exception: sys.exit()
for i in (d if isinstance(d,list) else []):
    n=str(i.get("instancia") or "")
    if re.fullmatch(r"[A-Za-z0-9_.-]+",n): print(n)' "$TMPD/chips.json" 2>/dev/null)
  [ -n "$CHIPS" ] || nota "nenhum número de vendas cadastrado (ou não li a lista: $(head -c 160 "$TMPD/chips.json"))"
  for C in $CHIPS; do
    printf '\n  \033[1m— %s —\033[0m\n' "$C"
    EST=$(curl -s --max-time 15 "https://${DOMINIO}/instance/connectionState/${C}" -H "apikey: ${API_KEY}" | python3 -c '
import json,sys
try: print((json.load(sys.stdin).get("instance") or {}).get("state",""))
except Exception: pass' 2>/dev/null)
    if [ "$EST" = 'open' ]; then ok 'conectado ao WhatsApp (open)'; else falha "estado: ${EST:-a Evolution não respondeu por ele}"; fi

    curl -s --max-time 10 "https://${DOMINIO}/webhook/find/${C}" -H "apikey: ${API_KEY}" > "$TMPD/wh.json"
    WHC=$(python3 -c '
import json,sys,re
try: d=json.load(open(sys.argv[1]))
except Exception: d=None
w=(d.get("webhook") or d) if isinstance(d,dict) else {}
url=str(w.get("url") or "")
print(re.sub(r"token=.*","token=***",url))
print(str(w.get("enabled","")).lower())
print(",".join(w.get("events") or []))
print("sim" if "token=" in url else "nao")' "$TMPD/wh.json" 2>/dev/null)
    WH_URL=$(printf '%s\n' "$WHC" | sed -n 1p); WH_ON=$(printf '%s\n' "$WHC" | sed -n 2p)
    WH_EV=$(printf '%s\n' "$WHC" | sed -n 3p);  WH_TK=$(printf '%s\n' "$WHC" | sed -n 4p)
    if [ -z "$WH_URL" ]; then falha "sem webhook: nada do que chega nele vai para o app ($(head -c 120 "$TMPD/wh.json"))"
    else
      ok "webhook: ${WH_URL}"
      [ "$WH_ON" = 'true' ] || falha "webhook DESLIGADO (enabled=${WH_ON})"
      case "$WH_URL" in *"${PROJECT_REF}"*whatsapp-webhook*) : ;; *) falha 'o webhook não aponta para o whatsapp-webhook deste projeto' ;; esac
      [ "$WH_TK" = 'sim' ] || falha 'o webhook está sem o token na URL: o app recusa (403)'
      case "$WH_EV" in *MESSAGES_UPSERT*) ok "eventos: ${WH_EV}" ;; *) falha "o webhook não avisa mensagem recebida (eventos: ${WH_EV:-nenhum})" ;; esac
    fi

    curl -s --max-time 20 -X POST "https://${DOMINIO}/chat/findMessages/${C}" -H "apikey: ${API_KEY}" \
      -H 'Content-Type: application/json' -d '{"where":{},"page":1,"offset":40}' > "$TMPD/msgs.json"
    curl -s --max-time 10 "${API}/abordagem_conversas?select=id,lid&instancia=eq.${C}&arquivada_em=is.null" -H "$H1" -H "$H2" > "$TMPD/conv.json"
    curl -s --max-time 10 "${API}/abordagem_mensagens?select=direcao,em,status,abordagem_conversas!inner(instancia)&abordagem_conversas.instancia=eq.${C}&order=em.desc&limit=40" -H "$H1" -H "$H2" > "$TMPD/app.json"
    curl -s --max-time 10 "${API}/abordagem_presenca_diag?select=em,tipo,presenca,casou,total&instancia=eq.${C}&order=em.desc&limit=4" -H "$H1" -H "$H2" > "$TMPD/pres.json"
    PYTHONIOENCODING=utf-8 python3 - "$TMPD" <<'PYDIAG'
import json, sys, os, re, time
from datetime import datetime, timezone, timedelta
d = sys.argv[1]
BR = timezone(timedelta(hours=-3))
agora = time.time()
def ler(n):
    try: return json.load(open(os.path.join(d, n)))
    except Exception: return None
def cru(n):
    try: return re.sub(r'\d{6,}(\d{4})', r'…\1', open(os.path.join(d, n)).read(200))
    except Exception: return ''
def ha(ts):
    if not ts: return 'nunca'
    m = int((agora - ts) / 60)
    quando = datetime.fromtimestamp(ts, BR).strftime('%d/%m %H:%M')
    return f'{quando} (há {m} min)' if m < 180 else f'{quando} (há {m // 60} h)'
def segundos(v):
    if isinstance(v, dict): v = v.get('low')
    try: v = float(v)
    except Exception: return 0
    return v / 1000 if v > 1e12 else v
def iso(t):
    try: return datetime.fromisoformat(re.sub(r'\.\d+', '', str(t)).replace('Z', '+00:00')).timestamp()
    except Exception: return 0
def final(j):
    n = re.sub(r'\D', '', str(j).split('@')[0].split(':')[0])
    return n[-4:] if n else '?'

# o que a Evolution guardou
m = ler('msgs.json')
recs = None
if isinstance(m, dict):
    x = m.get('messages', m)
    recs = x.get('records') if isinstance(x, dict) else x
elif isinstance(m, list): recs = m
ev_rec = ev_env = 0
if not isinstance(recs, list):
    print('          a Evolution não listou as mensagens guardadas:', cru('msgs.json'))
else:
    # o que o WhatsApp respondeu a cada envio, segundo a Evolution (PENDING = aceitou mas não confirmou; ERROR = recusou)
    def situacao(r):
        mu = r.get('MessageUpdate') or r.get('messageUpdate') or []
        ult = (mu[-1] or {}).get('status') if isinstance(mu, list) and mu else None
        return ' / '.join(str(x) for x in (r.get('status'), ult) if x) or 'sem situação'
    linhas = []
    # cada envio fica guardado duas vezes (pelo número e pelo identificador interno): o id é o mesmo?
    ao_numero = {str((r.get('key') or {}).get('id')) for r in recs if str((r.get('key') or {}).get('remoteJid') or '').endswith('@s.whatsapp.net')}
    for r in recs:
        k = r.get('key') or {}
        jid = str(k.get('remoteJid') or '')
        if '@g.us' in jid or 'broadcast' in jid or 'newsletter' in jid: continue
        ts = segundos(r.get('messageTimestamp'))
        minha = k.get('fromMe') in (True, 'true')
        if minha: ev_env = max(ev_env, ts)
        else: ev_rec = max(ev_rec, ts)
        alt = [str(k.get(c) or r.get(c) or '') for c in ('remoteJidAlt', 'senderPn', 'participantAlt')]
        tem_num = jid.endswith('@s.whatsapp.net') or any(a.endswith('@s.whatsapp.net') for a in alt)
        linhas.append((ts, f"{'ENVIADA ' if minha else 'RECEBIDA'} {ha(ts)} · contato final {final(jid)} · "
                           f"{'identificador interno' if jid.endswith('@lid') else 'número'}"
                           f"{'' if tem_num else ' SEM número ao lado'} · {r.get('messageType') or '?'}"
                           f"{(' · mesmo id do envio ao número: ' + ('sim' if str(k.get('id')) in ao_numero else 'não')) if minha and jid.endswith('@lid') else ''}"
                           f"{(' · WhatsApp: ' + situacao(r)) if minha else ''}"))
    linhas.sort(reverse=True)
    print(f'          Evolution: última RECEBIDA {ha(ev_rec)} · última ENVIADA {ha(ev_env)}')
    for _, l in linhas[:8]: print('            ', l)

# o que chegou ao app
a = ler('app.json')
app_rec = app_env = 0
if not isinstance(a, list):
    print('          não li as mensagens do Copiloto no app:', cru('app.json'))
else:
    for r in a:
        t = iso(r.get('em'))
        if r.get('direcao') == 'cliente': app_rec = max(app_rec, t)
        else: app_env = max(app_env, t)
    st = [str(r.get('status') or 'sem status') for r in a if r.get('direcao') == 'equipe'][:6]
    print(f'          App:       última RECEBIDA {ha(app_rec)} · última ENVIADA {ha(app_env)}')
    print('             situação das últimas enviadas:', ', '.join(st) or 'nenhuma')
c = ler('conv.json')
if isinstance(c, list):
    print(f"          conversas abertas: {len(c)} · com o identificador interno guardado: {sum(1 for x in c if x.get('lid'))}")
p = ler('pres.json')
if isinstance(p, list) and p:
    print('          avisos de presença ("digitando") que chegaram ao app:')
    for x in p: print(f"             {ha(iso(x.get('em')))} · {x.get('tipo')} · {x.get('presenca')} · achou a conversa: {x.get('casou')} · total {x.get('total')}")
elif isinstance(p, list): print('          nenhum aviso de presença chegou ao app por este número')

# onde parou
V, F = '\033[1;31m', '\033[0m'
falhou = True
if isinstance(recs, list) and isinstance(a, list):
    if ev_rec and ev_rec > app_rec + 120:
        print(f'  {V}[FALHA]{F} a Evolution RECEBEU mensagem depois da última que o app registrou: o que se perde é o caminho Evolution → app.')
    elif ev_rec and agora - ev_rec > 600:
        print(f'  {V}[FALHA]{F} a Evolution não guardou nenhuma mensagem recebida nos últimos 10 min: se você mandou o "oi" agora, ela não está chegando à Evolution (a sessão deste número com o WhatsApp não está recebendo).')
    elif not ev_rec:
        print(f'  {V}[FALHA]{F} a Evolution não tem nenhuma mensagem RECEBIDA guardada para este número.')
    else:
        falhou = False
        print('  \033[1;32m[ok]\033[0m    a última recebida na Evolution também está no app.')
else: falhou = False
sys.exit(3 if falhou else 0)
PYDIAG
    [ $? -eq 3 ] && PROBLEMAS=$((PROBLEMAS+1))

    nota 'o que o log da Evolution falou deste número (e de entrega ao app) nos últimos 30 min:'
    docker compose logs evolution --since 30m 2>/dev/null \
      | grep -iE "${C}|decrypt|bad mac|no session|no matching sessions|webhook|ETIMEDOUT|ECONNRESET|stream errored|conflict|timed out|error in ack|rate-overlimit|not-acceptable|forbidden" \
      | grep -viE "privKey|pubKey|rootKey|chainKey|baseKey|EphemeralKey|IdentityKey|registrationId|wuid:" \
      | sed -E 's/eyJ[A-Za-z0-9._-]+/***/g; s/token=[^ "&]*/token=***/g; s/[0-9]{6,}([0-9]{4})/…\1/g' \
      | cut -c1-240 | tail -25 | sed 's/^/            /'
  done
  rm -rf "$TMPD"
fi

# ---------------------------------------------------------------
titulo 'Resumo'
if [ "$PROBLEMAS" -eq 0 ]; then
  printf '  \033[1;32mNenhum problema encontrado.\033[0m\n'
else
  printf '  \033[1;31m%s ponto(s) com problema acima.\033[0m\n' "$PROBLEMAS"
fi
echo
