-- 394: Retornos. Cada serviço tem o seu prazo de volta (services.return_days, que já existia sem tela) e o salão
-- passa a ter, no painel: quem está na hora de voltar, a pergunta "já marcar o retorno?" quando um atendimento é
-- concluído, o chamado pelo WhatsApp do salão e, se a dona ligar, o lembrete automático.
--
-- O que vale aqui:
--   • Só entra serviço com prazo ligado (return_days > 0). Serviço sem prazo fica de fora de tudo.
--   • A cliente é a mesma pelo WhatsApp (senão pela conta, senão pela ficha): quem o salão marcou à mão, sem conta
--     na MIMO, também entra, pelo telefone da ficha.
--   • Ninguém é chamada se já tem horário marcado no salão, se pediu para não receber (desligou os avisos na conta,
--     ou respondeu SAIR) ou se não tem WhatsApp.
--   • O lembrete automático nasce DESLIGADO. Ligado, só sai com o WhatsApp do salão conectado, depois da hora
--     escolhida, dentro do limite do dia, nunca no horário de silêncio do canal, uma vez por retorno, e só para
--     quem chegou no prazo agora (até 3 dias de atraso): ligar a ferramenta não dispara para a base antiga inteira.
--   • Tudo passa por funções (security definer); as tabelas não têm política de acesso direto.

create table if not exists public.retornos_config (
  salon_id uuid primary key references public.salons(id) on delete cascade,
  ligado boolean not null default false,
  dias_antes integer not null default 0 check (dias_antes in (0, 3, 7)),
  limite integer not null default 20 check (limite between 1 and 50),
  hora time not null default '10:00',
  segunda boolean not null default false,
  rodou_em date,
  atualizado_em timestamptz not null default now()
);
alter table public.retornos_config enable row level security;

create table if not exists public.retornos_eventos (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons(id) on delete cascade,
  chave text not null,
  client_id uuid,
  ficha_id uuid,
  service_id uuid,
  origem_id uuid references public.appointments(id) on delete set null,
  tipo text not null check (tipo in ('auto', 'segunda', 'manual', 'marcou')),
  appointment_id uuid references public.appointments(id) on delete set null,
  outbox_id uuid,
  por uuid,
  em timestamptz not null default now()
);
alter table public.retornos_eventos enable row level security;
create unique index if not exists retornos_um_por_origem on public.retornos_eventos (origem_id, tipo) where origem_id is not null and tipo in ('auto', 'segunda', 'marcou');
create index if not exists retornos_eventos_salao on public.retornos_eventos (salon_id, em desc);
create index if not exists retornos_eventos_chave on public.retornos_eventos (salon_id, chave, em desc);

-- quem é a cliente neste salão: o WhatsApp, senão a conta, senão a ficha
create or replace function public.retorno_chave(tel text, cliente uuid, ficha uuid)
returns text language sql immutable set search_path to 'public' as $$
  select coalesce('t:' || public.telefone_chave(tel), 'c:' || cliente::text, 'f:' || ficha::text)
$$;

-- A base: para cada cliente e serviço com prazo, o último atendimento concluído e a data em que o prazo vence.
create or replace function public.retornos_base(salao uuid)
returns table (chave text, client_id uuid, ficha_id uuid, nome text, telefone text, pode boolean, motivo text,
               service_id uuid, servico text, duracao integer, professional_id uuid, profissional text,
               origem_id uuid, ultima date, hora time, prazo integer, prazo_em date, tem_futuro boolean)
