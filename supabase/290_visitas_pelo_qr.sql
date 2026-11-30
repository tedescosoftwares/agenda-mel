-- 290 · As leituras do QR do salão e a origem de cada cliente (4.69)
--
-- Quem lê o QR está dentro do salão. A primeira entrada já ficava em vinculos.como = 'qr'; faltava (a) contar cada
-- visita presencial, inclusive de quem já é cliente, e (b) mostrar isso para o salão.
--
--   visitas_qr           uma linha por leitura: o salão, a profissional (se o QR era o dela), a cliente (se já se
--                        identificou) e o dia. Não guarda IP, aparelho nem localização.
--   visita_qr_registrar  chamada pela página pública. Cliente identificada conta uma vez por dia por salão; leitura
--                        sem identificação conta sempre, com teto de 300 por salão por dia (para ninguém inflar).
--   qr_do_salao          o que o painel mostra: clientes novas pelo QR, leituras do mês e a origem de cada cliente.

create table if not exists public.visitas_qr (
  id bigint generated always as identity primary key,
  salon_id uuid not null references public.salons (id) on delete cascade,
  professional_id uuid references public.professionals (id) on delete set null,
  client_id uuid references public.profiles (id) on delete cascade,
  dia date not null default (now() at time zone 'America/Sao_Paulo')::date,
  quando timestamptz not null default now()
);
create unique index if not exists visitas_qr_cliente_dia on public.visitas_qr (salon_id, client_id, dia) where client_id is not null;
create index if not exists visitas_qr_salao_dia on public.visitas_qr (salon_id, dia);
alter table public.visitas_qr enable row level security;
revoke all on public.visitas_qr from anon, authenticated;

create or replace function public.visita_qr_registrar(codigo_ text)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  alvo jsonb := public.resolver_codigo(codigo_);
  salao uuid;
  prof uuid;
  quem uuid := auth.uid();
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if alvo is null then return jsonb_build_object('ok', false); end if;
  salao := (alvo -> 'salao' ->> 'id')::uuid;
  prof := nullif(alvo ->> 'profissional_id', '')::uuid;
  if salao is null then return jsonb_build_object('ok', false); end if;
  -- só cliente conta como cliente; equipe e Plataforma testando o próprio QR não entram na conta
  if quem is not null then
    if not exists (select 1 from public.profiles p where p.id = quem and p.role = 'cliente') then return jsonb_build_object('ok', true, 'contou', false); end if;
    insert into public.visitas_qr (salon_id, professional_id, client_id, dia) values (salao, prof, quem, hoje)
    on conflict (salon_id, client_id, dia) where client_id is not null do nothing;
    return jsonb_build_object('ok', true, 'contou', found);
  end if;
  if (select count(*) from public.visitas_qr v where v.salon_id = salao and v.dia = hoje and v.client_id is null) >= 300 then
    return jsonb_build_object('ok', true, 'contou', false);
  end if;
  insert into public.visitas_qr (salon_id, professional_id, dia) values (salao, prof, hoje);
  return jsonb_build_object('ok', true, 'contou', true);
end;
$$;
revoke execute on function public.visita_qr_registrar(text) from public;
grant execute on function public.visita_qr_registrar(text) to anon, authenticated;

create or replace function public.qr_do_salao(salao uuid)
returns jsonb
language plpgsql
stable
security definer set search_path = public
as $$
declare
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  ini date := date_trunc('month', hoje)::date;
begin
  if not public.is_admin_do_salao(salao) then raise exception 'Sem permissão.'; end if;
  return jsonb_build_object(
    'novas_mes', (select count(*) from public.vinculos v where v.salon_id = salao and v.como = 'qr' and (v.criado_em at time zone 'America/Sao_Paulo')::date >= ini),
    'novas_total', (select count(*) from public.vinculos v where v.salon_id = salao and v.como = 'qr'),
    'leituras_hoje', (select count(*) from public.visitas_qr q where q.salon_id = salao and q.dia = hoje),
    'leituras_mes', (select count(*) from public.visitas_qr q where q.salon_id = salao and q.dia >= ini),
    'de_clientes_mes', (select count(*) from public.visitas_qr q where q.salon_id = salao and q.dia >= ini and q.client_id is not null),
    'sem_identificacao_mes', (select count(*) from public.visitas_qr q where q.salon_id = salao and q.dia >= ini and q.client_id is null),
    'origens', coalesce((select jsonb_object_agg(v.client_id, v.como) from public.vinculos v where v.salon_id = salao and v.saiu_em is null), '{}'::jsonb),
    'ultima_leitura', coalesce((select jsonb_object_agg(x.client_id, x.dia) from (select q.client_id, max(q.dia) as dia from public.visitas_qr q where q.salon_id = salao and q.client_id is not null group by q.client_id) x), '{}'::jsonb));
end;
$$;
revoke execute on function public.qr_do_salao(uuid) from public, anon;
grant execute on function public.qr_do_salao(uuid) to authenticated;

notify pgrst, 'reload schema';
do $$ begin raise notice '290: visitas_qr, visita_qr_registrar, qr_do_salao'; end $$;
