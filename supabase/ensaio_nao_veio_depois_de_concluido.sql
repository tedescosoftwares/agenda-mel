-- Ensaio da 417 e da 418: "não veio" depois de concluído. Dados fictícios, transação desfeita no fim.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_nao_veio_depois_de_concluido.sql
begin;
do $$
declare sal uuid; dona uuid; chefe uuid; prof uuid; sv uuid; a10 uuid := gen_random_uuid(); a40 uuid := gen_random_uuid(); ac uuid := gen_random_uuid(); ad uuid := gen_random_uuid(); r jsonb;
  hoje date := (public.agora_local())::date;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.active order by s.created_at limit 1;
  select p.id into prof from public.professionals p where p.salon_id = sal and p.active order by p.created_at limit 1;
  select v.id into sv from public.services v where v.salon_id = sal and v.active order by v.name limit 1;
  select id into chefe from public.profiles where role = 'cliente' and id <> dona order by id limit 1;
  if sal is null or prof is null or sv is null or chefe is null then raise exception 'o ensaio precisa de um salão com profissional e serviço, e de mais uma conta'; end if;
  update public.profiles set role = 'plataforma' where id = chefe;
  -- quatro atendimentos de cliente avulsa: concluídos sozinhos há 10 e há 40 dias, um com comanda fechada, um concluído pela dona
  set local session_replication_role = replica;
  insert into public.appointments (id, salon_id, professional_id, service_id, date, start_time, end_time, status, guest_name, price_cents, baixa_por) values
    (a10, sal, prof, sv, hoje - 10, '03:00', '03:30', 'concluido', 'Cliente do Ensaio A', 5000, 'sistema'),
    (a40, sal, prof, sv, hoje - 40, '03:00', '03:30', 'concluido', 'Cliente do Ensaio B', 5000, 'sistema'),
    (ac,  sal, prof, sv, hoje - 5,  '03:00', '03:30', 'concluido', 'Cliente do Ensaio C', 5000, 'sistema'),
    (ad,  sal, prof, sv, hoje - 5,  '04:00', '04:30', 'concluido', 'Cliente do Ensaio D', 5000, 'salao');
  insert into public.comandas (salon_id, appointment_id, professional_id, cliente_nome, itens, subtotal_cents, total_cents, status, fechada_em) values (sal, ac, prof, 'Cliente do Ensaio C', '[]'::jsonb, 5000, 5000, 'fechada', now());
  set local session_replication_role = origin;

  -- A: a dona corrige o de 10 dias (antes o limite era 3)
  perform set_config('request.jwt.claim.sub', dona::text, true);
  r := public.dar_baixa(a10, 'nao_veio');
  if r->>'status' <> 'faltou' or (select status from public.appointments where id = a10) <> 'faltou' then raise exception 'A: o de 10 dias não virou falta: %', r; end if;
  if (select faltou_em from public.appointments where id = a10) is null then raise exception 'A: sem a data da falta'; end if;

  -- B: o de 40 dias a dona não corrige; a equipe da MIMO corrige
  begin perform public.dar_baixa(a40, 'nao_veio'); raise exception 'B: a dona corrigiu depois de 30 dias';
  exception when others then if sqlerrm not like 'Passaram mais de 30 dias%' then raise; end if; end;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  r := public.dar_baixa(a40, 'nao_veio');
  if r->>'status' <> 'faltou' then raise exception 'B: a equipe não corrigiu o de 40 dias: %', r; end if;

  -- C: com comanda fechada, ninguém marca falta
  begin perform public.dar_baixa(ac, 'nao_veio'); raise exception 'C: marcou falta com comanda fechada';
  exception when others then if sqlerrm not like 'Este atendimento tem comanda fechada%' then raise; end if; end;

  -- D (418): o que a própria dona concluiu por engano também vira falta
  perform set_config('request.jwt.claim.sub', dona::text, true);
  r := public.dar_baixa(ad, 'nao_veio');
  if r->>'status' <> 'faltou' or (select status from public.appointments where id = ad) <> 'faltou' then raise exception 'D: a conclusão feita pela dona não virou falta: %', r; end if;
  raise notice 'ensaio da 417 e da 418: tudo certo';
end $$;
rollback;