language sql stable security definer set search_path to 'public' as $$
  with hoje as (select public.agora_local()::date as d),
  feitos as (
    select a.id, a.client_id, a.ficha_id, a.service_id, a.professional_id, a.date, a.start_time,
           coalesce(nullif(btrim(pf.full_name), ''), nullif(btrim(coalesce(f.nome, '') || ' ' || coalesce(f.sobrenome, '')), ''), nullif(btrim(a.guest_name), ''), 'Cliente') as nome,
           public.telefone_e164(coalesce(nullif(btrim(pf.phone), ''), case when coalesce(f.sem_whatsapp, false) then null else nullif(btrim(f.telefone), '') end, nullif(btrim(a.guest_phone), ''))) as tel,
           pf.accepts_reminders as aceita,
           s.name as servico, s.duration_minutes as duracao, s.return_days as prazo
      from public.appointments a
      join public.services s on s.id = a.service_id and coalesce(s.return_days, 0) > 0
      left join public.profiles pf on pf.id = a.client_id
      left join public.salao_clientes f on f.id = a.ficha_id
     where a.salon_id = salao and a.status = 'concluido' and a.date >= (select d from hoje) - 400
  ),
  com_chave as (select x.*, public.retorno_chave(x.tel, x.client_id, x.ficha_id) as chave from feitos x),
  ultimos as (
    select distinct on (c.chave, c.service_id) c.*
      from com_chave c where c.chave is not null
     order by c.chave, c.service_id, c.date desc, c.start_time desc
  ),
  futuros as (
    select distinct public.retorno_chave(
             public.telefone_e164(coalesce(nullif(btrim(pf.phone), ''), nullif(btrim(f.telefone), ''), nullif(btrim(a.guest_phone), ''))), a.client_id, a.ficha_id) as chave
      from public.appointments a
      left join public.profiles pf on pf.id = a.client_id
      left join public.salao_clientes f on f.id = a.ficha_id
     where a.salon_id = salao and a.status in ('pendente', 'confirmado', 'aguardando_pagamento') and a.date >= (select d from hoje)
  )
  select u.chave, u.client_id, u.ficha_id, u.nome, u.tel,
         (u.tel is not null and case when u.client_id is not null then coalesce(u.aceita, true)
                                     else not exists (select 1 from public.whatsapp_inbox i where i.acao = 'sair' and public.telefone_chave(i.telefone) = public.telefone_chave(u.tel)) end) as pode,
         case when u.tel is null then 'sem_whatsapp'
              when u.client_id is not null and not coalesce(u.aceita, true) then 'pediu_para_nao_receber'
              when u.client_id is null and exists (select 1 from public.whatsapp_inbox i where i.acao = 'sair' and public.telefone_chave(i.telefone) = public.telefone_chave(u.tel)) then 'pediu_para_nao_receber'
         end as motivo,
         u.service_id, u.servico, u.duracao, u.professional_id, p.name,
         u.id, u.date, u.start_time, u.prazo, (u.date + u.prazo)::date,
         exists (select 1 from futuros ft where ft.chave = u.chave)
    from ultimos u
    left join public.professionals p on p.id = u.professional_id
$$;
revoke execute on function public.retornos_base(uuid) from public, anon, authenticated;

-- a mensagem (o texto que a dona viu na prévia) e o endereço do salão
create or replace function public.retorno_texto(nome text, dias integer, servico text, prof text, salao uuid, segunda boolean default false)
returns text language plpgsql stable security definer set search_path to 'public' as $$
declare s record; link text; primeiro text := split_part(btrim(coalesce(nome, '')), ' ', 1); quem text := split_part(btrim(coalesce(prof, '')), ' ', 1);
begin
  select name, codigo, subdominio into s from public.salons where id = salao;
  link := case when nullif(btrim(coalesce(s.subdominio, '')), '') is not null then 'https://' || lower(btrim(s.subdominio)) || '.mimo.com.vc'
               else 'https://mimo.com.vc/v/' || s.codigo end;
  if segunda then
    return format(E'Oi, %s! Passando só para lembrar: a agenda do %s está aberta para a sua *%s*%s.\n\nSe quiser marcar, é só responder aqui ou tocar no link:\n%s',
      nullif(primeiro, ''), s.name, servico, case when quem <> '' then ' com a ' || quem else '' end, link);
  end if;
  return format(E'Oi, %s! 💗 Já faz %s dias da sua *%s*%s aqui no %s.\n\nQuer deixar o próximo horário marcado? É só responder aqui ou tocar no link:\n%s',
    nullif(primeiro, ''), dias, servico, case when quem <> '' then ' com a ' || quem else '' end, s.name, link);
end $$;
revoke execute on function public.retorno_texto(text, integer, text, text, uuid, boolean) from public, anon, authenticated;

-- quando a mensagem pode sair: agora, ou no fim do silêncio do canal
create or replace function public.retorno_libera_em(silencio_inicio time, silencio_fim time)
returns timestamptz language plpgsql stable set search_path to 'public' as $$
declare agora timestamp := public.agora_local();
begin
  if silencio_inicio is null or silencio_fim is null or silencio_inicio = silencio_fim then return now(); end if;
  if silencio_inicio < silencio_fim then
    if agora::time >= silencio_inicio and agora::time < silencio_fim then return ((agora::date + silencio_fim) at time zone 'America/Sao_Paulo'); end if;
  elsif agora::time >= silencio_inicio then return ((agora::date + 1 + silencio_fim) at time zone 'America/Sao_Paulo');
  elsif agora::time < silencio_fim then return ((agora::date + silencio_fim) at time zone 'America/Sao_Paulo');
  end if;
  return now();
