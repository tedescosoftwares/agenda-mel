-- 364 · As cidades do Comercial, numa consulta leve.
-- A barra de regiões e cidades do Comercial pedia guia_resumo(), que calcula também quantos salões faltam gerar e
-- revisar em cada cidade (para isso abre a tabela de salões várias vezes). O Comercial só precisa do nome da cidade
-- e de quantos salões ela tem. Esta função responde só isso, lendo apenas índices (guia_lugares_fila e
-- guia_lugares_cidade_nome), sem abrir os salões. Devolve o mesmo formato de guia_resumo (gerar, revisar e nova
-- vêm zerados), para a tela usar uma ou outra.

create or replace function public.guia_cidades_resumo()
returns jsonb language plpgsql stable security definer
set search_path to 'public' set jit to 'off' as $$
begin
  if not public.eh_plataforma() then raise exception 'só a plataforma lê as cidades do guia'; end if;
  return coalesce((
    with fases as (
      select l.cidade_slug, l.status, count(*) as n from public.guia_lugares l group by 1, 2
    ),
    por_cidade as (
      select f.cidade_slug,
             coalesce(sum(f.n) filter (where f.status <> 'removido'), 0) as total,
             coalesce(sum(f.n) filter (where f.status = 'publicado'), 0) as no_ar
        from fases f group by f.cidade_slug
    ),
    nomes as (
      select l.cidade_slug, max(l.cidade) as cidade, max(l.uf) as uf from public.guia_lugares l group by 1
    )
    select jsonb_agg(jsonb_build_object('cidade', nm.cidade, 'cidade_slug', c.cidade_slug, 'uf', nm.uf, 'total', c.total, 'no_ar', c.no_ar,
             'gerar', 0, 'revisar', 0, 'nova', 0, 'descartados', 0, 'removidos', 0, 'categorias', '{}'::jsonb) order by nm.cidade, c.cidade_slug)
      from por_cidade c join nomes nm on nm.cidade_slug = c.cidade_slug where c.total > 0), '[]'::jsonb);
end $$;

revoke all on function public.guia_cidades_resumo() from public, anon;
grant execute on function public.guia_cidades_resumo() to authenticated;
