-- 282 · A ocupação da agenda, medida de um jeito justo e olhando para a frente (4.56)
--
-- A conta antiga dividia os minutos CONCLUÍDOS pelos minutos abertos desde o dia 1 do mês. Dava 0,7% para quem tinha
-- acabado de entrar e punia quem não dava baixa. O que muda:
--   1. a régua começa no dia em que a profissional entrou (entrada_da_profissional), não no dia 1;
--   2. conta o que foi atendido E o que estava confirmado e já passou (não só o que recebeu baixa);
--   3. ocupacao_do_salao(salao): a agenda olhando para a frente, em duas janelas: os próximos 7 dias e o mês inteiro
--      (o que já aconteceu + o que está marcado até o fim do mês), com horas marcadas, abertas e livres, do salão e de
--      cada profissional. Marcado = pendente, confirmado ou concluído; falta e cancelamento não contam.
-- As funções dos Números (resumo_do_mes, resumo_do_salao) são as mesmas da 020, só com a conta acertada.

create or replace function public.entrada_da_profissional(prof uuid)
returns date
language sql
stable
security definer set search_path = public
as $$
  select least(
    coalesce((select (coalesce(p.ativada_em, p.configurada_em, p.created_at) at time zone 'America/Sao_Paulo')::date from public.professionals p where p.id = prof), '2000-01-01'::date),
    coalesce((select min(a.date) from public.appointments a where a.professional_id = prof and a.status <> 'cancelado'), '9999-12-31'::date));
$$;
revoke execute on function public.entrada_da_profissional(uuid) from public, anon;
grant execute on function public.entrada_da_profissional(uuid) to authenticated;

create or replace function public.ocupacao_do_salao(salao uuid)
returns jsonb
language plpgsql
stable
security definer set search_path = public
as $$
declare
  hoje date := public.agora_local()::date;
  ini date := date_trunc('month', public.agora_local())::date;
  fin date := (date_trunc('month', public.agora_local()) + interval '1 month - 1 day')::date;
  sem_fim date := public.agora_local()::date + 6;
  linhas jsonb;
begin
  if not (public.is_admin_do_salao(salao) or public.eh_plataforma()) then raise exception 'Sem permissão para ver estes números'; end if;
  select coalesce(jsonb_agg(x order by (x ->> 'mes_marcados')::int desc, x ->> 'nome'), '[]'::jsonb) into linhas
  from (
    select jsonb_build_object(
      'professional_id', p.id, 'nome', p.name,
      'mes_abertos', public.minutos_disponiveis(p.id, greatest(ini, e.d), fin),
      'mes_marcados', coalesce((select sum(extract(epoch from (a.end_time - a.start_time)) / 60)::int from public.appointments a
                                 where a.professional_id = p.id and a.date between greatest(ini, e.d) and fin and a.status in ('pendente', 'confirmado', 'concluido')), 0),
      'mes_horarios', (select count(*) from public.appointments a
                        where a.professional_id = p.id and a.date between greatest(ini, e.d) and fin and a.status in ('pendente', 'confirmado', 'concluido')),
      'semana_abertos', public.minutos_disponiveis(p.id, hoje, sem_fim),
      'semana_marcados', coalesce((select sum(extract(epoch from (a.end_time - a.start_time)) / 60)::int from public.appointments a
                                    where a.professional_id = p.id and a.date between hoje and sem_fim and a.status in ('pendente', 'confirmado', 'concluido')), 0),
      'semana_horarios', (select count(*) from public.appointments a
                           where a.professional_id = p.id and a.date between hoje and sem_fim and a.status in ('pendente', 'confirmado', 'concluido'))
    ) x
    from public.professionals p
    cross join lateral (select public.entrada_da_profissional(p.id) d) e
    where p.salon_id = salao and p.active
  ) t;
  return jsonb_build_object(
    'mes', jsonb_build_object('de', ini, 'ate', fin,
      'abertos', (select coalesce(sum((l ->> 'mes_abertos')::int), 0) from jsonb_array_elements(linhas) l),
      'marcados', (select coalesce(sum((l ->> 'mes_marcados')::int), 0) from jsonb_array_elements(linhas) l),
      'horarios', (select coalesce(sum((l ->> 'mes_horarios')::int), 0) from jsonb_array_elements(linhas) l)),
    'semana', jsonb_build_object('de', hoje, 'ate', sem_fim,
      'abertos', (select coalesce(sum((l ->> 'semana_abertos')::int), 0) from jsonb_array_elements(linhas) l),
      'marcados', (select coalesce(sum((l ->> 'semana_marcados')::int), 0) from jsonb_array_elements(linhas) l),
      'horarios', (select coalesce(sum((l ->> 'semana_horarios')::int), 0) from jsonb_array_elements(linhas) l)),
    'equipe', linhas);
end;
$$;
revoke execute on function public.ocupacao_do_salao(uuid) from public, anon;
grant execute on function public.ocupacao_do_salao(uuid) to authenticated;

-- os Números: a mesma função da 020, com a ocupação desde que ela entrou e contando o confirmado que já passou
create or replace function public.resumo_do_mes(
  prof uuid default public.my_professional_id(),
  mes date default null
)
returns table (
  inicio date,
  fim date,
  atendimentos integer,
  faturamento_cents bigint,
  ticket_medio_cents integer,
  descontos_cents bigint,
  faltas integer,
  cancelamentos integer,
  taxa_falta_bps integer,
  clientes integer,
  clientes_novas integer,
  encaixes integer,
  minutos_ocupados integer,
  minutos_disponiveis integer,
  ocupacao_bps integer,
  faturamento_mes_anterior_cents bigint
)
language plpgsql
stable
security definer set search_path = public
as $$
declare
  de_ date;
  p public.professionals%rowtype;
  hoje date := public.agora_local()::date;
  ini date;
  fin date;
  ate date;
  ini_ant date;
  fim_ant date;
  concluidos integer;
  faltou integer;
