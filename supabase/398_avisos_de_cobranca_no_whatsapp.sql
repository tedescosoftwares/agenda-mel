-- 398 · Os avisos automáticos de mensalidade também pelo WhatsApp, se a MIMO ligar (5.93.0).
--
-- Os avisos de fim de teste e de mensalidade (234: "acaba em 2 dias", "acabou", "Pix pronto", "painel pausado")
-- só chegam no app e no push: o WhatsApp deles nunca saiu, porque a fila do salão (message_outbox) manda pelo número
-- DO SALÃO e precisa de um horário ou de uma profissional. Cobrança da MIMO tem de sair do número DA MIMO.
--
-- Como fica:
--   • cobranca_config.whatsapp_auto      a chave. Nasce DESLIGADA: só sai pelo WhatsApp se a Plataforma ligar.
--   • cobranca_whats_fila                a fila própria (MIMO → dona), separada da fila dos salões
--   • gatilho em notifications           aviso de mensalidade criado + chave ligada = entra na fila
--   • quem envia é a função enviar-whatsapp, pelo número comercial da MIMO (ou o da casa) e SÓ se ele estiver
--     conectado. Desconectado, a mensagem espera; depois de 24 horas esperando, é cancelada (o aviso do app já foi).
-- Não mexe em notificar() nem em cuidar_das_assinaturas(): o aviso do app e o push continuam iguais.

create table if not exists public.cobranca_config (
  id integer primary key default 1 check (id = 1),
  whatsapp_auto boolean not null default false,
  atualizado_por uuid references public.profiles(id) on delete set null,
  atualizado_em timestamptz not null default now()
);
insert into public.cobranca_config (id) values (1) on conflict (id) do nothing;
alter table public.cobranca_config enable row level security;
revoke all on public.cobranca_config from public, anon, authenticated;

create table if not exists public.cobranca_whats_fila (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons(id) on delete cascade,
  notification_id uuid references public.notifications(id) on delete set null,
  kind text not null,
  telefone text not null,
  corpo text not null,
  status text not null default 'na_fila' check (status in ('na_fila', 'enviando', 'enviado', 'falhou', 'cancelado')),
  tentativas integer not null default 0,
  erro text,
  remetente text,
  liberado_em timestamptz not null default now(),
  enviado_em timestamptz,
  criado_em timestamptz not null default now()
);
create index if not exists cobranca_whats_fila_espera on public.cobranca_whats_fila (liberado_em) where status in ('na_fila', 'enviando');
create index if not exists cobranca_whats_fila_salao on public.cobranca_whats_fila (salon_id, criado_em desc);
alter table public.cobranca_whats_fila enable row level security;
revoke all on public.cobranca_whats_fila from public, anon, authenticated;

-- Os avisos que entram: os da rotina das assinaturas. A cobrança disparada à mão (cobranca_lembrete, 397) não
-- entra: ela já sai pelo WhatsApp na hora.
create or replace function public.cobranca_whats_enfileirar()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  salao uuid;
  tel text;
  agora timestamp := (now() at time zone 'America/Sao_Paulo');
  libera timestamptz := now();
  texto text;
  codigo text;
begin
  if not coalesce((select c.whatsapp_auto from public.cobranca_config c where c.id = 1), false) then return new; end if;
  begin salao := nullif(new.data ->> 'salon_id', '')::uuid; exception when others then salao := null; end;
  if salao is null or not exists (select 1 from public.salons s where s.id = salao and s.owner_id = new.user_id) then return new; end if;
  -- a dona que desligou os lembretes por WhatsApp não recebe
  if not coalesce((select p.accepts_reminders from public.profiles p where p.id = new.user_id), true) then return new; end if;
  tel := public.telefone_de_cobranca(salao);
  if tel is null then return new; end if;

  -- não acorda ninguém: das 21h às 8h, espera as 8h
  if agora::time >= time '21:00' then libera := ((agora::date + 1 + time '08:00') at time zone 'America/Sao_Paulo');
  elsif agora::time < time '08:00' then libera := ((agora::date + time '08:00') at time zone 'America/Sao_Paulo');
  end if;

  texto := '*' || new.title || '*' || E'\n\n' || coalesce(nullif(btrim(new.body), ''), new.title) || E'\n\n'
        || public.url_do_painel(coalesce(nullif(new.action_url, ''), '/admin/assinatura')) || E'\n\n'
        || 'Aqui é da MIMO. Qualquer dúvida, é só responder por aqui.';
  insert into public.cobranca_whats_fila (salon_id, notification_id, kind, telefone, corpo, liberado_em)
  values (salao, new.id, new.kind, tel, texto, libera);

  -- o Pix pronto leva o código numa segunda mensagem, sozinho, para copiar e colar
  if new.kind = 'cobranca_pix' then
    begin
      select k.copia_cola into codigo from public.cobrancas_mimo k
       where k.id = nullif(new.data ->> 'cobranca', '')::uuid and k.salon_id = salao and k.status = 'aguardando';
    exception when others then codigo := null;
    end;
    if codigo is not null and btrim(codigo) <> '' then
      insert into public.cobranca_whats_fila (salon_id, notification_id, kind, telefone, corpo, liberado_em)
      values (salao, new.id, 'cobranca_pix_codigo', tel, codigo, libera + interval '3 seconds');
    end if;
  end if;
  return new;
exception when others then
  return new;   -- a fila do WhatsApp nunca derruba o aviso do app
end $$;

drop trigger if exists cobranca_whats_ao_avisar on public.notifications;
create trigger cobranca_whats_ao_avisar
  after insert on public.notifications
  for each row when (new.kind in ('teste_acabando', 'modo_leitura', 'painel_bloqueado', 'cobranca_pix'))
  execute function public.cobranca_whats_enfileirar();

