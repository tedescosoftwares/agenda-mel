-- Ensaio da exportação do guia para prospecção pelo Instagram (supabase/exportar_guia_instagram.sql): a limpeza do
-- Instagram, quem fica de fora e por quê, a duplicidade, as contas (visitas, toques de agendar), o último contato, o
-- status e a ordem. Rode da raiz do projeto:  psql … -f supabase/ensaio_exportar_guia_instagram.sql
-- Dados fictícios. Desfaz no fim. A consulta em si só lê.
\set consulta `cat supabase/exportar_guia_instagram.sql`
begin;
set local session_replication_role = replica;   -- só para montar o cenário sem os gatilhos
delete from public.site_eventos_dia; delete from public.guia_abordagens; delete from public.guia_interesses;
delete from public.guia_whats_leads; delete from public.guia_whats_saidas; delete from public.guia_lugares_zap; delete from public.guia_lugares;
create temp table sl on commit drop as
  select (select id from public.salons order by id limit 1) as pagante, (select id from public.salons order by id offset 1 limit 1) as outro;
delete from public.assinaturas;
insert into public.assinaturas (salon_id, situacao, pago_ate) select pagante, 'ativa', now() + interval '20 days' from sl;
update public.salons set instagram = '@Salao.Cliente', whatsapp = '(13) 97000-0001', phone = null, tipo = 'salao' where id = (select pagante from sl);
update public.salons set instagram = null, whatsapp = '(13) 97000-0002', phone = null, tipo = 'salao' where id = (select outro from sl);

insert into public.guia_lugares (id, cidade, cidade_slug, uf, slug, categoria, nome, bairro, instagram, whatsapp, telefone, nota, avaliacoes, status, salon_id) values
  ('00000000-0000-4000-a000-000000000001', 'Santos', 'santos', 'SP', 'studio-um', 'cabelo', 'Studio Um', 'Gonzaga', '@Studio.Um', '(13) 98000-0001', null, 4.8, 120, 'publicado', null),
  ('00000000-0000-4000-a000-000000000002', 'Santos', 'santos', 'SP', 'espaco-dois', 'unhas', 'Espaço; Dois "Bela"', null, 'https://www.instagram.com/espaco_dois/?hl=pt-br', '(13) 98000-0002', null, 4.5, 80, 'publicado', null),
  ('00000000-0000-4000-a000-000000000003', 'Santos', 'santos', 'SP', 'tres', 'beleza', 'Três', 'Centro', ' instagram.com/tres.beleza/ ', null, null, null, null, 'publicado', null),
  ('00000000-0000-4000-a000-000000000004', 'Santos', 'santos', 'SP', 'quatro', 'beleza', 'Quatro (repetido do Um)', 'Centro', 'studio.um', null, null, 5.0, 999, 'publicado', null),
  ('00000000-0000-4000-a000-000000000005', 'Santos', 'santos', 'SP', 'cinco', 'beleza', 'Cinco sem insta', 'Centro', '   ', null, null, 4.0, 10, 'publicado', null),
  ('00000000-0000-4000-a000-000000000006', 'Santos', 'santos', 'SP', 'seis', 'beleza', 'Seis link de post', 'Centro', 'https://instagram.com/p/Cabc123/', null, null, 4.0, 10, 'publicado', null),
  ('00000000-0000-4000-a000-000000000007', 'Santos', 'santos', 'SP', 'sete', 'beleza', 'Sete facebook', 'Centro', 'facebook.com/sete', null, null, 4.0, 10, 'publicado', null),
  ('00000000-0000-4000-a000-000000000008', 'Santos', 'santos', 'SP', 'oito', 'beleza', 'Oito telefone', 'Centro', '13 98000-0008', null, null, 4.0, 10, 'publicado', null),
  ('00000000-0000-4000-a000-000000000009', 'Santos', 'santos', 'SP', 'nove', 'beleza', 'Nove pagante pelo vínculo', 'Centro', '@nove', null, null, 4.0, 10, 'publicado', (select pagante from sl)),
  ('00000000-0000-4000-a000-000000000010', 'Santos', 'santos', 'SP', 'dez', 'beleza', 'Dez pagante pelo insta', 'Centro', 'instagram.com/salao.cliente', null, null, 4.0, 10, 'publicado', null),
  ('00000000-0000-4000-a000-000000000011', 'Santos', 'santos', 'SP', 'onze', 'beleza', 'Onze em teste pelo número', 'Centro', '@onze', '13 97000 0002', null, 4.0, 10, 'publicado', null),
  ('00000000-0000-4000-a000-000000000012', 'Santos', 'santos', 'SP', 'doze', 'beleza', 'Doze não abordar', 'Centro', '@doze', null, null, 4.0, 10, 'publicado', null),
  ('00000000-0000-4000-a000-000000000013', 'Santos', 'santos', 'SP', 'treze', 'beleza', 'Treze pediu remover', 'Centro', '@treze', null, null, 4.0, 10, 'publicado', null),
  ('00000000-0000-4000-a000-000000000014', 'Santos', 'santos', 'SP', 'catorze', 'beleza', 'Catorze respondeu SAIR', 'Centro', '@catorze', '(13) 98000-0014', null, 4.0, 10, 'publicado', null),
  ('00000000-0000-4000-a000-000000000015', 'Santos', 'santos', 'SP', 'quinze', 'beleza', 'Quinze fora do ar', 'Centro', '@quinze', null, null, 4.0, 10, 'removido', null),
  ('00000000-0000-4000-a000-000000000016', 'Santos', 'santos', 'SP', 'dezesseis', 'beleza', 'Dezesseis sem interesse', 'Centro', '@dezesseis_', null, null, 3.9, 5, 'publicado', null),
  ('00000000-0000-4000-a000-000000000017', 'Santos', 'santos', 'SP', 'dezessete', 'beleza', 'Dezessete marcado cliente', 'Centro', '@dezessete', null, null, 4.0, 10, 'publicado', null),
  ('00000000-0000-4000-a000-000000000018', 'Santos', 'santos', 'SP', 'dezoito', 'beleza', 'Dezoito site no lugar', 'Centro', 'www.dezoito.com.br', null, null, 4.0, 10, 'publicado', null),
  ('00000000-0000-4000-a000-000000000019', 'Santos', 'santos', 'SP', 'dezenove', 'beleza', 'Dezenove ponto no fim', 'Centro', '@dezenove.', null, null, 4.0, 10, 'publicado', null),
  ('00000000-0000-4000-a000-000000000020', 'Santos', 'santos', 'SP', 'vinte', 'beleza', 'Vinte removido recusado', 'Centro', '@vinte', null, null, 4.0, 10, 'publicado', null);
