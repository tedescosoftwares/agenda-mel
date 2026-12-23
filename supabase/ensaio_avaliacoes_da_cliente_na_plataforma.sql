-- Ensaio da 437: as avaliações da cliente na ficha e na lista da Plataforma. Dados fictícios, transação desfeita.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_avaliacoes_da_cliente_na_plataforma.sql
begin;
do $$
declare sal uuid; dona uuid; cli uuid; plat uuid := gen_random_uuid(); molde public.appointments%rowtype; f1 uuid;
  a1 uuid := gen_random_uuid(); a2 uuid := gen_random_uuid(); a3 uuid := gen_random_uuid(); a4 uuid := gen_random_uuid();
  r jsonb; l jsonb;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo = 'salao' order by s.created_at limit 1;
  select * into molde from public.appointments where salon_id = sal order by created_at desc limit 1;
  select id into cli from public.profiles where role = 'cliente' and id <> dona order by id limit 1;
  if sal is null or cli is null or molde.id is null then raise exception 'o ensaio precisa de um salão com dona, uma cliente e um horário de molde'; end if;
  set local session_replication_role = replica;
  insert into public.profiles (id, role, full_name) values (plat, 'plataforma', 'Equipe Ensaio');
  update public.profiles set full_name = 'Zuleica Ensaio' where id = cli;
  delete from public.reviews where client_id = cli; delete from public.appointments where client_id = cli;
  insert into public.salao_clientes (salon_id, nome, telefone, criado_por) values (sal, 'Quitéria Ensaio', '87955551234', dona) returning id into f1;
  molde.visita_id := null; molde.remarca_de := null; molde.remarcado_para := null; molde.pago_cents := 0; molde.cancelado_por := null; molde.avaliacao_pedida_em := null;
  molde.client_id := cli; molde.guest_name := null; molde.ficha_id := null; molde.status := 'concluido'; molde.service_name := 'Escova de ensaio';
  molde.id := a1; molde.date := current_date - 30; molde.start_time := '03:00'; molde.end_time := '03:10'; insert into public.appointments select (molde).*;
  molde.id := a2; molde.date := current_date - 20; insert into public.appointments select (molde).*;
  molde.id := a3; molde.date := current_date - 10; molde.avaliacao_pedida_em := now() - interval '9 days'; insert into public.appointments select (molde).*;   -- convidada, não avaliou
  molde.client_id := null; molde.guest_name := 'Quitéria Ensaio'; molde.ficha_id := f1; molde.avaliacao_pedida_em := null;
  molde.id := a4; molde.date := current_date - 5; molde.start_time := '03:20'; molde.end_time := '03:30'; insert into public.appointments select (molde).*;
  insert into public.reviews (appointment_id, client_id, professional_id, salon_id, nota, comentario, created_at) values
    (a1, cli, molde.professional_id, sal, 5, '  Amei o resultado!  ', now() - interval '29 days'),
    (a2, cli, molde.professional_id, sal, 2, '   ', now() - interval '19 days');
  set local session_replication_role = origin;

  -- A: continua só para a equipe da plataforma
  perform set_config('request.jwt.claim.sub', dona::text, true);
  begin perform public.plataforma_cliente('conta', cli); raise exception 'A: a dona do salão abriu a ficha';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub', plat::text, true);
  raise notice 'A só a equipe da plataforma vê';

  -- B: a ficha traz as avaliações dela, a média, quantas de cada nota e a que ela ficou devendo
  r := public.plataforma_cliente('conta', cli);
  if (r ->> 'avaliacoes_total')::int <> 2 or (r ->> 'nota_media')::numeric <> 3.5 or (r ->> 'avaliacoes_a_fazer')::int <> 1
     or (r -> 'avaliacoes_por_nota' ->> '5')::int <> 1 or (r -> 'avaliacoes_por_nota' ->> '2')::int <> 1 then raise exception 'B números: % % % %', r -> 'avaliacoes_total', r -> 'nota_media', r -> 'avaliacoes_a_fazer', r -> 'avaliacoes_por_nota'; end if;
  l := r -> 'avaliacoes' -> 0;   -- a mais recente primeiro
  if (l ->> 'nota')::int <> 2 or l ->> 'comentario' is not null or l ->> 'servico' <> 'Escova de ensaio' or l ->> 'salao_id' <> sal::text or l ->> 'profissional' is null then raise exception 'B a mais recente: %', l; end if;
  if r -> 'avaliacoes' -> 1 ->> 'comentario' <> 'Amei o resultado!' or (r -> 'avaliacoes' -> 1 ->> 'atendimento')::date <> current_date - 30 then raise exception 'B comentário: %', r -> 'avaliacoes' -> 1; end if;
  if (r ->> 'agendamentos_total')::int <> 3 or r -> 'cadastro' ->> 'nome' <> 'Zuleica Ensaio' then raise exception 'B: o resto da ficha mudou'; end if;
  raise notice 'B ficha: avaliações, média, por nota e a que ficou por fazer';

  -- C: quem não tem conta não avalia: a ficha vem sem avaliações, e sem erro
  r := public.plataforma_cliente('ficha', f1);
  if (r ->> 'avaliacoes_total')::int <> 0 or r -> 'nota_media' <> 'null'::jsonb or jsonb_array_length(r -> 'avaliacoes') <> 0 or (r ->> 'avaliacoes_a_fazer')::int <> 0 then raise exception 'C: %', r - 'agendamentos'; end if;
  raise notice 'C ficha sem conta: sem avaliações';

  -- D: a lista mostra quantas avaliações e a nota média de cada cliente
  r := public.plataforma_clientes('Ensaio');
  select x into l from jsonb_array_elements(r -> 'linhas') x where x ->> 'id' = cli::text;
  if (l ->> 'avaliacoes')::int <> 2 or (l ->> 'nota_media')::numeric <> 3.5 or (l ->> 'atendimentos')::int <> 3 then raise exception 'D conta: %', l; end if;
  select x into l from jsonb_array_elements(r -> 'linhas') x where x ->> 'id' = f1::text;
  if (l ->> 'avaliacoes')::int <> 0 or l -> 'nota_media' <> 'null'::jsonb then raise exception 'D ficha: %', l; end if;
  raise notice 'D lista: quantidade e nota média';

  raise notice 'tudo certo';
end $$;
rollback;
