#!/usr/bin/env bash
#
# MIMO — exporta os estabelecimentos do guia para prospecção pelo Instagram.
#
#   ./supabase/exportar_guia_instagram.sh
#
# SOMENTE LEITURA: abre uma transação "read only" no banco e só consulta. Não grava, não apaga e não muda nada
# no banco nem no sistema. As regras estão escritas no alto de exportar_guia_instagram.sql.
#
# Grava três arquivos (fora do projeto e fora do site, com permissão só para você):
#   guia_instagram_completo_AAAA-MM-DD.csv    todos os que passaram nos critérios
#   guia_instagram_teste500_AAAA-MM-DD.csv    os 500 primeiros da mesma ordem
#   guia_instagram_fora_AAAA-MM-DD.csv        quem ficou de fora, com o motivo (para conferência)
#
# Formato: UTF-8 com BOM, separador ponto e vírgula, cabeçalho na primeira linha, datas AAAA-MM-DD.
#
# Precisa da conexão com o banco (SUPABASE_DB_URL no evolution/.env), a mesma do aplicar.sh.
# Para gravar em outra pasta:  SAIDA=/caminho ./supabase/exportar_guia_instagram.sh
set -euo pipefail
cd "$(dirname "$0")"
verde()   { printf '\033[1;32m%s\033[0m\n' "$*"; }
vermelho(){ printf '\033[1;31m%s\033[0m\n' "$*"; }

ENV=../evolution/.env
if [ -z "${SUPABASE_DB_URL:-}" ] && [ -f "$ENV" ]; then set -a; . "$ENV"; set +a; fi
[ -n "${SUPABASE_DB_URL:-}" ] || { vermelho 'Falta a conexão com o banco (SUPABASE_DB_URL no evolution/.env). Rode ./supabase/aplicar.sh uma vez para configurar.'; exit 1; }
command -v psql >/dev/null || { vermelho 'Falta o psql nesta máquina.'; exit 1; }

SAIDA=${SAIDA:-$HOME/exportacoes}
DIA=$(TZ=America/Sao_Paulo date +%F)
mkdir -p "$SAIDA"; chmod 700 "$SAIDA"
umask 077
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
CONSULTA=$(cat exportar_guia_instagram.sql)
COLUNAS='id, nome, instagram, cidade, estado, segmento, bairro, nota_google, avaliacoes_google, visitas_7d, visitas_30d, tentativas_agendamento_30d, link_guia, ultimo_contato, status_comercial'
export PGCLIENTENCODING=UTF8

# Uma sessão só, numa fotografia única do banco: os três arquivos e os totais contam as mesmas linhas.
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -q -At <<SQL
begin transaction isolation level repeatable read read only;
-- só para esta transação: o limite de tempo padrão do banco é curto para ler o guia inteiro (nada fica gravado)
set local statement_timeout = '10min';
\o $TMP/completo.csv
copy (select $COLUNAS from ($CONSULTA) q where q.motivo is null order by q.pos) to stdout with (format csv, delimiter ';', header true);
\o $TMP/teste500.csv
copy (select $COLUNAS from ($CONSULTA) q where q.motivo is null and q.pos <= 500 order by q.pos) to stdout with (format csv, delimiter ';', header true);
\o $TMP/fora.csv
copy (select id, nome, instagram_original, motivo, cidade, estado, link_guia from ($CONSULTA) q where q.motivo is not null order by q.motivo, q.nome, q.id) to stdout with (format csv, delimiter ';', header true);
\o $TMP/totais.txt
select 'publicados no guia|' || count(*) from ($CONSULTA) q
union all select 'sem Instagram|' || count(*) filter (where motivo = 'sem_instagram') from ($CONSULTA) q
union all select 'Instagram inválido|' || count(*) filter (where motivo = 'instagram_invalido') from ($CONSULTA) q
union all select 'cliente pagante|' || count(*) filter (where motivo = 'cliente_pagante') from ($CONSULTA) q
union all select 'em período de teste|' || count(*) filter (where motivo = 'em_teste') from ($CONSULTA) q
union all select 'pediram para não receber contato|' || count(*) filter (where motivo = 'pediu_para_nao_receber') from ($CONSULTA) q
union all select 'Instagram repetido|' || count(*) filter (where motivo = 'duplicado') from ($CONSULTA) q
union all select 'EXPORTADOS|' || count(*) filter (where motivo is null) from ($CONSULTA) q
union all select 'dos exportados, com status sem_interesse|' || count(*) filter (where motivo is null and status_comercial = 'sem_interesse') from ($CONSULTA) q
union all select 'dos exportados, com conta na MIMO sem plano|' || count(*) filter (where motivo is null and status_comercial in ('conta_sem_ativar', 'teste_vencido', 'assinatura_cancelada', 'conta_gratis_autonoma')) from ($CONSULTA) q;
\o
rollback;
SQL

# Confere o que saiu antes de entregar: cabeçalho certo e nenhuma linha estranha no fim.
CAB='id;nome;instagram;cidade;estado;segmento;bairro;nota_google;avaliacoes_google;visitas_7d;visitas_30d;tentativas_agendamento_30d;link_guia;ultimo_contato;status_comercial'
for f in completo teste500; do
  [ "$(head -n 1 "$TMP/$f.csv")" = "$CAB" ] || { vermelho "O arquivo $f saiu sem o cabeçalho esperado; nada foi entregue."; exit 1; }
  ! grep -qE '^COPY [0-9]+$' "$TMP/$f.csv" || { vermelho "O arquivo $f saiu com linha estranha; nada foi entregue."; exit 1; }
done

# UTF-8 com BOM na frente de cada arquivo
for f in completo teste500 fora; do
  { printf '\xEF\xBB\xBF'; cat "$TMP/$f.csv"; } > "$SAIDA/guia_instagram_${f}_$DIA.csv"
done

verde 'Exportação pronta (o banco só foi lido).'
echo
awk -F'|' '{ printf "  %s: %s\n", $1, $2 }' "$TMP/totais.txt"
echo
TOTAL=$(awk -F'|' '$1 == "EXPORTADOS" { print $2 }' "$TMP/totais.txt")
echo "  completo: $TOTAL estabelecimentos  →  $SAIDA/guia_instagram_completo_$DIA.csv"
echo "  teste:    $(( TOTAL < 500 ? TOTAL : 500 )) estabelecimentos  →  $SAIDA/guia_instagram_teste500_$DIA.csv"
echo "  de fora (com o motivo, para conferência)  →  $SAIDA/guia_instagram_fora_$DIA.csv"
