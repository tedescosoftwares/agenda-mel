-- 305 · Mensagem recebida só vira "de um salão" quando chegou por um número dele (5.3)
--
-- O DEFEITO. salao_da_conversa(tel, instancia) diz de qual salão é uma mensagem recebida. Quando o número que
-- recebeu (a instância) não era de salão nenhum, ela "adivinhava" pelo telefone de quem escreveu: o salão que já
-- tinha mandado mensagem para aquele telefone, ou onde ele era cliente. Desde a 236 só salão com número próprio tem
-- instância; todo o resto (o número da casa, os chips de código, os de disparo) caía nessa adivinhação. Resultado:
-- uma mensagem de um telefone conhecido de um salão, chegando em QUALQUER número da MIMO, aparecia no "O que chegou"
-- daquele salão, mesmo com ele sem WhatsApp conectado. (Foi o caso do número do atendimento comercial aparecendo num
-- salão de teste: ele escreveu para um chip da MIMO, e o salão de teste tinha histórico com aquele telefone.)
--
-- A REGRA NOVA, com a instância conhecida:
--   • é a instância de UM salão                → esse salão (como antes);
--   • é a de vários salões (número repartido)   → entre eles, pelo histórico do telefone (como antes);
--   • é o número da casa (a reserva de envio)   → só o salão que ESCREVEU para esse telefone nos últimos 14 dias, com a
--                                                mensagem de fato enviada (é a resposta a um aviso que saiu pela reserva);
--   • qualquer outro número da MIMO             → nenhum salão.
-- Sem instância (integração antiga), vale a adivinhação de antes.

create or replace function public.salao_da_conversa(tel text, instancia text)
returns uuid
language plpgsql
stable
security definer set search_path = public
as $$
declare
  e164 text := public.telefone_e164(tel);
  n integer := 0;
  achado uuid;
  cli uuid;
begin
  if instancia is not null then
    select count(*) into n from public.whatsapp_channels c where c.ativo and c.identificador = instancia;
    if n = 1 then
      return (select c.salon_id from public.whatsapp_channels c where c.ativo and c.identificador = instancia);
    end if;
    -- 305: número que não é de salão nenhum
    if n = 0 then
      if e164 is null or instancia is distinct from public.instancia_da_casa() then return null; end if;
      select o.salon_id into achado
        from public.message_outbox o
       where o.telefone = e164 and o.salon_id is not null and o.status in ('enviado', 'entregue', 'lido')
         and coalesce(o.enviado_em, o.criado_em) > now() - interval '14 days'
       order by o.enviado_em desc nulls last
       limit 1;
      return achado;
    end if;
  end if;
  if e164 is null then return null; end if;

  select o.salon_id into achado
    from public.message_outbox o
   where o.telefone = e164 and o.salon_id is not null and o.status in ('enviado', 'entregue', 'lido')
     and (n = 0 or o.salon_id in (select c.salon_id from public.whatsapp_channels c where c.identificador = instancia))
   order by o.enviado_em desc nulls last
   limit 1;
  if achado is not null then return achado; end if;

  cli := public.cliente_pelo_telefone(e164);
  if cli is not null then
    select a.salon_id into achado
      from public.appointments a
     where a.client_id = cli
       and (n = 0 or a.salon_id in (select c.salon_id from public.whatsapp_channels c where c.identificador = instancia))
     order by a.date desc, a.start_time desc
     limit 1;
    if achado is not null then return achado; end if;
    select v.salon_id into achado
      from public.vinculos v
     where v.client_id = cli and v.saiu_em is null
       and (n = 0 or v.salon_id in (select c.salon_id from public.whatsapp_channels c where c.identificador = instancia))
     order by v.criado_em desc
     limit 1;
  end if;
  return achado;
end;
$$;
revoke execute on function public.salao_da_conversa(text, text) from public, anon, authenticated;

