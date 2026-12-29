-- Ensaio da 450: o contexto do bot aceita até 40 mil letras, e a orientação até 12 mil. Transação desfeita.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_mais_contexto_para_o_bot_dos_anuncios.sql
begin;
do $$
declare plat uuid := gen_random_uuid(); r jsonb; a1 uuid; longo text := repeat('A formação tem turma aos sábados. ', 1100);   -- ~37 mil letras
begin
  set local session_replication_role = replica;
  insert into public.profiles (id, role, full_name) values (plat, 'plataforma', 'Equipe Ensaio');
  update public.guia_anuncios set bot_ligado = false;
  set local session_replication_role = origin;
  perform set_config('request.jwt.claim.sub', plat::text, true);
  perform public.plataforma_anuncios_bot_salvar('{"numero":"13988881234"}');

  r := public.plataforma_guia_anuncio_salvar(null, jsonb_build_object('anunciante', 'Curso Ensaio', 'titulo', 'Curso de unhas', 'bot_ligado', true, 'bot_frase', 'Quero saber do curso de unhas', 'bot_contexto', longo));
  a1 := (r ->> 'id')::uuid;
  if a1 is null or (select length(bot_contexto) from public.guia_anuncios where id = a1) < 30000 then raise exception 'A contexto de % letras: %', length(longo), r; end if;
  r := public.plataforma_guia_anuncio_salvar(a1, jsonb_build_object('anunciante', 'Curso Ensaio', 'titulo', 'Curso de unhas', 'bot_ligado', true, 'bot_frase', 'Quero saber do curso de unhas', 'bot_contexto', longo || longo));
  if (r ->> 'ok')::boolean or r ->> 'motivo' not like '%40 mil%' then raise exception 'A aceitou contexto de % letras: %', length(longo) * 2, r; end if;
  -- o contexto inteiro chega ao bot
  r := public.anuncios_bot_entrada('5513977771234', 'Quero saber do curso de unhas');
  if length(r #>> '{anuncio,contexto}') <> length(btrim(longo)) then raise exception 'A o bot recebeu % letras de %', length(r #>> '{anuncio,contexto}'), length(btrim(longo)); end if;
  raise notice 'A o anúncio guarda % letras de contexto, o bot recebe tudo, e acima de 40 mil é recusado com aviso', length(btrim(longo));

  r := public.plataforma_anuncios_bot_salvar(jsonb_build_object('orientacao', repeat('Seja direta e gentil. ', 500)));   -- 11 mil letras
  if not (r ->> 'ok')::boolean then raise exception 'B orientação de 11 mil: %', r; end if;
  r := public.plataforma_anuncios_bot_salvar(jsonb_build_object('orientacao', repeat('Seja direta e gentil. ', 600)));
  if (r ->> 'ok')::boolean then raise exception 'B aceitou orientação acima de 12 mil'; end if;
  raise notice 'B a orientação geral vai até 12 mil letras';
  raise notice 'tudo certo';
end $$;
rollback;