end $$;

-- põe a mensagem na fila do WhatsApp do salão e anota o chamado. Devolve o id do evento, ou null se não saiu.
create or replace function public.retorno_enfileirar(salao uuid, origem uuid, tipo_ text, por_ uuid default null)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare b record; c public.whatsapp_channels%rowtype; ja_hoje integer; fila uuid; ev uuid; texto text;
begin
  select * into b from public.retornos_base(salao) x where x.origem_id = origem;
  if not found or not b.pode or b.tem_futuro then return null; end if;
  select * into c from public.whatsapp_channels where salon_id = salao;
  if not found or not c.ativo or c.canal not in ('evolution', 'cloud') then return null; end if;
  -- o número da cliente é o próprio número conectado do salão: mensagem para si mesmo não avisa ninguém
  if c.numero_exibicao is not null and public.telefone_chave(c.numero_exibicao) = public.telefone_chave(b.telefone) then return null; end if;
  select count(*) into ja_hoje from public.message_outbox o
   where o.salon_id = salao and o.status <> 'cancelado' and (o.criado_em at time zone 'America/Sao_Paulo')::date = public.agora_local()::date;
  if ja_hoje >= c.teto_diario then return null; end if;

  texto := public.retorno_texto(b.nome, (public.agora_local()::date - b.ultima), b.servico, b.profissional, salao, tipo_ = 'segunda');
  insert into public.message_outbox (salon_id, professional_id, client_id, telefone, kind, corpo, canal, liberado_em)
  values (salao, b.professional_id, b.client_id, b.telefone, 'convite_retorno', texto, c.canal, public.retorno_libera_em(c.silencio_inicio, c.silencio_fim))
  returning id into fila;
  insert into public.retornos_eventos (salon_id, chave, client_id, ficha_id, service_id, origem_id, tipo, outbox_id, por)
  values (salao, b.chave, b.client_id, b.ficha_id, b.service_id, origem, tipo_, fila, por_)
  on conflict do nothing
  returning id into ev;
  if ev is null then delete from public.message_outbox where id = fila; end if;   -- já tinha saído por outro caminho
  return ev;
end $$;
revoke execute on function public.retorno_enfileirar(uuid, uuid, text, uuid) from public, anon, authenticated;

