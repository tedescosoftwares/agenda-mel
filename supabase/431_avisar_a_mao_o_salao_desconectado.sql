-- 431 · Avisar à mão o salão com o WhatsApp desconectado.
-- O aviso automático (430) só sai para a queda que o vigia viu acontecer. Quem já estava desconectado quando o vigia
-- começou (ou quando a chave foi ligada) aparece no quadro como "Já estava fora" e não recebia nada. Agora a Plataforma
-- avisa esse salão com um toque: o mesmo aviso (app e WhatsApp da dona, por um número da MIMO, das 8h às 21h), sem
-- dizer "desde que horas" quando a MIMO não sabe. No máximo um a cada 12 horas por salão.

-- vez 0 = à mão; 1 = caiu; 2 = continua fora (o lembrete de 24 horas)
create or replace function public.whats_queda_avisar(salao uuid, vez integer)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  s record; v record; c record;
  agora timestamp := (now() at time zone 'America/Sao_Paulo');
  libera timestamptz := now();
  desde text := ''; titulo text; corpo text; efeito text; aviso uuid; tel text;
begin
  select x.id, x.name, x.owner_id into s from public.salons x where x.id = salao and x.active;
  select * into v from public.whats_salao_vigia w where w.salon_id = salao;
  if s.id is null or s.owner_id is null or v.salon_id is null then return false; end if;
  if v.fora_desde is null and vez <> 0 then return false; end if;   -- o automático só fala da queda que o vigia viu
  select coalesce(k.usa_ia, false) or coalesce(k.usa_bot, false) as assistente into c from public.whatsapp_channels k where k.salon_id = salao;

  -- "desde quando" só quando a MIMO sabe
  if v.fora_desde is not null then
    desde := ' desde ' || case when (v.fora_desde at time zone 'America/Sao_Paulo')::date = agora::date
                               then 'as ' || to_char(v.fora_desde at time zone 'America/Sao_Paulo', 'HH24:MI')
                               else to_char(v.fora_desde at time zone 'America/Sao_Paulo', 'DD/MM "às" HH24:MI') end;
  end if;
  titulo := case when vez >= 2 then 'O WhatsApp do salão continua desconectado'
                 when vez = 1 then 'O WhatsApp do salão desconectou'
                 else 'O WhatsApp do salão está desconectado' end;
  efeito := 'Enquanto isso, os lembretes e as confirmações das suas clientes não saem pelo seu número (a MIMO tenta enviar pelo número dela, para ninguém ficar sem aviso)'
         || case when coalesce(c.assistente, false) then ', e a assistente não responde quem chamar no seu WhatsApp.' else '.' end;
  corpo := format('O WhatsApp de %s está desconectado da MIMO%s. ', s.name, desde) || efeito;

  -- no app, o recado curto; o WhatsApp leva a explicação inteira
  aviso := public.notificar(s.owner_id, 'whats_desconectado', titulo,
    format('O WhatsApp de %s está desconectado da MIMO%s. Os lembretes das clientes não saem pelo seu número%s. Toque para reconectar: leva 1 minuto.',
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
  update public.whats_salao_vigia set avisos = greatest(avisos, greatest(vez, 1)), avisado_em = now() where salon_id = salao;
  return true;
exception when others then
  return false;   -- o aviso nunca derruba o relógio
end $$;

-- a Plataforma avisa um salão à mão
create or replace function public.plataforma_whats_queda_avisar(salao uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v record; f record;
begin
  if not public.eh_plataforma() then raise exception 'Só a Plataforma.'; end if;
  if not coalesce((select k.avisar from public.whats_queda_config k where k.id = 1), false) then
    raise exception 'Ligue os avisos no quadro antes de avisar um salão.';
  end if;
  select * into v from public.whats_salao_vigia w where w.salon_id = salao;
  if v.salon_id is null then raise exception 'Esse salão não tem número próprio conectado pela MIMO.'; end if;
  if v.estado = 'open' then raise exception 'O WhatsApp desse salão já está conectado.'; end if;
  if v.avisado_em > now() - interval '12 hours'
     or exists (select 1 from public.cobranca_whats_fila q where q.salon_id = salao and q.kind = 'whats_desconectado' and q.status in ('na_fila', 'enviando')) then
    raise exception 'Esse salão já foi avisado há pouco. Dá para avisar de novo depois de 12 horas.';
  end if;
  if not public.whats_queda_avisar(salao, 0) then raise exception 'Não deu para avisar esse salão (está ativo e tem dona?).'; end if;
  select q.status, q.liberado_em into f from public.cobranca_whats_fila q
   where q.salon_id = salao and q.kind = 'whats_desconectado' and q.criado_em > now() - interval '1 minute' order by q.criado_em desc limit 1;
  return jsonb_build_object('ok', true, 'whatsapp', f.status, 'sai_em', case when f.liberado_em > now() + interval '1 minute' then f.liberado_em end,
                            'quadro', public.plataforma_whats_quedas());
end $$;
revoke execute on function public.plataforma_whats_queda_avisar(uuid) from public, anon;
grant execute on function public.plataforma_whats_queda_avisar(uuid) to authenticated, service_role;

-- o quadro: cada linha diz se dá para avisar à mão, e o estado do WhatsApp é o do aviso DESTA queda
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
               'whatsapp', z.status,
               'pode_avisar', s.owner_id is not null and coalesce(w.avisado_em <= now() - interval '12 hours', true) and coalesce(z.status not in ('na_fila', 'enviando'), true)
             ) order by w.fora_desde desc nulls last, s.name)
        from public.whats_salao_vigia w join public.salons s on s.id = w.salon_id
        left join lateral (
          select f.status from public.cobranca_whats_fila f
           where f.salon_id = w.salon_id and f.kind = 'whats_desconectado'
             and f.criado_em >= coalesce(w.fora_desde, w.avisado_em - interval '1 minute', 'infinity'::timestamptz)
           order by f.criado_em desc limit 1) z on true
       where w.estado is distinct from 'open' and w.falhas >= 2), '[]'::jsonb)
  ) end
$$;
