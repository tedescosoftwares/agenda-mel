-- Ensaio da 402: o sinal por Pix recebido pela MIMO. Dados fictícios, transação desfeita no fim.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_sinal_pix_pela_mimo.sql
begin;
do $$
declare
  sal uuid; outro uuid; dona uuid; chefe uuid; cli uuid; prof uuid; molde public.appointments%rowtype;
  a1 uuid := gen_random_uuid(); a2 uuid := gen_random_uuid(); a3 uuid := gen_random_uuid(); a4 uuid := gen_random_uuid();
  r jsonb; p1 uuid; p2 uuid; p3 uuid; pl uuid; n int; saldo int; sq uuid; t text;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo = 'salao' order by s.created_at limit 1;
  select s.id into outro from public.salons s where s.id <> sal order by s.created_at limit 1;
  select id into cli from public.profiles where role = 'cliente' order by id limit 1;
  select id into chefe from public.profiles where role = 'cliente' order by id offset 1 limit 1;
  select * into molde from public.appointments where salon_id = sal order by created_at desc limit 1;
  if sal is null or outro is null or cli is null or chefe is null or molde.id is null then raise exception 'o ensaio precisa de dois salões, duas clientes e um horário de molde'; end if;
  prof := molde.professional_id;
  update public.profiles set role = 'plataforma' where id = chefe;
  update public.profiles set cpf = '52998224725', full_name = 'Cliente Ensaio' where id = cli;
  update public.salons set cnpj = null, responsavel_cpf = '111.444.777-35', name = 'Studio Ensaio', pagamento_modo = 'obrigatorio', sinal_modo = 'pct', sinal_pct = 30 where id = sal;
  delete from public.sinal_saques; delete from public.sinal_contas;
  update public.sinal_config set taxa_modo = 'pct', taxa_pct = 5, taxa_fixo_cents = 350, saque_tarifa_cents = 200 where id = 1;
  -- quatro horários no futuro, esperando o sinal (sem os gatilhos do cadastro; os do cancelamento voltam depois)
  set local session_replication_role = replica;
  molde.client_id := cli; molde.status := 'aguardando_pagamento'; molde.pago_cents := 0; molde.price_cents := 10000; molde.created_at := now();
  molde.remarcado_para := null; molde.cancelado_por := null;
  molde.id := a1; molde.date := current_date + 40; molde.start_time := '09:07'; molde.end_time := '09:37'; insert into public.appointments select (molde).*;
  molde.id := a2; molde.start_time := '10:07'; molde.end_time := '10:37'; insert into public.appointments select (molde).*;
  molde.id := a3; molde.start_time := '11:07'; molde.end_time := '11:37'; insert into public.appointments select (molde).*;
  set local session_replication_role = origin;

  -- A: sem liberação nada aparece e nada é cobrado, mesmo com o salão pedindo sinal obrigatório
  perform set_config('request.jwt.claim.sub', dona::text, true);
  if public.sinal_modelo_do_salao(sal) is not null or public.pagamento_do_salao(sal) ->> 'modo' <> 'nao' or public.sinal_liberado(sal)
     or (public.sinal_painel(sal) ->> 'liberado')::boolean then raise exception 'A: apareceu sem liberar'; end if;
  r := public.pagamento_preparar(a1, cli);
  if (r ->> 'ok')::boolean then raise exception 'A: gerou pagamento sem liberar: %', r; end if;
  begin perform public.sinal_ativar(sal, true); raise exception 'A: ligou sem liberação';
  exception when others then if sqlerrm not like '%ainda não está liberado%' then raise; end if; end;
  raise notice 'A sem a liberação da Plataforma: a tela não aparece e nenhum sinal é cobrado';

  -- B: a Plataforma libera; a dona precisa do termo e da chave conferida para ligar
  begin perform public.plataforma_sinal_liberar(sal, true); raise exception 'B: a dona se liberou sozinha';
  exception when others then if sqlerrm not like 'Só a Plataforma%' then raise; end if; end;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  perform public.plataforma_sinal_liberar(sal, true);
  perform set_config('request.jwt.claim.sub', dona::text, true);
  if not public.sinal_liberado(sal) or (public.sinal_painel(sal) ->> 'no_ar')::boolean then raise exception 'B: liberado devia aparecer, ainda fora do ar'; end if;
  begin perform public.sinal_ativar(sal, true); raise exception 'B: ligou sem termo';
  exception when others then if sqlerrm not like 'Aceite o termo%' then raise; end if; end;
  perform public.sinal_termo_aceitar(sal, '2026-12');
  begin perform public.sinal_ativar(sal, true); raise exception 'B: ligou sem chave';
  exception when others then if sqlerrm not like 'Cadastre uma chave Pix%' then raise; end if; end;
  r := public.sinal_chave_preparar(sal);
  if not (r ->> 'ok')::boolean or r ->> 'documento' <> '11144477735' then raise exception 'B: preparar a chave: %', r; end if;
  if has_function_privilege('authenticated', 'public.sinal_chave_propor(uuid,text,text,text,text,text,uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.sinal_saldo(uuid)', 'execute') or has_function_privilege('anon', 'public.sinal_painel(uuid)', 'execute') then
    raise exception 'B: a dona consegue gravar a chave direto (ou há função aberta demais)'; end if;
  raise notice 'B só a Plataforma libera; para ligar a dona precisa aceitar o termo e ter a chave conferida';
