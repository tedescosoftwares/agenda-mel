-- Ensaio da 415: o rascunho da Clara aplicado num salão que já existe. Dados fictícios, transação desfeita no fim.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_rascunho_da_clara_em_salao_que_ja_existe.sql
begin;
do $$
declare sal uuid; dona uuid; chefe uuid; outro uuid; cv uuid := gen_random_uuid(); ld bigint; tel text := '5511900004321';
  r jsonb; n int; hs jsonb; o jsonb;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.active order by s.created_at limit 1;
  select s.id into outro from public.salons s where s.owner_id is not null and s.id <> sal order by s.created_at limit 1;
  select id into chefe from public.profiles where role = 'cliente' and id <> dona order by id limit 1;
  if sal is null or chefe is null then raise exception 'o ensaio precisa de um salão ativo com dona e de mais uma conta'; end if;
  update public.profiles set role = 'plataforma' where id = chefe;
  update public.salons set whatsapp = tel where id = sal;
  delete from public.services where salon_id = sal and name like 'Ensaio 415%';
  insert into public.services (salon_id, name, price, duration_minutes, active) values (sal, 'Ensaio 415 Buço', 99, 99, true);   -- a dona já tem este, com outro preço

  hs := (select jsonb_agg(jsonb_build_object('weekday', g, 'open', g <> 0, 'start_time', '09:00', 'end_time', case when g = 6 then '20:00' else '21:00' end)) from generate_series(0, 6) g);
  o := jsonb_build_object('quantidade', 1, 'horarios', hs, 'pausas', '[]'::jsonb, 'pendencias', '[]'::jsonb,
    'servicos', jsonb_build_array(
      jsonb_build_object('nome', 'Ensaio 415 Axilas', 'preco', 40, 'duracao', 5, 'a_partir', false),
      jsonb_build_object('nome', 'Ensaio 415 Pernas completas', 'preco', 90, 'duracao', 20, 'a_partir', false),
      jsonb_build_object('nome', 'Ensaio 415 Buço', 'preco', 25, 'duracao', 10, 'a_partir', false),
      jsonb_build_object('nome', 'Ensaio 415 Banho de lua', 'preco', null, 'duracao', 45, 'a_partir', false)),
    'equipe', jsonb_build_array(jsonb_build_object('nome', 'Marina Souza Lima', 'telefone', tel, 'herda', true, 'horarios', '[]'::jsonb,
      'servicos', jsonb_build_array('Ensaio 415 Axilas', 'Ensaio 415 Pernas completas', 'Ensaio 415 Buço'))));
  insert into public.guia_onboarding_leads (telefone, chave, origem, estado, dados, mensagens, teste)
  values (tel, public.guia_whats_chave(tel), 'dona', 'coletando',
    jsonb_build_object('implantacao_v1', true, 'passo', 'subdominio', 'nome', 'Studio do Ensaio', 'responsavel_nome', 'Marina Souza Lima', 'telefone_salao', tel, 'dona_atende', true, 'operacao_v1', o), '[]'::jsonb, false)
  returning id into ld;
  set local session_replication_role = replica;
  insert into public.abordagem_conversas (id, instancia, telefone, lugar_id, implantacao_estado, implantacao_lead) values (cv, 'ensaio-415', tel, gen_random_uuid(), 'pausada', ld);
  set local session_replication_role = origin;

  -- A: só a Plataforma; o rascunho e o salão que combina aparecem
  perform set_config('request.jwt.claim.sub', dona::text, true);
  begin perform public.plataforma_implantacao_rascunho(cv); raise exception 'A: a dona viu o rascunho pela Plataforma';
  exception when others then if sqlerrm not like 'Só a equipe MIMO%' then raise; end if; end;
  begin perform public.plataforma_implantacao_aplicar(cv, sal, true); raise exception 'A: a dona aplicou pela Plataforma';
  exception when others then if sqlerrm not like 'Só a equipe MIMO%' then raise; end if; end;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  r := public.plataforma_implantacao_rascunho(cv);
  if (r->>'tem')::boolean is not true or (r->'rascunho'->>'servicos')::int <> 4 or (r->'rascunho'->>'servicos_completos')::int <> 3 or jsonb_array_length(r->'rascunho'->'horarios') <> 7 then raise exception 'A: rascunho: %', r->'rascunho'; end if;
  if not exists (select 1 from jsonb_array_elements(r->'saloes') x where (x->>'id')::uuid = sal and x->'combina' ? 'WhatsApp') then raise exception 'A: o salão que combina não apareceu: %', r->'saloes'; end if;

  -- B: um salão que não combina com a ficha é recusado
  if outro is not null and cardinality(public.implantacao_salao_combina((select dados from public.guia_onboarding_leads where id = ld), tel, outro)) = 0 then
    begin perform public.plataforma_implantacao_aplicar(cv, outro, true); raise exception 'B: aplicou em salão que não combina';
    exception when others then if sqlerrm not like 'Este salão não combina%' then raise; end if; end;
  end if;

  -- C: aplica. Entram os serviços completos que ela ainda não tem; o que já existe fica como está; o incompleto fica na ficha
  r := public.plataforma_implantacao_aplicar(cv, sal, true);
  if (r->>'servicos_criados')::int <> 2 or (r->>'servicos_ja_existiam')::int <> 1 or (r->>'servicos_incompletos')::int <> 1 or (r->>'horarios_trocados')::boolean is not true then raise exception 'C: resumo: %', r; end if;
  if (select price from public.services where salon_id = sal and name = 'Ensaio 415 Buço') <> 99 then raise exception 'C: sobrescreveu um serviço que a dona já tinha'; end if;
  if (select count(*) from public.services where salon_id = sal and name in ('Ensaio 415 Axilas', 'Ensaio 415 Pernas completas') and active) <> 2 then raise exception 'C: os serviços não entraram'; end if;
  if exists (select 1 from public.services where salon_id = sal and name = 'Ensaio 415 Banho de lua') then raise exception 'C: serviço sem preço entrou no painel'; end if;
  if (select count(*) from public.business_hours where salon_id = sal and open and end_time = '21:00') <> 5 then raise exception 'C: horários não aplicados'; end if;
  if (r->>'agenda_da_dona')::boolean is not true then raise exception 'C: a agenda da dona não foi ligada: %', r; end if;
  select count(*) into n from public.professional_services ps join public.professionals p on p.id = ps.professional_id join public.services sv on sv.id = ps.service_id
   where p.salon_id = sal and p.user_id = dona and sv.name in ('Ensaio 415 Axilas', 'Ensaio 415 Pernas completas');
  if n <> 2 then raise exception 'C: os serviços novos não ficaram na agenda da dona (%)', n; end if;
  if (select estado || ':' || (salao_id = sal)::text from public.guia_onboarding_leads where id = ld) <> 'concluido:true' then raise exception 'C: a ficha não foi ligada ao salão'; end if;
  if (select implantacao_estado from public.abordagem_conversas where id = cv) <> 'concluida' then raise exception 'C: a conversa não ficou concluída'; end if;
  if auth.uid() is distinct from chefe then raise exception 'C: a função não voltou a ser quem chamou'; end if;
  -- o painel da dona passa a mostrar o que ficou pendente (o serviço sem preço)
  if public.implantacao_v1_estado_interno(sal) is null then raise exception 'C: o painel da dona não enxerga a implantação'; end if;

  -- D: aplicar de novo não duplica nada; sem pedir, não mexe nos horários
  update public.business_hours set end_time = '18:00' where salon_id = sal and weekday = 1;
  r := public.plataforma_implantacao_aplicar(cv, sal, false);
  if (r->>'servicos_criados')::int <> 0 or (r->>'horarios_trocados')::boolean then raise exception 'D: segunda aplicação: %', r; end if;
  if (select end_time from public.business_hours where salon_id = sal and weekday = 1) <> '18:00' then raise exception 'D: trocou o horário sem pedir'; end if;
  if (select count(*) from public.services where salon_id = sal and name like 'Ensaio 415%') <> 3 then raise exception 'D: duplicou serviço'; end if;

  -- E: o navegador só chama as duas funções da Plataforma
  if has_function_privilege('authenticated', 'public.implantacao_salao_combina(jsonb, text, uuid)', 'execute') or has_function_privilege('anon', 'public.plataforma_implantacao_aplicar(uuid, uuid, boolean)', 'execute') then raise exception 'E: permissões'; end if;
  raise notice 'ensaio da 415: tudo certo';
end $$;
rollback;
