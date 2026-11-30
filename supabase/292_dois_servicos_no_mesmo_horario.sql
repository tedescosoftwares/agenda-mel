-- 292 · A mesma cliente em dois serviços no mesmo horário (4.73)
--
-- Regra: os horários da mesma cliente não se cruzam, a não ser que o salão permita atendimento ao mesmo tempo E os
-- serviços sejam em partes diferentes do corpo (cabelo e pés, por exemplo). A parte do corpo fica no serviço
-- (services.regiao), com o padrão vindo da categoria (categorias_de_servico.regiao) e um palpite pelo nome.
--
--   salons.servicos_juntos_ok   a chave do salão; nasce desligada
--   regiao                      cabelo | rosto | maos | pes | corpo | varias (varias e vazio não cruzam com nada)
--   a trava                     gatilho em appointments: vale quando quem marca é a própria cliente ou a assistente
--                               do WhatsApp; a equipe do salão passa (o painel avisa e pede confirmação)
--   meus_horarios_no_dia        o que a tela de horários da cliente usa para riscar o que cruza
--   encaixe_cruza               o que o encaixe do painel usa para avisar antes de marcar por cima
--
-- A cliente não é avisada de que pode marcar junto: quando pode, o horário só aparece.

alter table public.salons add column if not exists servicos_juntos_ok boolean not null default false;
alter table public.categorias_de_servico add column if not exists regiao text check (regiao in ('cabelo', 'rosto', 'maos', 'pes', 'corpo', 'varias'));
alter table public.services add column if not exists regiao text check (regiao in ('cabelo', 'rosto', 'maos', 'pes', 'corpo', 'varias'));

-- as categorias da MIMO já saem com a parte; as do salão ficam vazias até a dona informar
update public.categorias_de_servico set regiao = case lower(btrim(nome))
    when 'cabelo' then 'cabelo' when 'unhas' then 'maos' when 'sobrancelhas e cílios' then 'rosto' when 'rosto' then 'rosto'
    when 'corpo' then 'corpo' when 'depilação' then 'corpo' when 'maquiagem' then 'rosto' when 'massagem e bem-estar' then 'corpo'
    when 'barba' then 'rosto' end
 where salon_id is null and regiao is null;