insert into public.assinaturas (salon_id, situacao, teste_ate) select outro, 'teste', now() + interval '3 days' from sl;
insert into public.guia_abordagens (lugar_id, status, ultimo_contato_em) values
  ('00000000-0000-4000-a000-000000000001', 'abordado', '2026-11-20 15:00-03'), ('00000000-0000-4000-a000-000000000012', 'nao_abordar', null),
  ('00000000-0000-4000-a000-000000000016', 'sem_interesse', null), ('00000000-0000-4000-a000-000000000017', 'cliente', null);
insert into public.guia_interesses (lugar_id, tipo, status) values ('00000000-0000-4000-a000-000000000013', 'remover', 'nova'), ('00000000-0000-4000-a000-000000000020', 'remover', 'recusada');
insert into public.guia_whats_saidas (chave, quem) values (public.guia_whats_chave(public.guia_whats_do_salao('(13) 98000-0014', null)), 'salao');
insert into public.site_eventos_dia (lugar_id, dia, tipo, n)
select v.id::uuid, (now() at time zone 'America/Sao_Paulo')::date - v.ha, v.tipo, v.n from (values
  ('00000000-0000-4000-a000-000000000001', 0, 'visita', 5), ('00000000-0000-4000-a000-000000000001', 6, 'visita', 2), ('00000000-0000-4000-a000-000000000001', 7, 'visita', 10),
  ('00000000-0000-4000-a000-000000000001', 29, 'visita', 1), ('00000000-0000-4000-a000-000000000001', 30, 'visita', 100),
  ('00000000-0000-4000-a000-000000000001', 3, 'quero_marcar', 2), ('00000000-0000-4000-a000-000000000001', 10, 'agendar_mimo', 1), ('00000000-0000-4000-a000-000000000001', 40, 'quero_marcar', 9),
  ('00000000-0000-4000-a000-000000000001', 2, 'whatsapp', 50),
  ('00000000-0000-4000-a000-000000000002', 1, 'quero_marcar', 3), ('00000000-0000-4000-a000-000000000002', 1, 'visita', 4),
  ('00000000-0000-4000-a000-000000000004', 1, 'visita', 500),
  ('00000000-0000-4000-a000-000000000003', 2, 'visita', 9)) v(id, ha, tipo, n);
set local session_replication_role = origin;

create temp table saida on commit drop as select * from (:consulta) q;

do $$
declare r record; n integer; ids text;
  u constant text := '00000000-0000-4000-a000-0000000000';
