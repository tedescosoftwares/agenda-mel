-- Ensaio da 445: o aviso em tela cheia e a origem do clique do anúncio. Dados fictícios, transação desfeita.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_avisos_e_origem_do_clique_do_anuncio.sql
begin;
do $$
declare plat uuid := gen_random_uuid(); a1 uuid; x jsonb; n integer;
  ua text := 'Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile Safari/537.36';
begin
  set local session_replication_role = replica;
  insert into public.profiles (id, role, full_name) values (plat, 'plataforma', 'Equipe Ensaio');
  set local session_replication_role = origin;
  perform set_config('request.jwt.claim.sub', plat::text, true);
  a1 := (public.plataforma_guia_anuncio_salvar(null, '{"anunciante":"Marca Ensaio","titulo":"Esmaltes novos","link":"https://exemplo.com/esmaltes"}') ->> 'id')::uuid;
  if a1 is null then raise exception 'não cadastrou o anúncio'; end if;
  if to_regprocedure('public.guia_anuncio_contar(uuid,text,text)') is not null then raise exception 'sobrou a função antiga: a API não saberia qual chamar'; end if;
  if not has_function_privilege('anon', 'public.guia_anuncio_contar(uuid,text,text,text)', 'execute') then raise exception 'o público não consegue contar'; end if;

  -- A: a primeira pessoa vê o anúncio no alto, vê o aviso antes de chamar o salão e clica no aviso
  perform set_config('request.headers', format('{"user-agent":"%s","cf-connecting-ip":"203.0.113.10"}', ua), true);
  perform public.guia_anuncio_contar(a1, 'visto', '/saloes/cidade-ensaio/salao-ensaio', 'alto');
  perform public.guia_anuncio_contar(a1, 'aviso', '/saloes/cidade-ensaio/salao-ensaio', 'aviso_contato');
  perform public.guia_anuncio_contar(a1, 'clique', '/saloes/cidade-ensaio/salao-ensaio', 'aviso_contato');
  perform public.guia_anuncio_contar(a1, 'clique', '/saloes/cidade-ensaio/salao-ensaio', 'tira');   -- o segundo clique do dia não troca a origem
  select count(*) into n from public.guia_anuncios_vistos where anuncio_id = a1;
  if n <> 1 or (select viu_aviso::text || '|' || clicou::text || '|' || clique_origem from public.guia_anuncios_vistos where anuncio_id = a1) <> 'true|true|aviso_contato' then raise exception 'A: %', (select to_jsonb(v) from public.guia_anuncios_vistos v where anuncio_id = a1); end if;
  raise notice 'A viu, viu o aviso e clicou no aviso: uma linha só, com a origem do primeiro clique';

  -- B: a segunda clica na tira presa, sem ter visto aviso; a terceira vê o aviso da saída e clica com origem inventada
  perform set_config('request.headers', format('{"user-agent":"%s","cf-connecting-ip":"198.51.100.7"}', ua), true);
  perform public.guia_anuncio_contar(a1, 'clique', '/saloes/cidade-ensaio', 'tira');
  perform set_config('request.headers', format('{"user-agent":"%s","cf-connecting-ip":"192.0.2.44"}', ua), true);
  perform public.guia_anuncio_contar(a1, 'aviso', '/saloes/cidade-ensaio/salao-ensaio', 'aviso_saida');
  perform public.guia_anuncio_contar(a1, 'clique', '/saloes/cidade-ensaio', 'origem-inventada');   -- conta o clique, sem origem
  if (select count(*) from public.guia_anuncios_vistos where anuncio_id = a1) <> 3 then raise exception 'B: linhas'; end if;
  if exists (select 1 from public.guia_anuncios_vistos where anuncio_id = a1 and clique_origem = 'origem-inventada')
     or (select count(*) from public.guia_anuncios_vistos where anuncio_id = a1 and clicou and clique_origem is null) <> 1 then raise exception 'B: origem inventada foi gravada'; end if;
  -- quem chama sem a origem continua contando, e tipo inventado continua de fora
  perform set_config('request.headers', format('{"user-agent":"%s","cf-connecting-ip":"192.0.2.99"}', ua), true);
  perform public.guia_anuncio_contar(a1, 'visto', '/saloes/cidade-ensaio');
  perform public.guia_anuncio_contar(a1, 'qualquer', '/saloes/cidade-ensaio', 'tira');
  if (select count(*) from public.guia_anuncios_vistos where anuncio_id = a1) <> 4 or (select count(*) from public.guia_anuncios_vistos where anuncio_id = a1 and clicou) <> 3 then raise exception 'B: a chamada sem origem'; end if;
  raise notice 'B origem só das conhecidas; a chamada sem origem segue contando';

  -- C: a Plataforma vê os números do aviso e da tira
  select y into x from jsonb_array_elements(public.plataforma_guia_anuncios()) y where y ->> 'id' = a1::text;
  if (x ->> 'vistas')::int <> 4 or (x ->> 'cliques')::int <> 3 or (x ->> 'avisos')::int <> 2 or (x ->> 'cliques_aviso')::int <> 1 or (x ->> 'cliques_tira')::int <> 1 then raise exception 'C: %', x; end if;
  raise notice 'C a Plataforma separa quantos viram o aviso, quantos clicaram nele e quantos clicaram na tira';

  raise notice 'tudo certo';
end $$;
rollback;