-- A função de envio puxa o lote (só a chave de serviço chama).
create or replace function public.cobranca_whats_puxar(quantas integer default 10)
returns table (id uuid, telefone text, corpo text)
language plpgsql security definer set search_path = public as $$
begin
  -- o que ficou "enviando" de uma execução que morreu volta para a fila
  update public.cobranca_whats_fila f set status = 'na_fila', erro = coalesce(f.erro, 'envio interrompido; devolvido para a fila')
   where f.status = 'enviando' and f.liberado_em < now() - interval '10 minutes';
  -- esperou 24 horas pelo número da MIMO: desiste (o aviso do app e o push já foram)
  update public.cobranca_whats_fila f set status = 'cancelado', erro = coalesce(f.erro, 'passou de 24 horas na fila')
   where f.status = 'na_fila' and f.criado_em < now() - interval '24 hours';
  -- a chave foi desligada com mensagens esperando: não saem
  if not coalesce((select c.whatsapp_auto from public.cobranca_config c where c.id = 1), false) then
    update public.cobranca_whats_fila f set status = 'cancelado', erro = 'os avisos pelo WhatsApp foram desligados na Plataforma' where f.status = 'na_fila';
    return;
  end if;
  return query
  with escolhidas as (
    select f.id from public.cobranca_whats_fila f
     where f.status = 'na_fila' and f.liberado_em <= now()
     order by f.liberado_em, f.criado_em
     limit greatest(1, least(coalesce(quantas, 10), 30))
     for update skip locked
  ), marcadas as (
    update public.cobranca_whats_fila f set status = 'enviando', tentativas = f.tentativas + 1
      from escolhidas e where f.id = e.id
    returning f.id, f.telefone, f.corpo, f.liberado_em, f.criado_em
  )
  select m.id, m.telefone, m.corpo from marcadas m order by m.liberado_em, m.criado_em;
end $$;
revoke execute on function public.cobranca_whats_puxar(integer) from public, anon, authenticated;
grant execute on function public.cobranca_whats_puxar(integer) to service_role;

-- O que deu: 'enviado'; 'esperar' (o número da MIMO está desconectado: volta para a fila sem contar tentativa);
-- 'falhou' (tenta de novo até 3 vezes; erro que não melhora desiste na hora).
create or replace function public.cobranca_whats_resultado(mensagem uuid, resultado text, remetente_ text default null, erro_ text default null, de_vez boolean default false)
returns void language plpgsql security definer set search_path = public as $$
begin
  if resultado = 'enviado' then
    update public.cobranca_whats_fila set status = 'enviado', enviado_em = now(), erro = null, remetente = remetente_ where id = mensagem;
  elsif resultado = 'esperar' then
    update public.cobranca_whats_fila set status = 'na_fila', tentativas = greatest(0, tentativas - 1), liberado_em = now() + interval '10 minutes',
           erro = coalesce(nullif(left(coalesce(erro_, ''), 300), ''), 'o número da MIMO está desconectado') where id = mensagem;
  else
    update public.cobranca_whats_fila
       set status = case when de_vez or tentativas >= 3 then 'falhou' else 'na_fila' end,
           liberado_em = now() + make_interval(mins => 5 * greatest(1, tentativas)),
           erro = nullif(left(coalesce(erro_, ''), 300), ''), remetente = remetente_
     where id = mensagem;
  end if;
end $$;
revoke execute on function public.cobranca_whats_resultado(uuid, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.cobranca_whats_resultado(uuid, text, text, text, boolean) to service_role;

-- A Plataforma vê a chave e o movimento, e liga ou desliga.
create or replace function public.plataforma_cobranca_config()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.eh_plataforma() then jsonb_build_object(
    'whatsapp_auto', (select c.whatsapp_auto from public.cobranca_config c where c.id = 1),
    'atualizado_em', (select c.atualizado_em from public.cobranca_config c where c.id = 1),
    'na_fila', (select count(*) from public.cobranca_whats_fila f where f.status in ('na_fila', 'enviando')),
    'esperando_numero', (select count(*) from public.cobranca_whats_fila f where f.status = 'na_fila' and f.erro like '%desconectado%'),
    'enviados_7d', (select count(*) from public.cobranca_whats_fila f where f.status = 'enviado' and f.enviado_em >= now() - interval '7 days'),
    'falhas_7d', (select count(*) from public.cobranca_whats_fila f where f.status in ('falhou', 'cancelado') and f.criado_em >= now() - interval '7 days'),
    'ultimo_envio', (select max(f.enviado_em) from public.cobranca_whats_fila f where f.status = 'enviado')
  ) end;
$$;
revoke execute on function public.plataforma_cobranca_config() from public, anon;
grant execute on function public.plataforma_cobranca_config() to authenticated;

create or replace function public.plataforma_cobranca_config_salvar(ligar boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_plataforma() then raise exception 'Só a Plataforma.'; end if;
  update public.cobranca_config set whatsapp_auto = coalesce(ligar, false), atualizado_por = auth.uid(), atualizado_em = now() where id = 1;
  -- desligou: o que estava esperando não sai mais
  if not coalesce(ligar, false) then
    update public.cobranca_whats_fila set status = 'cancelado', erro = 'os avisos pelo WhatsApp foram desligados na Plataforma' where status = 'na_fila';
  end if;
  return public.plataforma_cobranca_config();
end $$;
revoke execute on function public.plataforma_cobranca_config_salvar(boolean) from public, anon;
grant execute on function public.plataforma_cobranca_config_salvar(boolean) to authenticated;

notify pgrst, 'reload schema';