-- "O que chegou": mensagem antiga sem salão só conta se o salão tinha ENVIADO algo para aquele telefone
-- (a 304 contava também o que estava parado na fila, que nunca saiu)
create or replace function public.leituras_recentes(salao uuid, quantas integer default 20)
returns table (quando timestamptz, telefone text, texto text, entendeu text, via text, intencao text)
language sql
stable
security definer set search_path = public
as $$
  select i.recebido_em, i.telefone, i.texto, i.acao, i.via, i.intencao_ia
  from public.whatsapp_inbox i
  where salao is not null
    and (public.is_admin_do_salao(salao) or public.eh_plataforma())
    and (
      i.salon_id = salao
      or (i.salon_id is null and (
        exists (select 1 from public.appointments a where a.id = i.appointment_id and a.salon_id = salao)
        or (i.appointment_id is null and exists (
          select 1 from public.message_outbox o
           where o.telefone = i.telefone and o.salon_id = salao and o.status in ('enviado', 'entregue', 'lido')
             and o.criado_em <= i.recebido_em and o.criado_em > i.recebido_em - interval '3 days'))
      ))
    )
  order by i.recebido_em desc
  limit greatest(1, least(coalesce(quantas, 20), 100));
$$;
revoke execute on function public.leituras_recentes(uuid, integer) from public, anon;
grant execute on function public.leituras_recentes(uuid, integer) to authenticated;

-- ---- o que a auditoria achou no mesmo caminho (definições inteiras, com a mudança marcada "305") ------------------------
-- avisar_do_pedido (034): o aviso "pedido de horário no WhatsApp" ia para a profissional que tinha falado por último
-- com aquele telefone, de QUALQUER salão. Uma profissional recebia, com o texto, o que a cliente escreveu a outro salão.
create or replace function public.avisar_do_pedido(
  salao uuid,
  tel text,
  texto text,
  cliente uuid default null
)
returns integer
language plpgsql
security definer set search_path = public
as $$
declare
  prof uuid;
  conta uuid;
  quem text;
  corpo text;
  avisados integer := 0;
begin
  if salao is null then
    return 0;
  end if;

  quem := coalesce(
    (select nullif(btrim(full_name), '') from public.profiles where id = cliente),
    tel);

  corpo := quem || ' escreveu: "' || left(coalesce(texto, ''), 160) || '"';

  -- a profissional que já atende este número recebe primeiro, e recebe
  -- por WhatsApp: é ela que vai responder
  prof := public.profissional_do_telefone(tel);
  -- 305: só a profissional DESTE salão (o telefone pode ter falado com a de outro salão antes)
  if prof is not null and not exists (select 1 from public.professionals p where p.id = prof and p.salon_id = salao) then prof := null; end if;
  if prof is not null then
    conta := public.conta_da_profissional(prof);
    if conta is not null then
      perform public.notificar(
        conta, 'pedido_pelo_whatsapp', 'Pedido de horário no WhatsApp',
        corpo, '/pro',
        jsonb_build_object('professional_id', prof, 'telefone', tel));
      avisados := avisados + 1;
    end if;
  end if;

  -- a dona do salão fica sabendo de qualquer jeito, inclusive de quem
  -- escreveu pela primeira vez e não tem profissional
  for conta in
    select m.user_id from public.salon_members m
    where m.salon_id = salao and m.papel = 'admin'
      and m.user_id is distinct from public.conta_da_profissional(prof)
  loop
    perform public.notificar(
      conta, 'pedido_pelo_whatsapp', 'Pedido de horário no WhatsApp',
      corpo, '/admin/whatsapp',
      jsonb_build_object('telefone', tel));
    avisados := avisados + 1;
  end loop;

  return avisados;
end;
$$;

-- respostas_engasgadas (043) e presas_pelo_silencio (044): não conferiam quem chamava; qualquer conta logada lia
-- telefone e começo do texto das mensagens na fila de todos os salões.
create or replace function public.respostas_engasgadas(salao uuid default null)
returns table (telefone text, corpo text, motivo text, quando timestamptz)
language sql
stable
security definer set search_path = public
as $$
  select o.telefone, left(o.corpo, 80), o.erro, o.criado_em
  from public.message_outbox o
  where o.kind = 'resposta_do_bot'
    and o.status = 'na_fila'
    and (public.eh_plataforma() or (salao is not null and public.is_admin_do_salao(salao)))
    and (salao is null or o.salon_id = salao)
  order by o.criado_em desc
  limit 20;
$$;

