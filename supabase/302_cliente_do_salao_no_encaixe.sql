-- 302 · A cliente do salão no encaixe (5.0)
--
-- Até aqui o encaixe guardava só um nome e, se quisesse, um telefone, soltos na linha do horário: a cliente não existia
-- em lugar nenhum, não recebia nada e não aparecia em Clientes. Agora todo encaixe é para uma cliente do salão:
--
--   salao_clientes            a ficha que o SALÃO mantém de cada cliente, uma por salão (a mesma pessoa em dois salões
--                             tem duas fichas, cada salão vê só a sua): nome, sobrenome, WhatsApp, e-mail, aniversário,
--                             endereço e observações. Serve para quem tem conta na MIMO e para quem ainda não tem.
--   appointments.ficha_id     o encaixe aponta para a ficha
--   salao_clientes_buscar     "cliente já cadastrada": procura nas fichas e nas clientes com conta ligadas ao salão
--   salao_cliente_cadastrar   "nova cliente": nome, sobrenome e WhatsApp (ou "sem WhatsApp", que fica marcado)
--   encaixar_cliente          faz o encaixe para a ficha e, quando ela ainda não tem conta e tem WhatsApp, manda UMA
--                             mensagem com o horário e o link para entrar na MIMO. Sai pela fila de sempre: pelo número
--                             do salão, ou pelo número da MIMO quando o salão não conectou o dele (236).
--   salao_cliente_ficha / salao_cliente_salvar / salao_clientes_sem_conta   a aba Clientes
--
-- Quando ela cria a conta com o mesmo WhatsApp, os horários de encaixe já passam para a conta (handle_new_user);
-- a ficha passa a apontar para a conta na primeira vez que alguém a abre ou busca.

create table if not exists public.salao_clientes (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons (id) on delete cascade,
  client_id uuid references public.profiles (id) on delete set null,
  nome text not null check (btrim(nome) <> ''),
  sobrenome text,
  telefone text,
  telefone_chave text generated always as (public.telefone_chave(telefone)) stored,
  sem_whatsapp boolean not null default false,
  email text,
  nascimento date,
  cep text, endereco text, numero text, complemento text, bairro text, cidade text, uf text,
  observacoes text,
  criado_por uuid,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create unique index if not exists salao_clientes_fone on public.salao_clientes (salon_id, telefone_chave) where telefone_chave is not null;
create unique index if not exists salao_clientes_conta on public.salao_clientes (salon_id, client_id) where client_id is not null;
create index if not exists salao_clientes_salao on public.salao_clientes (salon_id, criado_em desc);
alter table public.salao_clientes enable row level security;
revoke all on public.salao_clientes from anon, authenticated;

alter table public.appointments add column if not exists ficha_id uuid references public.salao_clientes (id) on delete set null;
create index if not exists appointments_ficha on public.appointments (ficha_id) where ficha_id is not null;

-- quem pode encaixar e ver as clientes do salão: quem administra (dona, admin, recepção) e quem atende nele
create or replace function public.atende_no_salao(salao uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select salao is not null and auth.uid() is not null and (
    public.is_admin_do_salao(salao)
    or exists (select 1 from public.professionals p where p.salon_id = salao and p.user_id = auth.uid()))
$$;
revoke execute on function public.atende_no_salao(uuid) from public, anon;
grant execute on function public.atende_no_salao(uuid) to authenticated;

-- a conta de uma ficha: a que ela já tem anotada, ou a cliente ligada a este salão com o mesmo WhatsApp
create or replace function public.conta_da_ficha(f public.salao_clientes)
returns uuid language sql stable security definer set search_path = public as $$
  select coalesce(f.client_id, (
    select p.id from public.profiles p join public.vinculos v on v.client_id = p.id
     where f.telefone_chave is not null and p.phone_chave = f.telefone_chave and v.salon_id = f.salon_id and v.saiu_em is null
     limit 1))
$$;
revoke execute on function public.conta_da_ficha(public.salao_clientes) from public, anon, authenticated;

-- ---- "cliente já cadastrada": a busca ---------------------------------------------------------------------------------
create or replace function public.salao_clientes_buscar(salao uuid, busca text default '')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare q text := lower(btrim(coalesce(busca, ''))); d text := regexp_replace(coalesce(busca, ''), '\D', '', 'g');
begin
  if public.atende_no_salao(salao) is not true then raise exception 'Sem permissão.'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('ficha_id', x.ficha_id, 'client_id', x.client_id, 'nome', x.nome, 'telefone', x.telefone, 'tem_conta', x.client_id is not null, 'sem_whatsapp', x.sem_whatsapp) order by lower(x.nome))
    from (
      select * from (
        select f.id as ficha_id, public.conta_da_ficha(f) as client_id, btrim(f.nome || ' ' || coalesce(f.sobrenome, '')) as nome, f.telefone, f.sem_whatsapp
          from public.salao_clientes f where f.salon_id = salao
        union all
        select null, pf.id, coalesce(nullif(btrim(pf.full_name), ''), 'Sem nome'), pf.phone, false
          from public.vinculos v join public.profiles pf on pf.id = v.client_id
         where v.salon_id = salao and v.saiu_em is null
           and not exists (select 1 from public.salao_clientes f where f.salon_id = salao and (f.client_id = pf.id or (f.telefone_chave is not null and f.telefone_chave = pf.phone_chave)))
      ) t
      where q = '' or lower(t.nome) like '%' || q || '%' or (length(d) >= 3 and regexp_replace(coalesce(t.telefone, ''), '\D', '', 'g') like '%' || d || '%')
      order by lower(t.nome) limit 40
    ) x), '[]'::jsonb);
