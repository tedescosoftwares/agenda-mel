-- Ensaio da 406: a Plataforma zera a chave Pix de um salão. Dados fictícios, transação desfeita no fim.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_plataforma_zera_a_chave_pix.sql
begin;
do $$
declare sal uuid; dona uuid; chefe uuid; cli uuid; r jsonb; n int; tr uuid; sq uuid; saldo0 int;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo = 'salao' order by s.created_at limit 1;
  select id into chefe from public.profiles where role = 'cliente' and id <> dona order by id limit 1;
  select id into cli from public.profiles where role = 'cliente' and id <> dona order by id offset 1 limit 1;
  if sal is null or chefe is null or cli is null then raise exception 'o ensaio precisa de um salão com dona e de duas contas'; end if;
  update public.profiles set role = 'plataforma' where id = chefe;
  update public.salons set cnpj = null, responsavel_cpf = '111.444.777-35' where id = sal;
  delete from public.sinal_saques; delete from public.sinal_chave_trocas; delete from public.sinal_chave_eventos; delete from public.sinal_contas;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  perform public.plataforma_sinal_liberar(sal, true);
  begin perform public.plataforma_sinal_chave_zerar(sal, 'cadastrou a chave errada'); raise exception 'A: zerou sem haver chave';
  exception when others then if sqlerrm not like 'Este salão não tem chave Pix%' then raise; end if; end;
  -- a dona registra a chave e liga
  perform set_config('request.jwt.claim.sub', dona::text, true);
  perform public.sinal_termo_aceitar(sal, '2026-12');
  perform public.sinal_chave_propor(sal, 'CPF', '11144477735', 'Marina Ensaio', '***.444.777-**', 'conferida', dona);
  perform public.sinal_chave_registrar(sal, true);
  r := public.sinal_ativar(sal, true);
  if not (r ->> 'no_ar')::boolean or r -> 'chave_zerada' <> 'null'::jsonb then raise exception 'A: preparo: %', r; end if;
  begin perform public.plataforma_sinal_chave_zerar(sal, 'quero trocar agora'); raise exception 'A: a dona zerou a própria chave';
  exception when others then if sqlerrm not like 'Só a Plataforma%' then raise; end if; end;
  perform set_config('request.jwt.claim.sub', cli::text, true);
  begin perform public.plataforma_sinal_chave_zerar(sal, 'quero trocar agora'); raise exception 'A: quem é de fora zerou';
  exception when others then if sqlerrm not like 'Só a Plataforma%' then raise; end if; end;
  if has_function_privilege('anon', 'public.plataforma_sinal_chave_zerar(uuid,text)', 'execute') then raise exception 'A: aberto para anon'; end if;
  raise notice 'A só a Plataforma zera, e só quando há chave';

  -- B: motivo obrigatório; saque em aberto segura
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  begin perform public.plataforma_sinal_chave_zerar(sal, '  '); raise exception 'B: zerou sem motivo';
  exception when others then if sqlerrm not like 'Diga o motivo%' then raise; end if; end;
  insert into public.sinal_saques (salon_id, valor_cents, tarifa_cents, liquido_cents, chave_tipo, chave, titular_nome, solicitado_por)
  values (sal, 5000, 200, 4800, 'CPF', '11144477735', 'Marina Ensaio', dona) returning id into sq;
  begin perform public.plataforma_sinal_chave_zerar(sal, 'cadastrou a chave errada'); raise exception 'B: zerou com saque em aberto';
  exception when others then if sqlerrm not like 'Há um saque em aberto%' then raise; end if; end;
  update public.sinal_saques set status = 'recusado', resolvido_em = now() where id = sq;
  -- um pedido de troca aberto também é encerrado
  perform set_config('request.jwt.claim.sub', dona::text, true);
  r := public.sinal_chave_troca_pedir(sal, 'Mudei de banco e encerrei a conta antiga.');
  tr := (r #>> '{troca,id}')::uuid;
  saldo0 := public.sinal_saldo(sal);
  select count(*) into n from public.notifications where user_id = dona and kind = 'chave_pix_zerada';
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  r := public.plataforma_sinal_chave_zerar(sal, 'A chave foi cadastrada errada.');
  if (select x ->> 'chave' from jsonb_array_elements(r -> 'saloes') x where x ->> 'id' = sal::text) is not null
     or (select (x ->> 'chave_confere')::boolean from jsonb_array_elements(r -> 'saloes') x where x ->> 'id' = sal::text)
     or jsonb_array_length(r -> 'trocas') <> 0 then raise exception 'B: a Plataforma ainda vê a chave ou a troca: %', r -> 'trocas'; end if;
  if (select status from public.sinal_chave_trocas where id = tr) <> 'concluido' then raise exception 'B: a troca aberta não foi encerrada'; end if;
  if (select count(*) from public.sinal_chave_eventos where salon_id = sal and evento = 'zerada' and chave = '11144477735' and detalhe = 'A chave foi cadastrada errada.') <> 1 then raise exception 'B: sem histórico'; end if;
  if (select count(*) from public.notifications where user_id = dona and kind = 'chave_pix_zerada') <> n + 1 then raise exception 'B: a titular não foi avisada'; end if;
  if public.sinal_saldo(sal) <> saldo0 then raise exception 'B: o saldo mudou'; end if;
  raise notice 'B motivo obrigatório; saque em aberto segura; zerar encerra a troca pendente, fica no histórico, avisa a titular e não mexe no saldo';

  -- C: o salão fica sem chave, com o sinal desligado, e pode registrar outra
  perform set_config('request.jwt.claim.sub', dona::text, true);
  r := public.sinal_painel(sal);
  if r -> 'chave' <> 'null'::jsonb or (r ->> 'ativo')::boolean or (r ->> 'no_ar')::boolean or r #>> '{chave_zerada,motivo}' <> 'A chave foi cadastrada errada.'
     or r -> 'troca' <> 'null'::jsonb then raise exception 'C: o painel depois de zerar: %', r; end if;
  if public.sinal_modelo_do_salao(sal) is not null or public.pagamento_do_salao(sal) ->> 'modo' <> 'nao' then raise exception 'C: a cliente ainda vê o sinal'; end if;
  begin perform public.sinal_saque_pedir(sal); raise exception 'C: pediu saque sem chave';
  exception when others then if sqlerrm not like '%chave Pix%' then raise; end if; end;
  if not (public.sinal_chave_preparar(sal) ->> 'ok')::boolean then raise exception 'C: não deixa informar a chave nova'; end if;
  perform public.sinal_chave_propor(sal, 'EMAIL', 'nova@exemplo.com', 'Marina Ensaio', '***.444.777-**', 'conferida', dona);
  r := public.sinal_chave_registrar(sal, true);
  if r #>> '{chave,chave}' <> 'nova@exemplo.com' or r -> 'chave_zerada' <> 'null'::jsonb or (r ->> 'ativo')::boolean then raise exception 'C: a chave nova: %', r; end if;
  r := public.sinal_ativar(sal, true);
  if not (r ->> 'no_ar')::boolean then raise exception 'C: não religou'; end if;
  raise notice 'C zerada: o salão fica sem chave e com o sinal desligado, lê o motivo, registra outra e liga de novo';

  -- D: uma chave que só estava em conferência também pode ser zerada
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  perform public.plataforma_sinal_chave_zerar(sal, 'Teste: voltar ao começo.');
  perform set_config('request.jwt.claim.sub', dona::text, true);
  perform public.sinal_chave_propor(sal, 'EVP', '7d9f0335-8dcc-4054-9bf9-0dbd61d36906', null, null, 'analise', dona);
  perform public.sinal_chave_registrar(sal, true);
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  r := public.plataforma_sinal_chave_zerar(sal, 'Chave enviada por engano.');
  if (select x -> 'analise' from jsonb_array_elements(r -> 'saloes') x where x ->> 'id' = sal::text) <> 'null'::jsonb then raise exception 'D: a chave em conferência ficou'; end if;
  raise notice 'D a chave que estava em conferência também sai';
  raise notice 'tudo certo';
end $$;
rollback;
