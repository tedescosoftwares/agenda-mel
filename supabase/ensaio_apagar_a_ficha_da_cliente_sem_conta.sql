-- Ensaio da 435: apagar a ficha da cliente sem conta. Dados fictícios, transação desfeita.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_apagar_a_ficha_da_cliente_sem_conta.sql
begin;
do $$
declare sal uuid; dona uuid; cli uuid; molde public.appointments%rowtype; f1 uuid; f2 uuid; f3 uuid; a_fut uuid := gen_random_uuid(); a_pas uuid := gen_random_uuid(); r jsonb; fila uuid;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo = 'salao' order by s.created_at limit 1;
  select * into molde from public.appointments where salon_id = sal order by created_at desc limit 1;
  select id into cli from public.profiles where role = 'cliente' and id <> dona order by id limit 1;
  if sal is null or cli is null or molde.id is null then raise exception 'o ensaio precisa de um salão com dona, uma cliente e um horário de molde'; end if;
  set local session_replication_role = replica;
  insert into public.salao_clientes (salon_id, nome, sobrenome, telefone, criado_por) values (sal, 'Clara', 'Teste', '87977771234', dona) returning id into f1;
  insert into public.salao_clientes (salon_id, nome, sem_whatsapp, criado_por) values (sal, 'Cadastro Errado', true, dona) returning id into f2;
  insert into public.salao_clientes (salon_id, client_id, nome, criado_por) values (sal, cli, 'Com Conta', dona) returning id into f3;
  molde.client_id := null; molde.guest_name := 'Clara Teste'; molde.ficha_id := f1; molde.visita_id := null; molde.remarca_de := null; molde.remarcado_para := null; molde.pago_cents := 0;
  molde.id := a_pas; molde.date := current_date - 10; molde.start_time := '03:00'; molde.end_time := '03:10'; molde.status := 'concluido'; insert into public.appointments select (molde).*;
  molde.id := a_fut; molde.date := current_date + 20; molde.status := 'confirmado'; insert into public.appointments select (molde).*;
  insert into public.message_outbox (salon_id, appointment_id, telefone, kind, corpo, canal, liberado_em) values (sal, a_fut, '5587977771234', 'encaixe_convite', 'x', 'evolution', now() + interval '1 hour') returning id into fila;
  set local session_replication_role = origin;

  -- A: só quem administra o salão apaga
  perform set_config('request.jwt.claim.sub', cli::text, true);
  begin perform public.salao_cliente_apagar(sal, f2); raise exception 'A: a cliente apagou';
  exception when others then if sqlerrm not like 'Sem permissão%' then raise; end if; end;
  if has_function_privilege('anon', 'public.salao_cliente_apagar(uuid,uuid)', 'execute') then raise exception 'A: aberta para anônimo'; end if;
  perform set_config('request.jwt.claim.sub', dona::text, true);
  raise notice 'A só quem administra o salão apaga';

  -- B: o cadastro errado, sem horário nenhum, some
  r := public.salao_cliente_apagar(sal, f2);
  if not (r ->> 'ok')::boolean or r ->> 'nome' <> 'Cadastro Errado' or exists (select 1 from public.salao_clientes where id = f2) then raise exception 'B: %', r; end if;
  raise notice 'B cadastro errado, sem horário: apagado';

  -- C: com horário marcado para a frente, não apaga (e diz por quê)
  r := public.salao_cliente_apagar(sal, f1);
  if (r ->> 'ok')::boolean or r ->> 'motivo' not like 'Ela tem 1 horário marcado para a frente%' or not exists (select 1 from public.salao_clientes where id = f1) then raise exception 'C: %', r; end if;
  raise notice 'C com horário marcado para a frente: não apaga';

  -- D: cancelado o horário, apaga: o histórico fica na agenda e o aviso que esperava na fila não sai
  set local session_replication_role = replica; update public.appointments set status = 'cancelado' where id = a_fut; set local session_replication_role = origin;
  r := public.salao_cliente_apagar(sal, f1);
  if not (r ->> 'ok')::boolean or (r ->> 'atendimentos_guardados')::int <> 2 then raise exception 'D: %', r; end if;
  if (select count(*) from public.appointments where id in (a_pas, a_fut) and ficha_id is null and guest_name = 'Clara Teste') <> 2 then raise exception 'D: o histórico não ficou'; end if;
  if (select status from public.message_outbox where id = fila) <> 'cancelado' then raise exception 'D: o aviso na fila ia sair para uma ficha apagada'; end if;
  raise notice 'D sem horário para a frente: apaga a ficha, guarda o histórico e cancela o aviso que esperava';

  -- E: quem tem conta na MIMO não é por aqui (é Desvincular); ficha de outro salão não é achada
  r := public.salao_cliente_apagar(sal, f3);
  if (r ->> 'ok')::boolean or r ->> 'motivo' not like '%Desvincular%' then raise exception 'E: %', r; end if;
  r := public.salao_cliente_apagar(sal, gen_random_uuid());
  if (r ->> 'ok')::boolean then raise exception 'E: apagou ficha que não existe'; end if;
  raise notice 'E cliente com conta: manda usar Desvincular';
  raise notice 'tudo certo';
end $$;
rollback;
