-- 358 · Comercial › Números: o uso de cada chip de vendas no período.
-- A aba Números mostrava só se o chip estava conectado. Agora mostra também o movimento de cada um: quantas
-- mensagens enviou e recebeu no período e hoje, em quantas conversas, quantas conversas novas abriu, quantos
-- disparos saíram por ele e quando foi a última mensagem. Serve para ver qual chip está carregado e qual está parado.
-- O período conta por dia de calendário em São Paulo (1 = hoje), como nos outros painéis (355).
-- Fontes: abordagem_mensagens (chips de abordagem, os do Copiloto), disparo_envios (disparos por chip) e
-- comercial_conversas.mensagens (a assistente comercial; 'lead' é quem escreveu, 'ia' e 'equipe' é o que saiu).

create or replace function public.comercial_numeros_uso(dias_ integer default 7)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  desde timestamptz := ((hoje - (greatest(1, least(coalesce(dias_, 7), 365)) - 1))::timestamp) at time zone 'America/Sao_Paulo';
  hoje0 timestamptz := (hoje::timestamp) at time zone 'America/Sao_Paulo';
  inst_com text;
  r jsonb;
begin
  if not public.eh_plataforma() then return '{}'::jsonb; end if;
  select instancia into inst_com from public.comercial_config where id = 1;
  with ab as (
    select c.instancia,
           count(*) filter (where m.direcao = 'equipe') as enviadas,
           count(*) filter (where m.direcao = 'cliente') as recebidas,
           count(*) filter (where m.direcao = 'equipe' and m.em >= hoje0) as hoje_enviadas,
           count(*) filter (where m.direcao = 'cliente' and m.em >= hoje0) as hoje_recebidas,
           count(distinct m.conversa_id) as conversas,
           count(distinct m.conversa_id) filter (where c.criado_em >= desde) as novas,
           max(m.em) as ultima
      from public.abordagem_mensagens m join public.abordagem_conversas c on c.id = m.conversa_id
     where m.em >= desde
     group by c.instancia
  ), dp as (
    select e.instancia, count(*) as disparos
      from public.disparo_envios e
     where e.enviado_em >= desde and not coalesce(e.teste, false) and e.instancia is not null
     group by e.instancia
  ), cm as (
    select inst_com as instancia,
           count(*) filter (where x.m ->> 'q' in ('ia', 'equipe')) as enviadas,
           count(*) filter (where x.m ->> 'q' = 'lead') as recebidas,
           count(*) filter (where x.m ->> 'q' in ('ia', 'equipe') and (x.m ->> 'em')::timestamptz >= hoje0) as hoje_enviadas,
           count(*) filter (where x.m ->> 'q' = 'lead' and (x.m ->> 'em')::timestamptz >= hoje0) as hoje_recebidas,
           count(distinct x.id) as conversas,
           count(distinct x.id) filter (where x.criado_em >= desde) as novas,
           max((x.m ->> 'em')::timestamptz) as ultima
      from (select c.id, c.criado_em, e.m
              from public.comercial_conversas c, lateral jsonb_array_elements(coalesce(c.mensagens, '[]'::jsonb)) as e(m)
             where not c.teste and c.atualizada_em >= desde and (e.m ->> 'em') is not null) x
     where (x.m ->> 'em')::timestamptz >= desde
    having inst_com is not null
  ), tudo as (
    select coalesce(ab.instancia, dp.instancia) as instancia, coalesce(ab.enviadas, 0) as enviadas, coalesce(ab.recebidas, 0) as recebidas,
           coalesce(ab.hoje_enviadas, 0) as hoje_enviadas, coalesce(ab.hoje_recebidas, 0) as hoje_recebidas,
           coalesce(ab.conversas, 0) as conversas, coalesce(ab.novas, 0) as novas, ab.ultima, coalesce(dp.disparos, 0) as disparos
      from ab full join dp on dp.instancia = ab.instancia
    union all
    select cm.instancia, cm.enviadas, cm.recebidas, cm.hoje_enviadas, cm.hoje_recebidas, cm.conversas, cm.novas, cm.ultima, 0 from cm
  )
  select coalesce(jsonb_object_agg(t.instancia, jsonb_build_object('enviadas', t.enviadas, 'recebidas', t.recebidas, 'hoje_enviadas', t.hoje_enviadas,
           'hoje_recebidas', t.hoje_recebidas, 'conversas', t.conversas, 'novas', t.novas, 'disparos', t.disparos, 'ultima', t.ultima)), '{}'::jsonb)
    into r from tudo t where t.instancia is not null;
  return jsonb_build_object('dias', greatest(1, least(coalesce(dias_, 7), 365)), 'instancia_comercial', inst_com, 'chips', r);
end $$;

revoke all on function public.comercial_numeros_uso(integer) from public, anon;
grant execute on function public.comercial_numeros_uso(integer) to authenticated;
