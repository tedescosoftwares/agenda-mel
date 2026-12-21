-- 430 · Aviso ao salão quando o WhatsApp dele desconecta da MIMO.
-- O relógio de 5 minutos (whatsapp-webhook?tarefa=ociosas), que já confere os números da MIMO, passa a conferir também
-- o WhatsApp de cada salão com número próprio. O que estava conectado e aparece fora em três passadas seguidas (10 a 15
-- minutos; soluço de reconexão não conta) gera um aviso para a dona: no sino e no push, e no WhatsApp dela, por um
-- número da MIMO, na mesma fila dos avisos de mensalidade (mesma ordem de números, mesmo silêncio das 21h às 8h, mesma
-- conferência na hora de sair). Se continuar fora, um lembrete 24 horas depois; e para por aí.
-- Nasce DESLIGADO: quem liga é a Plataforma. Salão que nunca conectou, ou que desligou o número pelo painel, não recebe.
-- Muitos salões fora na mesma passada é problema da MIMO, não deles: os avisos ficam segurados.

create table if not exists public.whats_queda_config (
  id integer primary key default 1 check (id = 1),
  avisar boolean not null default false,
  segurado_em timestamptz,             -- a última passada em que os avisos foram segurados (queda em massa)
  relogio_em timestamptz,              -- a última passada do vigia
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid
);
insert into public.whats_queda_config (id) values (1) on conflict (id) do nothing;
alter table public.whats_queda_config enable row level security;

create table if not exists public.whats_salao_vigia (
  salon_id uuid primary key references public.salons(id) on delete cascade,
  instancia text not null,
  estado text,
  falhas integer not null default 0,   -- passadas seguidas fora do ar
  visto_aberto_em timestamptz,         -- a última vez em que foi visto conectado (sem isso, nunca avisa)
  fora_desde timestamptz,
  motivo text,
  avisos integer not null default 0,   -- quantos avisos já saíram nesta queda (no máximo 2)
  avisado_em timestamptz,
  atualizado_em timestamptz not null default now()
);
alter table public.whats_salao_vigia enable row level security;

-- os salões que o relógio confere: número próprio ligado pelo painel, canal ativo, salão ativo
create or replace function public.whats_salao_vigia_lista()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('salon_id', c.salon_id, 'instancia', 'salao-' || replace(c.salon_id::text, '-', ''))), '[]'::jsonb)
    from public.whatsapp_channels c join public.salons s on s.id = c.salon_id
   where c.numero_proprio and c.canal = 'evolution' and c.ativo and s.active
$$;
revoke execute on function public.whats_salao_vigia_lista() from public, anon, authenticated;
grant execute on function public.whats_salao_vigia_lista() to service_role;

-- o aviso em si: sino e push para a dona, e a mensagem na fila do WhatsApp (vez 1 = caiu; vez 2 = continua fora)
create or replace function public.whats_queda_avisar(salao uuid, vez integer)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  s record; v record; c record;
  agora timestamp := (now() at time zone 'America/Sao_Paulo');
  libera timestamptz := now();
  desde text; titulo text; corpo text; efeito text; aviso uuid; tel text;
