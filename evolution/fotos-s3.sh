#!/usr/bin/env bash
#
# MIMO — as fotos do guia no S3 da AWS (4.3). Rode na VPS, pela opção 1 do bat (cai nesta pasta):
#
#   ./fotos-s3.sh teste       confere as chaves e o img.mimo.com.vc (grava, lê e apaga um arquivinho)
#   ./fotos-s3.sh copiar      copia as fotos do Supabase para o S3, em segundo plano: pode fechar o terminal
#   ./fotos-s3.sh andamento   mostra como vai a cópia (Ctrl+C só para de mostrar; a cópia continua)
#   ./fotos-s3.sh conferir    confere se cada foto que o banco aponta já está no S3
#   ./fotos-s3.sh trocar      confere e troca os links no banco; depois, a opção 2 do bat republica as páginas
#   ./fotos-s3.sh limpar      conta as cópias que sobraram no Supabase e já estão no S3 (não apaga nada)
#   ./fotos-s3.sh limpar --apagar   apaga essas cópias do Supabase (pede SIM; se a chave de serviço não estiver guardada, pergunta)
#
# Precisa no evolution/.env: AWS_FOTOS_CHAVE_ID e AWS_FOTOS_CHAVE_SECRETA (o usuário IAM do bucket) e a
# SUPABASE_DB_URL do bat B. Só o "limpar --apagar" apaga alguma coisa do Supabase; a chave de serviço dele é a
# mesma do ./disparar.sh, guardada em evolution/.supabase (fora do git).
set -euo pipefail
cd "$(dirname "$0")"
ENV=.env
[ -f .supabase ] && { set -a; . ./.supabase; set +a; }
[ -f "$ENV" ] && { set -a; . "./$ENV"; set +a; }

# A chave de serviço tem duas formas (como no disparar.sh): eyJ... (antiga) ou sb_secret_... (nova).
chave_valida() {
  case "$1" in
    eyJ*)        [ ${#1} -gt 100 ] ;;
    sb_secret_*) [ ${#1} -gt 20 ]  ;;
    *)           return 1 ;;
  esac
}
# Só o "limpar --apagar" precisa dela. Sem a chave guardada, pergunta aqui (o que você cola não aparece na tela)
# e guarda no evolution/.supabase, o mesmo arquivo do disparar.sh.
pedir_chave() {
  chave_valida "${SERVICE_ROLE_KEY:-}" && return 0
  [ -t 0 ] || { echo 'Falta a chave de serviço do Supabase e não há terminal para perguntar.'; exit 1; }
  local ref="${PROJECT_REF:-}"
  [ -n "$ref" ] || ref=$(printf '%s' "${VITE_SUPABASE_URL:-}" | sed -nE 's#^https://([a-z0-9]{20})\.supabase\.co/?$#\1#p')
  [ -n "$ref" ] || ref=$(printf '%s' "${SUPABASE_DB_URL:-}" | sed -nE 's#.*//postgres\.([a-z0-9]{20})[:@].*#\1#p; s#.*@db\.([a-z0-9]{20})\.supabase\.co.*#\1#p' | head -1)
  if [ -n "${SERVICE_ROLE_KEY:-}" ]; then echo 'A chave guardada não parece uma chave de serviço do Supabase.'; else echo 'Esta máquina ainda não tem a chave de serviço do Supabase guardada.'; fi
  echo
  if [ -z "$ref" ]; then
    echo '  REF DO PROJETO: no Supabase, Project Settings -> General -> Reference ID'
    read -rp '    > ' ref
    ref=$(printf '%s' "$ref" | tr -d ' \t\r\n')
  fi
  echo '  CHAVE DE SERVIÇO: no Supabase, Project Settings -> API Keys. Use o botão de copiar.'
  echo '    É a "service_role" ou a "secret", NUNCA a anon/publishable. Começa com eyJ ou sb_secret_.'
  echo '    Cole aqui e aperte Enter (ela não aparece na tela). Nunca no chat.'
  read -rsp '    > ' SERVICE_ROLE_KEY
  echo
  SERVICE_ROLE_KEY=$(printf '%s' "$SERVICE_ROLE_KEY" | tr -d ' \t\r\n')
  if ! chave_valida "$SERVICE_ROLE_KEY"; then
    echo "Essa não é a chave de serviço: você colou ${#SERVICE_ROLE_KEY} caracteres e ela não começa com eyJ nem sb_secret_."
    echo 'Não guardei nada. Rode de novo com a chave certa.'
    exit 1
  fi
  PROJECT_REF="$ref"
  printf 'PROJECT_REF=%s\nSERVICE_ROLE_KEY=%s\n' "$PROJECT_REF" "$SERVICE_ROLE_KEY" > .supabase
  chmod 600 .supabase
  export PROJECT_REF SERVICE_ROLE_KEY
  echo 'Guardada em evolution/.supabase (fora do git).'
  echo
}
if [ "${1:-}" = limpar ]; then case " $* " in *' --apagar '*) pedir_chave ;; esac; fi
cd ..
LOG="$HOME/fotos-s3.log"
SCRIPT=scripts/guia/fotos-s3.mjs

[ -f "$SCRIPT" ] || { echo "Não achei $SCRIPT: rode a opção 2 do bat (git pull) antes."; exit 1; }
command -v node >/dev/null || { echo 'Sem o node: rode a opção 2 do bat uma vez (ela instala).'; exit 1; }

case "${1:-}" in
  copiar)
    if pgrep -f "$SCRIPT copiar" >/dev/null; then
      echo 'A cópia já está rodando. Mostrando o andamento (Ctrl+C só para de mostrar):'
    else
      nohup node "$SCRIPT" copiar > "$LOG" 2>&1 &
      echo "A cópia começou em segundo plano (registro em $LOG). Ctrl+C só para de mostrar; ela continua."
      sleep 2
    fi
    tail -n +1 -f "$LOG"
    ;;
  andamento)
    [ -f "$LOG" ] || { echo 'Nenhuma cópia ainda: ./fotos-s3.sh copiar'; exit 0; }
    pgrep -f "$SCRIPT copiar" >/dev/null && echo '(copiando agora)' || echo '(a cópia não está rodando; este é o registro da última)'
    tail -n 15 -f "$LOG"
    ;;
  teste|conferir|trocar|limpar)
    node "$SCRIPT" "$1" "${@:2}"
    ;;
  *)
    sed -n '3,12p' "$0" | sed 's/^# \{0,1\}//'
    ;;
esac
