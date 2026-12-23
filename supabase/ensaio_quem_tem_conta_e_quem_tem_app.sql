-- Ensaio da 442: a lista e a ficha dizem quem tem conta e quem tem o app. Dados fictícios, transação desfeita.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_quem_tem_conta_e_quem_tem_app.sql
begin;
do $$
declare sal uuid; dona uuid; c1 uuid; c2 uuid; c3 uuid; plat uuid := gen_random_uuid(); f1 uuid; r jsonb; l jsonb;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo = 'salao' order by s.created_at limit 1;
  select id into c1 from public.profiles where role = 'cliente' and id <> dona order by id limit 1;
  select id into c2 from public.profiles where role = 'cliente' and id not in (dona, c1) order by id limit 1;
  select id into c3 from public.profiles where role = 'cliente' and id not in (dona, c1, c2) order by id limit 1;
  if sal is null or c1 is null or c2 is null or c3 is null then raise exception 'o ensaio precisa de um salão e três clientes'; end if;
  set local session_replication_role = replica;
  insert into public.profiles (id, role, full_name) values (plat, 'plataforma', 'Equipe Ensaio');
  update public.profiles set full_name = 'Loja Ensaio' where id = c1; update public.profiles set full_name = 'Navegador Ensaio' where id = c2; update public.profiles set full_name = 'Semapp Ensaio' where id = c3;
  delete from public.push_tokens_app where user_id in (c1, c2, c3); delete from public.instalacoes_cliente where user_id in (c1, c2, c3);
  insert into public.push_tokens_app (user_id, token, plataforma, variante, aparelho) values (c1, 'ExponentPushToken[ensaio-1]', 'android', 'cliente', 'Aparelho de ensaio');
  insert into public.push_tokens_app (user_id, token, plataforma, variante) values (c3, 'ExponentPushToken[ensaio-pro]', 'ios', 'pro');   -- app Pro não conta como app da cliente
  insert into public.instalacoes_cliente (user_id, sistema, evidencia) values (c2, 'ios', 'standalone'), (c1, 'computador', 'appinstalled');
  insert into public.salao_clientes (salon_id, nome, telefone, criado_por) values (sal, 'Ficha Ensaio', '87977771234', dona) returning id into f1;
  set local session_replication_role = origin;
  perform set_config('request.jwt.claim.sub', plat::text, true);

  -- A: cada linha diz de onde vem o app; a ficha sem conta nunca tem
  r := public.plataforma_clientes('Ensaio');
  select x into l from jsonb_array_elements(r -> 'linhas') x where x ->> 'id' = c1::text;
  if l -> 'app_loja' <> '["android"]'::jsonb or l -> 'app_web' <> '["computador"]'::jsonb then raise exception 'A loja: %', l; end if;
  select x into l from jsonb_array_elements(r -> 'linhas') x where x ->> 'id' = c2::text;
  if l -> 'app_loja' <> '[]'::jsonb or l -> 'app_web' <> '["ios"]'::jsonb then raise exception 'A navegador: %', l; end if;
  select x into l from jsonb_array_elements(r -> 'linhas') x where x ->> 'id' = c3::text;
  if l -> 'app_loja' <> '[]'::jsonb or l -> 'app_web' <> '[]'::jsonb then raise exception 'A sem app (o token do Pro não conta): %', l; end if;
  select x into l from jsonb_array_elements(r -> 'linhas') x where x ->> 'id' = f1::text;
  if l -> 'app_loja' <> '[]'::jsonb or l -> 'app_web' <> '[]'::jsonb then raise exception 'A ficha: %', l; end if;
  if (r ->> 'com_app')::int <> 2 or (r ->> 'conta_sem_app')::int <> 1 or (r ->> 'contas')::int <> 3 or (r ->> 'fichas')::int <> 1 then raise exception 'A contagens: %', r - 'linhas'; end if;
  raise notice 'A cada linha diz se tem o app da loja, o do navegador ou nenhum';

  -- B: os filtros de app
  r := public.plataforma_clientes('Ensaio', 'todas', null, 1, 25, null, 'com');
  if (r ->> 'total')::int <> 2 or (r ->> 'fichas')::int <> 0 or (r ->> 'com_app')::int <> 2 then raise exception 'B com app: %', r - 'linhas'; end if;
  r := public.plataforma_clientes('Ensaio', 'todas', null, 1, 25, null, 'sem');
  if (r ->> 'total')::int <> 1 or r -> 'linhas' -> 0 ->> 'id' <> c3::text then raise exception 'B conta sem app: %', r - 'linhas'; end if;
  begin perform public.plataforma_clientes(null, 'todas', null, 1, 25, null, 'talvez'); raise exception 'B: aceitou filtro inventado'; exception when others then if sqlerrm not like 'Filtro de app desconhecido%' then raise; end if; end;
  raise notice 'B filtros: com app, e conta sem app';

  -- C: a ficha mostra o aparelho do app da loja
  r := public.plataforma_cliente('conta', c1) -> 'cadastro';
  if r -> 'app' <> '["computador"]'::jsonb or jsonb_array_length(r -> 'app_loja') <> 1 or r -> 'app_loja' -> 0 ->> 'aparelho' <> 'Aparelho de ensaio' or r -> 'app_loja' -> 0 ->> 'plataforma' <> 'android' then raise exception 'C: %', r; end if;
  if jsonb_array_length(public.plataforma_cliente('conta', c3) -> 'cadastro' -> 'app_loja') <> 0 then raise exception 'C: o app Pro entrou como app da cliente'; end if;
  raise notice 'C ficha: aparelho do app da loja';

  raise notice 'tudo certo';
end $$;
rollback;
