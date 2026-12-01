-- 297 · Os salões de cada cidade no Google e no site (4.84)
--
-- A tela Plataforma › Guia › cidades (260) mostra, por cidade, as aparições e os cliques no Google e as visitas.
-- Faltava descer um nível: dentro da cidade, qual salão mais aparece, qual é mais clicado, qual é mais visitado.
-- site_saloes_da_cidade() responde isso quando a cidade é aberta na tela (uma cidade por vez, sob demanda):
--   aparições, cliques e posição média   de site_buscas (Search Console), pela página do salão (/saloes/<cidade>/<salão>)
--   visitas, visitas pelo Google, toques de contato   de site_eventos, pelo salão
-- Não cria tabela nem índice (o banco está perto do limite de espaço): lê o período pedido e soma.

create or replace function public.site_saloes_da_cidade(cidade_ text, dias_ integer default 30)
returns jsonb language plpgsql stable security definer set search_path = public set plan_cache_mode = force_custom_plan set jit = off as $$
declare
  ndias integer := greatest(1, least(coalesce(dias_, 30), 180));
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  de date := hoje - (ndias - 1);
  de_ts timestamptz := (de::timestamp) at time zone 'America/Sao_Paulo';
  prefixo text := '/saloes/' || coalesce(cidade_, '') || '/';
  r jsonb;
begin
  if not public.eh_plataforma() then raise exception 'só a Plataforma vê os salões da cidade'; end if;
  if coalesce(cidade_, '') !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then return jsonb_build_object('saloes', '[]'::jsonb); end if;
  with
  gsc as (
    select split_part(b.pagina, '/', 4) as slug,
           sum(b.impressoes) as aparicoes, sum(b.cliques) as cliques,
           case when sum(b.impressoes) > 0 then round((sum(b.posicao * b.impressoes) / sum(b.impressoes))::numeric, 1) end as posicao
      from public.site_buscas b
     where b.dia >= de and left(b.pagina, length(prefixo)) = prefixo and split_part(b.pagina, '/', 4) <> '' and split_part(b.pagina, '/', 5) = ''
     group by 1
  ),
  ev as (
    select e.lugar_id,
           count(*) filter (where e.tipo = 'visita') as visitas,
           count(*) filter (where e.tipo = 'visita' and e.origem = 'google') as visitas_google,
           count(*) filter (where t.grupo = 'contato') as contatos
      from public.site_eventos e join public.site_eventos_tipos t on t.tipo = e.tipo
     where e.em >= de_ts and e.cidade_slug = cidade_ and e.lugar_id is not null
     group by 1
  ),
  junto as (
    select l.id, l.nome, l.slug, l.bairro,
           coalesce(g.aparicoes, 0) as aparicoes, coalesce(g.cliques, 0) as cliques, g.posicao,
           coalesce(v.visitas, 0) as visitas, coalesce(v.visitas_google, 0) as visitas_google, coalesce(v.contatos, 0) as contatos
      from public.guia_lugares l
      left join gsc g on g.slug = l.slug
      left join ev v on v.lugar_id = l.id
     where l.cidade_slug = cidade_ and l.status = 'publicado' and (g.slug is not null or v.lugar_id is not null)
  ),
  -- os 100 com mais movimento (a tela reordena entre eles)
  topo as (select * from junto order by (visitas + cliques) desc, aparicoes desc, nome limit 100)
  select jsonb_build_object(
    'dias', ndias, 'de', de, 'ate', hoje,
    'com_movimento', (select count(*) from junto),
    'saloes', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'nome', nome, 'slug', slug, 'bairro', bairro,
        'aparicoes', aparicoes, 'cliques', cliques, 'posicao', posicao,
        'visitas', visitas, 'visitas_google', visitas_google, 'contatos', contatos)
      order by (visitas + cliques) desc, aparicoes desc, nome) from topo), '[]'::jsonb))
    into r;
  return r;
end $$;
revoke execute on function public.site_saloes_da_cidade(text, integer) from public, anon;
grant execute on function public.site_saloes_da_cidade(text, integer) to authenticated;

notify pgrst, 'reload schema';
do $$ begin raise notice '297: site_saloes_da_cidade() — os salões de cada cidade no Google e no site'; end $$;
