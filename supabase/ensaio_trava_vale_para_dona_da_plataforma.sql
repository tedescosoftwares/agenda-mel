-- Ensaio da 449: a dona cuja conta também é da Plataforma não escapa do bloqueio. Transação desfeita.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_trava_vale_para_dona_da_plataforma.sql
begin;
do $$
declare suporte uuid := gen_random_uuid(); sal uuid; dona uuid; svc uuid; papel text; recusou boolean := false;
begin
  set local session_replication_role = replica;
  insert into public.profiles (id, role, full_name) values (suporte, 'plataforma', 'Suporte Ensaio');
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and exists (select 1 from public.services v where v.salon_id = s.id) limit 1;
  if sal is null then raise exception 'o banco de teste não tem salão com serviço (rode o povoar.sql)'; end if;
  select id into svc from public.services where salon_id = sal limit 1;
  select role into papel from public.profiles where id = dona;
  update public.profiles set role = 'plataforma' where id = dona;   -- a dona deste salão também é da Plataforma
  set local session_replication_role = origin;

  perform set_config('request.jwt.claim.sub', suporte::text, true);
  perform public.plataforma_salao_travar(sal, null);

  -- a dona, mesmo sendo da Plataforma, é recusada no salão dela
  perform set_config('request.jwt.claim.sub', dona::text, true);
  begin update public.services set name = name where id = svc; exception when raise_exception then recusou := sqlerrm like 'MIMO_TRAVADO:%'; end;
  if not recusou then raise exception 'a dona com conta da Plataforma alterou o salão bloqueado'; end if;
  raise notice 'A a dona é recusada no próprio salão, mesmo com conta da Plataforma';

  -- o suporte da MIMO, que não é do salão, continua conseguindo mexer
  perform set_config('request.jwt.claim.sub', suporte::text, true);
  update public.services set name = name where id = svc;
  raise notice 'B a equipe da MIMO que não é do salão continua passando';

  raise notice 'tudo certo';
end $$;
rollback;
