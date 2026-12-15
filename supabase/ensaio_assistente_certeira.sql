-- Ensaio da 389 e da 390 (5.81.0 e 5.81.1): a assistente enxerga o horário que o salão marcou só com o telefone, cancela por ele, não se
-- apresenta duas vezes, sabe o que já fez, cala 12 h quando a equipe responde, cala quando a conversa é pessoal e não
-- responde número da própria MIMO. Dados fictícios. Desfaz no fim.
begin;
do $$
declare salao uuid; outro uuid; prof uuid; serv uuid; r jsonb; ap uuid; ap2 uuid; d1 date; livres jsonb; i int; h time;
        c uuid := '00000000-0000-0000-0000-00000000c389'; tel text := '5513990003891'; conv text := '5513990003892'; plat text := '5513990003893';
begin
  select p.id, p.salon_id into prof, salao from public.professionals p where p.slug = 'ana-paula';
  select ps.service_id into serv from public.professional_services ps where ps.professional_id = prof limit 1;
  select id into outro from public.salons where id <> salao limit 1;
  insert into public.whatsapp_channels (salon_id, canal, identificador, ativo, usa_ia, numero_proprio, numero_exibicao)
  values (salao, 'evolution', 'salao-389', true, true, true, '+55 (13) 99000-3899')
  on conflict (salon_id) do update set canal = 'evolution', identificador = 'salao-389', ativo = true, usa_ia = true, numero_proprio = true, numero_exibicao = '+55 (13) 99000-3899';
  for i in 2..20 loop
    d1 := (now() at time zone 'America/Sao_Paulo')::date + i; livres := public.bot_horarios(salao, prof, d1, serv);
    exit when jsonb_array_length(coalesce(livres -> 'horarios', '[]')) > 4;
  end loop;
  h := (livres -> 'horarios' ->> 0)::time;
  perform set_config('request.jwt.claim.sub', '', true);

  -- A. o horário que o salão marcou só com o telefone aparece para a assistente
  insert into public.appointments (professional_id, salon_id, service_id, date, start_time, end_time, status, guest_name, guest_phone)
  values (prof, salao, serv, d1, h, h + interval '30 minutes', 'confirmado', 'Marina Teste', '(13) 99000-3892') returning id into ap;
  r := public.bot_contexto(salao, conv, 'salao-389', true);
  if r ->> 'permitido' <> 'true' then raise exception 'A0: não deixou responder: %', r ->> 'motivo'; end if;
  if jsonb_array_length(r -> 'proximos') <> 1 or r -> 'proximos' -> 0 ->> 'appointment_id' <> ap::text then raise exception 'A1: não trouxe o horário marcado pelo salão: %', r -> 'proximos'; end if;
  if (r -> 'proximos' -> 0 ->> 'pelo_salao')::boolean is not true then raise exception 'A2: não disse que foi o salão que marcou'; end if;
  if r -> 'cliente' <> 'null'::jsonb or r -> 'convidada' ->> 'nome' <> 'Marina Teste' then raise exception 'A3: quem escreve: cliente %, convidada %', r -> 'cliente', r -> 'convidada'; end if;
  r := public.bot_contexto(salao, '5513990003800', 'salao-389', true);
  if jsonb_array_length(r -> 'proximos') <> 0 or r -> 'convidada' <> 'null'::jsonb then raise exception 'A4: horário de outra pessoa apareceu para um número qualquer'; end if;
  r := public.bot_contexto(outro, conv, null, true);
  if coalesce(jsonb_array_length(r -> 'proximos'), 0) <> 0 then raise exception 'A5: horário apareceu em outro salão'; end if;
  raise notice 'A o horário marcado pelo salão (sem conta no app) aparece só para o telefone dela, só neste salão';

  -- B. cancelar por telefone: só o dela
  r := public.bot_cancelar(salao, null, ap, '5513990003800');
  if r ->> 'erro' is null then raise exception 'B1: outro número cancelou o horário dela'; end if;
  r := public.bot_cancelar(outro, null, ap, conv);
  if r ->> 'erro' is null then raise exception 'B2: cancelou por outro salão'; end if;
  r := public.bot_cancelar(salao, null, ap, conv);
  if (r ->> 'ok')::boolean is not true then raise exception 'B3: não cancelou: %', r; end if;
  if (select status || '/' || coalesce(cancelado_por, '?') from public.appointments where id = ap) <> 'cancelado/cliente' then raise exception 'B4: ficou %', (select status || '/' || coalesce(cancelado_por, '?') from public.appointments where id = ap); end if;
  r := public.bot_contexto(salao, conv, 'salao-389', true);
  if jsonb_array_length(r -> 'proximos') <> 0 then raise exception 'B5: o cancelado continuou na lista'; end if;
  raise notice 'B ela cancela pelo telefone o horário que o salão marcou (e só o dela)';

  -- C. cliente com conta continua igual: o horário dela e o cancelamento pela conta
  insert into auth.users (id, email) values (c, tel || '@whatsapp.mimo.com.vc') on conflict do nothing;
  insert into public.profiles (id, full_name, phone, role, accepts_reminders) values (c, 'Rosa Teste', '(13) 99000-3891', 'cliente', true)
  on conflict (id) do update set phone = excluded.phone;
  perform public.cliente_do_whatsapp(c);
  update public.salons set cliente_nova = 'igual', limite_futuros = 5, limite_faltas = 5 where id = salao;
  r := public.bot_marcar(salao, c, prof, serv, d1, h);
  if (r ->> 'ok')::boolean is not true then raise exception 'C1: não marcou: %', r; end if;
  ap2 := (r ->> 'appointment_id')::uuid;
  perform set_config('request.jwt.claim.sub', '', true);
  r := public.bot_contexto(salao, tel, 'salao-389', true);
  if r -> 'cliente' ->> 'id' <> c::text or r -> 'proximos' -> 0 ->> 'appointment_id' <> ap2::text or (r -> 'proximos' -> 0 ->> 'pelo_salao')::boolean then raise exception 'C2: cliente com conta: %', r -> 'proximos'; end if;
  if r -> 'convidada' <> 'null'::jsonb then raise exception 'C3: cliente com conta virou convidada'; end if;

  -- D. o que ela já fez e se já falou
  if (r ->> 'ja_falou')::boolean then raise exception 'D1: ja_falou sem ter falado'; end if;
  if (r -> 'feitos' ->> 'cancelou')::int <> 0 then raise exception 'D2: feitos começou sujo'; end if;
  -- 390: falou há três dias: hoje é outra conversa, ela se apresenta de novo
  insert into public.message_outbox (salon_id, telefone, kind, corpo, canal, liberado_em, status, enviado_em)
  values (salao, tel, 'agente', 'Oi! Aqui é a assistente.', 'evolution', now(), 'enviado', now() - interval '3 days');
  if ((public.bot_contexto(salao, tel, 'salao-389', true)) ->> 'ja_falou')::boolean then raise exception 'D2b: conversa de três dias atrás contou como a de hoje'; end if;
  insert into public.message_outbox (salon_id, telefone, kind, corpo, canal, liberado_em, status, enviado_em)
  values (salao, tel, 'agente', 'Oi! Aqui é a assistente.', 'evolution', now(), 'enviado', now() - interval '20 minutes');
  insert into public.ia_chamadas (salon_id, telefone, modelo, acoes, respondeu, criado_em) values
    (salao, public.telefone_e164(tel), 'x', '{"marcou":1,"cancelou":0,"remarcou":0}', true, now() - interval '20 minutes'),
    (salao, public.telefone_e164(tel), 'x', '{"marcou":0,"cancelou":1,"remarcou":0}', true, now() - interval '5 minutes'),
    (salao, public.telefone_e164(tel), 'x', '{"marcou":0,"cancelou":1,"remarcou":0}', true, now() - interval '9 hours');
  r := public.bot_contexto(salao, tel, 'salao-389', true);
  if (r ->> 'ja_falou')::boolean is not true then raise exception 'D3: não lembrou que já falou com ela nesta conversa'; end if;
  if r -> 'feitos' <> '{"marcou":1,"cancelou":1,"remarcou":0}'::jsonb then raise exception 'D4: feitos = %', r -> 'feitos'; end if;
  raise notice 'C/D cliente com conta segue igual; apresenta-se uma vez por conversa (por dia) e sabe o que fez nas últimas 6 h';

  -- E. a equipe respondeu pelo celular: 12 h de silêncio
  r := public.assistente_fromme('salao-389', tel, 'oi, já te respondo por aqui', 'ens-389-e', true);
  if (select ate from public.bot_pausas where salon_id = salao and telefone = public.telefone_e164(tel)) < now() + interval '11 hours 59 minutes' then raise exception 'E1: o silêncio não é de 12 h'; end if;
  r := public.bot_contexto(salao, tel, 'salao-389', true);
  if r ->> 'motivo' <> 'pausado_para_humano' then raise exception 'E2: respondeu por cima da equipe: %', r; end if;
  if public.bot_voltar_a_ouvir(salao, tel) then raise exception 'E3: desfez o silêncio que a equipe pôs'; end if;
  delete from public.bot_pausas where salon_id = salao and telefone = public.telefone_e164(tel);
  raise notice 'E a equipe respondeu à mão: 12 h quieta, e pedido de horário não desfaz esse silêncio';

  -- F. conversa pessoal: ela mesma se cala; falou de serviço, volta a ouvir
  r := public.bot_silenciar(salao, tel, 'conversa_pessoal');
  if (r ->> 'ok')::boolean is not true then raise exception 'F1: %', r; end if;
  if (public.bot_contexto(salao, tel, 'salao-389', true)) ->> 'motivo' <> 'pausado_para_humano' then raise exception 'F2: não ficou quieta'; end if;
  if not public.bot_voltar_a_ouvir(salao, tel) then raise exception 'F3: não voltou a ouvir'; end if;
  if (public.bot_contexto(salao, tel, 'salao-389', true)) ->> 'permitido' <> 'true' then raise exception 'F4: continuou quieta'; end if;
  -- o silêncio dela não encurta nem rebatiza o da equipe
  perform public.assistente_fromme('salao-389', tel, 'deixa comigo', 'ens-389-f', true);
  perform public.bot_silenciar(salao, tel, 'conversa_pessoal');
  if (select motivo from public.bot_pausas where salon_id = salao and telefone = public.telefone_e164(tel)) like 'quieta:%' then raise exception 'F5: trocou o motivo da pausa da equipe'; end if;
  delete from public.bot_pausas where salon_id = salao and telefone = public.telefone_e164(tel);
  raise notice 'F conversa pessoal: fica quieta 12 h; se a pessoa falar de serviço, volta';

  -- G. número da própria MIMO ou de outro salão conectado: nunca responde
  insert into public.guia_whats_numeros (instancia, numero) values ('ens-389-guia', plat) on conflict do nothing;
  if not public.numero_da_plataforma(plat, salao) or not public.numero_sem_resposta(salao, public.telefone_e164(plat)) then raise exception 'G1: número do guia passou'; end if;
  if (public.bot_contexto(salao, plat, 'salao-389', true)) ->> 'motivo' <> 'nao_responder' then raise exception 'G2: respondeu o número do guia'; end if;
  insert into public.whatsapp_channels (salon_id, canal, identificador, ativo, usa_ia, numero_proprio, numero_exibicao)
  values (outro, 'evolution', 'salao-389-b', true, true, true, '+55 (13) 99000-3894')
  on conflict (salon_id) do update set identificador = 'salao-389-b', ativo = true, numero_proprio = true, numero_exibicao = '+55 (13) 99000-3894';
  if not public.numero_da_plataforma('5513990003894', salao) then raise exception 'G3: número de outro salão conectado passou'; end if;
  if public.numero_da_plataforma('5513990003899', salao) then raise exception 'G4: o próprio número do salão virou "da plataforma"'; end if;
  if public.numero_da_plataforma(tel, salao) then raise exception 'G5: cliente comum virou número da plataforma'; end if;
  raise notice 'G número do guia, do comercial ou de outro salão conectado não recebe resposta';

  -- H. chegou mensagem nova enquanto ela escrevia
  insert into public.whatsapp_inbox (telefone, texto, provider_id, salon_id, recebido_em) values (tel, 'oi', 'ens-389-h1', salao, now() - interval '10 seconds');
  if public.assistente_chegou_outra(salao, tel, 'ens-389-h1') then raise exception 'H1: viu mensagem nova sem ter'; end if;
  insert into public.whatsapp_inbox (telefone, texto, provider_id, salon_id, recebido_em) values (tel, 'tudo bem?', 'ens-389-h2', salao, now() - interval '4 seconds');
  if not public.assistente_chegou_outra(salao, tel, 'ens-389-h1') then raise exception 'H2: não viu a mensagem nova'; end if;
  if public.assistente_chegou_outra(salao, tel, 'ens-389-h2') then raise exception 'H3: a mais nova achou outra mais nova'; end if;
  raise notice 'H ela percebe quando chegou mensagem nova antes de a resposta sair';
  raise notice 'ensaio da 389: tudo certo';
end $$;
rollback;
