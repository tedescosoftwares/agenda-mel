-- Ensaio da 432: no salão em que só a equipe marca, a cliente não agenda sozinha. Dados fictícios, transação desfeita.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_so_o_salao_marca.sql
begin;
do $$
declare sal uuid; dona uuid; cli uuid; chefe uuid; conta uuid; molde public.appointments%rowtype; base public.appointments%rowtype;
  n int; r jsonb; dia date := current_date + 40; ok boolean;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo = 'salao' order by s.created_at limit 1;
  select * into molde from public.appointments where salon_id = sal order by created_at desc limit 1;
  conta := public.conta_da_profissional(molde.professional_id);
  select id into cli from public.profiles where role = 'cliente' and id <> dona and id is distinct from conta order by id limit 1;
  select id into chefe from public.profiles where role = 'cliente' and id not in (dona, cli) and id is distinct from conta order by id limit 1;
  if sal is null or cli is null or chefe is null or molde.id is null then raise exception 'o ensaio precisa de um salão com dona, duas contas de cliente e um horário de molde'; end if;
  set local session_replication_role = replica;
  update public.profiles set role = 'plataforma' where id = chefe;
  update public.salons set so_salao_marca = false, limite_futuros = 5, whatsapp = '(87) 98888-1234' where id = sal;
  delete from public.appointments where client_id = cli and salon_id = sal;
  set local session_replication_role = origin;
  molde.client_id := cli; molde.guest_name := null; molde.pago_cents := 0; molde.created_at := now(); molde.visita_id := null;
  molde.remarca_de := null; molde.remarcado_para := null; molde.cancelado_por := null; molde.cancelado_em := null; molde.motivo_cancelamento := null;
  molde.sinal_pedido_em := null; molde.sinal_pedido_por := null; molde.date := dia; molde.status := 'pendente';
  base := molde;

  -- A: como sempre foi: a cliente marca sozinha
  perform set_config('request.jwt.claim.sub', cli::text, true);
  molde.id := gen_random_uuid(); molde.start_time := '03:00'; molde.end_time := '03:10'; insert into public.appointments select (molde).*;
  raise notice 'A com a opção desligada (como nasce), a cliente marca sozinha';

  -- B: só quem administra o salão (ou a Plataforma) liga
  begin perform public.salao_quem_marca(sal, true); raise exception 'B: a cliente ligou';
  exception when others then if sqlerrm not like 'Só quem administra%' then raise; end if; end;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  if not (public.salao_quem_marca(sal, true) ->> 'so_salao_marca')::boolean then raise exception 'B: a Plataforma não ligou'; end if;
  perform set_config('request.jwt.claim.sub', dona::text, true);
  perform public.salao_quem_marca(sal, false);
  r := public.salao_quem_marca(sal, true);
  if (r ->> 'so_salao_marca')::boolean is not true or not (public.regras_da_cliente(sal) ->> 'so_salao_marca')::boolean then raise exception 'B: a dona não ligou'; end if;
  if has_function_privilege('anon', 'public.salao_quem_marca(uuid,boolean)', 'execute') then raise exception 'B: aberta para anônimo'; end if;
  raise notice 'B a dona e a Plataforma ligam e desligam; a cliente não';

  -- C: ligada: a cliente não marca nem remarca
  perform set_config('request.jwt.claim.sub', cli::text, true);
  ok := false;
  begin molde := base; molde.id := gen_random_uuid(); molde.start_time := '03:20'; molde.end_time := '03:30'; insert into public.appointments select (molde).*;
  exception when sqlstate 'MI003' then ok := true; end;
  if not ok then raise exception 'C: a cliente marcou com a opção ligada'; end if;
  ok := false;
  begin molde := base; molde.id := gen_random_uuid(); molde.start_time := '03:40'; molde.end_time := '03:50';
        molde.remarca_de := (select id from public.appointments where client_id = cli and salon_id = sal limit 1); insert into public.appointments select (molde).*;
  exception when sqlstate 'MI003' then ok := true; end;
  if not ok then raise exception 'C: a cliente remarcou com a opção ligada'; end if;
  raise notice 'C ligada: a cliente não marca nem remarca (o erro diz para falar com o salão)';

  -- D: a fila de espera também fica com a equipe
  ok := false;
  begin insert into public.waitlist_entries (client_id, professional_id, service_id, date_from, date_to) values (cli, base.professional_id, base.service_id, dia, dia + 3);
  exception when sqlstate 'MI003' then ok := true; end;
  if not ok then raise exception 'D: a cliente entrou na fila de espera'; end if;
  raise notice 'D ligada: a cliente não entra na fila de espera';

  -- E: a equipe marca normalmente, para a cliente e para si mesma
  perform set_config('request.jwt.claim.sub', dona::text, true);
  molde := base; molde.id := gen_random_uuid(); molde.start_time := '04:00'; molde.end_time := '04:10'; molde.status := 'confirmado'; insert into public.appointments select (molde).*;
  molde := base; molde.id := gen_random_uuid(); molde.client_id := dona; molde.start_time := '04:20'; molde.end_time := '04:30'; insert into public.appointments select (molde).*;
  if (select count(*) from public.appointments where salon_id = sal and date = dia and start_time >= '04:00') <> 2 then raise exception 'E: a dona não conseguiu marcar'; end if;
  raise notice 'E a dona marca para a cliente e para si mesma';

  -- F: o que as telas leem: a página do salão conta; a cliente logada recebe o contato; para a casa não é bloqueio
  if not (public.pagina_do_salao(sal) -> 'salao' ->> 'so_salao_marca')::boolean then raise exception 'F: a página do salão não avisa'; end if;
  if (public.quem_marca(sal) ->> 'so_salao_marca')::boolean then raise exception 'F: a dona foi tratada como cliente'; end if;
  perform set_config('request.jwt.claim.sub', cli::text, true);
  r := public.quem_marca(null, base.professional_id);
  if not (r ->> 'so_salao_marca')::boolean or r ->> 'whatsapp' is null or r ->> 'nome' is null then raise exception 'F: quem_marca para a cliente: %', r; end if;
  perform set_config('request.jwt.claim.sub', '', true);
  r := public.quem_marca(sal);
  if not (r ->> 'so_salao_marca')::boolean or r ->> 'whatsapp' is not null then raise exception 'F: para quem não entrou, o contato não pode sair: %', r; end if;
  raise notice 'F as telas sabem: página do salão, cliente logada (com o contato) e visitante (sem o contato)';

  -- G: a assistente do WhatsApp não marca: passa para a equipe
  perform set_config('request.jwt.claim.role', 'service_role', true);
  r := public.bot_marcar(sal, cli, base.professional_id, base.service_id, dia + 1, time '10:00');
  if not coalesce((r ->> 'chamar_equipe')::boolean, false) or not coalesce((r ->> 'so_salao_marca')::boolean, false) then raise exception 'G: a assistente respondeu %', r; end if;
  raise notice 'G a assistente não marca: chama a equipe';

  -- H: desligou, volta ao normal
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', dona::text, true);
  perform public.salao_quem_marca(sal, false);
  perform set_config('request.jwt.claim.sub', cli::text, true);
  molde := base; molde.id := gen_random_uuid(); molde.start_time := '05:00'; molde.end_time := '05:10'; insert into public.appointments select (molde).*;
  raise notice 'H desligada de novo, a cliente volta a marcar';
  raise notice 'tudo certo';
end $$;
rollback;