-- ---- a tela Retornos -------------------------------------------------------------------------------------------
create or replace function public.retornos_do_salao(salao uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare
  hoje date := public.agora_local()::date;
  cfg public.retornos_config%rowtype; c public.whatsapp_channels%rowtype; canal_ok boolean;
  para jsonb; chamadas jsonb; voltaram jsonb; valor numeric; com_prazo integer;
begin
  if not public.is_admin_do_salao(salao) then raise exception 'Só o salão vê os retornos' using errcode = '42501'; end if;
  select * into cfg from public.retornos_config where salon_id = salao;
  if not found then cfg.ligado := false; cfg.dias_antes := 0; cfg.limite := 20; cfg.hora := '10:00'; cfg.segunda := false; end if;
  select * into c from public.whatsapp_channels where salon_id = salao;
  canal_ok := found and c.ativo and c.canal in ('evolution', 'cloud');
  select count(*) into com_prazo from public.services s where s.salon_id = salao and coalesce(s.return_days, 0) > 0 and coalesce(s.active, true);

  with b as (select * from public.retornos_base(salao)),
  ultimo_chamado as (
    select distinct on (e.origem_id) e.origem_id, e.em, e.tipo
      from public.retornos_eventos e
     where e.salon_id = salao and e.tipo in ('auto', 'segunda', 'manual') and e.origem_id is not null
     order by e.origem_id, e.em desc
  ),
  linhas as (
    select b.*, u.em as chamada_em, u.tipo as chamada_tipo,
           (hoje - b.ultima) as dias, greatest(0, b.prazo_em - hoje) as faltam, greatest(0, hoje - b.prazo_em) as atraso,
           (b.prazo_em - cfg.dias_antes) as auto_em
      from b left join ultimo_chamado u on u.origem_id = b.origem_id
     where not b.tem_futuro
  )
  select
    coalesce((select jsonb_agg(jsonb_build_object(
        'id', l.origem_id, 'nome', l.nome, 'servico', l.servico, 'profissional', l.profissional, 'dias', l.dias, 'ultima', l.ultima,
        'faltam', l.faltam, 'atraso', l.atraso, 'pode', l.pode, 'motivo', l.motivo,
        'auto', case when cfg.ligado and canal_ok and l.pode and l.auto_em > hoje then 'em ' || (l.auto_em - hoje) || case when l.auto_em - hoje = 1 then ' dia' else ' dias' end
                     when cfg.ligado and canal_ok and l.pode and l.auto_em between hoje - 3 and hoje then 'hoje, depois das ' || to_char(cfg.hora, 'HH24:MI') end)
        order by (l.prazo_em >= hoje) desc, abs(l.prazo_em - hoje), l.nome)
       from linhas l where l.chamada_em is null and l.prazo_em <= hoje + 7 and l.prazo_em >= hoje - 60), '[]'::jsonb),
    coalesce((select jsonb_agg(jsonb_build_object(
        'id', l.origem_id, 'nome', l.nome, 'servico', l.servico, 'profissional', l.profissional, 'dias', l.dias, 'ultima', l.ultima,
        'faltam', l.faltam, 'atraso', l.atraso, 'pode', l.pode, 'motivo', l.motivo,
        'chamada_em', (l.chamada_em at time zone 'America/Sao_Paulo')::date, 'como', case when l.chamada_tipo = 'manual' then 'manual' else 'auto' end)
        order by l.chamada_em desc)
       from linhas l where l.chamada_em is not null and l.chamada_em > now() - interval '45 days'), '[]'::jsonb)
    into para, chamadas;

  -- voltaram (últimos 30 dias): quem saiu com a volta marcada, e quem marcou depois de ser chamada
  with ev as (
    select e.* from public.retornos_eventos e where e.salon_id = salao and e.em > now() - interval '30 days'
  ),
  marcou as (
    select e.chave, e.origem_id, e.service_id, a.id as appt, a.date as marcou_para, a.price_cents, e.em
      from ev e join public.appointments a on a.id = e.appointment_id and a.status <> 'cancelado'
     where e.tipo = 'marcou'
  ),
  depois as (
    select distinct on (e.chave) e.chave, e.origem_id, e.service_id, a.id as appt, a.date as marcou_para, a.price_cents, e.em
      from ev e
      join public.appointments a on a.salon_id = salao and a.status <> 'cancelado' and a.created_at > e.em
       and a.id is distinct from e.origem_id and a.date >= (e.em at time zone 'America/Sao_Paulo')::date
       and public.retorno_chave(public.telefone_e164(coalesce((select nullif(btrim(pf.phone), '') from public.profiles pf where pf.id = a.client_id),
                                                             (select nullif(btrim(f.telefone), '') from public.salao_clientes f where f.id = a.ficha_id), nullif(btrim(a.guest_phone), ''))),
                               a.client_id, a.ficha_id) = e.chave
     where e.tipo in ('auto', 'segunda', 'manual')
     order by e.chave, a.created_at
  ),
  todos as (select * from marcou union all select d.* from depois d where not exists (select 1 from marcou m where m.appt = d.appt)),
  unicos as (select distinct on (t.appt) t.* from todos t order by t.appt, t.em)
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', u.appt, 'nome', coalesce(nullif(btrim(pf.full_name), ''), nullif(btrim(coalesce(f.nome, '') || ' ' || coalesce(f.sobrenome, '')), ''), o.guest_name, 'Cliente'),
           'servico', coalesce(sv.name, o.service_name), 'profissional', pr.name,
           'ultima', o.date, 'dias', (hoje - o.date), 'marcou_para', u.marcou_para, 'valor', round(coalesce(u.price_cents, 0) / 100.0, 2))
           order by u.em desc), '[]'::jsonb),
         coalesce(sum(coalesce(u.price_cents, 0)) / 100.0, 0)
    into voltaram, valor
    from unicos u
    left join public.appointments o on o.id = u.origem_id
    left join public.profiles pf on pf.id = o.client_id
    left join public.salao_clientes f on f.id = o.ficha_id
    left join public.services sv on sv.id = coalesce(u.service_id, o.service_id)
    left join public.professionals pr on pr.id = o.professional_id;

  return jsonb_build_object(
    'config', jsonb_build_object('ligado', cfg.ligado, 'dias_antes', cfg.dias_antes, 'limite', cfg.limite, 'hora', to_char(cfg.hora, 'HH24:MI'), 'segunda', cfg.segunda,
                                 'canal_ok', canal_ok, 'assistente', coalesce(c.usa_bot, false) or coalesce(c.usa_ia, false), 'servicos_com_prazo', com_prazo),
    'resumo', jsonb_build_object(
      'semana', (select count(*) from jsonb_array_elements(para) x where (x ->> 'atraso')::int = 0),
      'atrasadas', (select count(*) from jsonb_array_elements(para) x where (x ->> 'atraso')::int > 0),
      'chamadas', jsonb_array_length(chamadas), 'voltaram', jsonb_array_length(voltaram), 'valor', valor),
    'para_chamar', para, 'chamadas', chamadas, 'voltaram', voltaram);