begin
  select x.id, x.name, x.owner_id into s from public.salons x where x.id = salao and x.active;
  select * into v from public.whats_salao_vigia w where w.salon_id = salao;
  if s.id is null or s.owner_id is null or v.salon_id is null or v.fora_desde is null then return false; end if;
  select coalesce(k.usa_ia, false) or coalesce(k.usa_bot, false) as assistente into c from public.whatsapp_channels k where k.salon_id = salao;

  desde := case when (v.fora_desde at time zone 'America/Sao_Paulo')::date = agora::date
                then 'as ' || to_char(v.fora_desde at time zone 'America/Sao_Paulo', 'HH24:MI')
                else to_char(v.fora_desde at time zone 'America/Sao_Paulo', 'DD/MM "às" HH24:MI') end;
  titulo := case when vez >= 2 then 'O WhatsApp do salão continua desconectado' else 'O WhatsApp do salão desconectou' end;
  efeito := 'Enquanto isso, os lembretes e as confirmações das suas clientes não saem pelo seu número (a MIMO tenta enviar pelo número dela, para ninguém ficar sem aviso)'
         || case when coalesce(c.assistente, false) then ', e a assistente não responde quem chamar no seu WhatsApp.' else '.' end;
  corpo := format('O WhatsApp de %s está desconectado da MIMO desde %s. ', s.name, desde) || efeito;

  -- no app, o recado curto; o WhatsApp leva a explicação inteira
  aviso := public.notificar(s.owner_id, 'whats_desconectado', titulo,
    format('O WhatsApp de %s está desconectado da MIMO desde %s. Os lembretes das clientes não saem pelo seu número%s. Toque para reconectar: leva 1 minuto.',
           s.name, desde, case when coalesce(c.assistente, false) then ' e a assistente não responde' else '' end),
    '/admin/whatsapp', jsonb_build_object('salon_id', salao, 'vez', vez));

  -- no WhatsApp: a dona que desligou os lembretes não recebe; sem telefone, fica só no app
  if coalesce((select p.accepts_reminders from public.profiles p where p.id = s.owner_id), true) then
    tel := public.telefone_de_cobranca(salao);
    if tel is not null then
      -- não acorda ninguém: das 21h às 8h, espera as 8h
      if agora::time >= time '21:00' then libera := ((agora::date + 1 + time '08:00') at time zone 'America/Sao_Paulo');
      elsif agora::time < time '08:00' then libera := ((agora::date + time '08:00') at time zone 'America/Sao_Paulo');
      end if;
      insert into public.cobranca_whats_fila (salon_id, notification_id, kind, telefone, corpo, liberado_em)
      values (salao, aviso, 'whats_desconectado', tel,
        '*' || titulo || ' da MIMO*' || E'\n\n' || 'Oi! Aqui é da MIMO. ' || corpo || E'\n\n'
        || 'Reconectar leva 1 minuto:' || E'\n' || public.url_do_painel('/admin/whatsapp') || E'\n\n'
        || 'Qualquer dúvida, é só responder por aqui.', libera);
    end if;
  end if;
  update public.whats_salao_vigia set avisos = greatest(avisos, vez), avisado_em = now() where salon_id = salao;
  return true;
exception when others then
  return false;   -- o aviso nunca derruba o relógio
end $$;
revoke execute on function public.whats_queda_avisar(uuid, integer) from public, anon, authenticated;
grant execute on function public.whats_queda_avisar(uuid, integer) to service_role;