create or replace function public.presas_pelo_silencio(salao uuid default null)
returns table (telefone text, tipo text, sai_as timestamptz, corpo text)
language sql
stable
security definer set search_path = public
as $$
  select o.telefone, o.kind, o.liberado_em, left(o.corpo, 60)
  from public.message_outbox o
  where o.status = 'na_fila'
    and o.liberado_em > now()
    and (public.eh_plataforma() or (salao is not null and public.is_admin_do_salao(salao)))
    and (salao is null or o.salon_id = salao)
  order by o.liberado_em
  limit 20;
$$;

-- diagnostico_bot (037): os "últimos passos do bot" e a contagem vinham de todos os salões.
create or replace function public.diagnostico_bot(salao uuid)
returns table (item text, resposta text)
language plpgsql
stable
security definer set search_path = public
as $fn$
begin
  if not public.is_admin_do_salao(salao) then
    return;
  end if;

  return query
  select 'Bot ligado?',
         coalesce((select case when usa_bot then 'sim' else 'NÃO' end
                   from public.whatsapp_channels where salon_id = salao), '?')
  union all
  select 'Conversa aberta agora',
         coalesce((select string_agg(telefone || ' parou em "' || estado || '"'
                          || ' (expira ' || to_char(expira_em at time zone 'America/Sao_Paulo','HH24:MI') || ')', ' | ')
                   from public.conversas where salon_id = salao), 'nenhuma')
  union all
  select 'Últimos passos do bot',
         coalesce((select string_agg(replace(acao,'bot:','') || ' <- "' || left(texto,22) || '"', '  →  '
                          order by recebido_em)
                   from (select * from public.whatsapp_inbox
                         where acao like 'bot:%' and salon_id = salao order by recebido_em desc limit 8) u),
                  'o bot ainda não respondeu nada')
  union all
  select 'Horários marcados pelo bot',
         coalesce((select count(*)::text || ' (último: ' ||
                          to_char(max(recebido_em) at time zone 'America/Sao_Paulo','DD/MM HH24:MI') || ')'
                   from public.whatsapp_inbox
                   where acao = 'bot:marcou' and appointment_id is not null and salon_id = salao), '0')
  union all
  select 'Avisos gerados para a equipe',
         coalesce((select count(*)::text from public.message_outbox
                   where salon_id = salao and kind in ('novo_agendamento','pedido_pelo_whatsapp')
                     and criado_em > now() - interval '2 hours'), '0')
         || ' nas últimas 2h'
  union all
  select 'Saíram mesmo?',
         coalesce((select string_agg(distinct status, ', ') from public.message_outbox
                   where salon_id = salao and kind in ('novo_agendamento','pedido_pelo_whatsapp')
                     and criado_em > now() - interval '2 hours'), 'nada para enviar')
  union all
  select 'Telefone da equipe',
         coalesce((select string_agg(p.name || '=' ||
                    coalesce(public.telefone_e164(pf.phone), 'SEM TELEFONE NO PERFIL'), ' | ')
                   from public.professionals p
                   left join public.profiles pf on pf.id = p.user_id
                   where p.salon_id = salao and p.active), 'nenhuma');
end;
$fn$;

-- A LIMPEZA do que já foi anotado errado. Salão que nunca conectou um número próprio não pode ter recebido mensagem:
-- o que está anotado como dele, sem ser resposta a um horário dele nem a algo que ele enviou até 14 dias antes, perde a
-- anotação (a mensagem continua guardada; só deixa de aparecer no "O que chegou" dele).
do $$
declare n integer;
begin
  update public.whatsapp_inbox i
     set salon_id = null
    from public.whatsapp_channels c
   where c.salon_id = i.salon_id
     and not coalesce(c.numero_proprio, false) and c.conectado_em is null
     and not exists (select 1 from public.appointments a where a.id = i.appointment_id and a.salon_id = i.salon_id)
     and not exists (select 1 from public.message_outbox o
                      where o.telefone = i.telefone and o.salon_id = i.salon_id and o.status in ('enviado', 'entregue', 'lido')
                        and o.criado_em <= i.recebido_em and o.criado_em > i.recebido_em - interval '14 days');
  get diagnostics n = row_count;
  raise notice '305: % mensagem(ns) recebida(s) estavam anotadas num salão sem número próprio e perderam a anotação', n;
end $$;

notify pgrst, 'reload schema';
do $$ begin raise notice '305: salao_da_conversa só atribui a um salão o que chegou por um número dele (ou pela reserva, respondendo a um envio recente)'; end $$;