end $$;
revoke execute on function public.retornos_do_salao(uuid) from public, anon;
grant execute on function public.retornos_do_salao(uuid) to authenticated;

create or replace function public.retornos_config_salvar(salao uuid, cfg jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare r public.retornos_config%rowtype;
begin
  if not public.is_admin_do_salao(salao) then raise exception 'Só o salão ajusta os retornos' using errcode = '42501'; end if;
  insert into public.retornos_config (salon_id) values (salao) on conflict (salon_id) do nothing;
  update public.retornos_config set
    ligado = coalesce((cfg ->> 'ligado')::boolean, ligado),
    dias_antes = case when (cfg ->> 'dias_antes')::int in (0, 3, 7) then (cfg ->> 'dias_antes')::int else dias_antes end,
    limite = case when (cfg ->> 'limite')::int between 1 and 50 then (cfg ->> 'limite')::int else limite end,
    segunda = coalesce((cfg ->> 'segunda')::boolean, segunda),
    atualizado_em = now()
  where salon_id = salao returning * into r;
  return jsonb_build_object('ok', true, 'ligado', r.ligado, 'dias_antes', r.dias_antes, 'limite', r.limite, 'segunda', r.segunda);
end $$;
revoke execute on function public.retornos_config_salvar(uuid, jsonb) from public, anon;
grant execute on function public.retornos_config_salvar(uuid, jsonb) to authenticated;

-- "Chamar agora": com o WhatsApp do salão conectado, a mensagem entra na fila; sem ele, devolve o link com o texto
-- pronto para a dona mandar do próprio WhatsApp. Uma vez por dia por retorno.
create or replace function public.retorno_chamar(retorno uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare salao uuid; b record; c public.whatsapp_channels%rowtype; ev uuid; texto text;
begin
  select a.salon_id into salao from public.appointments a where a.id = retorno;
  if salao is null or not public.is_admin_do_salao(salao) then raise exception 'Só o salão chama a cliente de volta' using errcode = '42501'; end if;
  select * into b from public.retornos_base(salao) x where x.origem_id = retorno;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'Esse retorno não está mais na lista.'); end if;
  if b.tem_futuro then return jsonb_build_object('ok', false, 'motivo', 'Ela já tem horário marcado.'); end if;
  if not b.pode then
    return jsonb_build_object('ok', false, 'motivo', case when b.motivo = 'sem_whatsapp' then 'Essa cliente não tem WhatsApp cadastrado.' else 'Essa cliente pediu para não receber avisos.' end);
  end if;
  if exists (select 1 from public.retornos_eventos e where e.origem_id = retorno and e.tipo = 'manual' and e.em > now() - interval '24 hours') then
    return jsonb_build_object('ok', false, 'motivo', 'Ela já foi chamada hoje.');
  end if;
  select * into c from public.whatsapp_channels where salon_id = salao;
  if found and c.ativo and c.canal in ('evolution', 'cloud') then
    ev := public.retorno_enfileirar(salao, retorno, 'manual', auth.uid());
    if ev is null then return jsonb_build_object('ok', false, 'motivo', 'Não deu para mandar agora (limite de mensagens do dia do WhatsApp do salão).'); end if;
    return jsonb_build_object('ok', true, 'enviado', true);
  end if;
  texto := public.retorno_texto(b.nome, (public.agora_local()::date - b.ultima), b.servico, b.profissional, salao);
  insert into public.retornos_eventos (salon_id, chave, client_id, ficha_id, service_id, origem_id, tipo, por)
  values (salao, b.chave, b.client_id, b.ficha_id, b.service_id, retorno, 'manual', auth.uid());
  return jsonb_build_object('ok', true, 'enviado', false, 'telefone', b.telefone, 'texto', texto);
end $$;
revoke execute on function public.retorno_chamar(uuid) from public, anon;
grant execute on function public.retorno_chamar(uuid) to authenticated;

-- ---- a pergunta ao concluir: "já marcar o retorno?" -------------------------------------------------------------
-- Vale para o atendimento (ou a comanda) que acabou de ser concluído, e também para uma linha da tela Retornos
-- ("Marcar para ela"). Devolve o dia do prazo com os horários livres da mesma profissional, ou null quando não é o
-- caso de perguntar: serviço sem prazo, cliente sem contato, ou a volta daquele serviço já marcada.
create or replace function public.retorno_sugerir(appointment uuid default null, comanda uuid default null, dia date default null)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare
  hoje date := public.agora_local()::date;
  a record; ids uuid[]; alvo date; d date; horas time[]; nome text; tel text; chave_ text; i integer;
begin
  if comanda is not null then
    select array_remove(coalesce(k.appointment_ids, '{}') || k.appointment_id, null) into ids from public.comandas k where k.id = comanda;
  else ids := array[appointment];
  end if;
  if ids is null or cardinality(ids) = 0 then return null; end if;
  select x.*, s.name as servico, s.duration_minutes as duracao, s.return_days as prazo, p.name as profissional, coalesce(p.active, true) and p.excluida_em is null as prof_ativa
    into a
    from public.appointments x
    join public.services s on s.id = x.service_id and coalesce(s.return_days, 0) > 0
    join public.professionals p on p.id = x.professional_id
   where x.id = any(ids) and x.status = 'concluido'
   order by s.return_days, x.date desc, x.start_time desc limit 1;
  if not found then return null; end if;
  if not public.atende_no_salao(a.salon_id) then raise exception 'Só a profissional ou o salão marcam o retorno' using errcode = '42501'; end if;
  if not a.prof_ativa then return null; end if;

  select coalesce(nullif(btrim(pf.full_name), ''), nullif(btrim(coalesce(f.nome, '') || ' ' || coalesce(f.sobrenome, '')), ''), nullif(btrim(a.guest_name), '')),
         public.telefone_e164(coalesce(nullif(btrim(pf.phone), ''), nullif(btrim(f.telefone), ''), nullif(btrim(a.guest_phone), '')))
    into nome, tel
    from (select 1) z
    left join public.profiles pf on pf.id = a.client_id
    left join public.salao_clientes f on f.id = a.ficha_id;
  chave_ := public.retorno_chave(tel, a.client_id, a.ficha_id);
  if chave_ is null or nome is null then return null; end if;          -- sem conta, sem ficha e sem WhatsApp: não há para quem marcar
  -- a volta daquele serviço já está marcada
  if exists (
    select 1 from public.appointments f
      left join public.profiles pf on pf.id = f.client_id
      left join public.salao_clientes fc on fc.id = f.ficha_id
     where f.salon_id = a.salon_id and f.service_id = a.service_id and f.status in ('pendente', 'confirmado', 'aguardando_pagamento') and f.date >= hoje
       and public.retorno_chave(public.telefone_e164(coalesce(nullif(btrim(pf.phone), ''), nullif(btrim(fc.telefone), ''), nullif(btrim(f.guest_phone), ''))), f.client_id, f.ficha_id) = chave_
  ) then return null; end if;

  alvo := greatest(a.date + a.prazo, hoje + 1);
  if dia is not null then
    d := greatest(dia, hoje);
    select array_agg(h.hora order by h.hora) into horas from public.horarios_livres(a.professional_id, d, a.duracao) h;
  else
    -- o dia do prazo; se a profissional não atende ou está cheia nesse dia, o próximo dia com vaga (até duas semanas)
    for i in 0..14 loop
      d := alvo + i;
      select array_agg(h.hora order by h.hora) into horas from public.horarios_livres(a.professional_id, d, a.duracao) h;
      exit when horas is not null;
    end loop;
    if horas is null then d := alvo; end if;
  end if;
  horas := coalesce(horas, '{}');
  -- até seis horários, os mais próximos da hora em que ela veio desta vez
  return jsonb_build_object(
    'origem', a.id, 'cliente', nome, 'servico', a.servico, 'profissional', a.profissional, 'prazo', a.prazo,
    'sugerido', alvo, 'dia', d,
    'preferida', (select to_char(h, 'HH24:MI') from unnest(horas) h order by abs(extract(epoch from (h - a.start_time))), h limit 1),
    'horas', coalesce((select jsonb_agg(to_char(y.h, 'HH24:MI') order by y.h)
                         from (select h from unnest(horas) h order by abs(extract(epoch from (h - a.start_time))), h limit 6) y), '[]'::jsonb));
end $$;
revoke execute on function public.retorno_sugerir(uuid, uuid, date) from public, anon;
grant execute on function public.retorno_sugerir(uuid, uuid, date) to authenticated;

-- marca a volta: o mesmo caminho do encaixe (a cliente recebe a confirmação de sempre e o lembrete da véspera)
create or replace function public.retorno_marcar(origem uuid, dia date, hora time)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare a public.appointments%rowtype; novo uuid; r jsonb; tel text; ligada boolean;
begin
  select * into a from public.appointments where id = origem;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'Atendimento não encontrado.'); end if;
  if not public.atende_no_salao(a.salon_id) then raise exception 'Só a profissional ou o salão marcam o retorno' using errcode = '42501'; end if;
  if dia is null or hora is null or dia < public.agora_local()::date then return jsonb_build_object('ok', false, 'motivo', 'Escolha um dia e um horário.'); end if;
  begin
    if a.ficha_id is not null then
      r := public.encaixar_cliente(a.professional_id, a.service_id, dia, hora, a.ficha_id, null);
      novo := (r ->> 'appointment_id')::uuid;
    else
      ligada := a.client_id is not null and exists (select 1 from public.vinculos v where v.client_id = a.client_id and v.salon_id = a.salon_id and v.saiu_em is null);
      if ligada then
        r := public.encaixar_cliente(a.professional_id, a.service_id, dia, hora, null, a.client_id);
        novo := (r ->> 'appointment_id')::uuid;
      else
        novo := public.encaixar_atendimento(a.professional_id, a.service_id, dia, hora, a.guest_name, a.guest_phone, a.client_id);
      end if;
    end if;
  exception when others then
    return jsonb_build_object('ok', false, 'motivo', sqlerrm);
  end;
  if novo is null then return jsonb_build_object('ok', false, 'motivo', 'Não deu para marcar agora.'); end if;
  select public.telefone_e164(coalesce((select nullif(btrim(pf.phone), '') from public.profiles pf where pf.id = a.client_id),
                                       (select nullif(btrim(f.telefone), '') from public.salao_clientes f where f.id = a.ficha_id), nullif(btrim(a.guest_phone), ''))) into tel;
  insert into public.retornos_eventos (salon_id, chave, client_id, ficha_id, service_id, origem_id, tipo, appointment_id, por)
  values (a.salon_id, coalesce(public.retorno_chave(tel, a.client_id, a.ficha_id), 'a:' || a.id::text), a.client_id, a.ficha_id, a.service_id, origem, 'marcou', novo, auth.uid())
  on conflict (origem_id, tipo) where origem_id is not null and tipo in ('auto', 'segunda', 'marcou') do update set appointment_id = excluded.appointment_id, em = now();
  return jsonb_build_object('ok', true, 'appointment_id', novo);
