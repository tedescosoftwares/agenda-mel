-- 422 — Pedir o sinal de um horário que já estava marcado
--
-- O sinal só era cobrado na hora de marcar. Horário que já estava na agenda quando o salão ligou o Pix pelo app (ou
-- que entrou sem sinal) não tinha como: a cliente só podia pagar o valor inteiro, se quisesse.
-- Agora o salão pede: pedir_sinal(appt) anota o pedido no horário e avisa a cliente (app, push e, se a regra
-- estiver ligada, WhatsApp com o link de pagar). Ela paga o SINAL, no valor configurado, pela mesma tela de pagar.
-- O horário não é cancelado se ela não pagar: quem decide é o salão.

alter table public.appointments add column if not exists sinal_pedido_em timestamptz;
alter table public.appointments add column if not exists sinal_pedido_por uuid references public.profiles(id) on delete set null;

CREATE OR REPLACE FUNCTION public.pagamento_preparar(appt uuid, cliente uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  a public.appointments%rowtype;
  s public.salons%rowtype;
  c public.contas_de_recebimento%rowtype;
  p public.pagamentos%rowtype;
  cli public.profiles%rowtype;
  prof_nome text;
  valor integer;
  pct smallint;
  modelo_ text;
begin
  select * into a from public.appointments where id = appt;
  if a.id is null or a.client_id is distinct from cliente then return jsonb_build_object('ok', false, 'motivo', 'Horário não encontrado.'); end if;
  if a.status not in ('aguardando_pagamento', 'pendente', 'confirmado') then return jsonb_build_object('ok', false, 'motivo', 'Este horário não aceita pagamento.'); end if;
  if (a.date + a.start_time) < public.agora_local() then return jsonb_build_object('ok', false, 'motivo', 'Este horário já passou.'); end if;
  if a.pago_cents > 0 then return jsonb_build_object('ok', false, 'motivo', 'Este horário já está pago.'); end if;
  select * into s from public.salons where id = a.salon_id;
  select * into c from public.contas_de_recebimento where salon_id = a.salon_id;
  modelo_ := public.sinal_modelo_do_salao(a.salon_id);
  if modelo_ is null or s.pagamento_modo = 'nao' then return jsonb_build_object('ok', false, 'motivo', 'Esta profissional não recebe pelo app.'); end if;
  select * into cli from public.profiles where id = cliente;
  if cli.cpf is null then return jsonb_build_object('ok', false, 'motivo', 'sem_cpf'); end if;

  -- um pagamento aguardando já existe? devolve ele
  select * into p from public.pagamentos where appointment_id = appt and status = 'aguardando' order by criado_em desc limit 1;
  if p.id is not null then
    return jsonb_build_object('ok', true, 'pagamento_id', p.id, 'existente', true, 'cobranca_id', p.cobranca_id, 'copia_cola', p.copia_cola, 'valor_cents', p.valor_cents, 'expira_em', p.expira_em, 'sinal_pct', p.sinal_pct, 'modelo', p.modelo, 'salon_id', p.salon_id);
  end if;

  -- 422: o sinal vale para o horário que espera o pagamento e para o horário já marcado em que o salão pediu o sinal
  pct := case when a.status = 'aguardando_pagamento' or a.sinal_pedido_em is not null then s.sinal_pct else 100 end;
  -- sinal em valor fixo (onboarding): vale quando o salão escolheu 'fixo' e é o sinal (não o pagamento do total)
  if (a.status = 'aguardando_pagamento' or a.sinal_pedido_em is not null) and coalesce(s.sinal_modo, 'pct') = 'fixo' and coalesce(s.sinal_fixo_cents, 0) > 0 then
    valor := least(a.price_cents, greatest(100, s.sinal_fixo_cents));
    pct := greatest(1, least(100, round(valor * 100.0 / greatest(1, a.price_cents))))::smallint;
  else
    valor := greatest(100, round(a.price_cents * pct / 100.0)::integer);
    if valor > a.price_cents then valor := a.price_cents; end if;
  end if;
  select p2.name into prof_nome from public.professionals p2 where p2.id = a.professional_id;

  insert into public.pagamentos (appointment_id, salon_id, client_id, valor_cents, total_cents, sinal_pct, modelo, mimo_cents, pix_cents, expira_em)
  values (appt, a.salon_id, cliente, valor, a.price_cents, pct, modelo_, case when modelo_ = 'mimo' then public.sinal_taxa_de(valor) end, case when modelo_ = 'mimo' then public.sinal_pix_de(valor) end,
          case when a.status = 'aguardando_pagamento' then a.created_at + interval '15 minutes'
               else (a.date + a.start_time) at time zone 'America/Sao_Paulo' end)
  returning * into p;

  return jsonb_build_object(
    'ok', true, 'pagamento_id', p.id, 'existente', false,
    'valor_cents', valor, 'total_cents', a.price_cents, 'sinal_pct', pct, 'expira_em', p.expira_em,
    'salon_id', a.salon_id, 'conta_id', c.conta_id, 'wallet_id', c.wallet_id, 'modelo', modelo_,
    'descricao', coalesce(a.service_name, 'Atendimento') || ' com ' || coalesce(prof_nome, 'a profissional') || ' · ' || to_char(a.date, 'DD/MM') || ' ' || to_char(a.start_time, 'HH24:MI')
                 || case when pct < 100 then ' (sinal de ' || pct || '%)' else '' end,
    'cliente', jsonb_build_object('nome', cli.full_name, 'cpf', cli.cpf, 'telefone', cli.phone),
    'customer_id', (select customer_id from public.pagadores where client_id = cliente and salon_id = a.salon_id));
end;
$function$;

create or replace function public.pedir_sinal(appt uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare
  a public.appointments%rowtype;
  s public.salons%rowtype;
  valor integer;
  servico text;
  dias text[] := array['domingo','segunda','terça','quarta','quinta','sexta','sábado'];
begin
  select * into a from public.appointments where id = appt for update;
  if a.id is null then raise exception 'Horário não encontrado.'; end if;
  if not (public.is_admin_do_salao(a.salon_id) or public.is_professional(a.professional_id)) then raise exception 'Sem permissão.'; end if;
  select * into s from public.salons where id = a.salon_id;
  if public.sinal_modelo_do_salao(a.salon_id) is distinct from 'mimo' or s.pagamento_modo = 'nao' then
    raise exception 'O Pix pelo app não está cobrando neste salão. Ligue em Pix pelo app.';
  end if;
  if a.status not in ('pendente', 'confirmado') then raise exception 'Só dá para pedir o sinal de um horário marcado.'; end if;
  if (a.date + a.start_time) < public.agora_local() then raise exception 'Este horário já passou.'; end if;
  if coalesce(a.pago_cents, 0) > 0 then raise exception 'Este horário já tem pagamento pelo app.'; end if;
  if a.client_id is null then raise exception 'Esta cliente ainda não tem conta no app: sem conta, ela não consegue pagar por lá.'; end if;
  if coalesce(a.price_cents, 0) <= 0 then raise exception 'Este horário está sem valor: informe o valor do serviço antes de pedir o sinal.'; end if;
  if a.sinal_pedido_em is not null and a.sinal_pedido_em > now() - interval '12 hours' then
    raise exception 'Você já pediu o sinal deste horário há pouco. Dá para pedir de novo 12 horas depois do último pedido.';
  end if;
  -- a mesma conta da pagamento_preparar
  if coalesce(s.sinal_modo, 'pct') = 'fixo' and coalesce(s.sinal_fixo_cents, 0) > 0 then
    valor := least(a.price_cents, greatest(100, s.sinal_fixo_cents));
  else
    valor := least(a.price_cents, greatest(100, round(a.price_cents * s.sinal_pct / 100.0)::integer));
  end if;
  perform public.silenciar_gatilho();
  update public.appointments set sinal_pedido_em = now(), sinal_pedido_por = auth.uid() where id = appt;
  select coalesce(a.service_name, sv.name, 'seu horário') into servico from (select 1) x left join public.services sv on sv.id = a.service_id;
  perform public.notificar(a.client_id, 'sinal_pedido', 'Sinal do seu horário',
    format('%s pediu o sinal de %s para garantir %s, %s, %s às %s. É por Pix, pelo app, e leva um minuto.',
      s.name, public.reais(valor), servico, dias[extract(dow from a.date)::int + 1], to_char(a.date, 'DD/MM'), to_char(a.start_time, 'HH24:MI')),
    '/cliente/pagamento/' || appt, jsonb_build_object('appointment_id', appt, 'salon_id', a.salon_id, 'professional_id', a.professional_id));
  return jsonb_build_object('ok', true, 'valor_cents', valor, 'pedido_em', now());
end $function$;
revoke execute on function public.pedir_sinal(uuid) from public, anon;
grant execute on function public.pedir_sinal(uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.montar_texto_whatsapp(tipo text, titulo text, corpo text, appt uuid, prof uuid, cliente uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  d_data date; d_hora time; servico text;
  prof_nome text; prof_slug text; base text; prazo integer;
  link text; link_app text; nome_cliente text; nome_na_agenda text; tel_na_agenda text;
  quando text; quando_longo text; origem uuid; antes_data date; antes_hora time; quando_antes text;
  desistiu boolean := false;
  chave text := tipo; editado text; vars jsonb;
  nome_salao text;
  dias text[] := array['domingo','segunda','terça','quarta','quinta','sexta','sábado'];
begin
  if appt is not null then
    select ap.date, ap.start_time, coalesce(ap.service_name, s.name), ap.professional_id, ap.remarca_de,
           nullif(btrim(coalesce(cl.full_name, '')), ''), cl.phone
      into d_data, d_hora, servico, prof, origem, nome_na_agenda, tel_na_agenda
    from public.appointments ap
    left join public.services s on s.id = ap.service_id
    left join public.profiles cl on cl.id = ap.client_id
    where ap.id = appt;
    if origem is not null then
      select o.date, o.start_time into antes_data, antes_hora from public.appointments o where o.id = origem;
      if antes_data is not null then
        quando_antes := dias[extract(dow from antes_data)::int + 1] || ', ' || to_char(antes_data, 'DD/MM') || ' às ' || to_char(antes_hora, 'HH24:MI');
      end if;
    end if;
    select exists (select 1 from public.aceites where appointment_id = appt and resultado = 'desistiu') into desistiu;
  end if;
  if prof is not null then
    select pr.name, pr.slug, rtrim(sl.app_url, '/'), pr.minutos_para_aceitar, nullif(btrim(sl.name), '') into prof_nome, prof_slug, base, prazo, nome_salao
    from public.professionals pr join public.salons sl on sl.id = pr.salon_id where pr.id = prof;
  end if;
  if cliente is not null then
    select nullif(split_part(coalesce(full_name, ''), ' ', 1), '') into nome_cliente from public.profiles where id = cliente;
  end if;
  if base is not null then
    link_app := base || '/';
    if prof_slug is not null then link := base || '/p/' || prof_slug; end if;
  end if;
  -- 395: o agradecimento de depois do atendimento também pede a avaliação; o link abre a tela de avaliar aquele horário
  if tipo = 'pos_atendimento' and appt is not null and base is not null then
    link := base || '/cliente/agendamento/' || appt || '?avaliar=1';
  end if;
  if d_data is not null then
    quando := to_char(d_data, 'DD/MM') || ' às ' || to_char(d_hora, 'HH24:MI');
    quando_longo := dias[extract(dow from d_data)::int + 1] || ', ' || quando;
  end if;

  -- 422: o pedido de sinal de um horário já marcado leva o link de pagar aquele horário
  if tipo = 'sinal_pedido' and appt is not null then
    return '💗 *' || coalesce(titulo, 'Sinal do seu horário') || '*' || E'\n\n' || coalesce(corpo, '')
      || E'\n\n' || '🔗 Pague por Pix: ' || public.app_base() || '/cliente/pagamento/' || appt;
  end if;

  -- a variante certa da chave
  if tipo = 'pedido_de_aceite' and quando_antes is not null then chave := 'pedido_de_aceite_remarcacao';
  elsif tipo = 'novo_agendamento' and quando_antes is not null then chave := 'novo_agendamento_remarcacao';
  elsif tipo = 'cancelou_comigo' and desistiu and quando_antes is not null then chave := 'cancelou_comigo_desistiu_remarcacao';
  elsif tipo = 'cancelou_comigo' and desistiu then chave := 'cancelou_comigo_desistiu';
  end if;

  editado := public.modelo_editado(chave);
  if editado is null then
    if tipo = 'pos_atendimento' and appt is not null and link is not null then
      return '💅 *' || public.titulo_com_salao(nome_salao, 'Obrigada pela visita!') || '*' || E'\n\n'
        || coalesce('Oi, ' || nome_cliente || '! ', '') || 'Esperamos que tenha gostado.' || E'\n\n'
        || 'Conta pra gente como foi' || coalesce(' com ' || nullif(split_part(btrim(prof_nome), ' ', 1), ''), '') || '? Leva 10 segundos:' || E'\n'
        || '⭐ ' || link;
    end if;
    -- tipo desconhecido com modelo próprio (aviso novo): usa o padrão do modelo
    if not exists (select 1 from public.modelos_de_mensagem where public.modelos_de_mensagem.chave = tipo)
       or tipo in ('pedido_de_aceite','novo_agendamento','cancelou_comigo','profissional_cancelou','pedido_aceito','pedido_recusado',
                   'remarcacao_aceita','remarcacao_recusada','lembrete_agendamento','agendamento_confirmado','agendamento_cancelado',
                   'convite_retorno','pos_atendimento','vaga_disponivel','agenda_adiantada') then
      return public.montar_texto_padrao(tipo, titulo, corpo, appt, prof, cliente);
    end if;
    select m.padrao into editado from public.modelos_de_mensagem m where m.chave = tipo;
    if editado is null or editado = '' then
      return public.montar_texto_padrao(tipo, titulo, corpo, appt, prof, cliente);
    end if;
  end if;

  vars := jsonb_build_object(
    'nome', nome_cliente, 'nome_agenda', coalesce(nome_na_agenda, 'Cliente'), 'telefone_cliente', tel_na_agenda,
    'servico', coalesce(servico, 'Atendimento'), 'profissional', coalesce(prof_nome, 'profissional'),
    'quando', quando, 'quando_longo', quando_longo, 'quando_antes', quando_antes,
    'prazo', coalesce(prazo, 120)::text, 'link', link, 'link_app', link_app,
    'titulo', case when tipo = 'lembrete_agendamento' and appt is not null then public.titulo_do_lembrete(appt) else titulo end, 'corpo', corpo);
  return public.renderizar_modelo(editado, vars);
end;
$function$;

insert into public.push_regras (kind, envia) values ('sinal_pedido', true) on conflict (kind) do nothing;
insert into public.whatsapp_regras (kind, envia, natureza, respeita_silencio) values ('sinal_pedido', true, 'utilidade', true) on conflict (kind) do nothing;
