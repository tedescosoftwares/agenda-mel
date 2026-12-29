-- Ensaio da 444: o espaço publicitário do guia. Dados fictícios, transação desfeita.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_publicidade_no_guia.sql
begin;
do $$
declare dona uuid; plat uuid := gen_random_uuid(); r jsonb; a1 uuid; a2 uuid; a3 uuid; a4 uuid; n integer;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;   -- o dia do anúncio é o de São Paulo, não o do relógio do banco
  base jsonb := '{"anunciante":"Marca Ensaio","titulo":"Esmaltes novos","texto":"Coleção de verão","link":"https://exemplo.com/esmaltes","botao":"Ver coleção"}';
begin
  select s.owner_id into dona from public.salons s where s.owner_id is not null order by s.created_at limit 1;
  set local session_replication_role = replica;
  insert into public.profiles (id, role, full_name) values (plat, 'plataforma', 'Equipe Ensaio');
  insert into public.guia_lugares (cidade, cidade_slug, slug, nome) values ('Cidade Ensaio', 'cidade-ensaio', 'salao-ensaio', 'Salão Ensaio'), ('Outra Ensaio', 'outra-ensaio', 'salao-dois', 'Salão Dois');
  set local session_replication_role = origin;

  -- A: quem não é da plataforma não cadastra nem vê os números; o público só chama as duas funções dele
  perform set_config('request.jwt.claim.sub', dona::text, true);
  begin perform public.plataforma_guia_anuncio_salvar(null, base); raise exception 'A: a dona cadastrou anúncio'; exception when insufficient_privilege then null; end;
  begin perform public.plataforma_guia_anuncios(); raise exception 'A: a dona viu os anúncios'; exception when insufficient_privilege then null; end;
  begin perform public.plataforma_guia_anuncio_apagar(gen_random_uuid()); raise exception 'A: a dona apagou'; exception when insufficient_privilege then null; end;
  if has_table_privilege('anon', 'public.guia_anuncios', 'select') or has_table_privilege('authenticated', 'public.guia_anuncios_vistos', 'select')
     or has_function_privilege('anon', 'public.plataforma_guia_anuncio_salvar(uuid,jsonb)', 'execute')
     or not has_function_privilege('anon', 'public.guia_anuncios_da_pagina(text,text,text)', 'execute')
     or not has_function_privilege('anon', 'public.guia_anuncio_contar(uuid,text,text,text)', 'execute') then raise exception 'A: permissões erradas'; end if;
  perform set_config('request.jwt.claim.sub', plat::text, true);
  raise notice 'A só a plataforma cadastra; o público só lê o que está no ar e conta';

  -- B: o cadastro recusa o que não pode ir para uma página pública
  if (public.plataforma_guia_anuncio_salvar(null, base || '{"link":"javascript:alert(1)"}') ->> 'motivo') not like 'O link precisa começar com https://%' then raise exception 'B: aceitou link que não é https'; end if;
  if (public.plataforma_guia_anuncio_salvar(null, base || '{"link":"http://exemplo.com"}') ->> 'motivo') not like 'O link precisa%' then raise exception 'B: aceitou http'; end if;
  if (public.plataforma_guia_anuncio_salvar(null, base || '{"titulo":"  "}') ->> 'motivo') not like 'O anúncio precisa de um título%' then raise exception 'B: aceitou sem título'; end if;
  if (public.plataforma_guia_anuncio_salvar(null, base || '{"anunciante":""}') ->> 'motivo') not like 'Diga quem é o anunciante%' then raise exception 'B: aceitou sem anunciante'; end if;
  if (public.plataforma_guia_anuncio_salvar(null, base || jsonb_build_object('inicio', hoje, 'fim', hoje - 1)) ->> 'motivo') not like 'A data de término%' then raise exception 'B: aceitou fim antes do início'; end if;
  if (public.plataforma_guia_anuncio_salvar(null, base || '{"cidades":["cidade-que-nao-existe"]}') ->> 'motivo') not like 'A cidade "cidade-que-nao-existe" não está no guia%' then raise exception 'B: aceitou cidade fora do guia'; end if;
  if (public.plataforma_guia_anuncio_salvar(null, base || '{"categorias":["barbearia"]}') ->> 'motivo') not like 'Categoria desconhecida%' then raise exception 'B: aceitou categoria de fora'; end if;
  if (public.plataforma_guia_anuncio_salvar(null, base || '{"imagem":"data:image/png;base64,xx"}') ->> 'motivo') not like 'A imagem não foi enviada%' then raise exception 'B: aceitou imagem que não é https'; end if;
  raise notice 'B o cadastro recusa link que não é https, sem título, sem anunciante, datas e lugares errados';

  -- C: onde cada anúncio aparece
  a1 := (public.plataforma_guia_anuncio_salvar(null, base) ->> 'id')::uuid;                                                   -- em todo lugar
  a2 := (public.plataforma_guia_anuncio_salvar(null, base || '{"titulo":"Só nesta cidade","cidades":["Cidade-Ensaio"],"posicoes":["lista"]}') ->> 'id')::uuid;
  a3 := (public.plataforma_guia_anuncio_salvar(null, base || '{"titulo":"Só unhas","categorias":["unhas"]}') ->> 'id')::uuid;
  a4 := (public.plataforma_guia_anuncio_salvar(null, base || jsonb_build_object('titulo', 'Mês que vem', 'inicio', hoje + 20)) ->> 'id')::uuid;
  if a1 is null or a2 is null or a3 is null or a4 is null then raise exception 'C: não cadastrou'; end if;
  r := public.guia_anuncios_da_pagina('cidade-ensaio', null, 'lista');
  if jsonb_array_length(r) <> 2 or not exists (select 1 from jsonb_array_elements(r) x where x ->> 'id' = a2::text) or r::text like '%Mês que vem%' or r::text like '%Só unhas%' then raise exception 'C cidade: %', r; end if;
  if jsonb_array_length(public.guia_anuncios_da_pagina('outra-ensaio', null, 'lista')) <> 1 then raise exception 'C: anúncio de uma cidade apareceu em outra'; end if;
  if jsonb_array_length(public.guia_anuncios_da_pagina('cidade-ensaio', 'unhas', 'lista')) <> 3 then raise exception 'C: o de unhas não entrou na página de unhas'; end if;
  if jsonb_array_length(public.guia_anuncios_da_pagina('cidade-ensaio', 'cabelo', 'lista')) <> 2 then raise exception 'C: o de unhas entrou em cabelo'; end if;
  r := public.guia_anuncios_da_pagina('cidade-ensaio', null, 'salao');
  if jsonb_array_length(r) <> 1 or r -> 0 ->> 'id' <> a1::text then raise exception 'C: o que é só da lista entrou na página do salão: %', r; end if;
  if jsonb_array_length(public.guia_anuncios_da_pagina(null, null, 'lista')) <> 1 then raise exception 'C: o índice sem cidade'; end if;
  if r -> 0 ? 'cidades' or r -> 0 ? 'criado_por' then raise exception 'C: o público recebeu campo interno'; end if;
  raise notice 'C cada anúncio só onde foi mandado: cidade, categoria, lugar da página e período';

  -- D: contar. O mesmo visitante no mesmo dia vale uma vez; clicar marca a linha; nada disso dá erro
  perform public.guia_anuncio_contar(a1, 'visto', '/saloes/cidade-ensaio');   -- sem navegador (sem user-agent) é robô: não conta
  if exists (select 1 from public.guia_anuncios_vistos) then raise exception 'D: contou sem navegador'; end if;
  perform set_config('request.headers', '{"user-agent":"Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile Safari/537.36","cf-connecting-ip":"203.0.113.10"}', true);
  perform public.guia_anuncio_contar(a1, 'visto', '/saloes/cidade-ensaio');
  perform public.guia_anuncio_contar(a1, 'visto', '/saloes/cidade-ensaio');
  perform public.guia_anuncio_contar(a1, 'clique', '/saloes/cidade-ensaio');
  perform public.guia_anuncio_contar(a2, 'visto', '<script>');
  perform public.guia_anuncio_contar(a4, 'visto', '/saloes');                    -- fora do ar: não conta
  perform public.guia_anuncio_contar(gen_random_uuid(), 'visto', '/saloes');     -- não existe: não conta
  perform public.guia_anuncio_contar(a1, 'qualquer', '/saloes');                 -- tipo inventado: não conta
  select count(*) into n from public.guia_anuncios_vistos;
  if n <> 2 then raise exception 'D: % linhas (esperava 2)', n; end if;
  perform set_config('request.headers', '{"user-agent":"Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1","cf-connecting-ip":"198.51.100.7"}', true);
  perform public.guia_anuncio_contar(a1, 'visto', '/saloes/cidade-ensaio');   -- outra pessoa
  if (select count(*) from public.guia_anuncios_vistos where anuncio_id = a1) <> 2 then raise exception 'D: a segunda pessoa não contou'; end if;
  if exists (select 1 from public.guia_anuncios_vistos where visitante like '%203.0%' or rede like '%203.0%' or visitante like '%198.51%') then raise exception 'D: guardou o IP'; end if;
  if (select count(*) from public.guia_anuncios_vistos where anuncio_id = a1 and clicou) <> 1 or (select pagina from public.guia_anuncios_vistos where anuncio_id = a2) is not null then raise exception 'D: clique ou página'; end if;
  if exists (select 1 from public.guia_anuncios_vistos where visitante !~ '^[0-9a-f]{16}$') then raise exception 'D: o visitante não é o código do dia'; end if;
  perform set_config('request.headers', '{"user-agent":"Googlebot/2.1 (+http://www.google.com/bot.html)","cf-connecting-ip":"192.0.2.9"}', true);
  perform public.guia_anuncio_contar(a3, 'visto', '/saloes');
  if exists (select 1 from public.guia_anuncios_vistos where anuncio_id = a3) then raise exception 'D: robô contou'; end if;
  raise notice 'D conta uma vez por visitante e dia, marca o clique, ignora robô e o que está fora do ar';

  -- E: a lista da plataforma com os números e a situação; pausar tira do ar; apagar leva os números
  r := public.plataforma_guia_anuncios();
  if jsonb_array_length(r) <> 4 then raise exception 'E: %', r; end if;
  if (select (x ->> 'vistas')::int || '/' || (x ->> 'cliques')::int || '/' || (x ->> 'situacao') from jsonb_array_elements(r) x where x ->> 'id' = a1::text) <> '2/1/no_ar' then raise exception 'E números: %', (select x from jsonb_array_elements(r) x where x ->> 'id' = a1::text); end if;
  if (select x ->> 'situacao' from jsonb_array_elements(r) x where x ->> 'id' = a4::text) <> 'agendado' then raise exception 'E agendado'; end if;
  perform public.plataforma_guia_anuncio_ligar(a1, false);
  if jsonb_array_length(public.guia_anuncios_da_pagina('outra-ensaio', null, 'lista')) <> 0 then raise exception 'E: pausado continuou no ar'; end if;
  if (select x ->> 'situacao' from jsonb_array_elements(public.plataforma_guia_anuncios()) x where x ->> 'id' = a1::text) <> 'pausado' then raise exception 'E pausado'; end if;
  r := public.plataforma_guia_anuncio_salvar(a2, base || jsonb_build_object('titulo', 'Encerrado', 'inicio', hoje - 10, 'fim', hoje - 1));
  if not (r ->> 'ok')::boolean or (select x ->> 'situacao' from jsonb_array_elements(public.plataforma_guia_anuncios()) x where x ->> 'id' = a2::text) <> 'encerrado' then raise exception 'E encerrado: %', r; end if;
  perform public.plataforma_guia_anuncio_apagar(a1);
  if exists (select 1 from public.guia_anuncios_vistos where anuncio_id = a1) or exists (select 1 from public.guia_anuncios where id = a1) then raise exception 'E: apagar deixou resto'; end if;
  raise notice 'E a lista da plataforma: números, situação, pausar, encerrar e apagar';

  raise notice 'tudo certo';
end $$;
rollback;
