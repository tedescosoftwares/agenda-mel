-- Ensaio da 407: a equipe da MIMO registra a chave Pix do salão pelo modo master. Dados fictícios, transação desfeita.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_chave_pix_pelo_modo_master.sql
begin;
do $$
declare sal uuid; dona uuid; chefe uuid; ajudante uuid; cli uuid; r jsonb; n int;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo = 'salao' order by s.created_at limit 1;
  select id into chefe from public.profiles where role = 'cliente' and id <> dona order by id limit 1;
  select id into ajudante from public.profiles where role = 'cliente' and id <> dona order by id offset 1 limit 1;
  select id into cli from public.profiles where role = 'cliente' and id <> dona order by id offset 2 limit 1;
  if sal is null or chefe is null or ajudante is null or cli is null then raise exception 'o ensaio precisa de um salão com dona e de três contas'; end if;
  update public.profiles set role = 'plataforma' where id = chefe;
  update public.salons set cnpj = null, responsavel_cpf = '111.444.777-35' where id = sal;
  delete from public.salon_members where salon_id = sal and user_id = ajudante;
  insert into public.salon_members (salon_id, user_id, papel) values (sal, ajudante, 'admin');
  delete from public.sinal_saques; delete from public.sinal_chave_trocas; delete from public.sinal_chave_eventos; delete from public.sinal_contas;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  perform public.plataforma_sinal_liberar(sal, true);
  perform set_config('request.jwt.claim.sub', dona::text, true);
  perform public.sinal_termo_aceitar(sal, '2026-12');
  r := public.sinal_painel(sal);
  if not (r ->> 'eh_titular')::boolean or (r ->> 'pela_plataforma')::boolean then raise exception 'A: a dona: %', r; end if;

  -- A: outra admin do salão e quem é de fora continuam sem mexer na chave
  perform set_config('request.jwt.claim.sub', ajudante::text, true);
  r := public.sinal_painel(sal);
  if (r ->> 'eh_titular')::boolean or (r ->> 'pela_plataforma')::boolean then raise exception 'A: a admin aparece podendo registrar'; end if;
  if (public.sinal_chave_preparar(sal) ->> 'ok')::boolean then raise exception 'A: a admin preparou a chave'; end if;
  begin perform public.sinal_chave_registrar(sal, true); raise exception 'A: a admin registrou';
  exception when others then if sqlerrm not like 'Só a titular%' then raise; end if; end;
  perform set_config('request.jwt.claim.sub', cli::text, true);
  begin perform public.sinal_chave_registrar(sal, true); raise exception 'A: quem é de fora registrou';
  exception when others then if sqlerrm not like 'Só a titular%' then raise; end if; end;
  raise notice 'A recepção, outras admins e quem é de fora continuam sem registrar a chave';

  -- B: a equipe da MIMO, pelo modo master, confere e registra; a titular é avisada e o histórico marca
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  r := public.sinal_painel(sal);
  if not (r ->> 'eh_titular')::boolean or not (r ->> 'pela_plataforma')::boolean then raise exception 'B: o painel no modo master: %', r; end if;
  r := public.sinal_chave_preparar(sal);
  if not (r ->> 'ok')::boolean or r ->> 'documento' <> '11144477735' then raise exception 'B: preparar no modo master: %', r; end if;
  perform public.sinal_chave_propor(sal, 'EMAIL', 'outra@exemplo.com', 'Outra Pessoa', '***.222.333-**', 'recusada', chefe);
  if public.sinal_painel(sal) -> 'proposta' <> 'null'::jsonb then raise exception 'B: chave de outro titular ficou guardada'; end if;
  perform public.sinal_chave_propor(sal, 'CPF', '11144477735', 'Marina Ensaio', '***.444.777-**', 'conferida', chefe);
  begin perform public.sinal_chave_registrar(sal, false); raise exception 'B: registrou sem a declaração';
  exception when others then if sqlerrm not like 'Marque a declaração%' then raise; end if; end;
  select count(*) into n from public.notifications where user_id = dona and kind = 'chave_pix_registrada';
  r := public.sinal_chave_registrar(sal, true);
  if r #>> '{chave,chave}' <> '11144477735' or not (r #>> '{chave,confere}')::boolean then raise exception 'B: não registrou: %', r; end if;
  if (select count(*) from public.notifications where user_id = dona and kind = 'chave_pix_registrada') <> n + 1 then raise exception 'B: a titular não foi avisada'; end if;
  if (select count(*) from public.sinal_chave_eventos where salon_id = sal and evento = 'registrada' and por = chefe and detalhe like '%pela equipe MIMO%') <> 1 then raise exception 'B: o histórico não marca a equipe'; end if;
  if (select chave_conferida_por from public.sinal_contas where salon_id = sal) <> 'banco (pela equipe MIMO)' then raise exception 'B: conferida_por'; end if;
  if (public.sinal_chave_preparar(sal) ->> 'ok')::boolean then raise exception 'B: registrada e mesmo assim aceita outra'; end if;
  raise notice 'B pelo modo master a equipe registra: o CPF/CNPJ do titular ainda tem de bater, a titular é avisada e o histórico marca "pela equipe MIMO"';

  -- C: a dona registrando continua marcada como dela
  perform public.plataforma_sinal_chave_zerar(sal, 'Teste: voltar ao começo.');
  perform set_config('request.jwt.claim.sub', dona::text, true);
  perform public.sinal_chave_propor(sal, 'CPF', '11144477735', 'Marina Ensaio', '***.444.777-**', 'conferida', dona);
  perform public.sinal_chave_registrar(sal, true);
  if (select chave_conferida_por from public.sinal_contas where salon_id = sal) <> 'banco' then raise exception 'C: o registro da dona ficou marcado como da equipe'; end if;
  raise notice 'C o registro feito pela própria titular segue marcado só como conferido pelo banco';
  raise notice 'tudo certo';
end $$;
rollback;