begin
  -- A. só os publicados entram na conta
  select count(*) into n from saida;
  if n <> 19 then raise exception 'A1: deveriam ser 19 publicados, vieram %', n; end if;
  if exists (select 1 from saida where id = (u || '15')::uuid) then raise exception 'A2: entrou estabelecimento fora do ar'; end if;
  raise notice 'A só os publicados entram';

  -- B. a limpeza do Instagram
  if (select instagram from saida where id = (u || '01')::uuid) <> 'studio.um' then raise exception 'B1: @ e maiúsculas'; end if;
  if (select instagram from saida where id = (u || '02')::uuid) <> 'espaco_dois' then raise exception 'B2: link com www, barra e parâmetro: %', (select instagram from saida where id = (u || '02')::uuid); end if;
  if (select instagram from saida where id = (u || '03')::uuid) <> 'tres.beleza' then raise exception 'B3: domínio sem https, espaços e barra no fim'; end if;
  if (select instagram from saida where id = (u || '16')::uuid) <> 'dezesseis_' then raise exception 'B4: sublinhado no fim é válido'; end if;
  select string_agg(right(id::text, 2), ',' order by id) into ids from saida where motivo = 'instagram_invalido';
  if ids <> '06,07,08,18,19' then raise exception 'B5: inválidos deveriam ser post, facebook, telefone, site e ponto no fim; vieram %', ids; end if;
  if (select motivo from saida where id = (u || '05')::uuid) <> 'sem_instagram' then raise exception 'B6: campo só com espaços'; end if;
  if exists (select 1 from saida where motivo is null and (instagram ~ '[@/ ?]' or instagram <> lower(instagram))) then raise exception 'B7: saiu Instagram sem limpar'; end if;
  raise notice 'B Instagram: tira @, domínio, parâmetros, espaços e barra; post, outra rede, site, telefone e ponto no fim são inválidos';

  -- C. clientes, teste e quem pediu para não receber
  select string_agg(right(id::text, 2), ',' order by id) into ids from saida where motivo = 'cliente_pagante';
  if ids <> '09,10,17' then raise exception 'C1: pagantes (vínculo, mesmo Instagram, marcado cliente): %', ids; end if;
  if (select motivo from saida where id = (u || '11')::uuid) <> 'em_teste' then raise exception 'C2: em teste pelo mesmo número: %', (select motivo from saida where id = (u || '11')::uuid); end if;
  select string_agg(right(id::text, 2), ',' order by id) into ids from saida where motivo = 'pediu_para_nao_receber';
  if ids <> '12,13,14' then raise exception 'C3: não abordar, pediu remover, respondeu SAIR: %', ids; end if;
  if (select motivo from saida where id = (u || '20')::uuid) is not null then raise exception 'C4: pedido de remover RECUSADO não tira do arquivo'; end if;
  raise notice 'C cliente pagante, em teste e quem pediu para não receber ficam de fora';

  -- D. duplicidade pelo Instagram: fica o primeiro na ordem pedida
  if (select motivo from saida where id = (u || '04')::uuid) <> 'duplicado' or (select motivo from saida where id = (u || '01')::uuid) is not null then
    raise exception 'D1: do par repetido, deveria ficar o 01 (mais toques de agendar) e sair o 04'; end if;
  if (select count(*) from saida where motivo is null) <> (select count(distinct instagram) from saida where motivo is null) then raise exception 'D2: sobrou Instagram repetido'; end if;
  raise notice 'D mesmo Instagram: fica um só';

  -- E. as contas
  select * into r from saida where id = (u || '01')::uuid;
  if r.visitas_7d <> 7 or r.visitas_30d <> 18 or r.tentativas_agendamento_30d <> 3 then raise exception 'E1: visitas 7d/30d e toques de agendar: % / % / %', r.visitas_7d, r.visitas_30d, r.tentativas_agendamento_30d; end if;
  if r.ultimo_contato <> '2026-11-20' or r.status_comercial <> 'abordado' or r.link_guia <> 'https://mimo.com.vc/saloes/santos/studio-um' then raise exception 'E2: último contato, status ou link: % % %', r.ultimo_contato, r.status_comercial, r.link_guia; end if;
  if r.estado <> 'SP' or r.segmento <> 'cabelo' or r.bairro <> 'Gonzaga' or r.nota_google <> 4.8 or r.avaliacoes_google <> 120 then raise exception 'E3: colunas de cadastro'; end if;
  select * into r from saida where id = (u || '03')::uuid;
  if r.nota_google is not null or r.avaliacoes_google is not null or r.ultimo_contato is not null or r.bairro <> 'Centro' or r.tentativas_agendamento_30d <> 0 then raise exception 'E4: o que não existe deveria vir vazio (e contagem sem evento, zero)'; end if;
  if r.status_comercial <> 'a_abordar' then raise exception 'E5: sem registro da equipe, o status é a_abordar'; end if;
  if (select status_comercial from saida where id = (u || '16')::uuid) <> 'sem_interesse' then raise exception 'E6: sem interesse fica, com o status à vista'; end if;
  raise notice 'E visitas, toques de agendar, último contato, status e link conferem; o que não existe vem vazio';

  -- F. a ordem: mais toques de agendar, depois visitas em 7 dias, depois avaliações do Google
  select string_agg(right(id::text, 2), ',' order by pos) into ids from saida where motivo is null;
  if ids <> '01,02,03,20,16' then raise exception 'F1: ordem errada: %', ids; end if;
  if (select count(*) from saida where motivo is null) <> 5 or (select max(pos) from saida) <> 5 then raise exception 'F2: deveriam sair 5'; end if;
  raise notice 'F a ordem é a pedida; saem 5 dos 19';
  raise notice 'tudo certo';
end $$;
rollback;
