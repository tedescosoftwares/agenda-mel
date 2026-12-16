-- Ensaio da 403: o valor do sinal livre, a política "não devolvo" e a chave Pix com registro único e formal.
-- Dados fictícios, transação desfeita no fim.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_sinal_pix_chave_formal.sql
begin;
do $$
declare
  sal uuid; outro uuid; dona uuid; chefe uuid; cli uuid; ajudante uuid; molde public.appointments%rowtype;
  a1 uuid := gen_random_uuid(); a2 uuid := gen_random_uuid();
  r jsonb; n int; tr uuid; avisos int;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo = 'salao' order by s.created_at limit 1;
  select s.id into outro from public.salons s where s.id <> sal order by s.created_at limit 1;
  select id into cli from public.profiles where role = 'cliente' and id <> dona order by id limit 1;
  select id into chefe from public.profiles where role = 'cliente' and id <> dona order by id offset 1 limit 1;
  select id into ajudante from public.profiles where role = 'cliente' and id <> dona order by id offset 2 limit 1;
  select * into molde from public.appointments where salon_id = sal order by created_at desc limit 1;
  if sal is null or outro is null or cli is null or chefe is null or ajudante is null or molde.id is null then raise exception 'o ensaio precisa de dois salões, três clientes e um horário de molde'; end if;
  update public.profiles set role = 'plataforma' where id = chefe;
  update public.profiles set cpf = '52998224725', full_name = 'Cliente Ensaio' where id = cli;
  update public.salons set cnpj = null, responsavel_cpf = '111.444.777-35', name = 'Studio Ensaio', pagamento_modo = 'obrigatorio', sinal_modo = 'pct', sinal_pct = 30, sinal_fixo_cents = null, politica_cancelamento = 'moderada' where id = sal;
  delete from public.salon_members where salon_id = sal and user_id = ajudante;
  insert into public.salon_members (salon_id, user_id, papel) values (sal, ajudante, 'admin');
  delete from public.sinal_saques; delete from public.sinal_chave_trocas; delete from public.sinal_chave_eventos; delete from public.sinal_contas;
  set local session_replication_role = replica;
  molde.client_id := cli; molde.status := 'aguardando_pagamento'; molde.pago_cents := 0; molde.price_cents := 10000; molde.created_at := now();
  molde.remarcado_para := null; molde.cancelado_por := null;
  molde.id := a1; molde.date := current_date + 41; molde.start_time := '09:07'; molde.end_time := '09:37'; insert into public.appointments select (molde).*;
  molde.id := a2; molde.start_time := '10:07'; molde.end_time := '10:37'; insert into public.appointments select (molde).*;
  set local session_replication_role = origin;

  -- A: as regras do sinal passam pela função (a tabela de salões não deixa a dona gravar o valor fixo direto)
  if has_column_privilege('authenticated', 'public.salons', 'sinal_fixo_cents', 'update') then raise notice '  (aqui a coluna sinal_fixo_cents aceita escrita direta; em produção não aceita)'; end if;
  perform set_config('request.jwt.claim.sub', dona::text, true);
  begin perform public.sinal_regras_salvar(sal, '{"sinal_pct": 35}'); raise exception 'A: gravou sem liberação';
  exception when others then if sqlerrm not like '%ainda não está liberado%' then raise; end if; end;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  perform public.plataforma_sinal_liberar(sal, true);
  perform set_config('request.jwt.claim.sub', dona::text, true);
  r := public.sinal_regras_salvar(sal, '{"sinal_modo": "pct", "sinal_pct": 35}');
  if (r #>> '{sinal,sinal_pct}')::int <> 35 or r #>> '{sinal,sinal_modo}' <> 'pct' then raise exception 'A: 35%% não gravou: %', r -> 'sinal'; end if;
  r := public.sinal_regras_salvar(sal, '{"sinal_pct": 15}');
  if (r #>> '{sinal,sinal_pct}')::int <> 15 then raise exception 'A: 15%% não gravou'; end if;
  begin perform public.sinal_regras_salvar(sal, '{"sinal_pct": 0}'); raise exception 'A: aceitou 0%%';
  exception when others then if sqlerrm not like 'A porcentagem do sinal vai de 1 a 100%' then raise; end if; end;
  begin perform public.sinal_regras_salvar(sal, '{"sinal_pct": 101}'); raise exception 'A: aceitou 101%%';
  exception when others then if sqlerrm not like 'A porcentagem do sinal vai de 1 a 100%' then raise; end if; end;
  begin perform public.sinal_regras_salvar(sal, '{"sinal_modo": "fixo"}'); raise exception 'A: aceitou fixo sem valor';
  exception when others then if sqlerrm not like 'Diga o valor fixo%' then raise; end if; end;
  begin perform public.sinal_regras_salvar(sal, '{"sinal_modo": "fixo", "sinal_fixo_cents": 50}'); raise exception 'A: aceitou fixo de 50 centavos';
  exception when others then if sqlerrm not like 'O valor fixo do sinal vai de%' then raise; end if; end;
  r := public.sinal_regras_salvar(sal, '{"sinal_modo": "fixo", "sinal_fixo_cents": 2550}');
  if r #>> '{sinal,sinal_modo}' <> 'fixo' or (r #>> '{sinal,sinal_fixo_cents}')::int <> 2550 then raise exception 'A: o valor fixo não gravou: %', r -> 'sinal'; end if;
  r := public.sinal_regras_salvar(sal, '{"politica_cancelamento": "sem_devolucao"}');
  if r #>> '{sinal,politica}' <> 'sem_devolucao' or r #>> '{sinal,sinal_modo}' <> 'fixo' then raise exception 'A: a política não gravou (ou mexeu no resto): %', r -> 'sinal'; end if;
  begin perform public.sinal_regras_salvar(sal, '{"politica_cancelamento": "qualquer"}'); raise exception 'A: aceitou política inventada';
  exception when others then if sqlerrm not like 'Escolha a política%' then raise; end if; end;
  perform set_config('request.jwt.claim.sub', cli::text, true);
  begin perform public.sinal_regras_salvar(sal, '{"sinal_pct": 99}'); raise exception 'A: quem é de fora gravou';
  exception when others then if sqlerrm not like 'Sem permissão%' then raise; end if; end;
  raise notice 'A o sinal aceita qualquer porcentagem de 1 a 100 e valor fixo a partir de R$ 1,00; "não devolvo" é uma política; só o salão liberado grava';

  -- B: a chave é só da titular, e só depois do termo
  perform set_config('request.jwt.claim.sub', dona::text, true);
  r := public.sinal_chave_preparar(sal);
  if (r ->> 'ok')::boolean or r ->> 'motivo' not like 'Aceite o termo%' then raise exception 'B: preparou sem termo: %', r; end if;
  perform public.sinal_termo_aceitar(sal, '2026-12');
  perform set_config('request.jwt.claim.sub', ajudante::text, true);
  r := public.sinal_chave_preparar(sal);
  if (r ->> 'ok')::boolean or r ->> 'motivo' not like 'Só a titular%' then raise exception 'B: outra admin preparou a chave: %', r; end if;
  if (public.sinal_painel(sal) ->> 'eh_titular')::boolean then raise exception 'B: a admin aparece como titular'; end if;
  begin perform public.sinal_chave_registrar(sal, true); raise exception 'B: outra admin registrou';
  exception when others then if sqlerrm not like 'Só a titular%' then raise; end if; end;
  begin perform public.sinal_chave_troca_pedir(sal, 'quero trocar a chave do salão'); raise exception 'B: outra admin pediu troca';
  exception when others then if sqlerrm not like 'Só a titular%' then raise; end if; end;
  if has_function_privilege('authenticated', 'public.sinal_chave_propor(uuid,text,text,text,text,text,uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.sinal_chave_efetivar(uuid,text)', 'execute')
     or has_function_privilege('anon', 'public.sinal_chave_registrar(uuid,boolean)', 'execute')
     or has_table_privilege('authenticated', 'public.sinal_chave_eventos', 'select') or has_table_privilege('authenticated', 'public.sinal_chave_trocas', 'select')
     or to_regprocedure('public.sinal_chave_guardar(uuid,text,text,text,text,boolean,text)') is not null then
    raise exception 'B: alguma porta da chave ficou aberta'; end if;
  raise notice 'B só a titular da conta mexe na chave, depois do termo; quem está logada não grava o resultado do banco nem lê o histórico';

  -- C: titular de outro CPF: nada fica guardado, só o histórico
  perform set_config('request.jwt.claim.sub', dona::text, true);
  r := public.sinal_chave_preparar(sal);
  if not (r ->> 'ok')::boolean or r ->> 'documento' <> '11144477735' then raise exception 'C: preparar: %', r; end if;
  perform public.sinal_chave_propor(sal, 'EMAIL', 'outra@exemplo.com', 'Outra Pessoa', '***.222.333-**', 'recusada', dona);
  r := public.sinal_painel(sal);
  if r -> 'proposta' <> 'null'::jsonb or r -> 'chave' <> 'null'::jsonb then raise exception 'C: a chave recusada ficou guardada: %', r; end if;
  select count(*) into n from public.sinal_chave_eventos where salon_id = sal and evento = 'recusada' and titular_nome = 'Outra Pessoa';
  if n <> 1 then raise exception 'C: a recusa não foi para o histórico'; end if;
  begin perform public.sinal_chave_registrar(sal, true); raise exception 'C: registrou sem conferir';
  exception when others then if sqlerrm not like 'Confira a chave primeiro%' then raise; end if; end;
  raise notice 'C chave de outro titular: nada é guardado, e a tentativa fica no histórico';

  -- D: conferida pelo banco: ela precisa declarar, dentro de 30 minutos; registrou, travou
  perform public.sinal_chave_propor(sal, 'PHONE', '13999990000', 'Marina Ensaio', '***.444.777-**', 'conferida', dona);
  r := public.sinal_painel(sal);
  if r #>> '{proposta,situacao}' <> 'conferida' or r #>> '{proposta,titular_nome}' <> 'Marina Ensaio' or r -> 'chave' <> 'null'::jsonb then raise exception 'D: a proposta: %', r -> 'proposta'; end if;
  begin perform public.sinal_ativar(sal, true); raise exception 'D: ligou só com a proposta';
  exception when others then if sqlerrm not like 'Cadastre uma chave Pix%' then raise; end if; end;
  begin perform public.sinal_chave_registrar(sal, false); raise exception 'D: registrou sem a declaração';
  exception when others then if sqlerrm not like 'Marque a declaração%' then raise; end if; end;
  update public.sinal_contas set proposta_em = now() - interval '31 minutes' where salon_id = sal;
  if public.sinal_painel(sal) -> 'proposta' <> 'null'::jsonb then raise exception 'D: a proposta vencida ainda aparece'; end if;
  r := public.sinal_chave_registrar(sal, true);
  if not coalesce((r ->> 'venceu')::boolean, false) or r -> 'chave' <> 'null'::jsonb then raise exception 'D: registrou com a conferência vencida: %', r; end if;
  perform public.sinal_chave_propor(sal, 'PHONE', '13999990000', 'Marina Ensaio', '***.444.777-**', 'conferida', dona);
  select count(*) into avisos from public.notifications where user_id = dona and kind = 'chave_pix_registrada';
  r := public.sinal_chave_registrar(sal, true);
  if r #>> '{chave,chave}' <> '13999990000' or not (r #>> '{chave,confere}')::boolean or r #>> '{chave,registrada_em}' is null or r -> 'proposta' <> 'null'::jsonb then raise exception 'D: não registrou: %', r; end if;
  select count(*) - avisos into n from public.notifications where user_id = dona and kind = 'chave_pix_registrada' and body like '%139•••00%';
  if n <> 1 then raise exception 'D: a titular não foi avisada do registro (com a chave escondida)'; end if;
  r := public.sinal_chave_preparar(sal);
  if (r ->> 'ok')::boolean or r ->> 'motivo' not like 'A chave Pix do saque já está registrada%' then raise exception 'D: deixou conferir outra chave depois de registrada: %', r; end if;
  perform public.sinal_chave_propor(sal, 'EMAIL', 'nova@exemplo.com', 'Marina Ensaio', '***.444.777-**', 'conferida', dona);
  begin perform public.sinal_chave_registrar(sal, true); raise exception 'D: trocou a chave sem pedir';
  exception when others then if sqlerrm not like 'A chave Pix do saque já está registrada%' then raise; end if; end;
  perform public.sinal_chave_desistir(sal);
  r := public.sinal_ativar(sal, true);
  if not (r ->> 'no_ar')::boolean then raise exception 'D: com a chave registrada devia ligar'; end if;
  raise notice 'D conferida pelo banco: só registra com a declaração e em até 30 minutos; registrada, não aceita outra; a titular é avisada';

  -- E: o sinal sai com as regras novas (valor fixo; depois 15%)
  r := public.pagamento_preparar(a1, cli);
  if not (r ->> 'ok')::boolean or (r ->> 'valor_cents')::int <> 2550 then raise exception 'E: o fixo de R$ 25,50 não virou o sinal: %', r; end if;
  perform public.sinal_regras_salvar(sal, '{"sinal_modo": "pct", "sinal_pct": 15}');
  r := public.pagamento_preparar(a2, cli);
  if not (r ->> 'ok')::boolean or (r ->> 'valor_cents')::int <> 1500 or (r ->> 'sinal_pct')::int <> 15 then raise exception 'E: 15%% de R$ 100 devia ser R$ 15: %', r; end if;
  if public.pagamento_do_salao(sal) ->> 'politica' <> 'sem_devolucao' then raise exception 'E: a cliente não recebe a política "não devolvo"'; end if;
  raise notice 'E a cobrança segue o que a dona gravou: R$ 25,50 fixo, depois 15%% (R$ 15,00 em R$ 100,00); a cliente recebe a política "não devolvo"';

  -- F: trocar a chave é um pedido à MIMO
  begin perform public.sinal_chave_troca_pedir(sal, 'trocar'); raise exception 'F: aceitou pedido sem motivo';
  exception when others then if sqlerrm not like 'Conte o motivo%' then raise; end if; end;
  r := public.sinal_chave_troca_pedir(sal, 'Mudei de banco e encerrei a conta antiga.');
  if r #>> '{troca,status}' <> 'pedido' or (r ->> 'troca_liberada')::boolean then raise exception 'F: pedido: %', r -> 'troca'; end if;
  begin perform public.sinal_chave_troca_pedir(sal, 'Mais um pedido de troca aqui.'); raise exception 'F: dois pedidos abertos';
  exception when others then if sqlerrm not like 'Já existe um pedido%' then raise; end if; end;
  if (public.sinal_chave_preparar(sal) ->> 'ok')::boolean then raise exception 'F: pedir já liberou a troca'; end if;
  begin perform public.plataforma_sinal_troca_resolver((r #>> '{troca,id}')::uuid, true); raise exception 'F: a dona liberou a própria troca';
  exception when others then if sqlerrm not like 'Só a Plataforma%' then raise; end if; end;
  tr := (r #>> '{troca,id}')::uuid;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  r := public.plataforma_sinal();
  if jsonb_array_length(r -> 'trocas') <> 1 or r #>> '{trocas,0,chave}' <> '13999990000' then raise exception 'F: a Plataforma não vê o pedido: %', r -> 'trocas'; end if;
  begin perform public.plataforma_sinal_troca_resolver(tr, false, '  '); raise exception 'F: recusou sem motivo';
  exception when others then if sqlerrm not like 'Diga o motivo da recusa%' then raise; end if; end;
  perform public.plataforma_sinal_troca_resolver(tr, false, 'Confirme por telefone antes.');
  perform set_config('request.jwt.claim.sub', dona::text, true);
  r := public.sinal_painel(sal);
  if r #>> '{troca,status}' <> 'recusado' or r #>> '{troca,nota}' <> 'Confirme por telefone antes.' or (r ->> 'troca_liberada')::boolean or r #>> '{chave,chave}' <> '13999990000' then raise exception 'F: recusa: %', r; end if;
  if (public.sinal_chave_preparar(sal) ->> 'ok')::boolean then raise exception 'F: recusada e mesmo assim deixa conferir'; end if;
  update public.sinal_chave_trocas set pedido_em = pedido_em - interval '1 hour', resolvido_em = resolvido_em - interval '1 hour' where id = tr;   -- o tempo passou
  r := public.sinal_chave_troca_pedir(sal, 'Mudei de banco e encerrei a conta antiga.');
  tr := (r #>> '{troca,id}')::uuid;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  perform public.plataforma_sinal_troca_resolver(tr, true);
  begin perform public.plataforma_sinal_troca_resolver(tr, false, 'mudei de ideia'); raise exception 'F: resolveu duas vezes';
  exception when others then if sqlerrm not like 'Este pedido já foi resolvido%' then raise; end if; end;
  perform set_config('request.jwt.claim.sub', dona::text, true);
  r := public.sinal_painel(sal);
  if not (r ->> 'troca_liberada')::boolean or r #>> '{troca,status}' <> 'liberado' or not (r ->> 'no_ar')::boolean or r #>> '{chave,chave}' <> '13999990000' then raise exception 'F: liberada: a chave atual devia continuar valendo: %', r; end if;
  if not (public.sinal_chave_preparar(sal) ->> 'ok')::boolean then raise exception 'F: liberada e não deixa conferir a nova'; end if;
  perform public.sinal_chave_propor(sal, 'EMAIL', 'nova@exemplo.com', 'Marina Ensaio', '***.444.777-**', 'conferida', dona);
  r := public.sinal_chave_registrar(sal, true);
  if r #>> '{chave,chave}' <> 'nova@exemplo.com' or (r ->> 'troca_liberada')::boolean or r -> 'troca' <> 'null'::jsonb or not (r ->> 'no_ar')::boolean then raise exception 'F: a chave nova: %', r; end if;
  if (public.sinal_chave_preparar(sal) ->> 'ok')::boolean then raise exception 'F: a troca valeu mais de uma vez'; end if;
  select count(*) into n from public.sinal_chave_eventos where salon_id = sal and evento = 'registrada' and chave = 'nova@exemplo.com' and detalhe like 'no lugar de PHONE 13999990000%';
  if n <> 1 or (select status from public.sinal_chave_trocas where id = tr) <> 'concluido' then raise exception 'F: o histórico da troca'; end if;
  raise notice 'F trocar é um pedido com motivo: a Plataforma libera ou recusa (com motivo); liberada vale para uma chave só, e a antiga segue valendo até lá';

  -- G: o banco não deixou consultar o titular: vai para a conferência da Plataforma
  update public.sinal_contas set chave = null, chave_tipo = null, chave_confere = false, chave_registrada_em = null, ativo = false where salon_id = sal;
  perform public.sinal_chave_propor(sal, 'EVP', '7d9f0335-8dcc-4054-9bf9-0dbd61d36906', null, null, 'analise', dona);
  r := public.sinal_chave_registrar(sal, true);
  if r #>> '{proposta,situacao}' <> 'analise' or r #>> '{proposta,declarada_em}' is null or r -> 'chave' <> 'null'::jsonb then raise exception 'G: análise: %', r; end if;
  r := public.sinal_chave_preparar(sal);
  if (r ->> 'ok')::boolean or r ->> 'motivo' not like 'Sua chave está em conferência%' then raise exception 'G: deixou conferir outra durante a análise: %', r; end if;
  begin perform public.plataforma_sinal_chave_confirmar(sal, true); raise exception 'G: a dona confirmou a própria chave';
  exception when others then if sqlerrm not like 'Só a Plataforma%' then raise; end if; end;
  select count(*) into n from public.notifications where user_id = chefe and kind = 'chave_em_analise';
  if n < 1 then raise exception 'G: a Plataforma não foi avisada'; end if;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  r := public.plataforma_sinal();
  if (select x #>> '{analise,chave}' from jsonb_array_elements(r -> 'saloes') x where x ->> 'id' = sal::text) <> '7d9f0335-8dcc-4054-9bf9-0dbd61d36906'
     or (select x ->> 'documento' from jsonb_array_elements(r -> 'saloes') x where x ->> 'id' = sal::text) <> '11144477735' then raise exception 'G: a Plataforma não vê a chave em análise com o documento do cadastro'; end if;
  perform public.plataforma_sinal_chave_confirmar(sal, false);
  perform set_config('request.jwt.claim.sub', dona::text, true);
  r := public.sinal_painel(sal);
  if r -> 'proposta' <> 'null'::jsonb or r -> 'chave' <> 'null'::jsonb then raise exception 'G: recusada na análise e ficou guardada'; end if;
  perform public.sinal_chave_propor(sal, 'EVP', '7d9f0335-8dcc-4054-9bf9-0dbd61d36906', null, null, 'analise', dona);
  perform public.sinal_chave_registrar(sal, true);
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  perform public.plataforma_sinal_chave_confirmar(sal, true);
  begin perform public.plataforma_sinal_chave_confirmar(sal, true); raise exception 'G: confirmou duas vezes';
  exception when others then if sqlerrm not like 'Este salão não tem chave esperando%' then raise; end if; end;
  perform set_config('request.jwt.claim.sub', dona::text, true);
  r := public.sinal_painel(sal);
  if r #>> '{chave,tipo}' <> 'EVP' or not (r #>> '{chave,confere}')::boolean or r #>> '{chave,registrada_em}' is null then raise exception 'G: confirmada pela Plataforma devia registrar: %', r; end if;
  raise notice 'G sem consulta do banco: a chave espera a Plataforma, que confirma (registra) ou recusa (a dona informa outra)';

  -- H: a Plataforma lê o histórico; quem é de fora não vê nada
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  r := public.plataforma_sinal();
  if jsonb_array_length(r -> 'eventos') < 8 then raise exception 'H: o histórico veio curto: %', jsonb_array_length(r -> 'eventos'); end if;
  perform set_config('request.jwt.claim.sub', cli::text, true);
  if public.plataforma_sinal() is not null then raise exception 'H: a cliente leu a Plataforma'; end if;
  begin perform public.sinal_painel(sal); raise exception 'H: a cliente leu o painel';
  exception when others then if sqlerrm not like 'Sem permissão%' then raise; end if; end;
  raise notice 'H a Plataforma lê o histórico das chaves; quem é de fora não lê nada';
  raise notice 'tudo certo';
end $$;
rollback;
