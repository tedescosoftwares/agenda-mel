-- Ensaio da 426: a Plataforma vê em que pé está cada profissional e o que o salão configurou. Dados fictícios, transação desfeita.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_plataforma_ve_a_equipe_e_as_preferencias.sql
begin;
do $$
declare sal uuid; dona uuid; chefe uuid; molde public.professionals%rowtype; r jsonb; e jsonb; sv uuid;
  p1 uuid := gen_random_uuid(); p2 uuid := gen_random_uuid(); p3 uuid := gen_random_uuid();
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo = 'salao' and s.active order by s.created_at limit 1;
  select id into chefe from public.profiles where role = 'cliente' and id <> dona order by id limit 1;
  select * into molde from public.professionals where salon_id = sal order by created_at limit 1;
  select id into sv from public.services where salon_id = sal and active order by created_at limit 1;
  if sal is null or chefe is null or molde.id is null or sv is null then raise exception 'o ensaio precisa de um salão com dona, uma profissional, um serviço e outra conta'; end if;

  -- quem não é da equipe MIMO não recebe nada
  perform set_config('request.jwt.claim.sub', dona::text, true);
  if public.plataforma_salao(sal) is not null then raise exception '0: a dona recebeu a ficha da Plataforma'; end if;

  update public.profiles set role = 'plataforma' where id = chefe;
  set local session_replication_role = replica;
  molde.user_id := null; molde.email := null; molde.photo_url := null; molde.bio := null; molde.configurada_em := null; molde.ativada_em := null; molde.excluida_em := null; molde.active := true;
  -- p1: só nome e WhatsApp
  molde.id := p1; molde.name := 'Rascunho Ensaio'; molde.slug := 'rascunho-ensaio-426'; molde.codigo := 'ENS426A'; molde.situacao := 'rascunho'; insert into public.professionals select (molde).*;
  -- p2: configurada, com convite enviado e ainda não usado, um serviço e dois dias
  molde.id := p2; molde.name := 'Convidada Ensaio'; molde.slug := 'convidada-ensaio-426'; molde.codigo := 'ENS426B'; molde.situacao := 'configurada'; molde.configurada_em := now() - interval '3 days'; molde.photo_url := 'https://exemplo.test/f.jpg';
  insert into public.professionals select (molde).*;
  insert into public.acessos_equipe (token, professional_id, criado_em, enviado_em) values ('ens426-token', p2, now() - interval '3 days', now() - interval '2 days');
  insert into public.professional_services (professional_id, service_id) values (p2, sv);
  insert into public.professional_hours (professional_id, weekday, open, start_time, end_time) values (p2, 2, true, '09:00', '18:00'), (p2, 4, true, '09:00', '18:00'), (p2, 6, false, '09:00', '18:00');
  -- p3: entrou (a conta é a da dona, para não criar usuário novo)
  molde.id := p3; molde.name := 'Entrou Ensaio'; molde.slug := 'entrou-ensaio-426'; molde.codigo := 'ENS426C'; molde.situacao := 'ativa'; molde.user_id := dona; molde.ativada_em := now() - interval '1 day'; molde.photo_url := null;
  delete from public.professionals where user_id = dona;
  insert into public.professionals select (molde).*;
  set local session_replication_role = origin;

  perform set_config('request.jwt.claim.sub', chefe::text, true);
  r := public.plataforma_salao(sal);

  select x into e from jsonb_array_elements(r -> 'equipe') x where x ->> 'id' = p1::text;
  if e ->> 'situacao' <> 'rascunho' or (e ->> 'tem_conta')::boolean or (e -> 'convite') <> 'null'::jsonb or (e ->> 'servicos')::int <> 0 then raise exception 'A: rascunho veio %', e; end if;
  raise notice 'A só cadastrada: rascunho, sem convite, sem conta, sem serviços';

  select x into e from jsonb_array_elements(r -> 'equipe') x where x ->> 'id' = p2::text;
  if e ->> 'situacao' <> 'configurada' or (e ->> 'tem_conta')::boolean or (e #>> '{convite,enviado_em}') is null or (e #>> '{convite,usado_em}') is not null
     or (e ->> 'servicos')::int <> 1 or jsonb_array_length(e -> 'servicos_nomes') <> 1 or (e -> 'dias') <> '[2, 4]'::jsonb or not (e ->> 'tem_foto')::boolean or (e ->> 'tem_bio')::boolean or (e ->> 'avisos_ligados')::boolean
  then raise exception 'B: convidada veio %', e; end if;
  raise notice 'B convidada: convite enviado e não usado, 1 serviço, terça e quinta, com foto e sem bio';

  select x into e from jsonb_array_elements(r -> 'equipe') x where x ->> 'id' = p3::text;
  if e ->> 'situacao' <> 'ativa' or not (e ->> 'tem_conta')::boolean or not (e ->> 'dona')::boolean or (e ->> 'ativada_em') is null or (e ->> 'email') is null then raise exception 'C: quem entrou veio %', e; end if;
  raise notice 'C quem entrou: ativa, com conta, com a data em que entrou (e marcada como a dona)';

  if (r #>> '{preferencias,servicos}')::int < 1 or (r #> '{preferencias,dias}') is null or not (r -> 'preferencias') ? 'assistente' then raise exception 'D: preferências vieram %', r -> 'preferencias'; end if;
  raise notice 'D preferências do salão: serviços %, dias de funcionamento %', r #>> '{preferencias,servicos}', jsonb_array_length(r #> '{preferencias,dias}');
  raise notice 'tudo certo';
end $$;
rollback;
