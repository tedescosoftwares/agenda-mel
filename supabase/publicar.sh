#!/usr/bin/env bash
#
# Agenda Mel — publica as Edge Functions no Supabase.
#
#   ./supabase/publicar.sh          publica as duas
#   ./supabase/publicar.sh --trocar esquece o token e pergunta de novo
#
# Existe porque `supabase functions deploy` sozinho falha com
# "Access token not provided", e porque o webhook PRECISA do
# --no-verify-jwt: quem chama ele é a Evolution, que não tem JWT do
# Supabase. Publicar sem essa opção derruba o bot inteiro com 401, e o
# erro aparece do lado da Evolution, não aqui — dá para perder uma
# tarde procurando no lugar errado.
#
# O token fica em evolution/.env, o mesmo lugar que o conectar.sh usa.
# Um arquivo só de credenciais é mais fácil de proteger que três.

set -euo pipefail
cd "$(dirname "$0")/.."
RAIZ=$(pwd)
ENV=evolution/.env

verde()   { printf '\033[1;32m%s\033[0m\n' "$*"; }
amarelo() { printf '\033[1;33m%s\033[0m\n' "$*"; }
vermelho(){ printf '\033[1;31m%s\033[0m\n' "$*"; }
azul()    { printf '\033[1;34m%s\033[0m\n' "$*"; }

# 5.81.2: a CLI na versão em que este script foi conferido. A VPS nova não trouxe a CLI da máquina antiga, e a "latest"
# (3.x) pede confirmação a cada função e trata --project-ref como obsoleto: com a saída escondida, o script parecia
# travado. Sem CLI, ou com uma 3.x, instala a 2.72.7 sozinho (uma vez).
CLI_VERSAO=v2.72.7
instalar_cli() {
  local arq=amd64
  case "$(uname -m)" in aarch64|arm64) arq=arm64 ;; esac
  local url="https://github.com/supabase/cli/releases/download/$CLI_VERSAO/supabase_linux_$arq.tar.gz"
  amarelo "$1 Instalando a $CLI_VERSAO (uma vez só, uns 30 segundos)..."
  if curl -fsSL "$url" | sudo -n tar -xz -C /usr/local/bin supabase && command -v supabase >/dev/null; then
    hash -r
    verde "  instalada: $(supabase --version 2>/dev/null | head -1)"
  else
    vermelho 'Não consegui instalar sozinha. Rode na mão (opção 1 do bat) e depois a opção 9 de novo:'
    echo "  curl -fsSL $url | sudo tar -xz -C /usr/local/bin supabase"
    exit 1
  fi
}
if ! command -v supabase >/dev/null; then
  instalar_cli 'A CLI do Supabase não está nesta máquina.'
elif ! supabase --version 2>/dev/null | head -1 | grep -qE '^v?[12]\.'; then
  instalar_cli "A CLI do Supabase daqui é a $(supabase --version 2>/dev/null | head -1), que este script ainda não usa."
fi

if [ "${1:-}" = '--trocar' ]; then
  [ -f "$ENV" ] && sed -i '/^SUPABASE_ACCESS_TOKEN=/d' "$ENV"
  unset SUPABASE_ACCESS_TOKEN
fi

# 1. De onde vêm as credenciais -------------------------------------------
if [ -f "$ENV" ]; then
  # shellcheck disable=SC1090
  set -a; . "./$ENV"; set +a
fi

if [ -z "${PROJECT_REF:-}" ]; then
  echo 'REF DO PROJETO: no dashboard do Supabase a URL é'
  echo '   supabase.com/dashboard/project/XXXXXXXX   <- é esse XXXXXXXX'
  read -rp '   Ref: ' PROJECT_REF
  PROJECT_REF=$(printf '%s' "$PROJECT_REF" | tr -d ' \t\r\n')
  if [ -n "$PROJECT_REF" ] && [ -f "$ENV" ]; then
    printf 'PROJECT_REF=%s\n' "$PROJECT_REF" >> "$ENV"
    verde "Guardado em $ENV — da próxima vez não pergunto."
  fi
fi

