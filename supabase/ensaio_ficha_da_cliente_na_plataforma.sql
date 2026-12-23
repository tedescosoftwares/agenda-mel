-- Ensaio da 436: a lista de clientes e a ficha completa na Plataforma. Dados fictícios, transação desfeita.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_ficha_da_cliente_na_plataforma.sql
begin;
do $$
declare sal uuid; sal2 uuid; dona uuid; cli uuid; plat uuid; molde public.appointments%rowtype;
  f1 uuid; f2 uuid; f3 uuid; a1 uuid := gen_random_uuid(); a2 uuid := gen_random_uuid(); a3 uuid := gen_random_uuid(); a4 uuid := gen_random_uuid(); a5 uuid := gen_random_uuid();
  r jsonb; l jsonb; antes integer;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo = 'salao' order by s.created_at limit 1;
  select s.id into sal2 from public.salons s where s.id <> sal order by s.created_at limit 1;
  select * into molde from public.appointments where salon_id = sal order by created_at desc limit 1;
  select id into cli from public.profiles where role = 'cliente' and id <> dona order by id limit 1;
  if sal is null or sal2 is null or cli is null or molde.id is null then raise exception 'o ensaio precisa de dois salões, uma cliente e um horário de molde'; end if;
  set local session_replication_role = replica;
  plat := gen_random_uuid();
  insert into public.profiles (id, role, full_name) values (plat, 'plataforma', 'Equipe Ensaio');
  update public.profiles set full_name = 'Zuleica Ensaio', phone = '(87) 96666-1234', cpf = '12345678901' where id = cli;
  delete from public.appointments where client_id = cli; delete from public.message_outbox where client_id = cli;
  insert into public.vinculos (client_id, salon_id, como) values (cli, sal, 'link') on conflict (client_id, salon_id) do update set saiu_em = null;
  -- fichas sem conta: uma em cada salão com o mesmo telefone, e uma ficha já ligada à conta
  insert into public.salao_clientes (salon_id, nome, sobrenome, telefone, cidade, uf, observacoes, endereco, criado_por) values (sal, 'Quitéria', 'Ensaio', '87955551234', 'Petrolina', 'PE', 'anotação só do salão', 'Rua do Ensaio', dona) returning id into f1;
  insert into public.salao_clientes (salon_id, nome, telefone, criado_por) values (sal2, 'Quitéria E.', '(87) 95555-1234', dona) returning id into f2;
  insert into public.salao_clientes (salon_id, client_id, nome, criado_por) values (sal2, cli, 'Zuleica', dona) on conflict do nothing returning id into f3;
  if f3 is null then select id into f3 from public.salao_clientes where salon_id = sal2 and client_id = cli; end if;
  molde.visita_id := null; molde.remarca_de := null; molde.remarcado_para := null; molde.pago_cents := 0; molde.cancelado_por := null; molde.price_cents := 5000;
  -- a conta: um concluído e um para a frente no salão 1, e um concluído no salão 2 lançado pela ficha
  molde.client_id := cli; molde.guest_name := null; molde.ficha_id := null;
  molde.id := a1; molde.date := current_date - 12; molde.start_time := '03:00'; molde.end_time := '03:10'; molde.status := 'concluido'; insert into public.appointments select (molde).*;
  molde.id := a2; molde.date := current_date + 9; molde.status := 'confirmado'; insert into public.appointments select (molde).*;
  molde.client_id := null; molde.guest_name := 'Zuleica'; molde.ficha_id := f3; molde.salon_id := sal2;
  molde.id := a3; molde.date := current_date - 40; molde.status := 'faltou'; insert into public.appointments select (molde).*;
  -- a ficha sem conta do salão 1: um concluído e um para a frente
  molde.salon_id := sal; molde.guest_name := 'Quitéria Ensaio'; molde.ficha_id := f1;
  molde.id := a4; molde.date := current_date - 5; molde.start_time := '03:20'; molde.end_time := '03:30'; molde.status := 'concluido'; insert into public.appointments select (molde).*;
  molde.id := a5; molde.date := current_date + 3; molde.status := 'pendente'; insert into public.appointments select (molde).*;
  insert into public.message_outbox (salon_id, client_id, appointment_id, telefone, kind, corpo, canal, status, enviado_em) values (sal, cli, a2, '5587966661234', 'confirmacao', 'Seu horário está confirmado', 'evolution', 'enviado', now());
  insert into public.message_outbox (salon_id, appointment_id, telefone, kind, corpo, canal, status, erro) values (sal, a5, '5587955551234', 'lembrete', 'Amanhã tem horário', 'evolution', 'falhou', 'número sem WhatsApp');
  insert into public.message_outbox (salon_id, telefone, kind, corpo, canal) values (sal, '5587955551234', 'retorno', 'Hora de voltar', 'evolution');
  insert into public.message_outbox (salon_id, telefone, kind, corpo, canal) values (sal2, '5587955551234', 'retorno', 'É de outro salão', 'evolution');
  set local session_replication_role = origin;

  -- A: só a equipe da plataforma; anônimo nem chama
  perform set_config('request.jwt.claim.sub', dona::text, true);
  begin perform public.plataforma_clientes(); raise exception 'A: a dona do salão listou as clientes de todo mundo';
  exception when insufficient_privilege then null; end;
  begin perform public.plataforma_cliente('conta', cli); raise exception 'A: a dona do salão abriu a ficha';
  exception when insufficient_privilege then null; end;
  if has_function_privilege('anon', 'public.plataforma_clientes(text,text,uuid,integer,integer,text,text)', 'execute')
     or has_function_privilege('anon', 'public.plataforma_cliente(text,uuid)', 'execute') then raise exception 'A: aberta para anônimo'; end if;
  perform set_config('request.jwt.claim.sub', plat::text, true);
  raise notice 'A só a equipe da plataforma vê';

  -- B: a lista traz quem tem conta e quem não tem; ficha que já virou conta não aparece duas vezes
  r := public.plataforma_clientes('Ensaio');
  if (r ->> 'total')::int <> 2 or (r ->> 'contas')::int <> 1 or (r ->> 'fichas')::int <> 1 then raise exception 'B: %', r - 'linhas'; end if;
  select x into l from jsonb_array_elements(r -> 'linhas') x where x ->> 'id' = cli::text;
  if l ->> 'tipo' <> 'conta' or (l ->> 'atendimentos')::int <> 1 or (l ->> 'faltas')::int <> 1 or (l ->> 'proximo')::date <> current_date + 9
     or l ->> 'saloes' not like '%,%' then raise exception 'B conta: %', l; end if;
  select x into l from jsonb_array_elements(r -> 'linhas') x where x ->> 'id' = f1::text;
  if l ->> 'tipo' <> 'ficha' or (l ->> 'atendimentos')::int <> 1 or (l ->> 'proximo')::date <> current_date + 3 then raise exception 'B ficha: %', l; end if;
  if exists (select 1 from jsonb_array_elements(public.plataforma_clientes('Zuleica') -> 'linhas') x where x ->> 'tipo' = 'ficha') then raise exception 'B: a ficha ligada à conta apareceu de novo'; end if;
  raise notice 'B a lista junta conta e ficha sem conta, sem repetir';

  -- C: busca por telefone (com ou sem máscara), filtro por tipo, por salão e a paginação
  if (public.plataforma_clientes('95555-1234') ->> 'fichas')::int <> 2 then raise exception 'C: busca por telefone com máscara'; end if;
  if (public.plataforma_clientes('8795555') ->> 'fichas')::int <> 2 then raise exception 'C: busca por telefone sem máscara'; end if;
  r := public.plataforma_clientes('95555-1234', 'ficha', sal2);
  if (r ->> 'total')::int <> 1 or r -> 'linhas' -> 0 ->> 'id' <> f2::text then raise exception 'C salão: %', r; end if;
  if (public.plataforma_clientes('Zuleica', 'todas', sal2) ->> 'contas')::int <> 1 then raise exception 'C: a conta com ficha no salão 2 não entrou no filtro do salão'; end if;
  if (public.plataforma_clientes('Ensaio', 'conta') ->> 'total')::int <> 1 then raise exception 'C: filtro por tipo'; end if;
  antes := (public.plataforma_clientes() ->> 'total')::int;
  r := public.plataforma_clientes(null, 'todas', null, 2, 1);
  if jsonb_array_length(r -> 'linhas') <> (case when antes >= 2 then 1 else 0 end) or (r ->> 'total')::int <> antes then raise exception 'C paginação: %', r - 'linhas'; end if;
  if r -> 'linhas' -> 0 ->> 'id' = public.plataforma_clientes(null, 'todas', null, 1, 1) -> 'linhas' -> 0 ->> 'id' then raise exception 'C: a página 2 repetiu a 1'; end if;
  raise notice 'C busca por telefone, tipo, salão e paginação';

  -- D: a ficha da conta: horários de todos os salões (inclusive o lançado pela ficha), salões e mensagens
  r := public.plataforma_cliente('conta', cli);
  if r -> 'cadastro' ->> 'nome' <> 'Zuleica Ensaio' or (r -> 'resumo' ->> 'concluidos')::int <> 1 or (r -> 'resumo' ->> 'faltas')::int <> 1
     or (r -> 'resumo' ->> 'proximos')::int <> 1 or (r ->> 'agendamentos_total')::int <> 3 or (r -> 'resumo' ->> 'gasto_cents')::int <> 5000 then raise exception 'D resumo: %', r -> 'resumo'; end if;
  if jsonb_array_length(r -> 'saloes') <> 2 or r -> 'agendamentos' -> 0 ->> 'id' <> a2::text or not (r -> 'agendamentos' -> 0 ->> 'futuro')::boolean then raise exception 'D horários: %', r -> 'saloes'; end if;
  if (r ->> 'mensagens_total')::int <> 1 or r -> 'mensagens' -> 0 ->> 'status' <> 'enviado' then raise exception 'D mensagens: %', r -> 'mensagens'; end if;
  if r::text like '%12345678901%' or not (r -> 'cadastro' ->> 'cpf_informado')::boolean then raise exception 'D: o CPF saiu na ficha'; end if;
  if public.plataforma_cliente('ficha', f3) -> 'cadastro' ->> 'id' <> cli::text then raise exception 'D: a ficha ligada à conta não levou para a conta'; end if;
  raise notice 'D ficha da conta: horários de todos os salões, mensagens, e o CPF não sai';

  -- E: a ficha de quem não tem conta: só o que é daquele salão, e o aviso de que o telefone aparece em outro
  r := public.plataforma_cliente('ficha', f1);
  if r -> 'cadastro' ->> 'tipo' <> 'ficha' or r -> 'cadastro' ->> 'cidade' <> 'Petrolina / PE' or (r ->> 'agendamentos_total')::int <> 2
     or (r -> 'resumo' ->> 'proximos')::int <> 1 or jsonb_array_length(r -> 'saloes') <> 1 then raise exception 'E: %', r - 'mensagens'; end if;
  if (r ->> 'mensagens_total')::int <> 2 or exists (select 1 from jsonb_array_elements(r -> 'mensagens') x where x ->> 'corpo' = 'É de outro salão') then raise exception 'E mensagens: %', r -> 'mensagens'; end if;
  if not exists (select 1 from jsonb_array_elements(r -> 'mensagens') x where x ->> 'status' = 'falhou' and x ->> 'erro' = 'número sem WhatsApp') then raise exception 'E: o erro do envio não veio'; end if;
  if jsonb_array_length(r -> 'mesmo_telefone') <> 1 or r -> 'mesmo_telefone' -> 0 ->> 'id' <> f2::text then raise exception 'E mesmo telefone: %', r -> 'mesmo_telefone'; end if;
  if r::text like '%anotação só do salão%' or r::text like '%Rua do Ensaio%' then raise exception 'E: saiu a observação ou o endereço que o salão anotou'; end if;
  if public.plataforma_cliente('ficha', gen_random_uuid()) is not null then raise exception 'E: ficha que não existe devolveu algo'; end if;
  raise notice 'E ficha sem conta: só o salão dela, erro de envio à mostra, e nada das anotações do salão';

  raise notice 'tudo certo';
end $$;
rollback;
