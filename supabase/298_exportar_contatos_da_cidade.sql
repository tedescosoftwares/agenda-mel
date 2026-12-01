-- 298 · Exportar os contatos dos salões de uma cidade (4.89)
--
-- Plataforma › Guia › Ao vivo › Cidades: ao abrir uma cidade, o botão "Exportar contatos" baixa uma planilha com TODOS
-- os salões publicados dela (não só os 100 com mais movimento da 297), com telefone, WhatsApp, Instagram, site e endereço,
-- e o movimento do período (visitas, contatos, aparições e cliques no Google), para montar a lista de ligações.
-- São dados de contato do salão, os mesmos que a página pública mostra. Só a Plataforma chama. Não cria tabela nem índice.

create or replace function public.guia_contatos_da_cidade(cidade_ text, dias_ integer default 30)
returns jsonb language plpgsql stable security definer set search_path = public set plan_cache_mode = force_custom_plan set jit = off as $$
declare
  ndias integer := greatest(1, least(coalesce(dias_, 30), 180));
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  de date := hoje - (ndias - 1);
  de_ts timestamptz := (de::timestamp) at time zone 'America/Sao_Paulo';
  prefixo text := '/saloes/' || coalesce(cidade_, '') || '/';
  r jsonb;
begin
  if not public.eh_plataforma() then raise exception 'só a Plataforma exporta os contatos'; end if;
  if coalesce(cidade_, '') !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then return '[]'::jsonb; end if;
  with
  gsc as (
    select split_part(b.pagina, '/', 4) as slug, sum(b.impressoes) as aparicoes, sum(b.cliques) as cliques
      from public.site_buscas b
     where b.dia >= de and left(b.pagina, length(prefixo)) = prefixo and split_part(b.pagina, '/', 4) <> '' and split_part(b.pagina, '/', 5) = ''
     group by 1
  ),
  ev as (
    select e.lugar_id,
           count(*) filter (where e.tipo = 'visita') as visitas,
           count(*) filter (where t.grupo = 'contato') as contatos
      from public.site_eventos e join public.site_eventos_tipos t on t.tipo = e.tipo
     where e.em >= de_ts and e.cidade_slug = cidade_ and e.lugar_id is not null
     group by 1
  ),
  ped as (
    select i.lugar_id, count(*) as pedidos
      from public.guia_interesses i join public.guia_lugares l on l.id = i.lugar_id
     where l.cidade_slug = cidade_ and i.tipo = 'quero_marcar'
     group by 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'nome', l.nome, 'slug', l.slug, 'categoria', l.categoria, 'bairro', l.bairro, 'endereco', l.endereco, 'cidade', l.cidade, 'uf', l.uf,
      'telefone', l.telefone, 'whatsapp', l.whatsapp, 'instagram', l.instagram, 'site', l.site,
      'na_mimo', l.salon_id is not null,
      'visitas', coalesce(v.visitas, 0), 'contatos', coalesce(v.contatos, 0),
      'aparicoes', coalesce(g.aparicoes, 0), 'cliques', coalesce(g.cliques, 0), 'pedidos', coalesce(p.pedidos, 0))
    order by (coalesce(v.visitas, 0) + coalesce(g.cliques, 0)) desc, coalesce(g.aparicoes, 0) desc, l.nome), '[]'::jsonb)
    into r
    from public.guia_lugares l
    left join gsc g on g.slug = l.slug
    left join ev v on v.lugar_id = l.id
    left join ped p on p.lugar_id = l.id
   where l.cidade_slug = cidade_ and l.status = 'publicado';
  return r;
end $$;
revoke execute on function public.guia_contatos_da_cidade(text, integer) from public, anon;
grant execute on function public.guia_contatos_da_cidade(text, integer) to authenticated;

notify pgrst, 'reload schema';
do $$ begin raise notice '298: guia_contatos_da_cidade() — a planilha de contatos dos salões de uma cidade'; end $$;