-- o palpite pelo nome do serviço (o mesmo de src/lib/mesmoHorario.js), que afina o padrão da categoria
create or replace function public.regiao_sugerida(nome text, da_categoria text default null)
returns text
language sql
immutable
as $$
  with n as (select translate(lower(coalesce(nome, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc') as t)
  select case
    when n.t ~ '(pedicur|\mpes?\M|podolog|plantar)' and n.t ~ '(manicur|\mmaos?\M)' then 'varias'
    when n.t ~ '(pedicur|\mpes?\M|podolog|plantar)' then 'pes'
    when n.t ~ '(manicur|\mmaos?\M|unha|esmalt|alongamento)' then 'maos'
    when n.t ~ '(sobrancelh|cilio|lash|brow|maquiag|make|limpeza de pele|facial|buco)' then 'rosto'
    when n.t ~ '(corte|escova|colora|mecha|luzes|tintura|progressiva|hidrata|penteado|tranca|capilar|cabelo)' then 'cabelo'
    when n.t ~ '(massag|drenag|depila|corporal|bronze)' then 'corpo'
    else da_categoria
  end from n;
$$;

-- todo serviço sem parte informada ganha o palpite ao ser criado ou renomeado (combo é "mais de uma")
create or replace function public.tg_regiao_do_servico()
returns trigger
language plpgsql
as $$
begin
  if new.regiao is null then
    new.regiao := case when coalesce(new.is_combo, false) then 'varias'
      else public.regiao_sugerida(new.name, (select c.regiao from public.categorias_de_servico c where c.id = new.categoria_id)) end;
  end if;
  return new;
end;
$$;
drop trigger if exists zb_regiao_do_servico on public.services;
create trigger zb_regiao_do_servico before insert or update of name, categoria_id, regiao on public.services
  for each row execute function public.tg_regiao_do_servico();

update public.services s set regiao = case when coalesce(s.is_combo, false) then 'varias'
    else public.regiao_sugerida(s.name, (select c.regiao from public.categorias_de_servico c where c.id = s.categoria_id)) end
 where s.regiao is null;

-- a parte do corpo de um horário já marcado: a dos serviços dele; mais de uma diferente vira "varias"
create or replace function public.regiao_do_horario(appt uuid)
returns text
language sql
stable
security definer set search_path = public
as $$
  with partes as (
    select s.regiao from public.appointments a join public.services s on s.id = a.service_id where a.id = appt
    union
    select s.regiao from public.appointment_services x join public.services s on s.id = x.service_id where x.appointment_id = appt
  )
  select case when count(*) filter (where regiao is null) > 0 then null
              when count(distinct regiao) = 1 then min(regiao)
              when count(*) = 0 then null else 'varias' end from partes;
$$;

create or replace function public.partes_combinam(a text, b text)
returns boolean language sql immutable as $$
  select a is not null and b is not null and a <> b and a <> 'varias' and b <> 'varias';
$$;

-- os horários ativos da mesma pessoa que cruzam com um intervalo (pela conta, ou pelo WhatsApp de quem não tem conta)
create or replace function public.horarios_que_cruzam(cliente uuid, fone text, dia date, inicio time, fim time, menos uuid default null)
returns setof public.appointments
language sql
stable
security definer set search_path = public
as $$
  select a.* from public.appointments a
   where a.date = dia and a.start_time < fim and a.end_time > inicio
     and a.status in ('pendente', 'confirmado', 'aguardando_pagamento')
     and a.id is distinct from menos
     and ((cliente is not null and a.client_id = cliente)
       or (public.telefone_e164(fone) is not null and a.client_id is null and public.telefone_e164(a.guest_phone) = public.telefone_e164(fone)));
$$;
revoke execute on function public.horarios_que_cruzam(uuid, text, date, time, time, uuid) from public, anon, authenticated;

-- a trava
create or replace function public.tg_cliente_nao_cruza()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  c public.appointments%rowtype;
  permite boolean;
  minha text;
begin
  if new.status not in ('pendente', 'confirmado', 'aguardando_pagamento') then return new; end if;
  if new.client_id is null and public.telefone_e164(new.guest_phone) is null then return new; end if;
  -- a equipe do salão marca por cima (o painel avisa antes); a regra é para a cliente e para a assistente
  if auth.uid() is not null and auth.uid() is distinct from new.client_id then return new; end if;
  select coalesce(s.servicos_juntos_ok, false) into permite from public.salons s where s.id = new.salon_id;
  select sv.regiao into minha from public.services sv where sv.id = new.service_id;
  for c in select * from public.horarios_que_cruzam(new.client_id, new.guest_phone, new.date, new.start_time, new.end_time, new.id) loop
    -- o horário que este substitui numa remarcação não conta (095: os dois nunca se encostam)
    continue when c.id = new.remarca_de or c.remarca_de = new.id;
    if not (coalesce(permite, false) and c.salon_id = new.salon_id and public.partes_combinam(minha, public.regiao_do_horario(c.id))) then
      raise exception 'Você já tem outro horário das % às % nesse dia. Escolha um horário antes ou depois.',
        to_char(c.start_time, 'HH24:MI'), to_char(c.end_time, 'HH24:MI') using errcode = 'P0001';
    end if;
  end loop;
  return new;
end;
$$;
drop trigger if exists zc_cliente_nao_cruza on public.appointments;
create trigger zc_cliente_nao_cruza before insert or update of date, start_time, end_time on public.appointments
  for each row execute function public.tg_cliente_nao_cruza();

-- a tela de horários da cliente: o que ela já tem no dia, e se o salão desta profissional atende ao mesmo tempo.
-- A parte do corpo só vai junto quando o outro horário é do mesmo salão: em outro salão, nunca combina.
create or replace function public.meus_horarios_no_dia(prof uuid, dia date, menos uuid default null)
returns jsonb
language sql
stable
security definer set search_path = public
as $$
  with casa as (select p.salon_id, coalesce(s.servicos_juntos_ok, false) as permite from public.professionals p join public.salons s on s.id = p.salon_id where p.id = prof)
  select jsonb_build_object(
    'permite', coalesce((select permite from casa), false),
    'horarios', coalesce((select jsonb_agg(jsonb_build_object(
        'inicio', to_char(a.start_time, 'HH24:MI'), 'fim', to_char(a.end_time, 'HH24:MI'),
        'servico', coalesce((select sv.name from public.services sv where sv.id = a.service_id), 'outro horário'),
        'profissional', (select pr.name from public.professionals pr where pr.id = a.professional_id),
        'regiao', case when a.salon_id = (select salon_id from casa) then public.regiao_do_horario(a.id) end) order by a.start_time)
      from public.appointments a
      where auth.uid() is not null and a.client_id = auth.uid() and a.date = dia
        and a.status in ('pendente', 'confirmado', 'aguardando_pagamento') and a.id is distinct from menos), '[]'::jsonb));
$$;
revoke execute on function public.meus_horarios_no_dia(uuid, date, uuid) from public, anon;
grant execute on function public.meus_horarios_no_dia(uuid, date, uuid) to authenticated;

-- o encaixe do painel: essa cliente (pelo WhatsApp) já tem algo que cruza? devolve o primeiro, ou null
create or replace function public.encaixe_cruza(prof uuid, servico uuid, dia date, inicio time, telefone text)
returns jsonb
language plpgsql
stable
security definer set search_path = public
as $$
declare
  salao uuid; dur integer; fim time; cli uuid; c public.appointments%rowtype;
begin
  select p.salon_id into salao from public.professionals p where p.id = prof;
  if salao is null or not (public.is_admin_do_salao(salao) or exists (select 1 from public.professionals p where p.id = prof and p.user_id = auth.uid())) then
    raise exception 'Sem permissão.';
  end if;
  if public.telefone_e164(telefone) is null then return null; end if;
  select duration_minutes into dur from public.services where id = servico;
  fim := inicio + make_interval(mins => coalesce(dur, 30));
  select pf.id into cli from public.profiles pf where pf.phone_chave = public.telefone_chave(telefone) limit 1;
  select * into c from public.horarios_que_cruzam(cli, telefone, dia, inicio, fim) x where x.salon_id = salao order by x.start_time limit 1;
  if c.id is null then return null; end if;
  return jsonb_build_object('inicio', to_char(c.start_time, 'HH24:MI'), 'fim', to_char(c.end_time, 'HH24:MI'),
    'servico', (select sv.name from public.services sv where sv.id = c.service_id),
    'profissional', (select pr.name from public.professionals pr where pr.id = c.professional_id));
end;
$$;
revoke execute on function public.encaixe_cruza(uuid, uuid, date, time, text) from public, anon;
grant execute on function public.encaixe_cruza(uuid, uuid, date, time, text) to authenticated;

notify pgrst, 'reload schema';
do $$ begin raise notice '292: regiao em categorias e serviços, salons.servicos_juntos_ok, a trava de horários que cruzam, meus_horarios_no_dia, encaixe_cruza'; end $$;
