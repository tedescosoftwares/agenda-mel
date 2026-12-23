-- Ensaio da 441: na conversa da ficha entra o que ela escreveu (com ou sem o 9) e só o que foi para ela.
-- Dados fictícios, transação desfeita.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_conversa_da_cliente_com_e_sem_o_nove.sql
begin;
do $$
declare sal uuid; sal2 uuid; dona uuid; cli uuid; plat uuid := gen_random_uuid(); molde public.appointments%rowtype;
  f1 uuid; f2 uuid; a1 uuid := gen_random_uuid(); a2 uuid := gen_random_uuid(); a3 uuid := gen_random_uuid(); r jsonb;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo = 'salao' order by s.created_at limit 1;
  select s.id into sal2 from public.salons s where s.id <> sal order by s.created_at limit 1;
  select * into molde from public.appointments where salon_id = sal order by created_at desc limit 1;
  select id into cli from public.profiles where role = 'cliente' and id <> dona order by id limit 1;
  if sal is null or sal2 is null or cli is null or molde.id is null then raise exception 'o ensaio precisa de dois salões, uma cliente e um horário de molde'; end if;
  set local session_replication_role = replica;
  insert into public.profiles (id, role, full_name) values (plat, 'plataforma', 'Equipe Ensaio');
  update public.profiles set full_name = 'Zuleica Ensaio', phone = '(87) 96666-1234' where id = cli;
  delete from public.appointments where client_id = cli; delete from public.message_outbox where client_id = cli; delete from public.whatsapp_inbox where client_id = cli;
  insert into public.salao_clientes (salon_id, nome, telefone, criado_por) values (sal, 'Quitéria Ensaio', '(87) 97777-1234', dona) returning id into f1;
  insert into public.salao_clientes (salon_id, nome, criado_por) values (sal, 'Sem Telefone Ensaio', dona) returning id into f2;   -- o telefone está só no horário
  molde.visita_id := null; molde.remarca_de := null; molde.remarcado_para := null; molde.pago_cents := 0; molde.cancelado_por := null; molde.status := 'confirmado';
  molde.client_id := cli; molde.guest_name := null; molde.guest_phone := null; molde.ficha_id := null;
  molde.id := a1; molde.date := current_date + 3; molde.start_time := '03:00'; molde.end_time := '03:10'; insert into public.appointments select (molde).*;
  molde.client_id := null; molde.guest_name := 'Quitéria Ensaio'; molde.ficha_id := f1;
  molde.id := a2; molde.start_time := '03:20'; molde.end_time := '03:30'; insert into public.appointments select (molde).*;
  molde.guest_name := 'Sem Telefone Ensaio'; molde.guest_phone := '(87) 94444-1234'; molde.ficha_id := f2;
  molde.id := a3; molde.start_time := '03:40'; molde.end_time := '03:50'; insert into public.appointments select (molde).*;
  -- o que saiu: para ela, e para a profissional sobre o horário dela (com login e sem login)
  insert into public.message_outbox (salon_id, client_id, appointment_id, telefone, kind, corpo, canal, status) values
    (sal, cli, a1, '5587966661234', 'agendamento_confirmado', 'para a conta', 'evolution', 'enviado'),
    (sal, dona, a1, '5587911110000', 'cancelou_comigo', 'para a profissional com login', 'evolution', 'enviado'),
    (sal, null, a1, '5587922220000', 'novo_agendamento', 'para a profissional sem login', 'evolution', 'enviado'),
    (sal, null, a2, '558777771234', 'agendamento_confirmado', 'para a ficha, sem o 9', 'evolution', 'enviado'),
    (sal, null, a2, '5587922220000', 'novo_agendamento', 'para a profissional, horário da ficha', 'evolution', 'enviado'),
    (sal, null, a3, '5587944441234', 'agendamento_confirmado', 'para o telefone anotado no horário', 'evolution', 'enviado'),
    (sal, null, a3, '5587922220000', 'novo_agendamento', 'para a profissional, horário sem ficha com telefone', 'evolution', 'enviado');
  -- o que chegou: dela sem o 9 (sem conta reconhecida), dela com o 9, e de outro número
  insert into public.whatsapp_inbox (telefone, texto, salon_id, via) values
    ('558766661234', 'da conta, sem o 9', sal, 'regra'), ('5587966661234', 'da conta, com o 9', sal2, 'regra'),
    ('558777771234', 'da ficha, sem o 9', sal, 'regra'), ('5587977771234', 'da ficha, com o 9', sal, 'regra'),
    ('558777771234', 'da ficha, mas para outro salão', sal2, 'regra'), ('5587922220000', 'da profissional', sal, 'regra');
  set local session_replication_role = origin;
  perform set_config('request.jwt.claim.sub', plat::text, true);

  -- A: a conta: só o que foi para ela, e o que ela escreveu nas duas formas do número, em qualquer salão
  r := public.plataforma_cliente('conta', cli);
  if (r ->> 'mensagens_total')::int <> 1 or r -> 'mensagens' -> 0 ->> 'corpo' <> 'para a conta' then raise exception 'A mensagens: %', r -> 'mensagens'; end if;
  if (r ->> 'recebidas_total')::int <> 2 or not exists (select 1 from jsonb_array_elements(r -> 'recebidas') x where x ->> 'texto' = 'da conta, sem o 9')
     or not exists (select 1 from jsonb_array_elements(r -> 'recebidas') x where x ->> 'texto' = 'da conta, com o 9') then raise exception 'A recebidas: %', r -> 'recebidas'; end if;
  raise notice 'A conta: o aviso da profissional fica de fora; o que ela escreveu entra com e sem o 9';

  -- B: a ficha sem conta: o mesmo, mas só do salão dela
  r := public.plataforma_cliente('ficha', f1);
  if (r ->> 'mensagens_total')::int <> 1 or r -> 'mensagens' -> 0 ->> 'corpo' <> 'para a ficha, sem o 9' then raise exception 'B mensagens: %', r -> 'mensagens'; end if;
  if (r ->> 'recebidas_total')::int <> 2 or exists (select 1 from jsonb_array_elements(r -> 'recebidas') x where x ->> 'texto' like '%outro salão%' or x ->> 'texto' = 'da profissional') then raise exception 'B recebidas: %', r -> 'recebidas'; end if;
  raise notice 'B ficha: com e sem o 9, só do salão dela';

  -- C: ficha sem telefone: vale o telefone que o salão anotou no horário, e nada da profissional
  r := public.plataforma_cliente('ficha', f2);
  if (r ->> 'mensagens_total')::int <> 1 or r -> 'mensagens' -> 0 ->> 'corpo' <> 'para o telefone anotado no horário' or (r ->> 'recebidas_total')::int <> 0 then raise exception 'C: % %', r -> 'mensagens', r -> 'recebidas'; end if;
  raise notice 'C ficha sem telefone: vale o telefone do horário';

  raise notice 'tudo certo';
end $$;
rollback;
