-- Ensaio da 423: desistir na tela de pagamento não é cancelamento em cima da hora. Dados fictícios, transação desfeita.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_desistir_de_pagar_nao_e_cancelamento.sql
begin;
do $$
declare sal uuid; dona uuid; cli uuid; conta uuid; molde public.appointments%rowtype; r public.appointments%rowtype;
  a1 uuid := gen_random_uuid(); a2 uuid := gen_random_uuid(); a3 uuid := gen_random_uuid(); n int; avisos int;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo = 'salao' order by s.created_at limit 1;
  select * into molde from public.appointments where salon_id = sal order by created_at desc limit 1;
  conta := public.conta_da_profissional(molde.professional_id);
  select id into cli from public.profiles where role = 'cliente' and id <> dona and id is distinct from conta order by id limit 1;
  if sal is null or cli is null or molde.id is null then raise exception 'o ensaio precisa de um salão com dona, uma cliente e um horário de molde'; end if;
  delete from public.ciencias where client_id = cli;
  set local session_replication_role = replica;
  molde.client_id := cli; molde.guest_name := null; molde.pago_cents := 0; molde.price_cents := 10000; molde.created_at := now() - interval '3 minutes';
  molde.remarca_de := null; molde.remarcado_para := null; molde.cancelado_por := null; molde.cancelado_em := null; molde.motivo_cancelamento := null;
  molde.sinal_pedido_em := null; molde.sinal_pedido_por := null; molde.date := current_date; molde.status := 'aguardando_pagamento';
  -- hoje mesmo, daqui a pouco: qualquer cancelamento da cliente seria "em cima da hora"
  molde.id := a1; molde.start_time := '23:40'; molde.end_time := '23:50'; insert into public.appointments select (molde).*;
  molde.id := a2; molde.start_time := '23:50'; molde.end_time := '23:55'; molde.status := 'confirmado'; insert into public.appointments select (molde).*;
  molde.id := a3; molde.start_time := '23:55'; molde.end_time := '23:59'; molde.status := 'aguardando_pagamento'; insert into public.appointments select (molde).*;
  set local session_replication_role = origin;

  -- A: a cliente desiste na tela de pagar
  perform set_config('request.jwt.claim.sub', cli::text, true);
  select count(*) into avisos from public.notifications where user_id = conta;
  update public.appointments set status = 'cancelado' where id = a1;
  select * into r from public.appointments where id = a1;
  if r.cancelado_por <> 'sistema' or r.motivo_cancelamento <> 'desistiu antes de pagar' or r.cancelado_em is null then raise exception 'A: a desistência ficou como % / %', r.cancelado_por, r.motivo_cancelamento; end if;
  if public.cancelou_tarde(r) then raise exception 'A: a desistência contou como cancelamento em cima da hora'; end if;
  select count(*) into n from public.ciencias where appointment_id = a1;
  if n <> 0 then raise exception 'A: abriu a página de ciência para quem só desistiu de pagar'; end if;
  select count(*) into n from public.minhas_ciencias();
  if n <> 0 then raise exception 'A: minhas_ciencias devolveu % para quem só desistiu de pagar', n; end if;
  if conta is not null then
    select count(*) into n from public.notifications where user_id = conta;
    if n <> avisos then raise exception 'A: a profissional foi avisada do cancelamento de um horário que nunca viu'; end if;
  end if;
  raise notice 'A desistir antes de pagar solta a reserva: sem ciência, sem marca na ficha, sem aviso para a profissional';

  -- B: horário marcado de verdade, cancelado pela cliente em cima da hora, continua valendo
  update public.appointments set status = 'cancelado' where id = a2;
  select * into r from public.appointments where id = a2;
  if r.cancelado_por <> 'cliente' or not public.cancelou_tarde(r) then raise exception 'B: o cancelamento de verdade ficou como % (tarde: %)', r.cancelado_por, public.cancelou_tarde(r); end if;
  select count(*) into n from public.ciencias where appointment_id = a2 and motivo = 'cancelamento_tardio' and anulada_em is null;
  if n <> 1 then raise exception 'B: o cancelamento em cima da hora de um horário marcado não abriu a ciência'; end if;
  raise notice 'B cancelar em cima da hora um horário marcado continua abrindo a página de ciência';

  -- C: a reserva que vence sozinha continua com o motivo dela
  perform set_config('request.jwt.claim.sub', '', true);
  update public.appointments set created_at = now() - interval '40 minutes' where id = a3;
  perform public.expirar_reservas_nao_pagas();
  select * into r from public.appointments where id = a3;
  if r.status <> 'cancelado' or r.cancelado_por <> 'sistema' or r.motivo_cancelamento <> 'reserva não paga' then raise exception 'C: a reserva vencida ficou % / % / %', r.status, r.cancelado_por, r.motivo_cancelamento; end if;
  raise notice 'C a reserva que vence sozinha segue como "reserva não paga"';

  -- D: o conserto do que já estava gravado errado (mesma regra do bloco da 423)
  update public.salons set pagamento_modo = 'obrigatorio' where id = sal;
  set local session_replication_role = replica;
  update public.appointments set cancelado_por = 'cliente', motivo_cancelamento = null, cancelado_em = created_at + interval '2 minutes' where id = a1;
  insert into public.ciencias (client_id, appointment_id, motivo) values (cli, a1, 'cancelamento_tardio');
  set local session_replication_role = origin;
  update public.appointments a set cancelado_por = 'sistema', motivo_cancelamento = coalesce(motivo_cancelamento, 'desistiu antes de pagar')
  from public.salons s
  where s.id = a.salon_id and a.id in (a1, a2) and a.status = 'cancelado' and a.cancelado_por = 'cliente' and coalesce(a.pago_cents, 0) = 0
    and a.sinal_pedido_em is null and a.remarca_de is null and a.remarcado_para is null and s.pagamento_modo = 'obrigatorio'
    and a.cancelado_em - a.created_at <= interval '20 minutes';
  select * into r from public.appointments where id = a1;
  if r.cancelado_por <> 'sistema' then raise exception 'D: o conserto não pegou a desistência antiga'; end if;
  raise notice 'D a regra do conserto pega a desistência antiga';
  raise notice 'tudo certo';
end $$;
rollback;
