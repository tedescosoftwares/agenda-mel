-- Ensaio da 443: quem está logada e quem não está, de cliente e de salão. Dados fictícios, transação desfeita.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_quem_esta_logada.sql
begin;
-- o banco de ensaio pode não ter o esquema de sessões do Supabase; no de verdade a tabela já existe e isto não faz nada
create table if not exists auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid not null, created_at timestamptz, updated_at timestamptz, refreshed_at timestamp, not_after timestamptz);
do $$
declare sal uuid; dona uuid; c1 uuid; c2 uuid; c3 uuid; plat uuid := gen_random_uuid(); f1 uuid; r jsonb; l jsonb;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo = 'salao' order by s.created_at limit 1;
  select id into c1 from public.profiles where role = 'cliente' and id <> dona order by id limit 1;
  select id into c2 from public.profiles where role = 'cliente' and id not in (dona, c1) order by id limit 1;
  select id into c3 from public.profiles where role = 'cliente' and id not in (dona, c1, c2) order by id limit 1;
  if sal is null or c1 is null or c2 is null or c3 is null then raise exception 'o ensaio precisa de um salão com dona e três clientes'; end if;
  set local session_replication_role = replica;
  insert into public.profiles (id, role, full_name) values (plat, 'plataforma', 'Equipe Ensaio');
  update public.profiles set full_name = 'Logada Ensaio' where id = c1; update public.profiles set full_name = 'Saiu Ensaio' where id = c2; update public.profiles set full_name = 'Nunca Ensaio' where id = c3;
  delete from auth.sessions where user_id in (c1, c2, c3, dona);
  update auth.users set last_sign_in_at = now() - interval '9 days' where id in (c1, c2, dona);
  update auth.users set last_sign_in_at = null where id = c3;
  insert into auth.sessions (user_id, created_at, updated_at, refreshed_at) values
    (c1, now() - interval '9 days', now() - interval '9 days', (now() - interval '2 hours') at time zone 'UTC'),   -- celular, app aberto há 2 horas
    (c1, now() - interval '30 days', now() - interval '20 days', null);                                           -- e um computador esquecido logado
  insert into auth.sessions (user_id, created_at, updated_at, not_after) values (c2, now() - interval '9 days', now() - interval '9 days', now() - interval '1 day');   -- sessão vencida não conta
  insert into auth.sessions (user_id, created_at, updated_at) values (dona, now() - interval '9 days', now() - interval '3 days');
  insert into public.salao_clientes (salon_id, nome, telefone, criado_por) values (sal, 'Ficha Ensaio', '87977771234', dona) returning id into f1;
  set local session_replication_role = origin;

  -- A: só a equipe da plataforma; a função das sessões não fica aberta para ninguém
  perform set_config('request.jwt.claim.sub', dona::text, true);
  begin perform public.plataforma_acessos(array[c1]); raise exception 'A: a dona viu quem está logada'; exception when insufficient_privilege then null; end;
  begin perform public.plataforma_saloes_acesso(); raise exception 'A: a dona viu o acesso dos salões'; exception when insufficient_privilege then null; end;
  if has_function_privilege('authenticated', 'public.sessoes_abertas()', 'execute') or has_function_privilege('anon', 'public.plataforma_acessos(uuid[])', 'execute') then raise exception 'A: aberto demais'; end if;
  perform set_config('request.jwt.claim.sub', plat::text, true);
  raise notice 'A só a equipe da plataforma';

  -- B: o estado de cada conta
  r := public.plataforma_acessos(array[c1, c2, c3]);
  if not (r -> c1::text ->> 'logada')::boolean or (r -> c1::text ->> 'aparelhos')::int <> 2 or abs(extract(epoch from now() - (r -> c1::text ->> 'vista_em')::timestamptz) - 7200) > 60 then raise exception 'B logada: %', r -> c1::text; end if;
  if (r -> c2::text ->> 'logada')::boolean or r -> c2::text ->> 'ultimo_login' is null then raise exception 'B saiu (sessão vencida não conta): %', r -> c2::text; end if;
  if (r -> c3::text ->> 'logada')::boolean or r -> c3::text ->> 'ultimo_login' is not null then raise exception 'B nunca entrou: %', r -> c3::text; end if;
  raise notice 'B logada em 2 aparelhos e vista há 2 horas; a que saiu; a que nunca entrou';

  -- C: a lista de clientes: cada linha, as contagens e os três filtros
  r := public.plataforma_clientes('Ensaio');
  if (r -> 'por_filtro' ->> 'logada')::int <> 1 or (r -> 'por_filtro' ->> 'deslogada')::int <> 1 or (r -> 'por_filtro' ->> 'nunca_entrou')::int <> 1 then raise exception 'C contagens: %', r -> 'por_filtro'; end if;
  select x into l from jsonb_array_elements(r -> 'linhas') x where x ->> 'id' = c1::text;
  if not (l ->> 'logada')::boolean or (l ->> 'aparelhos')::int <> 2 then raise exception 'C linha: %', l; end if;
  select x into l from jsonb_array_elements(r -> 'linhas') x where x ->> 'id' = f1::text;
  if (l ->> 'logada')::boolean then raise exception 'C: ficha sem conta saiu como logada'; end if;
  if public.plataforma_clientes('Ensaio', 'todas', null, 1, 25, 'logada') -> 'linhas' -> 0 ->> 'id' <> c1::text or (public.plataforma_clientes('Ensaio', 'todas', null, 1, 25, 'logada') ->> 'total')::int <> 1 then raise exception 'C filtro logada'; end if;
  if public.plataforma_clientes('Ensaio', 'todas', null, 1, 25, 'deslogada') -> 'linhas' -> 0 ->> 'id' <> c2::text then raise exception 'C filtro deslogada'; end if;
  if public.plataforma_clientes('Ensaio', 'todas', null, 1, 25, 'nunca_entrou') -> 'linhas' -> 0 ->> 'id' <> c3::text or (public.plataforma_clientes('Ensaio', 'todas', null, 1, 25, 'nunca_entrou') ->> 'total')::int <> 1 then raise exception 'C filtro nunca entrou (a ficha sem conta não entra aqui)'; end if;
  raise notice 'C lista de clientes: linha, contagens e filtros';

  -- D: a ficha
  r := public.plataforma_cliente('conta', c1) -> 'cadastro';
  if not (r ->> 'logada')::boolean or (r ->> 'aparelhos')::int <> 2 or r ->> 'vista_em' is null then raise exception 'D: %', r; end if;
  if (public.plataforma_cliente('conta', c2) -> 'cadastro' ->> 'logada')::boolean then raise exception 'D: a que saiu apareceu logada'; end if;
  raise notice 'D ficha';

  -- E: os salões: a dona logada, e sair apaga a sessão
  r := public.plataforma_saloes_acesso() -> sal::text;
  if not (r -> 'dona' ->> 'logada')::boolean or (r ->> 'logadas')::int < 1 or (r ->> 'com_login')::int < (r ->> 'logadas')::int then raise exception 'E dona logada: %', r; end if;
  delete from auth.sessions where user_id = dona;
  r := public.plataforma_saloes_acesso() -> sal::text;
  if (r -> 'dona' ->> 'logada')::boolean or r -> 'dona' ->> 'ultimo_login' is null then raise exception 'E dona saiu: %', r; end if;
  raise notice 'E salões: a dona logada, e deslogada depois de sair';

  raise notice 'tudo certo';
end $$;
rollback;