if [ -z "${SUPABASE_ACCESS_TOKEN:-}" ]; then
  echo
  echo 'TOKEN DE ACESSO: supabase.com/dashboard/account/tokens'
  echo '   -> Generate new token -> copie. Começa com sbp_'
  read -rsp '   Token: ' SUPABASE_ACCESS_TOKEN
  echo
  SUPABASE_ACCESS_TOKEN=$(printf '%s' "$SUPABASE_ACCESS_TOKEN" | tr -d ' \t\r\n')

  case "$SUPABASE_ACCESS_TOKEN" in
    sbp_*) ;;
    *) vermelho 'Isso não parece um token de acesso: ele começa com sbp_.'
       echo '   A chave de serviço (eyJ.../sb_secret_...) é outra coisa e não serve aqui.'
       exit 1 ;;
  esac

  if [ -f "$ENV" ]; then
    printf 'SUPABASE_ACCESS_TOKEN=%s\n' "$SUPABASE_ACCESS_TOKEN" >> "$ENV"
    chmod 600 "$ENV"
    verde "Guardado em $ENV — da próxima vez não pergunto."
  fi
fi
export SUPABASE_ACCESS_TOKEN

[ -n "${PROJECT_REF:-}" ] || { vermelho 'Sem o ref do projeto não dá.'; exit 1; }

# 2. Publicar ---------------------------------------------------------------
azul "== Publicando em $PROJECT_REF =="

echo 'enviar-whatsapp...'
supabase functions deploy enviar-whatsapp --project-ref "$PROJECT_REF" >/dev/null
verde '  no ar'

echo 'whatsapp-webhook (com --no-verify-jwt)...'
supabase functions deploy whatsapp-webhook --project-ref "$PROJECT_REF" --no-verify-jwt >/dev/null
verde '  no ar'

echo 'enviar-email (Resend)...'
supabase functions deploy enviar-email --project-ref "$PROJECT_REF" >/dev/null
verde '  no ar'

echo 'enviar-push (avisos no celular)...'
supabase functions deploy enviar-push --project-ref "$PROJECT_REF" >/dev/null
verde '  no ar'

echo 'conta-recebimento (Asaas BaaS)...'
supabase functions deploy conta-recebimento --project-ref "$PROJECT_REF" >/dev/null
verde '  no ar'

echo 'pagamento-criar (PIX)...'
supabase functions deploy pagamento-criar --project-ref "$PROJECT_REF" >/dev/null
verde '  no ar'

echo 'pagamento-webhook (com --no-verify-jwt)...'
supabase functions deploy pagamento-webhook --project-ref "$PROJECT_REF" --no-verify-jwt >/dev/null
verde '  no ar'

echo 'pagamento-cuidar (estornos e baixas)...'
supabase functions deploy pagamento-cuidar --project-ref "$PROJECT_REF" >/dev/null
verde '  no ar'

echo 'sinal-pix (sinal recebido pela MIMO: chave e saque)...'
supabase functions deploy sinal-pix --project-ref "$PROJECT_REF" >/dev/null
verde '  no ar'

echo 'assinatura-metodo (cartão, Pix Automático, Pix à vista)...'
supabase functions deploy assinatura-metodo --project-ref "$PROJECT_REF" >/dev/null
verde '  no ar'

echo 'assinatura-cuidar (cobranças da MIMO)...'
supabase functions deploy assinatura-cuidar --project-ref "$PROJECT_REF" >/dev/null
verde '  no ar'

echo 'clima (o tempo no painel)...'
supabase functions deploy clima --project-ref "$PROJECT_REF" >/dev/null

echo 'mel (o que a Mel fala)...'
supabase functions deploy mel --project-ref "$PROJECT_REF" >/dev/null

echo 'descricao-servico (a IA escreve a descrição do serviço)...'
supabase functions deploy descricao-servico --project-ref "$PROJECT_REF" >/dev/null
verde '  no ar'

echo 'pagina-publica (prévia do link, com --no-verify-jwt)...'
supabase functions deploy pagina-publica --project-ref "$PROJECT_REF" --no-verify-jwt >/dev/null
verde '  no ar'

