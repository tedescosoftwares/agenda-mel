#!/usr/bin/env bash
#
# MIMO — enxugar o banco (5.78.0). Roda na VPS (opção 1 do bat), com a mesma conexão do bat B (SUPABASE_DB_URL).
#
#   ./enxugar-banco.sh medir              só lê: o tamanho do banco, as maiores tabelas e quanto pesa a importação bruta
#   ./enxugar-banco.sh guia               guarda a importação bruta dos salões num arquivo, esvazia o campo e compacta
#   ./enxugar-banco.sh restaurar ARQUIVO  devolve ao banco a importação bruta guardada num arquivo (desfaz o "guia")
#
# O que é a "importação bruta": guia_lugares.origem guarda, por salão, a linha inteira de cada planilha importada
# (google, receita, manual). Só a importação escreve ali; nada lê por dentro (nem o gerador das páginas, nem a
# Plataforma, nem as consultas). Em dezembro de 2026 eram 109 MB dos 475 MB do banco, 59 MB só de códigos de fotos do
# Google. O que a importação aproveita (nome, endereço, horários, nota...) já está nas colunas próprias.
#
# O "guia" faz, nesta ordem:
#   1. guarda id + origem num arquivo compactado em ~/ (modo 600) e confere que o arquivo tem todas as linhas;
#   2. esvazia o conteúdo de cada planilha (fica só a marca de onde veio: {"google": {}}) e preserva o resto
#      (fotos_dono, a marca das fotos mandadas pelo dono, e a marca de quem cadastrou à mão na Plataforma). Em lotes, sem carimbar a data dos salões: as páginas não
#      mudam e nada é republicado;
#   3. compacta a tabela (VACUUM FULL), que é o que devolve o espaço. A tabela fica travada enquanto isso (segundos a
#      um minuto): o guia espera e volta sozinho. Precisa de espaço livre do tamanho da tabela nova (uns 150 MB): o
#      disco do plano gratuito do Supabase tem 2 GB, então sobra;
#   4. mostra o antes e o depois.
# Pode rodar de novo: o que já foi esvaziado é pulado.
set -euo pipefail
cd "$(dirname "$0")"
azul()    { printf '\033[1;34m%s\033[0m\n' "$*"; }
verde()   { printf '\033[1;32m%s\033[0m\n' "$*"; }
amarelo() { printf '\033[1;33m%s\033[0m\n' "$*"; }
vermelho(){ printf '\033[1;31m%s\033[0m\n' "$*"; }
morrer()  { vermelho "$*"; exit 1; }

ENV=../evolution/.env
[ -f "$ENV" ] && { set -a; . "$ENV"; set +a; }
[ -n "${SUPABASE_DB_URL:-}" ] || morrer 'Falta SUPABASE_DB_URL no evolution/.env (é a mesma conexão do bat B: rode o bat B uma vez).'
command -v psql >/dev/null || morrer 'Não achei o psql. Rode o bat B uma vez (ele instala) e tente de novo.'

export PGOPTIONS="-c client_min_messages=warning -c statement_timeout=0"
PSQL=(psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -q -X)
um() { "${PSQL[@]}" -Atc "$1"; }
um 'select 1' >/dev/null 2>&1 || morrer 'Não consegui conectar no banco. Confira a SUPABASE_DB_URL no evolution/.env.'

LOTE=4000
# quem ainda guarda o conteúdo de alguma planilha (a marca vazia e as outras chaves, como fotos_dono, não contam)
# Uma linha de planilha tem dezenas de campos; a marca do cadastro feito à mão na Plataforma (quem e quando) tem poucos
# bytes e fica como está.
PESADA="exists (select 1 from jsonb_each(origem) as p(k, v) where k in ('google', 'receita', 'manual') and pg_column_size(v) > 120)"
# o que fica: a marca de cada planilha, vazia; o resto das chaves (fotos_dono) como está
NOVA="coalesce((select jsonb_object_agg(k, case when k in ('google', 'receita', 'manual') and pg_column_size(v) > 120 then '{}'::jsonb else v end) from jsonb_each(origem) as e(k, v)), '{}'::jsonb)"
mb() { awk -v b="$1" 'BEGIN { printf "%.0f MB", b / 1024 / 1024 }'; }

medir() {
  azul '== O banco, agora =='
  echo "  banco inteiro:        $(um "select pg_size_pretty(pg_database_size(current_database()))")"
  echo "  guia_lugares (total): $(um "select pg_size_pretty(pg_total_relation_size('public.guia_lugares'))")"
  echo "  importação bruta:     $(um "select coalesce(pg_size_pretty(sum(pg_column_size(origem))::bigint), '0') from public.guia_lugares") em $(um "select count(*) from public.guia_lugares where $PESADA") salão(ões)"
  echo '  as maiores tabelas:'
  "${PSQL[@]}" -At -F '  ' -c "select lpad(pg_size_pretty(pg_total_relation_size(c.oid)), 9), n.nspname || '.' || c.relname
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind in ('r', 'm') and n.nspname not in ('pg_catalog', 'information_schema')
      order by pg_total_relation_size(c.oid) desc limit 8" | sed 's/^/    /'
}

case "${1:-}" in

medir)
  medir
  ;;

