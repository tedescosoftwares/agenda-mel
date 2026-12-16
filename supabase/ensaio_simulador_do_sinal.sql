-- Ensaio da 405: a tarifa do Pix de referência (para o simulador do salão). Dados fictícios, transação desfeita no fim.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_simulador_do_sinal.sql
begin;
do $$
declare sal uuid; dona uuid; chefe uuid; r jsonb;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo = 'salao' order by s.created_at limit 1;
  select id into chefe from public.profiles where role = 'cliente' and id <> dona order by id limit 1;
  if sal is null or chefe is null then raise exception 'o ensaio precisa de um salão com dona e de mais uma conta'; end if;
  update public.profiles set role = 'plataforma' where id = chefe;
  delete from public.sinal_saques; delete from public.sinal_chave_trocas; delete from public.sinal_chave_eventos; delete from public.sinal_contas;
  update public.sinal_config set pix_tarifa_cents = 199 where id = 1;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  perform public.plataforma_sinal_liberar(sal, true);
  if (public.plataforma_sinal() #>> '{config,pix_tarifa_cents}')::int <> 199 then raise exception 'A: a Plataforma não vê a tarifa do Pix'; end if;
  perform set_config('request.jwt.claim.sub', dona::text, true);
  r := public.sinal_painel(sal);
  if (r ->> 'pix_tarifa_cents')::int <> 199 or (r ->> 'saque_tarifa_cents') is null then raise exception 'A: o salão não recebe a tarifa do Pix: %', r; end if;
  begin perform public.plataforma_sinal_config_salvar('{"taxa_modo": "pct", "pix_tarifa_cents": 1}'); raise exception 'A: a dona mudou a tarifa';
  exception when others then if sqlerrm not like 'Só a Plataforma%' then raise; end if; end;
  raise notice 'A o salão e a Plataforma leem a tarifa do Pix de referência (R$ 1,99); só a Plataforma muda';
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  r := public.plataforma_sinal_config_salvar('{"taxa_modo": "pct", "taxa_pct": 5, "pix_tarifa_cents": 159}');
  if (r #>> '{config,pix_tarifa_cents}')::int <> 159 then raise exception 'B: não gravou: %', r -> 'config'; end if;
  r := public.plataforma_sinal_config_salvar('{"taxa_modo": "fixo"}');
  if (r #>> '{config,pix_tarifa_cents}')::int <> 159 then raise exception 'B: salvar sem o campo apagou a tarifa'; end if;
  begin perform public.plataforma_sinal_config_salvar('{"taxa_modo": "pct", "pix_tarifa_cents": -5}'); raise exception 'B: aceitou tarifa negativa';
  exception when others then if sqlerrm not like 'A tarifa do Pix vai de%' then raise; end if; end;
  perform set_config('request.jwt.claim.sub', dona::text, true);
  if (public.sinal_painel(sal) ->> 'pix_tarifa_cents')::int <> 159 then raise exception 'B: o salão não viu a tarifa nova'; end if;
  raise notice 'B a Plataforma ajusta a tarifa de referência (R$ 1,59) e o salão passa a simular com ela; valor negativo é recusado';
  raise notice 'tudo certo';
end $$;
rollback;
