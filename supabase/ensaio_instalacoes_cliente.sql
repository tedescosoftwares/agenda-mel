-- Ensaio da 396: quem instalou o app da cliente. Dados fictícios, dentro de uma transação desfeita no fim.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_instalacoes_cliente.sql
begin;
do $$
declare
  c1 uuid; c2 uuid; prof uuid; chefe uuid;
  quando timestamptz; d jsonb; antes text[]; r boolean;
begin
  select id into c1 from public.profiles where role = 'cliente' order by id limit 1;
  select id into c2 from public.profiles where role = 'cliente' order by id offset 1 limit 1;
  select id into prof from public.profiles where role = 'profissional' order by id limit 1;
  if c1 is null or c2 is null or prof is null then raise exception 'o ensaio precisa de duas clientes e uma profissional no banco'; end if;
  delete from public.instalacoes_cliente where user_id in (c1, c2, prof);

  -- A: sem login não anota
  perform set_config('request.jwt.claim.sub', '', true);
  if public.registrar_instalacao_cliente('android', 'standalone') then raise exception 'A: anotou sem login'; end if;
  raise notice 'A sem login não anota';

  -- B: a cliente abre o app pelo ícone: anota uma vez; abrir de novo não muda a data nem duplica
  perform set_config('request.jwt.claim.sub', c1::text, true);
  if not public.registrar_instalacao_cliente('android', 'standalone') then raise exception 'B: não anotou a cliente'; end if;
  select identificada_em into quando from public.instalacoes_cliente where user_id = c1 and sistema = 'android';
  if not public.registrar_instalacao_cliente('android', 'appinstalled') then raise exception 'B: a segunda vez devolveu falso'; end if;
  if (select count(*) from public.instalacoes_cliente where user_id = c1) <> 1 then raise exception 'B: duplicou'; end if;
  if (select identificada_em from public.instalacoes_cliente where user_id = c1) <> quando
     or (select evidencia from public.instalacoes_cliente where user_id = c1) <> 'standalone' then raise exception 'B: a primeira evidência foi trocada'; end if;
  raise notice 'B a cliente é anotada uma vez; abrir de novo não duplica nem muda a data';

  -- C: outro aparelho (iPhone) vira outra linha
  if not public.registrar_instalacao_cliente('ios', 'standalone') then raise exception 'C: não anotou o iPhone'; end if;
  if (select count(*) from public.instalacoes_cliente where user_id = c1) <> 2 then raise exception 'C: esperava 2 sistemas'; end if;
  raise notice 'C outro sistema vira outra linha';

  -- D: valores estranhos não entram
  if public.registrar_instalacao_cliente('windows', 'standalone') or public.registrar_instalacao_cliente('android', 'palpite')
     or public.registrar_instalacao_cliente(null, 'standalone') or public.registrar_instalacao_cliente('android', null) then raise exception 'D: aceitou valor inválido'; end if;
  if (select count(*) from public.instalacoes_cliente where user_id = c1) <> 2 then raise exception 'D: gravou valor inválido'; end if;
  raise notice 'D sistema ou evidência desconhecidos não entram';

  -- E: profissional não entra aqui (a instalação dela é a do MIMO Pro)
  perform set_config('request.jwt.claim.sub', prof::text, true);
  if public.registrar_instalacao_cliente('android', 'standalone') then raise exception 'E: anotou profissional como cliente'; end if;
  if exists (select 1 from public.instalacoes_cliente where user_id = prof) then raise exception 'E: gravou profissional'; end if;
  raise notice 'E profissional não é anotada como cliente';

  -- F: ninguém lê a tabela direto (só a Plataforma, pela função)
  if has_table_privilege('authenticated', 'public.instalacoes_cliente', 'select') or has_table_privilege('anon', 'public.instalacoes_cliente', 'select')
     or has_table_privilege('authenticated', 'public.instalacoes_cliente', 'insert') then raise exception 'F: a tabela está aberta'; end if;
  if has_function_privilege('anon', 'public.registrar_instalacao_cliente(text,text)', 'execute') then raise exception 'F: anônimo pode chamar'; end if;
  perform set_config('request.jwt.claim.sub', c1::text, true);
  if public.plataforma_pessoas_detalhes(array[c1]) is not null then raise exception 'F: cliente leu os detalhes da Plataforma'; end if;
  raise notice 'F a tabela é fechada e só a Plataforma lê';

  -- G: a tela Pessoas recebe a lista: cliente com app, cliente sem app e profissional
  select id into chefe from public.profiles where role = 'plataforma' limit 1;
  if chefe is null then
    chefe := prof;
    update public.profiles set role = 'plataforma' where id = prof;
  end if;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  d := public.plataforma_pessoas_detalhes(array[c1, c2, (select id from public.profiles where role = 'admin' limit 1)]);
  if d is null then raise exception 'G: a Plataforma não leu'; end if;
  if d -> c1::text -> 'sistemas_cliente' <> '["android", "ios"]'::jsonb then raise exception 'G: cliente com app veio %', d -> c1::text -> 'sistemas_cliente'; end if;
  if d -> c2::text -> 'sistemas_cliente' <> '[]'::jsonb then raise exception 'G: cliente sem app veio %', d -> c2::text -> 'sistemas_cliente'; end if;
  if jsonb_typeof(d -> c1::text -> 'sistemas') <> 'null' then raise exception 'G: cliente ganhou instalação do Pro'; end if;
  select array_agg(k order by k) into antes from jsonb_object_keys(d -> c1::text) k;
  if antes <> array['destinos','email','id','nome','papel','push_aparelhos','push_legado','push_pro_confirmado','sistemas','sistemas_cliente','telefone'] then
    raise exception 'G: os campos mudaram: %', antes; end if;
  if exists (select 1 from jsonb_each(d) e where e.value ->> 'papel' <> 'cliente' and jsonb_typeof(e.value -> 'sistemas_cliente') <> 'null') then
    raise exception 'G: quem não é cliente veio com sistemas_cliente'; end if;
  raise notice 'G Pessoas recebe: com app (android, ios), sem app ([]) e nulo para quem não é cliente; os outros campos continuam';
  raise notice 'tudo certo';
end $$;
rollback;
