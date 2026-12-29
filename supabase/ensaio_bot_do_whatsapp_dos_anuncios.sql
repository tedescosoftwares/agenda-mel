-- Ensaio da 446: o bot do WhatsApp dos anúncios. Dados fictícios, transação desfeita.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_bot_do_whatsapp_dos_anuncios.sql
begin;
do $$
declare plat uuid := gen_random_uuid(); r jsonb; a1 uuid; a2 uuid; cv bigint; x jsonb;
  tel text := '5513977771234';   -- fictício
begin
  set local session_replication_role = replica;
  insert into public.profiles (id, role, full_name) values (plat, 'plataforma', 'Equipe Ensaio');
  update public.guia_anuncios set bot_ligado = false;   -- o ensaio parte sem nenhum anúncio chamando o bot
  set local session_replication_role = origin;
  perform set_config('request.jwt.claim.sub', plat::text, true);

  -- A: sem número, o anúncio não pode chamar o bot; com número, o link é montado sozinho
  r := public.plataforma_guia_anuncio_salvar(null, '{"anunciante":"Marca Ensaio","titulo":"Esmaltes novos","link":"https://exemplo.com/x","bot_ligado":true,"bot_frase":"Oi! Vi o anúncio dos esmaltes","bot_contexto":"Coleção de 12 cores em gel. Cada vidro custa R$ 19,90."}');
  if (r ->> 'ok')::boolean or r ->> 'motivo' not like '%número do bot%' then raise exception 'A sem número: %', r; end if;
  r := public.plataforma_anuncios_bot_salvar('{"numero":"(13) 98888-1234","numero_avisos":"13 98888-5678","nome":"Nina"}');
  if not (r ->> 'ok')::boolean or (select numero from public.anuncios_bot_config) <> '5513988881234' then raise exception 'A config: % %', r, (select numero from public.anuncios_bot_config); end if;
  r := public.plataforma_anuncios_bot_salvar('{"numero_avisos":"13 98888-1234"}');
  if (r ->> 'ok')::boolean then raise exception 'A aceitou avisar o próprio número do bot'; end if;
  r := public.plataforma_guia_anuncio_salvar(null, '{"anunciante":"Marca Ensaio","titulo":"Esmaltes novos","link":"","bot_ligado":true,"bot_frase":"Oi! Vi o anúncio dos esmaltes","bot_contexto":"Coleção de 12 cores em gel. Cada vidro custa R$ 19,90."}');
  if not (r ->> 'ok')::boolean then raise exception 'A anúncio 1: %', r; end if;
  a1 := (r ->> 'id')::uuid;
  if (select link from public.guia_anuncios where id = a1) <> 'https://wa.me/5513988881234?text=Oi%21%20Vi%20o%20an%C3%BAncio%20dos%20esmaltes' then raise exception 'A link: %', (select link from public.guia_anuncios where id = a1); end if;
  r := public.plataforma_guia_anuncio_salvar(null, '{"anunciante":"Curso Ensaio","titulo":"Curso de unhas","bot_ligado":true,"bot_frase":"oi vi o anuncio dos esmaltes!","bot_contexto":"Curso aos sábados, turma de fevereiro, R$ 300."}');
  if (r ->> 'ok')::boolean then raise exception 'A aceitou duas frases iguais'; end if;
  r := public.plataforma_guia_anuncio_salvar(null, '{"anunciante":"Curso Ensaio","titulo":"Curso de unhas","bot_ligado":true,"bot_frase":"Quero saber do curso de unhas","bot_contexto":"Curso aos sábados, turma de fevereiro, R$ 300."}');
  a2 := (r ->> 'id')::uuid;
  if a2 is null then raise exception 'A anúncio 2: %', r; end if;
  -- trocar o número do bot troca o link dos anúncios
  perform public.plataforma_anuncios_bot_salvar('{"numero":"13988884321"}');
  if (select link from public.guia_anuncios where id = a2) not like 'https://wa.me/5513988884321?text=%' then raise exception 'A o link não acompanhou o número'; end if;
  raise notice 'A o anúncio só chama o bot com número cadastrado, frase única e contexto; o link é montado e acompanha o número';

  -- B: a pessoa escreve com a frase do botão (mesmo mexendo nela): o bot sabe de qual anúncio ela veio
  r := public.anuncios_bot_entrada(tel, 'oi, vi o anúncio dos ESMALTES. tem rosa?', 'Cliente Ensaio');
  cv := (r #>> '{conversa,id}')::bigint;
  if not (r #>> '{conversa,primeira}')::boolean or r #>> '{anuncio,id}' <> a1::text or r #>> '{anuncio,contexto}' not like '%19,90%' or jsonb_array_length(r -> 'historico') <> 1 then raise exception 'B entrada: %', r; end if;
  if jsonb_array_length(r -> 'ofertas') <> 2 or (r #>> '{conversa,calada}')::boolean then raise exception 'B ofertas/calada: %', r; end if;
  x := public.anuncios_bot_saida(cv, 'Oi! Sou a Nina, assistente virtual. Tem rosa, sim.', false, 'Cliente Ensaio');
  if (x ->> 'avisar')::boolean then raise exception 'B avisou sem pedido'; end if;
  -- a segunda mensagem não tem a frase: continua no mesmo anúncio; com o 9 a menos, é a mesma conversa
  r := public.anuncios_bot_entrada('551377771234', 'quanto custa?');
  if (r #>> '{conversa,id}')::bigint <> cv or (r #>> '{conversa,primeira}')::boolean or r #>> '{anuncio,id}' <> a1::text or jsonb_array_length(r -> 'historico') <> 3 then raise exception 'B segunda: %', r; end if;
  -- ela toca em outro anúncio: a conversa passa para a oferta nova
  r := public.anuncios_bot_entrada(tel, 'Quero saber do curso de unhas');
  if r #>> '{anuncio,id}' <> a2::text then raise exception 'B não trocou de anúncio: %', r -> 'anuncio'; end if;
  raise notice 'B a frase do botão diz o anúncio; a conversa continua nele e troca quando ela vem de outro';

  -- C: pediu uma pessoa: avisa a equipe uma vez; a equipe escreve e o bot cala; o eco do bot não cala ninguém
  x := public.anuncios_bot_saida(cv, 'Vou chamar a equipe.', true);
  if not (x ->> 'avisar')::boolean then raise exception 'C não avisou'; end if;
  x := public.anuncios_bot_saida(cv, 'Já chamei.', true);
  if (x ->> 'avisar')::boolean then raise exception 'C avisou duas vezes'; end if;
  x := public.anuncios_bot_fromme(tel, 'Já chamei.');
  if not (x ->> 'eco')::boolean then raise exception 'C tratou o eco do bot como equipe: %', x; end if;
  if (public.anuncios_bot_entrada(tel, 'ok') #>> '{conversa,calada}')::boolean then raise exception 'C calou com o eco'; end if;
  x := public.anuncios_bot_fromme(tel, 'Oi, aqui é da equipe. Posso ajudar?');
  if not coalesce((x ->> 'intervencao')::boolean, false) then raise exception 'C não viu a equipe: %', x; end if;
  if not (public.anuncios_bot_entrada(tel, 'pode sim') #>> '{conversa,calada}')::boolean then raise exception 'C o bot não calou'; end if;
  -- devolver a conversa ao bot
  perform public.plataforma_anuncios_bot_pausar(cv, false);
  if (public.anuncios_bot_entrada(tel, 'voltei') #>> '{conversa,calada}')::boolean then raise exception 'C não devolveu ao bot'; end if;
  perform public.plataforma_anuncios_bot_pausar(cv, true);
  if not (public.anuncios_bot_entrada(tel, 'oi?') #>> '{conversa,calada}')::boolean then raise exception 'C a pausa não calou'; end if;
  raise notice 'C pedido de pessoa avisa uma vez; a equipe escrevendo cala o bot; o eco do bot não; pausar e devolver funcionam';

  -- D: a Plataforma vê a conversa, as mensagens e a contagem no anúncio; a conversa de teste fica de fora
  perform public.anuncios_bot_entrada('teste-abc', 'oi', 'Você', true, a1);
  r := public.plataforma_anuncios_bot();
  if jsonb_array_length(r -> 'conversas') <> 1 or (r #>> '{numeros,conversas}')::int <> 1 or (r #>> '{numeros,pediram_pessoa}')::int <> 1 or r #>> '{conversas,0,anuncio}' <> 'Curso de unhas' then raise exception 'D lista: %', r - 'config'; end if;
  if r #> '{config}' ? 'id' or r #>> '{config,numero}' <> '5513988884321' or jsonb_array_length(r -> 'anuncios') <> 2 then raise exception 'D config'; end if;
  x := public.plataforma_anuncios_bot_conversa(cv);
  if jsonb_array_length(x -> 'mensagens') < 10 or x #>> '{mensagens,0,de}' <> 'cliente' then raise exception 'D conversa: %', x; end if;
  select y into x from jsonb_array_elements(public.plataforma_guia_anuncios()) y where y ->> 'id' = a2::text;
  if (x ->> 'conversas')::int <> 1 or not (x ->> 'bot_ligado')::boolean or x ->> 'bot_contexto' not like '%fevereiro%' then raise exception 'D anúncio: %', x; end if;
  if (public.anuncios_bot_apagar('teste-abc') ->> 'apagadas')::int <> 1 then raise exception 'D não apagou o teste'; end if;
  perform public.plataforma_anuncios_bot_apagar(cv);
  if exists (select 1 from public.anuncios_bot_mensagens where conversa_id = cv) then raise exception 'D sobraram mensagens'; end if;
  raise notice 'D a Plataforma vê conversas, mensagens e a contagem por anúncio; teste fica de fora; apagar leva as mensagens';

  -- E: quem não é da Plataforma não lê nada; o público não chama as funções do bot
  perform set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
  begin perform public.plataforma_anuncios_bot(); raise exception 'E leu sem ser da Plataforma'; exception when insufficient_privilege then null; end;
  begin perform public.plataforma_anuncios_bot_salvar('{}'); raise exception 'E salvou sem ser da Plataforma'; exception when insufficient_privilege then null; end;
  if has_function_privilege('anon', 'public.anuncios_bot_entrada(text,text,text,boolean,uuid)', 'execute') or has_function_privilege('authenticated', 'public.anuncios_bot_saida(bigint,text,boolean,text)', 'execute')
     or has_function_privilege('anon', 'public.plataforma_anuncios_bot()', 'execute') then raise exception 'E permissão aberta demais'; end if;
  if not has_function_privilege('service_role', 'public.anuncios_bot_entrada(text,text,text,boolean,uuid)', 'execute') then raise exception 'E o webhook não consegue chamar'; end if;
  raise notice 'E só a Plataforma lê e salva; o webhook (service_role) é o único que conversa';

  raise notice 'tudo certo';
end $$;
rollback;