-- anota o que a Evolution respondeu sobre cada salão e avisa quem caiu. Devolve a conta da passada.
create or replace function public.whats_salao_vigia_anotar(leituras_ jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r record; v public.whats_salao_vigia;
  ligado boolean := coalesce((select k.avisar from public.whats_queda_config k where k.id = 1), false);
  total integer := 0; fora integer := 0; avisados integer := 0; segurar boolean;
begin
  select count(*), count(*) filter (where x ->> 'estado' is distinct from 'open') into total, fora from jsonb_array_elements(coalesce(leituras_, '[]'::jsonb)) x;
  -- muitos fora ao mesmo tempo (5 ou mais, e mais da metade): é a MIMO que está com problema; ninguém é avisado nesta passada
  segurar := fora >= 5 and fora * 2 > total;
  update public.whats_queda_config set relogio_em = now(), segurado_em = case when segurar then now() else segurado_em end where id = 1;

  for r in select (x ->> 'salon_id')::uuid as salon_id, x ->> 'instancia' as instancia, x ->> 'estado' as estado, nullif(x ->> 'motivo', '') as motivo
             from jsonb_array_elements(coalesce(leituras_, '[]'::jsonb)) x
  loop
    insert into public.whats_salao_vigia (salon_id, instancia) values (r.salon_id, r.instancia) on conflict (salon_id) do nothing;
    if r.estado = 'open' then
      update public.whats_salao_vigia set instancia = r.instancia, estado = 'open', falhas = 0, visto_aberto_em = now(), fora_desde = null, motivo = null,
             avisos = 0, avisado_em = null, atualizado_em = now() where salon_id = r.salon_id;
    else
      -- só conta "fora desde" para quem o vigia já viu conectado; quem já estava fora quando o vigia começou não é avisado
      update public.whats_salao_vigia set instancia = r.instancia, estado = r.estado, falhas = falhas + 1,
             fora_desde = case when visto_aberto_em is not null then coalesce(fora_desde, now()) end,
             motivo = coalesce(r.motivo, motivo), atualizado_em = now()
       where salon_id = r.salon_id returning * into v;
      if ligado and not segurar and v.fora_desde is not null and v.falhas >= 3 then
        if v.avisos = 0 then
          if public.whats_queda_avisar(r.salon_id, 1) then avisados := avisados + 1; end if;
        elsif v.avisos = 1 and v.avisado_em <= now() - interval '24 hours' then
          if public.whats_queda_avisar(r.salon_id, 2) then avisados := avisados + 1; end if;
        end if;
      end if;
    end if;
  end loop;
  -- salão que saiu da lista (desligou o número pelo painel, ou foi desativado) deixa de ser acompanhado
  delete from public.whats_salao_vigia w where not exists (select 1 from jsonb_array_elements(coalesce(leituras_, '[]'::jsonb)) x where (x ->> 'salon_id')::uuid = w.salon_id);
  return jsonb_build_object('conferidos', total, 'fora', fora, 'avisados', avisados, 'segurado', segurar);
end $$;
revoke execute on function public.whats_salao_vigia_anotar(jsonb) from public, anon, authenticated;
grant execute on function public.whats_salao_vigia_anotar(jsonb) to service_role;

-- o quadro da Plataforma: a chave, quem está fora agora e o que já foi avisado
create or replace function public.plataforma_whats_quedas()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.eh_plataforma() then jsonb_build_object(
    'avisar', (select k.avisar from public.whats_queda_config k where k.id = 1),
    'atualizado_em', (select k.atualizado_em from public.whats_queda_config k where k.id = 1),
    'relogio_em', (select k.relogio_em from public.whats_queda_config k where k.id = 1),
    'segurado', coalesce((select k.segurado_em > now() - interval '12 minutes' from public.whats_queda_config k where k.id = 1), false),
    'acompanhados', (select count(*) from public.whats_salao_vigia),
    'enviados_7d', (select count(*) from public.cobranca_whats_fila f where f.kind = 'whats_desconectado' and f.status = 'enviado' and f.enviado_em >= now() - interval '7 days'),
    'fora', coalesce((
      select jsonb_agg(jsonb_build_object(
               'salon_id', w.salon_id, 'salao', s.name, 'fora_desde', w.fora_desde, 'motivo', w.motivo, 'avisos', w.avisos, 'avisado_em', w.avisado_em,
               'tem_telefone', public.telefone_de_cobranca(w.salon_id) is not null,
               'aceita', coalesce((select p.accepts_reminders from public.profiles p where p.id = s.owner_id), true),
               'whatsapp', (select f.status from public.cobranca_whats_fila f
                             where f.salon_id = w.salon_id and f.kind = 'whats_desconectado' and (w.fora_desde is null or f.criado_em >= w.fora_desde)
                             order by f.criado_em desc limit 1)
             ) order by w.fora_desde desc nulls last, s.name)
        from public.whats_salao_vigia w join public.salons s on s.id = w.salon_id
       where w.estado is distinct from 'open' and w.falhas >= 2), '[]'::jsonb)
  ) end
$$;
revoke execute on function public.plataforma_whats_quedas() from public, anon;
grant execute on function public.plataforma_whats_quedas() to authenticated, service_role;

create or replace function public.plataforma_whats_quedas_salvar(ligar boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_plataforma() then raise exception 'Só a Plataforma.'; end if;
  update public.whats_queda_config set avisar = coalesce(ligar, false), atualizado_por = auth.uid(), atualizado_em = now() where id = 1;
  if not coalesce(ligar, false) then
    update public.cobranca_whats_fila set status = 'cancelado', erro = 'o aviso de WhatsApp desconectado foi desligado na Plataforma'
     where status = 'na_fila' and kind = 'whats_desconectado';
  end if;
  return public.plataforma_whats_quedas();
end $$;
revoke execute on function public.plataforma_whats_quedas_salvar(boolean) from public, anon;
grant execute on function public.plataforma_whats_quedas_salvar(boolean) to authenticated, service_role;

-- ------------------------------------------------------------------------------------------------------------------
-- A fila dos avisos de mensalidade passa a carregar também este aviso. As funções abaixo são as da 429, com o tipo novo:
-- a conferência na hora de sair, a chave própria, as contas e o histórico de mensalidade sem ele, e a resposta da dona.
-- ------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cobranca_whats_ainda_vale(f cobranca_whats_fila)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  ativo boolean; sit text; teste timestamptz; pago timestamptz; fim timestamptz;
  cob uuid; k_status text; k_codigo text;
begin
  select x.active, y.situacao, y.teste_ate, y.pago_ate into ativo, sit, teste, pago
    from public.salons x left join public.assinaturas y on y.salon_id = x.id where x.id = f.salon_id;
  if not found or not coalesce(ativo, false) then return false; end if;

  if f.kind in ('cobranca_pix', 'cobranca_pix_codigo') then
    begin
      select nullif(n.data ->> 'cobranca', '')::uuid into cob from public.notifications n where n.id = f.notification_id;
    exception when others then cob := null;
    end;
    if cob is null then
      -- aviso sem a mensalidade amarrada (ou apagado no app): vale enquanto ninguém pagou depois dele
      return not exists (select 1 from public.cobrancas_mimo k where k.salon_id = f.salon_id and k.status = 'pago' and k.pago_em >= f.criado_em);
    end if;
    select k.status, k.copia_cola into k_status, k_codigo from public.cobrancas_mimo k where k.id = cob and k.salon_id = f.salon_id;
    if not found then return false; end if;
    if f.kind = 'cobranca_pix_codigo' then
      -- o código só sai se ainda é o Pix em aberto, sem ter sido trocado por outro
      return k_status = 'aguardando' and btrim(coalesce(k_codigo, '')) = btrim(coalesce(f.corpo, ''));
    end if;
    return k_status in ('a_criar', 'aguardando');
  end if;

  if f.kind in ('teste_acabando', 'modo_leitura', 'painel_bloqueado') then
    fim := case when sit = 'teste' then teste else pago end;
    if fim is null then return false; end if;
    if f.kind = 'teste_acabando' then return fim > now() and fim <= now() + interval '3 days'; end if;
    return fim <= now();   -- pagou: o período andou para a frente e o aviso de vencido não vale mais
  end if;
  -- 430: o aviso de WhatsApp desconectado só sai enquanto o WhatsApp do salão continua fora
  if f.kind = 'whats_desconectado' then
    return exists (select 1 from public.whats_salao_vigia v where v.salon_id = f.salon_id and v.estado is distinct from 'open');
  end if;
  return true;
exception when others then
  return true;   -- na dúvida, o aviso segue como sempre seguiu
end $function$;

CREATE OR REPLACE FUNCTION public.cobranca_whats_puxar(quantas integer DEFAULT 10)
 RETURNS TABLE(id uuid, telefone text, corpo text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  -- o que ficou "enviando" de uma execução que morreu volta para a fila
  update public.cobranca_whats_fila f set status = 'na_fila', erro = coalesce(f.erro, 'envio interrompido; devolvido para a fila')
   where f.status = 'enviando' and f.liberado_em < now() - interval '10 minutes';
  -- esperou 24 horas pelo número da MIMO: desiste (o aviso do app e o push já foram)
  update public.cobranca_whats_fila f set status = 'cancelado', erro = coalesce(f.erro, 'passou de 24 horas na fila')
   where f.status = 'na_fila' and f.criado_em < now() - interval '24 hours';
  -- a chave foi desligada com mensagens esperando: não saem
  if not coalesce((select c.whatsapp_auto from public.cobranca_config c where c.id = 1), false) then
    update public.cobranca_whats_fila f set status = 'cancelado', erro = 'os avisos pelo WhatsApp foram desligados na Plataforma'
     where f.status = 'na_fila' and f.kind <> 'whats_desconectado';
  end if;
  -- 430: o aviso de WhatsApp desconectado tem a chave dele
  if not coalesce((select k.avisar from public.whats_queda_config k where k.id = 1), false) then
    update public.cobranca_whats_fila f set status = 'cancelado', erro = 'o aviso de WhatsApp desconectado foi desligado na Plataforma'
     where f.status = 'na_fila' and f.kind = 'whats_desconectado';
  end if;
  -- 429: quem pagou (ou mudou de situação) enquanto o aviso esperava não é cobrada de novo
  update public.cobranca_whats_fila f set status = 'cancelado', erro = 'dispensado: o salão já pagou ou a situação mudou enquanto o aviso esperava'
   where f.status = 'na_fila' and f.liberado_em <= now() and not public.cobranca_whats_ainda_vale(f);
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
end $function$;

CREATE OR REPLACE FUNCTION public.plataforma_cobranca_config()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when public.eh_plataforma() then jsonb_build_object(
    'whatsapp_auto', (select c.whatsapp_auto from public.cobranca_config c where c.id = 1),
    'atualizado_em', (select c.atualizado_em from public.cobranca_config c where c.id = 1),
    'na_fila', (select count(*) from public.cobranca_whats_fila f where f.kind <> 'whats_desconectado' and f.status in ('na_fila', 'enviando')),
    'esperando_numero', (select count(*) from public.cobranca_whats_fila f where f.kind <> 'whats_desconectado' and f.status = 'na_fila' and f.erro like '%conectado%'),
    'enviados_7d', (select count(*) from public.cobranca_whats_fila f where f.kind <> 'whats_desconectado' and f.status = 'enviado' and f.enviado_em >= now() - interval '7 days'),
    'falhas_7d', (select count(*) from public.cobranca_whats_fila f where f.kind <> 'whats_desconectado' and f.status in ('falhou', 'cancelado') and coalesce(f.erro, '') not like 'dispensado:%' and f.criado_em >= now() - interval '7 days'),
    'dispensados_7d', (select count(*) from public.cobranca_whats_fila f where f.kind <> 'whats_desconectado' and f.status = 'cancelado' and f.erro like 'dispensado:%' and f.criado_em >= now() - interval '7 days'),
    'ultimo_envio', (select max(f.enviado_em) from public.cobranca_whats_fila f where f.kind <> 'whats_desconectado' and f.status = 'enviado')
  ) end;
$function$;

CREATE OR REPLACE FUNCTION public.plataforma_cobranca_config_salvar(ligar boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.eh_plataforma() then raise exception 'Só a Plataforma.'; end if;
  update public.cobranca_config set whatsapp_auto = coalesce(ligar, false), atualizado_por = auth.uid(), atualizado_em = now() where id = 1;
  -- desligou: o que estava esperando não sai mais
  if not coalesce(ligar, false) then
    update public.cobranca_whats_fila set status = 'cancelado', erro = 'os avisos pelo WhatsApp foram desligados na Plataforma' where status = 'na_fila' and kind <> 'whats_desconectado';
  end if;
  return public.plataforma_cobranca_config();
end $function$;

CREATE OR REPLACE FUNCTION public.plataforma_cobranca_historico(salao uuid DEFAULT NULL::uuid, quantas integer DEFAULT 100)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when public.eh_plataforma() then coalesce((
    select jsonb_agg(to_jsonb(h) order by h.em desc)
    from (
      select x.*, s.name as salao, (select p.full_name from public.profiles p where p.id = s.owner_id) as dona,
             k.total_cents as valor_cents, k.status as pix_status, k.vencimento as pix_vencimento, k.pago_em as pix_pago_em
      from (
        -- à mão
        select v.id::text as id, 'manual'::text as origem, v.em, v.salon_id,
               case when v.com_pix then 'com_pix' else 'sem_pix' end as tipo,
               v.whatsapp as status, v.erro, v.remetente, right(public.telefone_de_cobranca(v.salon_id), 4) as telefone_final,
               v.texto,
               case when v.com_pix then (select c.copia_cola from public.cobrancas_mimo c where c.id = v.cobranca_id) end as codigo,
               v.cobranca_id,
               (select p.full_name from public.profiles p where p.id = v.enviado_por) as enviado_por
          from public.cobrancas_avisos v
         where salao is null or v.salon_id = salao
        union all
        -- automático: o texto e o código (quando há) viram uma linha só, pelo aviso que os gerou
        select min(f.id::text), 'automatico', min(f.criado_em), f.salon_id,
               min(f.kind) filter (where f.kind <> 'cobranca_pix_codigo'),
               coalesce(min(f.status) filter (where f.kind <> 'cobranca_pix_codigo'), min(f.status)),
               coalesce(max(f.erro) filter (where f.kind <> 'cobranca_pix_codigo'), max(f.erro)),
               max(f.remetente), right(max(f.telefone), 4),
               max(f.corpo) filter (where f.kind <> 'cobranca_pix_codigo'),
               max(f.corpo) filter (where f.kind = 'cobranca_pix_codigo'),
               (select nullif(n.data ->> 'cobranca', '')::uuid from public.notifications n where n.id = f.notification_id),
               null::text
          from public.cobranca_whats_fila f
         where (salao is null or f.salon_id = salao) and f.kind <> 'whats_desconectado'
         group by f.salon_id, coalesce(f.notification_id, f.id), f.notification_id
      ) x
      join public.salons s on s.id = x.salon_id
      left join public.cobrancas_mimo k on k.id = x.cobranca_id
      order by x.em desc
      limit greatest(1, least(coalesce(quantas, 100), 300))
    ) h), '[]'::jsonb) end;
$function$;

CREATE OR REPLACE FUNCTION public.cobranca_whats_resposta(tel text, instancia_ text, texto_ text DEFAULT NULL::text, id_provedor text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  vars text[] := public.telefone_variantes(tel);
  e164 text := public.telefone_e164(tel);
  sal uuid; nome_s text; responder boolean; u record; nova uuid; tipo_ text; assunto text;
begin
  if e164 is null or coalesce(instancia_, '') = '' then return jsonb_build_object('da_cobranca', false); end if;
  -- o aviso mais recente que ESTE número mandou para ESTE telefone
  select x.salon_id, x.tipo into sal, tipo_ from (
    select f.salon_id, f.enviado_em as em, f.kind as tipo from public.cobranca_whats_fila f
     where f.status = 'enviado' and f.instancia = instancia_ and f.enviado_em > now() - interval '72 hours'
       and public.telefone_e164(f.telefone) = any(vars)
    union all
    select a.salon_id, a.em, 'manual'::text from public.cobrancas_avisos a
     where a.whatsapp = 'enviado' and a.instancia = instancia_ and a.em > now() - interval '72 hours'
       and public.telefone_e164(public.telefone_de_cobranca(a.salon_id)) = any(vars)
  ) x order by x.em desc limit 1;
  if sal is null then return jsonb_build_object('da_cobranca', false); end if;
  -- 430: o aviso pode ter sido o de WhatsApp desconectado; a resposta e o sino falam do assunto certo
  assunto := case when tipo_ = 'whats_desconectado' then 'whatsapp' else 'mensalidade' end;

  -- o WhatsApp reenvia o mesmo evento: a segunda vez não repete aviso nem resposta
  if id_provedor is not null and exists (select 1 from public.cobranca_whats_respostas r where r.provider_id = id_provedor) then
    return jsonb_build_object('da_cobranca', true, 'responder', false, 'repetida', true);
  end if;
  -- a resposta automática sai uma vez a cada 12 horas por conversa; o resto fica para a equipe
  responder := not exists (select 1 from public.cobranca_whats_respostas r
                            where r.telefone = any(vars) and r.instancia = instancia_ and r.respondida_auto and r.recebida_em > now() - interval '12 hours');
  insert into public.cobranca_whats_respostas (salon_id, telefone, instancia, texto, provider_id, respondida_auto)
  values (sal, e164, instancia_, nullif(left(coalesce(texto_, ''), 1000), ''), id_provedor, responder)
  returning id into nova;

  select s.name into nome_s from public.salons s where s.id = sal;
  -- o sino da Plataforma, no máximo um aviso a cada 30 minutos por conversa
  if not exists (select 1 from public.cobranca_whats_respostas r where r.telefone = any(vars) and r.instancia = instancia_ and r.id <> nova and r.recebida_em > now() - interval '30 minutes') then
    for u in select id from public.profiles where role = 'plataforma' loop
      perform public.notificar(u.id, 'cobranca_resposta', coalesce(nome_s, 'Um salão') || case when assunto = 'whatsapp' then ' respondeu ao aviso de WhatsApp desconectado' else ' respondeu ao aviso de mensalidade' end,
        coalesce(nullif(left(btrim(coalesce(texto_, '')), 160), ''), 'Mandou uma mensagem sem texto (áudio, foto ou figurinha).') || ' Responda pelo WhatsApp do número que enviou o aviso.',
        '/plataforma/saloes/' || sal::text || case when assunto = 'whatsapp' then '' else '?aba=mensalidades' end, jsonb_build_object('salon_id', sal, 'instancia', instancia_));
    end loop;
  end if;
  return jsonb_build_object('da_cobranca', true, 'responder', responder, 'salao', nome_s, 'assunto', assunto);
end $function$;