end $$;

-- a função sinal-pix grava a conferência com a chave de serviço (fora do bloco, como superusuário do ensaio)
do $$
declare
  sal uuid; dona uuid; cli uuid; chefe uuid; outro uuid; r jsonb; p1 uuid; p2 uuid; p3 uuid; pl uuid; n int; saldo int; sq uuid;
  a1 uuid; a2 uuid; a3 uuid; al uuid := gen_random_uuid(); molde public.appointments%rowtype;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.name = 'Studio Ensaio';
  select s.id into outro from public.salons s where s.id <> sal order by s.created_at limit 1;
  select id into cli from public.profiles where full_name = 'Cliente Ensaio';
  select id into chefe from public.profiles where role = 'plataforma' limit 1;
  select id into a1 from public.appointments where client_id = cli and date = current_date + 40 and start_time = '09:07';
  select id into a2 from public.appointments where client_id = cli and date = current_date + 40 and start_time = '10:07';
  select id into a3 from public.appointments where client_id = cli and date = current_date + 40 and start_time = '11:07';

  -- C: chave de outra pessoa não liga; chave no mesmo CPF liga
  perform public.sinal_chave_propor(sal, 'EMAIL', 'outra@exemplo.com', 'Outra Pessoa', '***.222.333-**', 'recusada', dona);
  perform set_config('request.jwt.claim.sub', dona::text, true);
  begin perform public.sinal_ativar(sal, true); raise exception 'C: ligou com chave de outra pessoa';
  exception when others then if sqlerrm not like 'Cadastre uma chave Pix%' then raise; end if; end;
  -- desde a 403: o banco conferiu o titular, a dona declara e registra
  perform public.sinal_chave_propor(sal, 'CPF', '11144477735', 'Marina Ensaio', '***.444.777-**', 'conferida', dona);
  perform public.sinal_chave_registrar(sal, true);
  r := public.sinal_ativar(sal, true);
  if not (r ->> 'no_ar')::boolean or public.sinal_modelo_do_salao(sal) <> 'mimo' then raise exception 'C: não ligou: %', r; end if;
  r := public.pagamento_do_salao(sal);
  if r ->> 'modo' <> 'obrigatorio' or r ->> 'modelo' <> 'mimo' then raise exception 'C: a cliente não vê o sinal: %', r; end if;
  raise notice 'C chave de outro titular não liga; chave no CPF do cadastro liga, e a cliente passa a ver o sinal';

  -- D: o pagamento nasce neste modelo com a taxa que vale na hora; mudar a taxa não mexe no que já foi gerado
  r := public.pagamento_preparar(a1, cli);
  if not (r ->> 'ok')::boolean or r ->> 'modelo' <> 'mimo' or (r ->> 'valor_cents')::int <> 3000 then raise exception 'D: preparar: %', r; end if;
  p1 := (r ->> 'pagamento_id')::uuid;
  if (select modelo || '/' || mimo_cents from public.pagamentos where id = p1) <> 'mimo/150' then raise exception 'D: taxa de 5%% de R$ 30 devia ser R$ 1,50'; end if;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  perform public.plataforma_sinal_config_salvar('{"taxa_modo":"fixo","taxa_fixo_cents":350}'::jsonb);
  r := public.pagamento_preparar(a2, cli); p2 := (r ->> 'pagamento_id')::uuid;
  if (select mimo_cents from public.pagamentos where id = p2) <> 350 or (select mimo_cents from public.pagamentos where id = p1) <> 150 then raise exception 'D: a troca de taxa mexeu no que não devia'; end if;
  r := public.pagamento_preparar(a3, cli); p3 := (r ->> 'pagamento_id')::uuid;
  raise notice 'D o pagamento grava a taxa da hora (5%% = R$ 1,50; depois fixo de R$ 3,50); mudar a taxa não altera os anteriores';

  -- E: pagou: vira saldo do salão = recebido, menos a tarifa do Pix, menos a taxa da MIMO
  perform public.confirmar_pagamento(p1, 'pay_ensaio_1', 2801, now());   -- R$ 30,00, o Asaas ficou com R$ 1,99
  perform public.confirmar_pagamento(p2, 'pay_ensaio_2', 2801, now());
  saldo := public.sinal_saldo(sal);
  if saldo <> (2801 - 150) + (2801 - 350) then raise exception 'E: saldo %, esperava 5102', saldo; end if;
  if (select status from public.appointments where id = a1) not in ('pendente', 'confirmado') or (select pago_cents from public.appointments where id = a1) <> 3000 then raise exception 'E: o horário não andou'; end if;
  raise notice 'E pagou: o horário anda e o saldo do salão é o recebido menos a tarifa do Pix e a taxa da MIMO (R$ 51,02)';

  -- F: saque: tudo de uma vez, com a tarifa descontada; recusado volta para o saldo (419: sem limite por dia)
  perform set_config('request.jwt.claim.sub', dona::text, true);
  r := public.sinal_saque_pedir(sal);
  select id into sq from public.sinal_saques where salon_id = sal;
  if (select valor_cents || '/' || tarifa_cents || '/' || liquido_cents || '/' || status || '/' || chave from public.sinal_saques where id = sq) <> '5102/200/4902/solicitado/11144477735' then
    raise exception 'F: saque: %', (select to_jsonb(q) from public.sinal_saques q where id = sq); end if;
  if public.sinal_saldo(sal) <> 0 or (r ->> 'pode_sacar')::boolean then raise exception 'F: o saldo não zerou'; end if;
  begin perform public.sinal_saque_pedir(sal); raise exception 'F: dois saques no mesmo dia';
  exception when others then if sqlerrm not like 'O saldo precisa ser maior que a tarifa do saque%' then raise; end if; end;   -- 419: sem limite por dia; quem barra é o saldo, que o saque pedido já levou
  begin perform public.sinal_saque_resolver(sq, 'pago'); raise exception 'F: a dona deu baixa no próprio saque';
  exception when others then if sqlerrm not like 'Só a Plataforma%' then raise; end if; end;
  if (select count(*) from public.notifications where user_id = chefe and kind = 'saque_pedido') <> 1 then raise exception 'F: a equipe não foi avisada do saque'; end if;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  perform public.sinal_saque_resolver(sq, 'recusado', null, null, 'chave digitada errada');
  if public.sinal_saldo(sal) <> 5102 then raise exception 'F: recusado não voltou para o saldo'; end if;
  perform set_config('request.jwt.claim.sub', dona::text, true);
  perform public.sinal_saque_pedir(sal);   -- o recusado devolveu o saldo: dá para pedir de novo
  select id into sq from public.sinal_saques where salon_id = sal and status = 'solicitado';
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  -- dois cliques em "enviar" não viram duas transferências: só o primeiro pega a vez; se o Asaas recusar, a vez volta
  if not public.sinal_saque_travar(sq) or public.sinal_saque_travar(sq) then raise exception 'F: a trava do envio não segurou o segundo clique'; end if;
  perform public.sinal_saque_resolver(sq, 'solicitado', null, 'o Asaas recusou');
  if (select erro from public.sinal_saques where id = sq) <> 'o Asaas recusou' or not public.sinal_saque_travar(sq) then raise exception 'F: depois da recusa do Asaas devia dar para tentar de novo'; end if;
  perform public.sinal_saque_resolver(sq, 'aguardando_aprovacao', 'tra_ensaio_1');
  -- 420: só conclui quem conferiu no Asaas (chave de serviço)
  perform set_config('request.jwt.claim.sub', '', true); perform set_config('request.jwt.claim.role', 'service_role', true);
  perform public.sinal_saque_resolver(sq, 'pago');
  r := public.sinal_saque_resolver(sq, 'falhou', null, 'tarde demais');
  perform set_config('request.jwt.claim.role', '', true); perform set_config('request.jwt.claim.sub', chefe::text, true);
  if not (r ->> 'repetido')::boolean or (select status || '/' || transfer_id from public.sinal_saques where id = sq) <> 'pago/tra_ensaio_1' then raise exception 'F: saque pago mudou depois'; end if;
  if (select count(*) from public.notifications where user_id = dona and kind = 'saque_pago') <> 1 or (select count(*) from public.notifications where user_id = dona and kind = 'saque_recusado') <> 1 then
    raise exception 'F: a dona não foi avisada'; end if;
  raise notice 'F saque: leva o saldo todo, tarifa descontada; recusado volta ao saldo; pago avisa a dona e não muda mais';

  -- G: a cliente cancela um horário com sinal pago: a MIMO não devolve; os dois são avisados; o saldo fica
  perform public.confirmar_pagamento(p3, 'pay_ensaio_3', 2801, now());
  saldo := public.sinal_saldo(sal);
  update public.appointments set status = 'cancelado', cancelado_por = 'cliente' where id = a3;
  if (select status from public.pagamentos where id = p3) <> 'pago' or (select devolucao_com_salao_em from public.pagamentos where id = p3) is null then
    raise exception 'G: o pagamento virou % (devia continuar pago, com a devolução marcada para o salão)', (select status from public.pagamentos where id = p3); end if;
  if public.sinal_saldo(sal) <> saldo then raise exception 'G: o saldo mudou no cancelamento'; end if;
  if (select count(*) from public.notifications where user_id = cli and kind = 'sinal_com_o_salao') <> 1 or (select count(*) from public.notifications where user_id = dona and kind = 'sinal_cancelado') <> 1
     or exists (select 1 from public.notifications where user_id = cli and kind in ('estorno_a_caminho', 'sinal_em_credito') and created_at >= now()) then raise exception 'G: avisos errados'; end if;
  if (select body from public.notifications where user_id = cli and kind = 'sinal_com_o_salao') not like '%combinada direto com Studio Ensaio%' then raise exception 'G: o aviso da cliente não diz com quem tratar'; end if;
  raise notice 'G cancelou com sinal pago: nada é devolvido pela MIMO, a cliente e o salão são avisados, o saldo continua';

  -- H: a MIMO devolveu um Pix no Asaas (contestação): o pagamento vira estornado e sai do saldo, que pode ficar negativo
  update public.pagamentos set status = 'estornado', estornado_em = now() where id = p1;
  if public.sinal_saldo(sal) <> saldo - (2801 - 150) then raise exception 'H: o estorno não saiu do saldo'; end if;
  raise notice 'H Pix devolvido pela MIMO (contestação) sai do saldo do salão';

  -- I: salão do Pix antigo (subconta) continua igual: cancelar devolve automático
  select * into molde from public.appointments where id = a3;
  set local session_replication_role = replica;
  molde.id := al; molde.salon_id := outro; molde.status := 'confirmado'; molde.pago_cents := 2000; molde.start_time := '13:07'; molde.end_time := '13:37'; molde.cancelado_por := null;
  molde.professional_id := coalesce((select id from public.professionals where salon_id = outro limit 1), molde.professional_id);
  insert into public.appointments select (molde).*;
  insert into public.contas_de_recebimento (salon_id, conta_id) values (outro, 'acc_ensaio') on conflict (salon_id) do update set conta_id = 'acc_ensaio';
  insert into public.pagamentos (appointment_id, salon_id, client_id, valor_cents, total_cents, sinal_pct, status, pago_em, liquido_cents) values (al, outro, cli, 2000, 10000, 20, 'pago', now(), 1801) returning id into pl;
  set local session_replication_role = origin;
  if (select modelo from public.pagamentos where id = pl) <> 'subconta' or public.sinal_modelo_do_salao(outro) <> 'subconta' then raise exception 'I: o salão antigo mudou de modelo'; end if;
  update public.appointments set status = 'cancelado', cancelado_por = 'cliente' where id = al;
  if (select status from public.pagamentos where id = pl) <> 'estorno_pendente' or (select devolucao_com_salao_em from public.pagamentos where id = pl) is not null then
    raise exception 'I: o Pix antigo devia devolver automático, ficou %', (select status from public.pagamentos where id = pl); end if;
  raise notice 'I o Pix antigo (subconta) não mudou: cancelar com antecedência continua devolvendo automático';

  -- J: a Plataforma tira a liberação: a tela some e nenhum sinal novo é cobrado; o saldo e o saque continuam
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  r := public.plataforma_sinal();
  if (select count(*) from jsonb_array_elements(r -> 'saloes') x where (x ->> 'liberado')::boolean) <> 1 or jsonb_array_length(r -> 'saques') <> 2 then raise exception 'J: painel da Plataforma: %', r; end if;
  perform public.plataforma_sinal_liberar(sal, false);
  if public.sinal_modelo_do_salao(sal) is not null or public.pagamento_do_salao(sal) ->> 'modo' <> 'nao' then raise exception 'J: continuou no ar'; end if;
  perform set_config('request.jwt.claim.sub', dona::text, true);
  if public.sinal_liberado(sal) then raise exception 'J: a tela continuou aparecendo'; end if;
  if public.sinal_saldo(sal) <> saldo - (2801 - 150) then raise exception 'J: o saldo sumiu'; end if;
  -- K: quem não é do salão nem da Plataforma não vê nada
  perform set_config('request.jwt.claim.sub', cli::text, true);
  if public.plataforma_sinal() is not null then raise exception 'K: a cliente leu o painel da Plataforma'; end if;
  begin perform public.sinal_painel(sal); raise exception 'K: a cliente leu o painel do salão';
  exception when others then if sqlerrm not like 'Sem permissão%' then raise; end if; end;
  begin perform public.sinal_saque_pedir(sal); raise exception 'K: a cliente pediu saque';
  exception when others then if sqlerrm not like 'Sem permissão%' then raise; end if; end;
  if has_table_privilege('authenticated', 'public.sinal_saques', 'select') or has_table_privilege('authenticated', 'public.sinal_contas', 'select') or has_table_privilege('authenticated', 'public.sinal_config', 'select') then raise exception 'K: tabelas abertas'; end if;
  raise notice 'J tirar a liberação esconde tudo e para os sinais novos, sem mexer no saldo · K quem é de fora não vê nem pede nada';
  raise notice 'tudo certo';
end $$;
rollback;