begin
  if prof is null then
    raise exception 'Informe a profissional';
  end if;

  select * into p from public.professionals where professionals.id = prof;
  if not found then
    raise exception 'Profissional não encontrada';
  end if;

  if not (public.is_professional(prof) or public.is_admin_do_salao(p.salon_id)) then
    raise exception 'Sem permissão para ver estes números';
  end if;

  ini := date_trunc('month', coalesce(mes, hoje))::date;
  fin := (ini + interval '1 month - 1 day')::date;
  -- no mês corrente a agenda ainda não aconteceu inteira
  ate := least(fin, hoje);
  de_ := greatest(ini, public.entrada_da_profissional(prof));
  ini_ant := (ini - interval '1 month')::date;
  fim_ant := (ini - interval '1 day')::date;

  select count(*) filter (where a.status = 'concluido'),
         count(*) filter (where a.status = 'faltou')
    into concluidos, faltou
  from public.appointments a
  where a.professional_id = prof and a.date between ini and fin;

  return query
  select
    ini,
    fin,
    concluidos,
    coalesce(sum(a.price_cents) filter (where a.status = 'concluido'), 0)::bigint,
    case when concluidos > 0
      then (coalesce(sum(a.price_cents) filter (where a.status = 'concluido'), 0)
            / concluidos)::integer
      else 0 end,
    coalesce((
      select -sum(ct.amount_cents)
      from public.credit_transactions ct
      join public.appointments ap on ap.id = ct.appointment_id
      where ct.kind = 'uso'
        and ap.professional_id = prof
        and ap.date between ini and fin
    ), 0)::bigint,
    faltou,
    count(*) filter (where a.status = 'cancelado')::integer,
    case when (concluidos + faltou) > 0
      then ((faltou::numeric * 10000) / (concluidos + faltou))::integer
      else 0 end,
    count(distinct a.client_id) filter (where a.status = 'concluido')::integer,
    count(distinct a.client_id) filter (
      where a.status = 'concluido'
        and not exists (
          select 1 from public.appointments ant
          where ant.professional_id = prof
            and ant.client_id = a.client_id
            and ant.status = 'concluido'
            and ant.date < ini
        )
    )::integer,
    count(*) filter (where a.status = 'concluido' and a.client_id is null)::integer,
    coalesce(sum(
      extract(epoch from (a.end_time - a.start_time)) / 60
    ) filter (where a.status in ('concluido', 'confirmado') and a.date between de_ and ate), 0)::integer,
    public.minutos_disponiveis(prof, de_, ate),
    case when public.minutos_disponiveis(prof, de_, ate) > 0
      then least(10000, ((coalesce(sum(
             extract(epoch from (a.end_time - a.start_time)) / 60
           ) filter (where a.status in ('concluido', 'confirmado') and a.date between de_ and ate), 0) * 10000)
           / public.minutos_disponiveis(prof, de_, ate))::integer)
      else 0 end,
    coalesce((
      select sum(ant.price_cents)
      from public.appointments ant
      where ant.professional_id = prof
        and ant.status = 'concluido'
        and ant.date between ini_ant and fim_ant
    ), 0)::bigint
  from public.appointments a
  where a.professional_id = prof and a.date between ini and fin;
end;
$$;

create or replace function public.resumo_do_salao(
  salao uuid default null,
  mes date default null
)
returns table (
  professional_id uuid,
  nome text,
  atendimentos integer,
  faturamento_cents bigint,
  faltas integer,
  ocupacao_bps integer
)
language plpgsql
stable
security definer set search_path = public
as $$
declare
  alvo uuid;
  ini date;
  fin date;
  ate date;
  hoje date := public.agora_local()::date;
begin
  -- meus_saloes() devolve os uuid direto, sem nome de coluna
  alvo := coalesce(salao, (select s from public.meus_saloes() s limit 1));
  if alvo is null then
    raise exception 'Informe o salão';
  end if;
  if not public.is_admin_do_salao(alvo) then
    raise exception 'Sem permissão para ver estes números';
  end if;

  ini := date_trunc('month', coalesce(mes, hoje))::date;
  fin := (ini + interval '1 month - 1 day')::date;
  ate := least(fin, hoje);

  return query
  select p.id,
         p.name,
         count(*) filter (where a.status = 'concluido')::integer,
         coalesce(sum(a.price_cents) filter (where a.status = 'concluido'), 0)::bigint,
         count(*) filter (where a.status = 'faltou')::integer,
         case when public.minutos_disponiveis(p.id, greatest(ini, public.entrada_da_profissional(p.id)), ate) > 0
           then least(10000, ((coalesce(sum(
                  extract(epoch from (a.end_time - a.start_time)) / 60
                ) filter (where a.status in ('concluido', 'confirmado') and a.date between greatest(ini, public.entrada_da_profissional(p.id)) and ate), 0) * 10000)
                / public.minutos_disponiveis(p.id, greatest(ini, public.entrada_da_profissional(p.id)), ate))::integer)
           else 0 end
  from public.professionals p
  left join public.appointments a
    on a.professional_id = p.id and a.date between ini and fin
  where p.salon_id = alvo and p.situacao <> 'rascunho' and (p.active or a.id is not null)
  group by p.id, p.name
  order by 4 desc;
end;
$$;

notify pgrst, 'reload schema';