end $$;
revoke execute on function public.salao_clientes_buscar(uuid, text) from public, anon;
grant execute on function public.salao_clientes_buscar(uuid, text) to authenticated;

-- ---- "nova cliente" -----------------------------------------------------------------------------------------------------
create or replace function public.salao_cliente_cadastrar(salao uuid, nome_ text, sobrenome_ text, telefone_ text default null, sem_whatsapp_ boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  n text := btrim(coalesce(nome_, '')); s text := btrim(coalesce(sobrenome_, ''));
  fone text := nullif(regexp_replace(coalesce(telefone_, ''), '\D', '', 'g'), '');
  chave text; f public.salao_clientes%rowtype; conta uuid;
begin
  if public.atende_no_salao(salao) is not true then raise exception 'Sem permissão.'; end if;
  if length(n) < 2 or length(s) < 2 then return jsonb_build_object('ok', false, 'motivo', 'Digite o nome e o sobrenome da cliente.'); end if;
  if coalesce(sem_whatsapp_, false) then fone := null; end if;
  chave := public.telefone_chave(fone);
  if not coalesce(sem_whatsapp_, false) and (chave is null or length(public.telefone_e164(fone)) < 12) then
    return jsonb_build_object('ok', false, 'motivo', 'Confira o WhatsApp: DDD e número. Se ela não tem ou não quis informar, marque a opção de baixo.');
  end if;
  if chave is not null then
    select * into f from public.salao_clientes where salon_id = salao and telefone_chave = chave;
    if found then
      return jsonb_build_object('ok', true, 'ja_existia', true, 'ficha_id', f.id, 'client_id', public.conta_da_ficha(f),
        'nome', btrim(f.nome || ' ' || coalesce(f.sobrenome, '')), 'telefone', f.telefone, 'sem_whatsapp', false);
    end if;
    -- já é cliente com conta ligada a este salão: a ficha nasce apontando para a conta
    select p.id into conta from public.profiles p join public.vinculos v on v.client_id = p.id
     where p.phone_chave = chave and v.salon_id = salao and v.saiu_em is null limit 1;
    if conta is not null then select * into f from public.salao_clientes where salon_id = salao and client_id = conta; end if;
    if f.id is not null then
      update public.salao_clientes set telefone = coalesce(telefone, fone), atualizado_em = now() where id = f.id;
      return jsonb_build_object('ok', true, 'ja_existia', true, 'ficha_id', f.id, 'client_id', conta, 'nome', btrim(f.nome || ' ' || coalesce(f.sobrenome, '')), 'telefone', fone, 'sem_whatsapp', false);
    end if;
  end if;
  insert into public.salao_clientes (salon_id, client_id, nome, sobrenome, telefone, sem_whatsapp, criado_por)
  values (salao, conta, n, s, fone, fone is null, auth.uid())
  returning * into f;
  return jsonb_build_object('ok', true, 'ja_existia', false, 'ficha_id', f.id, 'client_id', conta, 'nome', n || ' ' || s, 'telefone', fone, 'sem_whatsapp', fone is null);
end $$;
revoke execute on function public.salao_cliente_cadastrar(uuid, text, text, text, boolean) from public, anon;
grant execute on function public.salao_cliente_cadastrar(uuid, text, text, text, boolean) to authenticated;

-- ---- o encaixe para uma cliente ---------------------------------------------------------------------------------------
-- `ficha`: uma ficha do salão; `cliente`: uma cliente com conta ligada ao salão que ainda não tem ficha (ganha uma agora).
-- Devolve `aviso`: 'tem_conta' (ela vê no app, com os avisos de sempre), 'salao' ou 'mimo' (a mensagem foi para a fila,
-- pelo número do salão ou pelo da MIMO), 'sem_canal' (o WhatsApp do salão está desligado) ou 'sem_numero'.
create or replace function public.encaixar_cliente(prof uuid, servico uuid, dia date, inicio time, ficha uuid default null, cliente uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  salao uuid; f public.salao_clientes%rowtype; conta uuid; pf record; novo uuid; aviso text;
  c public.whatsapp_channels%rowtype; s record; tel text; nome_completo text; primeiro text; texto text; sv text; pn text;
  dias text[] := array['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
begin
  select salon_id, name into salao, pn from public.professionals where id = prof;
  if salao is null then raise exception 'Profissional não encontrada'; end if;
  if public.atende_no_salao(salao) is not true then raise exception 'Só a profissional ou o salão podem encaixar'; end if;

  if ficha is not null then
    select * into f from public.salao_clientes where id = ficha and salon_id = salao;
    if not found then raise exception 'Cliente não encontrada neste salão.'; end if;
  elsif cliente is not null then
    if not exists (select 1 from public.vinculos v where v.client_id = cliente and v.salon_id = salao and v.saiu_em is null) then raise exception 'Essa cliente não está ligada a este salão.'; end if;
    select * into f from public.salao_clientes where salon_id = salao and client_id = cliente;
    if not found then
      select full_name, phone into pf from public.profiles where id = cliente;
      -- a ficha nasce com o que a conta tem; se o WhatsApp dela já está numa ficha antiga, é essa que vale
      select * into f from public.salao_clientes where salon_id = salao and telefone_chave is not null and telefone_chave = public.telefone_chave(pf.phone);
      if found then update public.salao_clientes set client_id = cliente, atualizado_em = now() where id = f.id returning * into f;
      else
        insert into public.salao_clientes (salon_id, client_id, nome, sobrenome, telefone, criado_por)
        values (salao, cliente, coalesce(nullif(split_part(btrim(coalesce(pf.full_name, '')), ' ', 1), ''), 'Cliente'),
                nullif(btrim(substr(btrim(coalesce(pf.full_name, '')), length(split_part(btrim(coalesce(pf.full_name, '')), ' ', 1)) + 1)), ''),
                nullif(regexp_replace(coalesce(pf.phone, ''), '\D', '', 'g'), ''), auth.uid())
        returning * into f;
      end if;
    end if;
  else
    raise exception 'Diga para qual cliente é o encaixe.';
  end if;

  conta := public.conta_da_ficha(f);
  if conta is not null and f.client_id is null then update public.salao_clientes set client_id = conta where id = f.id; end if;
  nome_completo := btrim(f.nome || ' ' || coalesce(f.sobrenome, ''));
  primeiro := split_part(btrim(f.nome), ' ', 1);

  novo := public.encaixar_atendimento(prof, servico, dia, inicio, nome_completo, f.telefone, conta);
  update public.appointments set ficha_id = f.id where id = novo;

  tel := public.telefone_e164(f.telefone);
  if conta is not null then aviso := 'tem_conta';
  elsif tel is null then aviso := 'sem_numero';
  else
    select * into c from public.whatsapp_channels where salon_id = salao;
    if not found or not c.ativo or c.canal not in ('evolution', 'cloud') then aviso := 'sem_canal';
    else
      select name, codigo into s from public.salons where id = salao;
      select name into sv from public.services where id = servico;
      texto := format(E'Oi, %s! Aqui é do %s.\n\nSeu horário está marcado: %s, %s (%s) às %s, com %s.\n\nPara ver, remarcar ou cancelar pelo celular, entre na MIMO: https://mimo.com.vc/v/%s',
        primeiro, s.name, coalesce(sv, 'atendimento'), to_char(dia, 'DD/MM'), dias[extract(dow from dia)::int + 1], to_char(inicio, 'HH24:MI'), split_part(coalesce(pn, 'a equipe'), ' ', 1), s.codigo);
      insert into public.message_outbox (salon_id, professional_id, appointment_id, telefone, kind, corpo, canal, liberado_em)
      values (salao, prof, novo, tel, 'encaixe_convite', texto, c.canal, now());
      begin perform public.chutar_agora(); exception when others then null; end;
      aviso := case when coalesce(c.numero_proprio, false) then 'salao' else 'mimo' end;
    end if;
  end if;
  return jsonb_build_object('ok', true, 'appointment_id', novo, 'ficha_id', f.id, 'aviso', aviso, 'nome', nome_completo);
end $$;
revoke execute on function public.encaixar_cliente(uuid, uuid, date, time, uuid, uuid) from public, anon;
grant execute on function public.encaixar_cliente(uuid, uuid, date, time, uuid, uuid) to authenticated;

-- ---- a aba Clientes --------------------------------------------------------------------------------------------------
-- a ficha de uma cliente NESTE salão (por ficha ou pela conta); sem ficha ainda, devolve o que a conta tem
create or replace function public.salao_cliente_ficha(salao uuid, ficha uuid default null, cliente uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare f public.salao_clientes%rowtype; pf record;
begin
  if public.is_admin_do_salao(salao) is not true then raise exception 'Sem permissão.'; end if;
  if ficha is not null then select * into f from public.salao_clientes where id = ficha and salon_id = salao;
  elsif cliente is not null then select * into f from public.salao_clientes where salon_id = salao and client_id = cliente; end if;
  if f.id is null and cliente is not null then
    if not exists (select 1 from public.vinculos v where v.client_id = cliente and v.salon_id = salao) then raise exception 'Cliente não encontrada neste salão.'; end if;
    select full_name, phone into pf from public.profiles where id = cliente;
    select * into f from public.salao_clientes where salon_id = salao and telefone_chave is not null and telefone_chave = public.telefone_chave(pf.phone);
    if f.id is null then
      return jsonb_build_object('ficha_id', null, 'client_id', cliente, 'nome', split_part(btrim(coalesce(pf.full_name, '')), ' ', 1),
        'sobrenome', nullif(btrim(substr(btrim(coalesce(pf.full_name, '')), length(split_part(btrim(coalesce(pf.full_name, '')), ' ', 1)) + 1)), ''), 'telefone', pf.phone, 'tem_conta', true);
    end if;
  end if;
  if f.id is null then raise exception 'Cliente não encontrada neste salão.'; end if;
  return to_jsonb(f) - 'telefone_chave' - 'criado_por' - 'id' - 'salon_id'
    || jsonb_build_object('ficha_id', f.id, 'client_id', coalesce(f.client_id, cliente), 'tem_conta', coalesce(f.client_id, cliente, public.conta_da_ficha(f)) is not null);
end $$;
revoke execute on function public.salao_cliente_ficha(uuid, uuid, uuid) from public, anon;
grant execute on function public.salao_cliente_ficha(uuid, uuid, uuid) to authenticated;

-- grava a ficha (cria se a cliente com conta ainda não tinha). `dados`: nome, sobrenome, telefone, email, nascimento,
-- cep, endereco, numero, complemento, bairro, cidade, uf, observacoes. O telefone de quem tem conta é o da conta: não muda aqui.
create or replace function public.salao_cliente_salvar(salao uuid, dados jsonb, ficha uuid default null, cliente uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  f public.salao_clientes%rowtype; pf record;
  t text; n text := btrim(coalesce(dados ->> 'nome', '')); nasc date; fone text; chave text;
  limpo jsonb := '{}'::jsonb;
begin
  if public.is_admin_do_salao(salao) is not true then raise exception 'Sem permissão.'; end if;
  if length(n) < 2 then return jsonb_build_object('ok', false, 'motivo', 'Digite o nome da cliente.'); end if;
  begin nasc := nullif(btrim(coalesce(dados ->> 'nascimento', '')), '')::date; exception when others then return jsonb_build_object('ok', false, 'motivo', 'Confira a data de aniversário.'); end;
  if nasc is not null and (nasc > current_date or nasc < date '1900-01-01') then return jsonb_build_object('ok', false, 'motivo', 'Confira a data de aniversário.'); end if;
  t := nullif(btrim(coalesce(dados ->> 'email', '')), '');
  if t is not null and t !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return jsonb_build_object('ok', false, 'motivo', 'Confira o e-mail.'); end if;
  foreach t in array array['sobrenome', 'email', 'cep', 'endereco', 'numero', 'complemento', 'bairro', 'cidade', 'uf', 'observacoes'] loop
    limpo := limpo || jsonb_build_object(t, nullif(left(btrim(coalesce(dados ->> t, '')), case t when 'observacoes' then 2000 when 'uf' then 2 else 160 end), ''));
  end loop;

  if ficha is not null then select * into f from public.salao_clientes where id = ficha and salon_id = salao;
  elsif cliente is not null then select * into f from public.salao_clientes where salon_id = salao and client_id = cliente; end if;
  if f.id is null and cliente is not null then
    if not exists (select 1 from public.vinculos v where v.client_id = cliente and v.salon_id = salao) then raise exception 'Cliente não encontrada neste salão.'; end if;
    select phone into pf from public.profiles where id = cliente;
    select * into f from public.salao_clientes where salon_id = salao and telefone_chave is not null and telefone_chave = public.telefone_chave(pf.phone);
    if f.id is null then
      insert into public.salao_clientes (salon_id, client_id, nome, telefone, criado_por)
      values (salao, cliente, n, nullif(regexp_replace(coalesce(pf.phone, ''), '\D', '', 'g'), ''), auth.uid()) returning * into f;
    else update public.salao_clientes set client_id = cliente where id = f.id returning * into f; end if;
  end if;
  if f.id is null then raise exception 'Cliente não encontrada neste salão.'; end if;

  -- o WhatsApp de quem ainda não tem conta pode ser corrigido; não pode bater com o de outra ficha do salão
  fone := f.telefone;
  if f.client_id is null and dados ? 'telefone' then
    fone := nullif(regexp_replace(coalesce(dados ->> 'telefone', ''), '\D', '', 'g'), '');
    chave := public.telefone_chave(fone);
    if fone is not null and (chave is null or length(public.telefone_e164(fone)) < 12) then return jsonb_build_object('ok', false, 'motivo', 'Confira o WhatsApp: DDD e número.'); end if;
    if chave is not null and exists (select 1 from public.salao_clientes x where x.salon_id = salao and x.telefone_chave = chave and x.id <> f.id) then
      return jsonb_build_object('ok', false, 'motivo', 'Esse WhatsApp já é de outra cliente do salão.');
    end if;
  end if;

  update public.salao_clientes set
    nome = n, sobrenome = limpo ->> 'sobrenome', telefone = fone, sem_whatsapp = fone is null,
    email = limpo ->> 'email', nascimento = nasc,
    cep = limpo ->> 'cep', endereco = limpo ->> 'endereco', numero = limpo ->> 'numero', complemento = limpo ->> 'complemento',
    bairro = limpo ->> 'bairro', cidade = limpo ->> 'cidade', uf = upper(limpo ->> 'uf'), observacoes = limpo ->> 'observacoes',
    atualizado_em = now()
  where id = f.id;
  return jsonb_build_object('ok', true, 'ficha_id', f.id);
end $$;
revoke execute on function public.salao_cliente_salvar(uuid, jsonb, uuid, uuid) from public, anon;
grant execute on function public.salao_cliente_salvar(uuid, jsonb, uuid, uuid) to authenticated;

-- as clientes que o salão cadastrou e que ainda não têm conta ligada a ele (as com conta já vêm em clientes_do_salao)
create or replace function public.salao_clientes_sem_conta(salao uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if public.is_admin_do_salao(salao) is not true then raise exception 'Sem permissão.'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('ficha_id', f.id, 'nome', btrim(f.nome || ' ' || coalesce(f.sobrenome, '')), 'telefone', f.telefone, 'sem_whatsapp', f.sem_whatsapp,
        'cadastrada_em', f.criado_em, 'atendimentos', a.concluidos, 'marcados', a.marcados, 'ultima_visita', a.ultima, 'proximo', a.proximo) order by f.criado_em desc)
      from public.salao_clientes f
      cross join lateral (
        select count(*) filter (where x.status = 'concluido')::int as concluidos,
               count(*) filter (where x.status not in ('cancelado', 'faltou'))::int as marcados,
               max(x.date) filter (where x.status = 'concluido') as ultima,
               min(x.date) filter (where x.status not in ('cancelado', 'faltou', 'concluido') and x.date >= current_date) as proximo
          from public.appointments x where x.ficha_id = f.id
      ) a
     where f.salon_id = salao and public.conta_da_ficha(f) is null), '[]'::jsonb);
end $$;
revoke execute on function public.salao_clientes_sem_conta(uuid) from public, anon;
grant execute on function public.salao_clientes_sem_conta(uuid) to authenticated;

notify pgrst, 'reload schema';
do $$ begin raise notice '302: salao_clientes (a ficha do salão), encaixar_cliente, a busca e a aba Clientes'; end $$;
