-- 366 · A lista para abordar, de todas as cidades.
-- O botão "Pôr na lista" (Pedidos do guia) gravava um lembrete no salão, e o salão só aparecia em Salões › Lembretes
-- da cidade dele. Como os pedidos vêm de todas as cidades, a equipe não achava a lista em lugar nenhum.
-- Esta função devolve, de uma vez e para todas as cidades, os salões com lembrete marcado que ainda valem abordar
-- (fora os que viraram cliente, os sem interesse e os "não abordar"), com o motivo anotado por quem pôs na lista.
-- É uma leitura leve: parte da tabela guia_abordagens, que só tem os salões já tocados pela equipe.

create or replace function public.guia_lista_para_abordar()
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select case when not public.eh_plataforma() then '[]'::jsonb else coalesce((
    select jsonb_agg(to_jsonb(x) order by x.proximo_contato, x.marcado_em desc nulls last)
      from (
        select a.lugar_id, l.nome, l.cidade, l.cidade_slug, l.slug, l.bairro, l.categoria, l.status as status_pagina,
               coalesce(nullif(btrim(l.whatsapp), ''), nullif(btrim(l.telefone), '')) as telefone,
               a.status, a.proximo_contato, a.nota, a.ultimo_contato_em,
               u.motivo, u.origem, u.em as marcado_em
          from public.guia_abordagens a
          join public.guia_lugares l on l.id = a.lugar_id
          left join lateral (
            select h.dados ->> 'motivo' as motivo, h.dados ->> 'origem' as origem, h.em
              from public.guia_abordagem_acoes h
             where h.lugar_id = a.lugar_id and h.tipo = 'lembrete' and h.proximo_contato is not null
             order by h.em desc, h.id desc limit 1) u on true
         where a.proximo_contato is not null and l.status <> 'removido' and l.salon_id is null
           and a.status not in ('cliente', 'sem_interesse', 'nao_abordar')
         limit 500) x), '[]'::jsonb) end
$$;

revoke all on function public.guia_lista_para_abordar() from public, anon;
grant execute on function public.guia_lista_para_abordar() to authenticated;