# sem JWT: o dono do salão não tem login; o token do link (165) é a credencial, conferido no banco
echo 'guia-fotos-dono (o dono manda as fotos pelo link do e-mail, com --no-verify-jwt)...'
supabase functions deploy guia-fotos-dono --project-ref "$PROJECT_REF" --no-verify-jwt >/dev/null
verde '  no ar'

# JWT normal: quem chama é a Plataforma logada (a função confere eh_plataforma). 4.3: dá a URL de envio das fotos do
# guia no S3 da AWS (img.mimo.com.vc) e apaga de lá; precisa dos secrets AWS_FOTOS_CHAVE_ID e AWS_FOTOS_CHAVE_SECRETA
echo 'guia-fotos (as fotos do guia no S3: enviar e apagar)...'
supabase functions deploy guia-fotos --project-ref "$PROJECT_REF" >/dev/null
verde '  no ar'

# JWT normal: quem chama é a Plataforma logada (a função confere eh_plataforma). 4.4: o disparo do WhatsApp do guia
# (os chips de disparo, a IA que escreve, o teste e o envio um por um)
echo 'disparo (mensagem para quem conversou com a Mel)...'
supabase functions deploy disparo --project-ref "$PROJECT_REF" >/dev/null
verde '  no ar'

# JWT normal: quem chama é a Plataforma logada (a função confere eh_plataforma)
echo 'guia-gerar (texto do guia de salões com IA)...'
supabase functions deploy guia-gerar --project-ref "$PROJECT_REF" >/dev/null
verde '  no ar'

# JWT normal: quem chama é a Plataforma logada (a função confere eh_plataforma). A conversa da Mel com a cliente
# chega pelo whatsapp-webhook (a instância do guia é reconhecida lá); aqui só conectar, simular e reenviar (3.48)
echo 'guia-whats (o WhatsApp do guia: conectar, simular, reenviar)...'
supabase functions deploy guia-whats --project-ref "$PROJECT_REF" >/dev/null
verde '  no ar'

# JWT normal: quem chama é a Plataforma logada (a função confere eh_plataforma). A conversa da assistente
# comercial chega pelo whatsapp-webhook (a instância comercial é reconhecida lá); aqui o painel: estado,
# conectar, desconectar, simular, responder (3.74)
echo 'comercial (o WhatsApp comercial: conectar, simular, responder pelo painel)...'
supabase functions deploy comercial --project-ref "$PROJECT_REF" >/dev/null
verde '  no ar'

# JWT normal: quem chama é quem administra o salão (a função confere is_admin_do_salao). A conversa da assistente
# chega pelo whatsapp-webhook; aqui a tela Assistente do WhatsApp: estado, conectar o número do salão, desconectar,
# testar (3.95; usa ANTHROPIC_API_KEY, com GROQ_API_KEY de reserva)
echo 'assistente (a assistente do WhatsApp do salão: número próprio e teste)...'
supabase functions deploy assistente --project-ref "$PROJECT_REF" >/dev/null
verde '  no ar'

# 3.98: o acesso da cliente que se cadastrou pelo WhatsApp (ver o link, criar a senha, pedir o link, entrar pelo número).
# Quem chama ainda não entrou: a chave anônima do app basta (JWT normal).
echo 'acesso (cliente do WhatsApp: criar a senha e entrar pelo número)...'
supabase functions deploy acesso --project-ref "$PROJECT_REF" >/dev/null
verde '  no ar'

# 3.99: as respostas extras da assistente (o Pix do pacote e a conferência)
echo 'respostas-extras (pacotes de respostas da assistente por Pix)...'
supabase functions deploy respostas-extras --project-ref "$PROJECT_REF" >/dev/null
verde '  no ar'

# JWT normal: quem chama é a Plataforma logada (a função confere eh_plataforma); cria a conta da dona e o salão (3.71)
echo 'plataforma-promover (promover o salão do guia a salão com agenda)...'
supabase functions deploy plataforma-promover --project-ref "$PROJECT_REF" >/dev/null
verde '  no ar'