end $$;
revoke execute on function public.retorno_marcar(uuid, date, time) from public, anon;
grant execute on function public.retorno_marcar(uuid, date, time) to authenticated;

-- ---- o lembrete automático -------------------------------------------------------------------------------------
-- Roda dentro de rodar_rotinas (a cada 5 minutos). Cada salão com o lembrete ligado é visitado uma vez por dia,
-- depois da hora escolhida e antes das 20h, e só se o WhatsApp dele estiver conectado.
-- (o relógio entra como parâmetro só para o ensaio poder testar as horas; ninguém de fora chama esta função)
create or replace function public.retornos_enviar(relogio timestamp default null)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare
  agora timestamp := coalesce(relogio, public.agora_local()); hoje date := public.agora_local()::date;
  cfg record; b record; mandou integer; total integer := 0; sobra integer;
begin
  for cfg in
    select k.* from public.retornos_config k
      join public.whatsapp_channels c on c.salon_id = k.salon_id and c.ativo and c.canal in ('evolution', 'cloud')
     where k.ligado and (k.rodou_em is null or k.rodou_em < hoje) and agora::time >= k.hora and agora::time < time '20:00'
  loop
    mandou := 0;
    select greatest(0, cfg.limite - count(*)) into sobra from public.retornos_eventos e
     where e.salon_id = cfg.salon_id and e.tipo in ('auto', 'segunda') and (e.em at time zone 'America/Sao_Paulo')::date = hoje;
    begin
      -- 1. quem chegou no prazo (até 3 dias de atraso), ainda não foi chamada, e não recebeu nada de retorno em 7 dias
      for b in
        select x.* from public.retornos_base(cfg.salon_id) x
         where x.pode and not x.tem_futuro and (x.prazo_em - cfg.dias_antes) between hoje - 3 and hoje
           and not exists (select 1 from public.retornos_eventos e where e.origem_id = x.origem_id and e.tipo in ('auto', 'manual', 'marcou'))
           and not exists (select 1 from public.retornos_eventos e where e.salon_id = cfg.salon_id and e.chave = x.chave and e.tipo in ('auto', 'segunda', 'manual') and e.em > now() - interval '7 days')
         order by x.prazo_em, x.nome
      loop
        exit when mandou >= sobra;
        if public.retorno_enfileirar(cfg.salon_id, b.origem_id, 'auto') is not null then mandou := mandou + 1; end if;
      end loop;
      -- 2. a segunda tentativa, 7 dias depois da primeira, para quem não marcou
      if cfg.segunda then
        for b in
          select x.* from public.retornos_base(cfg.salon_id) x
            join public.retornos_eventos e1 on e1.origem_id = x.origem_id and e1.tipo = 'auto'
           where x.pode and not x.tem_futuro and (e1.em at time zone 'America/Sao_Paulo')::date between hoje - 10 and hoje - 7
             and not exists (select 1 from public.retornos_eventos e where e.origem_id = x.origem_id and e.tipo in ('segunda', 'marcou'))
           order by e1.em
        loop
          exit when mandou >= sobra;
          if public.retorno_enfileirar(cfg.salon_id, b.origem_id, 'segunda') is not null then mandou := mandou + 1; end if;
        end loop;
      end if;
    exception when others then
      raise warning 'retornos_enviar: salão % falhou: %', cfg.salon_id, sqlerrm;
    end;
    update public.retornos_config set rodou_em = hoje where salon_id = cfg.salon_id;
    total := total + mandou;
  end loop;
  return total;
