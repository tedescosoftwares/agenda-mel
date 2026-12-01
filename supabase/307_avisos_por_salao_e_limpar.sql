-- 307 · Avisos do sininho: cada salão vê os dele, e dá para limpar (5.5)
--
-- Dois problemas no sininho:
--   1. Quem administra mais de um salão (ou abre um salão pelo modo master) via, no painel de um, os avisos de horário
--      dos outros: a caixa era só "os avisos desta conta", sem saber de qual salão era cada um.
--   2. Não dava para apagar: os avisos só eram marcados como lidos e iam se empilhando para sempre.
--
--   notifications.salon_id   de qual salão é o aviso (pelo horário ou pela profissional que ele cita); nulo = não é de
--                            salão nenhum (recado da MIMO, crédito, indicação)
--   limpar_avisos(salao, so_lidos)   apaga os avisos de quem chama; com salão, só os daquele salão
--   apagar_aviso(id)                  apaga um
--   avisos_faxina()                   some com os lidos de mais de 30 dias e com qualquer um de mais de 120 dias
-- Cada pessoa só mexe nos próprios avisos.

alter table public.notifications add column if not exists salon_id uuid;
create index if not exists notifications_salao_idx on public.notifications (user_id, salon_id, created_at desc);

create or replace function public.salao_do_aviso(carga jsonb)
returns uuid language plpgsql stable security definer set search_path = public as $$
declare t text; achado uuid;
begin
  if carga is null or jsonb_typeof(carga) <> 'object' then return null; end if;
  t := coalesce(carga ->> 'salon_id', carga ->> 'salao');
  if t ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return t::uuid; end if;
  t := carga ->> 'appointment_id';
  if t ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select a.salon_id into achado from public.appointments a where a.id = t::uuid;
    if achado is not null then return achado; end if;
  end if;
  t := carga ->> 'professional_id';
  if t ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select p.salon_id into achado from public.professionals p where p.id = t::uuid;
  end if;
  return achado;
end $$;
revoke execute on function public.salao_do_aviso(jsonb) from public, anon, authenticated;

create or replace function public.tg_aviso_do_salao()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.salon_id is null then new.salon_id := public.salao_do_aviso(new.data); end if;
  return new;
end $$;
drop trigger if exists aviso_do_salao on public.notifications;
create trigger aviso_do_salao before insert on public.notifications
  for each row execute function public.tg_aviso_do_salao();

-- os que já existem (só os dos últimos 120 dias; os mais velhos a faxina leva)
update public.notifications n set salon_id = public.salao_do_aviso(n.data)
 where n.salon_id is null and n.created_at > now() - interval '120 days' and public.salao_do_aviso(n.data) is not null;

create or replace function public.limpar_avisos(salao uuid default null, so_lidos boolean default false)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if auth.uid() is null then return 0; end if;
  delete from public.notifications
   where user_id = auth.uid()
     and (salao is null or salon_id = salao or salon_id is null)
     and (not coalesce(so_lidos, false) or read_at is not null);
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.limpar_avisos(uuid, boolean) from public, anon;
grant execute on function public.limpar_avisos(uuid, boolean) to authenticated;

create or replace function public.apagar_aviso(aviso uuid)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  delete from public.notifications where id = aviso and user_id = auth.uid();
  return found;
end $$;
revoke execute on function public.apagar_aviso(uuid) from public, anon;
grant execute on function public.apagar_aviso(uuid) to authenticated;

create or replace function public.avisos_faxina()
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if auth.uid() is null then return 0; end if;
  delete from public.notifications
   where user_id = auth.uid()
     and ((read_at is not null and created_at < now() - interval '30 days') or created_at < now() - interval '120 days');
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.avisos_faxina() from public, anon;
grant execute on function public.avisos_faxina() to authenticated;

notify pgrst, 'reload schema';
do $$ begin raise notice '307: notifications.salon_id, limpar_avisos, apagar_aviso, avisos_faxina'; end $$;
