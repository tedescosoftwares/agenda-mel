-- Ensaio da 447: a trava de acesso do salão. Usa um salão do banco de teste, numa transação desfeita.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_trava_de_acesso_do_salao.sql
begin;
do $$
declare
  plat uuid := gen_random_uuid(); sal uuid; dona uuid; svc uuid; prof uuid; ag uuid; cli uuid; fora uuid := gen_random_uuid();
  r jsonb; antes text; n integer; recusas integer := 0;
begin
  set local session_replication_role = replica;
  insert into public.profiles (id, role, full_name) values (plat, 'plataforma', 'Equipe Ensaio');
  set local session_replication_role = origin;
  -- um salão com dona, serviço, profissional e um horário marcado por uma cliente
  select a.salon_id, s.owner_id, a.id, a.client_id, a.professional_id into sal, dona, ag, cli, prof
    from public.appointments a join public.salons s on s.id = a.salon_id
   where s.owner_id is not null and a.client_id is not null and a.client_id <> s.owner_id and s.tipo <> 'autonoma' limit 1;
  if sal is null then raise exception 'o banco de teste não tem salão com horário marcado (rode o povoar.sql)'; end if;
  select id into svc from public.services where salon_id = sal limit 1;
  antes := public.acesso_do_salao_real(sal) ->> 'fase';

  -- A: só a Plataforma trava; a dona passa a ver travado e fase leitura; quem é de fora vê só leitura; a cobrança vê a fase de verdade
  perform set_config('request.jwt.claim.sub', dona::text, true);
  begin perform public.plataforma_salao_travar(sal, 'x'); raise exception 'A a dona travou o próprio salão'; exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub', plat::text, true);
  r := public.plataforma_salao_travar(sal, 'Mensalidade de novembro em aberto.');
  if not (r ->> 'ok')::boolean then raise exception 'A travar: %', r; end if;
  perform set_config('request.jwt.claim.sub', dona::text, true);
  r := public.acesso_do_salao(sal);
  if r ->> 'fase' <> 'leitura' or not (r ->> 'travado')::boolean or r ->> 'travado_recado' not like 'Mensalidade%' or r ->> 'fase_real' <> antes then raise exception 'A acesso da dona: %', r; end if;
  perform set_config('request.jwt.claim.sub', fora::text, true);
  r := public.acesso_do_salao(sal);
  if r ->> 'fase' <> 'leitura' or r ? 'travado' or r ? 'travado_recado' or r ? 'fase_real' then raise exception 'A quem é de fora viu o motivo: %', r; end if;
  if public.fase_de_cobranca(sal) is distinct from (select case antes when 'leitura' then 'vencido' when 'bloqueado' then 'pausado' when 'ativa' then 'em_dia' else antes end) and (select situacao from public.assinaturas where salon_id = sal) is distinct from 'cancelada' then
    raise exception 'A a fila de cobrança mudou de fase com a trava: % (antes %)', public.fase_de_cobranca(sal), antes;
  end if;
  raise notice 'A só a Plataforma trava; a dona vê travado, quem é de fora vê só que não recebe agendamento, a cobrança segue na fase de verdade';

  -- B: a dona não altera nada do trabalho do salão
  perform set_config('request.jwt.claim.sub', dona::text, true);
  begin update public.services set name = name || ' x' where id = svc; exception when raise_exception then if sqlerrm like 'MIMO_TRAVADO:%' then recusas := recusas + 1; else raise; end if; end;
  begin update public.salons set name = name || ' x' where id = sal; exception when raise_exception then if sqlerrm like 'MIMO_TRAVADO:%' then recusas := recusas + 1; else raise; end if; end;
  begin update public.appointments set notes = 'x' where id = ag; exception when raise_exception then if sqlerrm like 'MIMO_TRAVADO:%' then recusas := recusas + 1; else raise; end if; end;
  begin delete from public.salao_clientes where salon_id = sal; exception when raise_exception then if sqlerrm like 'MIMO_TRAVADO:%' then recusas := recusas + 1; else raise; end if; end;
  begin update public.professionals set name = name where id = prof; exception when raise_exception then if sqlerrm like 'MIMO_TRAVADO:%' then recusas := recusas + 1; else raise; end if; end;
  begin insert into public.professional_blocks (professional_id, kind, date, all_day) values (prof, 'data', current_date + 3, true); exception when raise_exception then if sqlerrm like 'MIMO_TRAVADO:%' then recusas := recusas + 1; else raise; end if; end;
  select count(*) into n from public.salao_clientes where salon_id = sal;
  if recusas < 5 + (case when n > 0 then 1 else 0 end) then raise exception 'B só % alterações foram recusadas (clientes na ficha: %)', recusas, n; end if;
  raise notice 'B serviço, cadastro do salão, horário, profissional e bloqueio de agenda (e a ficha das clientes, quando há): tudo recusado para a dona (% recusas)', recusas;

  -- C: o que continua funcionando
  update public.salons set primeiros_passos = primeiros_passos where id = sal;          -- colunas que não são cadastro: passam
  update public.salons set cnpj = cnpj where id = sal;                                   -- os dados de quem paga também
  perform set_config('request.jwt.claim.sub', cli::text, true);
  update public.appointments set notes = notes where id = ag;                            -- a cliente mexe no horário dela (cancelar, por exemplo)
  begin
    insert into public.appointments (salon_id, professional_id, client_id, service_id, date, start_time, end_time)
    values (sal, prof, cli, svc, current_date + 9, '10:00', '10:30');
    raise exception 'C a cliente marcou horário novo num salão travado';
  exception when raise_exception then if sqlerrm like 'C a cliente%' then raise; end if;   -- recusado pelo modo leitura: é o esperado
            when others then null;                                                          -- outra regra da agenda recusou antes: também não marcou
  end;
  perform set_config('request.jwt.claim.sub', '', true);
  update public.services set name = name where id = svc;                                 -- o que roda sozinho (sem usuária) passa
  perform set_config('request.jwt.claim.sub', plat::text, true);
  update public.services set name = name where id = svc;                                 -- a Plataforma também
  raise notice 'C seguem funcionando: assinatura e dados de pagamento, a cliente no horário dela, o que roda sozinho e a Plataforma; horário novo não entra';

  -- D: destravar devolve tudo; o histórico guarda quem fez o quê
  r := public.plataforma_travas(sal);
  if not exists (select 1 from jsonb_array_elements(r -> 'travados') t where t ->> 'salon_id' = sal::text and t ->> 'por' = 'Equipe Ensaio') or r #>> '{historico,0,acao}' <> 'travou' then raise exception 'D lista: %', r; end if;
  r := public.plataforma_salao_destravar(sal);
  if not (r ->> 'ok')::boolean then raise exception 'D destravar: %', r; end if;
  if (public.plataforma_salao_destravar(sal) ->> 'ok')::boolean then raise exception 'D destravou duas vezes'; end if;
  perform set_config('request.jwt.claim.sub', dona::text, true);
  update public.services set name = name where id = svc;
  r := public.acesso_do_salao(sal);
  if r ? 'travado' or r ->> 'fase' <> antes then raise exception 'D o acesso não voltou: %', r; end if;
  if (select count(*) from public.salao_travas where salon_id = sal) <> 2 then raise exception 'D histórico'; end if;
  raise notice 'D destravou: a dona volta a alterar, a fase volta a ser a de antes (%), e o histórico guarda as duas ações', antes;

  raise notice 'tudo certo';
end $$;
rollback;