end $$;
revoke execute on function public.retornos_enviar(timestamp) from public, anon, authenticated;

-- rodar_rotinas: a mesma de antes, com os retornos no fim (protegidos: um erro aqui não derruba o resto)
create or replace function public.rodar_rotinas()
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare
  vencidos integer := 0;
  ofertas integer := 0;
  lembretes integer := 0;
  perguntas integer := 0;
  fechamentos integer := 0;
  concluidos integer := 0;
  avaliacoes integer := 0;
  reservas integer := 0;
  creditos integer := 0;
  assinaturas integer := 0;
  pagamentos jsonb := '{}'::jsonb;
  resumos integer := 0;
  retornos integer := 0;
begin
  vencidos   := coalesce(public.resolver_aceites_vencidos(), 0);
  ofertas    := coalesce(public.avancar_ofertas_expiradas(), 0);
  lembretes  := coalesce(public.enviar_lembretes(), 0);
  begin
    perguntas := coalesce(public.perguntar_se_veio(), 0);
  exception when others then perguntas := -1;
  end;
  begin
    fechamentos := coalesce(public.lembrar_fechar_dia(), 0);
  exception when others then fechamentos := -1;
  end;
  begin
    resumos := coalesce(public.avisar_agenda_de_amanha(), 0);
  exception when others then resumos := -1;
  end;
  begin
    concluidos := coalesce(public.concluir_atendimentos_passados(), 0);
  exception when others then concluidos := -1;
  end;
  begin
    avaliacoes := coalesce(public.convidar_avaliacoes(), 0);
  exception when others then avaliacoes := -1;
  end;
  begin
    reservas := coalesce(public.expirar_reservas_nao_pagas(), 0);
  exception when others then reservas := -1;
  end;
  begin
    creditos := coalesce(public.expirar_creditos(), 0);
  exception when others then creditos := -1;
  end;
  begin
    assinaturas := coalesce(public.cuidar_das_assinaturas(), 0);
  exception when others then assinaturas := -1;
  end;
  begin
    pagamentos := public.chutar_pagamentos();
  exception when others then pagamentos := jsonb_build_object('ok', false, 'motivo', sqlerrm);
  end;
  begin
    retornos := coalesce(public.retornos_enviar(), 0);
  exception when others then retornos := -1;
  end;
  return jsonb_build_object(
    'aceites_vencidos', vencidos,
    'ofertas_expiradas', ofertas,
    'lembretes', lembretes,
    'perguntas', perguntas,
    'fechamentos', fechamentos,
    'resumos_de_amanha', resumos,
    'concluidos', concluidos,
    'avaliacoes', avaliacoes,
    'reservas_expiradas', reservas,
    'creditos_vencidos', creditos,
    'assinaturas', assinaturas,
    'pagamentos', pagamentos,
    'retornos', retornos,
    'em', now());
end;
$function$;

notify pgrst, 'reload schema';
insert into public.migracoes_aplicadas (arquivo) values ('394_retornos.sql') on conflict (arquivo) do nothing;
do $$ begin raise notice '394: Retornos (prazo por serviço, pergunta ao concluir, chamado pelo WhatsApp do salão e lembrete automático, que nasce desligado)'; end $$;