# JWT normal: só a Plataforma logada; cria a conta e o salão a pedido da cliente e entrega o link de senha (4.61)
echo 'plataforma-cadastrar (o cadastro completo feito pela Plataforma)...'
supabase functions deploy plataforma-cadastrar --project-ref "$PROJECT_REF" >/dev/null
verde '  no ar'

# JWT normal: quem chama é a Plataforma logada ou o relógio com a chave de serviço
# (segredos GSC_CONTA_SERVICO e GSC_PROPRIEDADE; o passo a passo está na 160)
echo 'gsc-sincronizar (buscas do Google no guia)...'
supabase functions deploy gsc-sincronizar --project-ref "$PROJECT_REF" >/dev/null
verde '  no ar'

# 3. Conferir que subiu mesmo ----------------------------------------------
# Sem token na URL, o webhook tem de responder 403: é o segredo dele
# funcionando. 401 quer dizer que o --no-verify-jwt não pegou; 404 quer
# dizer que a função não está lá.
azul '== Conferindo =='
CODIGO=$(curl -s -o /dev/null -w '%{http_code}' -X POST \
  "https://${PROJECT_REF}.supabase.co/functions/v1/whatsapp-webhook" \
  -H 'Content-Type: application/json' -d '{"event":"ping"}' || echo '000')

case "$CODIGO" in
  403) verde 'O webhook está no ar e recusando quem não tem o segredo. É o esperado.' ;;
  401) vermelho 'Respondeu 401: o --no-verify-jwt não pegou.'
       echo '   A Evolution vai levar 401 em toda mensagem. Publique de novo.' ;;
  404) vermelho 'Respondeu 404: a função não está publicada nesse projeto.'
       echo "   Confira se o ref $PROJECT_REF é o certo." ;;
  000) amarelo 'Não consegui alcançar a função daqui (rede). Publicou, mas não conferi.' ;;
  *)   amarelo "Respondeu $CODIGO — inesperado, mas a publicação não deu erro." ;;
esac

if ! supabase secrets list --project-ref "$PROJECT_REF" 2>/dev/null | grep -q VAPID_PRIVATE_KEY; then
  amarelo 'VAPID_PRIVATE_KEY ainda não está nos segredos: os avisos no celular ficam parados.'
  echo '   Gere uma vez:  npx web-push generate-vapid-keys'
  echo "   supabase secrets set --project-ref $PROJECT_REF VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:oi@mimo.com.vc"
  echo "   e no SQL Editor:  select public.definir_config_publica('vapid_public', 'A_CHAVE_PUBLICA');"
fi
if ! supabase secrets list --project-ref "$PROJECT_REF" 2>/dev/null | grep -q ASAAS_API_KEY; then
  amarelo 'ASAAS_API_KEY ainda não está nos segredos: o pagamento pelo app fica desligado.'
  echo "   supabase secrets set --project-ref $PROJECT_REF ASAAS_API_KEY=... ASAAS_AMBIENTE=sandbox ASAAS_WEBHOOK_TOKEN=... MIMO_WALLET_ID=... MIMO_TAXA_PCT=0"
fi
if ! supabase secrets list --project-ref "$PROJECT_REF" 2>/dev/null | grep -q ANTHROPIC_API_KEY; then
  amarelo 'ANTHROPIC_API_KEY ainda não está nos segredos: a assistente do WhatsApp responde só pelo Groq (a reserva).'
  echo "   supabase secrets set --project-ref $PROJECT_REF ANTHROPIC_API_KEY=sk-ant-..."
fi
if ! supabase secrets list --project-ref "$PROJECT_REF" 2>/dev/null | grep -q RESEND_API_KEY; then
  amarelo 'RESEND_API_KEY ainda não está nos segredos: o e-mail de boas-vindas fica na fila sem sair.'
  echo "   supabase secrets set --project-ref $PROJECT_REF RESEND_API_KEY=re_... EMAIL_DE='MIMO <oi@seudominio.com>'"
fi

echo
echo 'Para ver o que a função está registrando:'
echo "  supabase functions logs whatsapp-webhook --project-ref $PROJECT_REF"