guia)
  SIM=0; [ "${2:-}" = '--sim' ] && SIM=1
  medir
  ANTES_BANCO=$(um "select pg_database_size(current_database())")
  ANTES_TAB=$(um "select pg_total_relation_size('public.guia_lugares')")
  QUANTOS=$(um "select count(*) from public.guia_lugares where $PESADA")
  if [ "$QUANTOS" = 0 ]; then
    verde 'A importação bruta já está vazia. Só falta compactar, se ainda não foi.'
  else
    azul '== 1/3  Arquivo de segurança =='
    ARQ="$HOME/copia-origem-guia-$(date +%Y%m%d-%H%M).tsv.gz"
    ( umask 077; "${PSQL[@]}" -c "\\copy (select id, origem from public.guia_lugares where $PESADA order by id) to stdout" | gzip > "$ARQ" )
    gzip -t "$ARQ" || morrer "O arquivo $ARQ saiu corrompido. Nada foi mexido no banco."
    NO_ARQ=$(gunzip -c "$ARQ" | wc -l | tr -d ' ')
    [ "$NO_ARQ" = "$QUANTOS" ] || morrer "O arquivo tem $NO_ARQ linhas e o banco tem $QUANTOS salões com importação bruta. Nada foi mexido: rode de novo."
    verde "  guardado em $ARQ ($(du -h "$ARQ" | cut -f1), $NO_ARQ salões). Para desfazer: ./enxugar-banco.sh restaurar $ARQ"

    echo
    amarelo "  Vou esvaziar a importação bruta de $QUANTOS salões e compactar a tabela."
    amarelo '  O guia fica sem responder por alguns segundos até um minuto, na hora de compactar.'
    if [ "$SIM" != 1 ]; then
      read -rp '  Digite SIM para continuar: ' ok
      [ "${ok:-}" = 'SIM' ] || { echo '  Nada foi mexido no banco. O arquivo de segurança ficou onde está.'; exit 0; }
    fi

    azul '== 2/3  Esvaziando, em lotes =='
    FEITOS=0
    while :; do
      N=$("${PSQL[@]}" -At -c 'begin' -c "select set_config('guia.sem_carimbo', '1', true)" \
            -c "with alvo as (select id from public.guia_lugares where $PESADA order by id limit $LOTE),
                     x as (update public.guia_lugares l set origem = $NOVA from alvo where l.id = alvo.id returning 1)
                select count(*) from x" -c 'commit' | tail -n 1)
      case "$N" in ''|*[!0-9]*) morrer "O banco respondeu algo inesperado no lote: $N" ;; esac
      [ "$N" = 0 ] && break
      FEITOS=$((FEITOS + N))
      echo "  $FEITOS de $QUANTOS"
      # trava: nunca esvazia mais do que havia para esvaziar (um lote que se repete é defeito, não motivo para insistir)
      [ "$FEITOS" -le "$QUANTOS" ] || morrer 'Passei do total previsto: parei. O que foi esvaziado está certo; me mande esta tela.'
      # a limpeza comum deixa o espaço do lote livre para o próximo: a tabela não cresce enquanto esvazia
      "${PSQL[@]}" -c 'vacuum public.guia_lugares' >/dev/null
    done
    verde "  $FEITOS salões esvaziados"
  fi

  azul '== 3/3  Compactando a tabela (o guia espera alguns segundos) =='
  if "${PSQL[@]}" -c "set lock_timeout = '30s'" -c 'vacuum (full, analyze) public.guia_lugares' 2>/tmp/mimo-enxugar.log; then
    verde '  compactada'
  else
    tail -n 3 /tmp/mimo-enxugar.log | sed 's/^/    /'
    amarelo '  Não consegui compactar agora (alguém estava usando a tabela). Nada se perdeu: o campo já está vazio.'
    amarelo '  Rode ./enxugar-banco.sh guia de novo num horário mais parado: ele pula direto para esta etapa.'
    exit 1
  fi

  echo
  medir
  DEPOIS_BANCO=$(um "select pg_database_size(current_database())")
  DEPOIS_TAB=$(um "select pg_total_relation_size('public.guia_lugares')")
  echo
  verde "Banco: $(mb "$ANTES_BANCO") -> $(mb "$DEPOIS_BANCO").  guia_lugares: $(mb "$ANTES_TAB") -> $(mb "$DEPOIS_TAB")."
  echo 'O painel de uso do Supabase leva algumas horas para mostrar o número novo.'
  ;;

restaurar)
  ARQ="${2:-}"
  [ -f "$ARQ" ] || morrer 'Diga o arquivo: ./enxugar-banco.sh restaurar ~/copia-origem-guia-AAAAMMDD-HHMM.tsv.gz'
  gzip -t "$ARQ" || morrer 'Esse arquivo está corrompido.'
  azul "== Devolvendo a importação bruta de $(gunzip -c "$ARQ" | wc -l | tr -d ' ') salões =="
  N=$(gunzip -c "$ARQ" | "${PSQL[@]}" -At -c 'create temp table mimo_origem_volta (id uuid primary key, origem jsonb not null)' \
        -c '\copy mimo_origem_volta from stdin' -c 'begin' -c "select set_config('guia.sem_carimbo', '1', true)" \
        -c 'with x as (update public.guia_lugares l set origem = v.origem from mimo_origem_volta v where l.id = v.id returning 1) select count(*) from x' \
        -c 'commit' | tail -n 1)
  verde "  $N salões com a importação bruta de volta (os que não existem mais no banco ficam de fora)."
  ;;

*)
  sed -n '3,7p' "$0" | sed 's/^# \{0,1\}//'
  exit 1
  ;;
esac
