-- Ensaio da 428: profissional na agenda sem acesso ao app. Dados fictícios, transação desfeita.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_profissional_sem_app.sql
begin;
do $$
declare sal uuid; dona uuid; chefe uuid; r jsonb; e jsonb; pid uuid; falhou boolean; com_conta uuid;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo = 'salao' and s.active order by s.created_at limit 1;
  select id into chefe from public.profiles where role = 'cliente' and id <> dona order by id limit 1;
  if sal is null or chefe is null then raise exception 'o ensaio precisa de um salão com dona e outra conta'; end if;
  -- o plano do salão do ensaio cobre poucas agendas: fica só uma profissional (com conta, se houver) para caberem as do ensaio
  set local session_replication_role = replica;
  update public.professionals set active = false, situacao = 'inativa'
   where salon_id = sal and id is distinct from (select p.id from public.professionals p where p.salon_id = sal and p.situacao <> 'inativa' order by (p.user_id is not null) desc, p.created_at limit 1);
  set local session_replication_role = origin;
  perform set_config('request.jwt.claim.sub', dona::text, true);

  -- A: com app (o padrão), o WhatsApp continua obrigatório
  falhou := false;
  begin perform public.equipe_salvar_profissional(sal, jsonb_build_object('name', 'Sem Fone Ensaio')); exception when others then falhou := sqlerrm like 'Diga o WhatsApp%'; end;
  if not falhou then raise exception 'A: cadastrou com app e sem WhatsApp'; end if;
  raise notice 'A com app, sem WhatsApp, o cadastro é recusado como antes';

  -- B: sem app, entra sem WhatsApp e sem e-mail, já na agenda, e sem link de acesso
  r := public.equipe_salvar_profissional(sal, jsonb_build_object('name', 'Carla Ensaio Semapp', 'sem_app', true, 'phone', null, 'email', null));
  pid := (r ->> 'id')::uuid;
  if not (r ->> 'sem_app')::boolean or r ->> 'situacao' <> 'configurada' or (r ->> 'token') is not null then raise exception 'B: o retorno veio %', r; end if;
  if (select phone is not null or email is not null or not sem_app or not active from public.professionals where id = pid) then raise exception 'B: a linha gravada não confere'; end if;
  if exists (select 1 from public.acessos_equipe where professional_id = pid) then raise exception 'B: gerou link de acesso para quem não vai usar o app'; end if;
  raise notice 'B sem app: entra na agenda sem WhatsApp, sem e-mail e sem link de acesso';

  -- C: duas sem app e sem WhatsApp não batem uma na outra
  r := public.equipe_salvar_profissional(sal, jsonb_build_object('name', 'Bia Ensaio Semapp', 'sem_app', true));
  if (r ->> 'id') is null then raise exception 'C: a segunda sem WhatsApp foi barrada'; end if;
  raise notice 'C duas profissionais sem WhatsApp convivem';

  -- D: a tela da dona e a Plataforma enxergam a marca; tela antiga (sem a chave) mantém a escolha ao editar
  select x into e from jsonb_array_elements(public.equipe_da_casa(sal)) x where x ->> 'id' = pid::text;
  if not (e ->> 'sem_app')::boolean or (e ->> 'token') is not null then raise exception 'D: equipe_da_casa veio %', e; end if;
  r := public.equipe_salvar_profissional(sal, jsonb_build_object('id', pid, 'name', 'Carla Ensaio Semapp', 'especialidade', 'Manicure'));
  if not (select sem_app from public.professionals where id = pid) then raise exception 'D: editar sem mandar a chave desfez a escolha'; end if;
  update public.profiles set role = 'plataforma' where id = chefe;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  select x into e from jsonb_array_elements(public.plataforma_salao(sal) -> 'equipe') x where x ->> 'id' = pid::text;
  if not (e ->> 'sem_app')::boolean then raise exception 'D: a Plataforma não viu a marca'; end if;
  raise notice 'D a dona e a Plataforma veem "sem app"; editar por tela antiga não desfaz';

  -- E: mudou de ideia: passa a usar o app, aí o WhatsApp volta a ser exigido e o link de acesso é gerado
  perform set_config('request.jwt.claim.sub', dona::text, true);
  falhou := false;
  begin perform public.equipe_salvar_profissional(sal, jsonb_build_object('id', pid, 'name', 'Carla Ensaio Semapp', 'sem_app', false)); exception when others then falhou := sqlerrm like 'Diga o WhatsApp%'; end;
  if not falhou then raise exception 'E: virou "com app" sem WhatsApp'; end if;
  r := public.equipe_salvar_profissional(sal, jsonb_build_object('id', pid, 'name', 'Carla Ensaio Semapp', 'sem_app', false, 'phone', '(87) 95555-4321', 'email', 'carla.ensaio@exemplo.test'));
  if (r ->> 'sem_app')::boolean or (r ->> 'token') is null then raise exception 'E: ao passar para o app, veio %', r; end if;
  raise notice 'E mudou de ideia: com WhatsApp e e-mail ela passa a ter o link de acesso';

  -- F: quem já tem conta não vira "sem app"
  select p.id into com_conta from public.professionals p where p.salon_id = sal and p.user_id is not null and p.situacao <> 'inativa' limit 1;
  if com_conta is not null then
    r := public.equipe_salvar_profissional(sal, jsonb_build_object('id', com_conta, 'name', (select name from public.professionals where id = com_conta), 'phone', (select coalesce(phone, '(87) 94444-0000') from public.professionals where id = com_conta), 'sem_app', true));
    if (select sem_app from public.professionals where id = com_conta) then raise exception 'F: profissional com conta virou "sem app"'; end if;
    raise notice 'F quem já tem conta continua com o app';
  else
    raise notice 'F (pulado: o salão do ensaio não tem profissional com conta)';
  end if;
  raise notice 'tudo certo';
end $$;
rollback;
