-- 439: filtros na lista de clientes da Plataforma, e o registro de quem exporta.
--
-- A lista (436/437) buscava por nome e separava por tipo e por salão. Faltava achar quem precisa
-- de atenção. plataforma_clientes ganha o parâmetro filtro_:
--   nota_baixa   deu nota 1 ou 2 em alguma avaliação
--   com_falta    tem pelo menos uma falta
--   com_horario  tem horário marcado para a frente
--   sumida       já foi atendida, o último atendimento tem mais de 60 dias e não há nada marcado
-- e devolve por_filtro, com quantas clientes caem em cada um (para os botões mostrarem o número).
-- por_pagina sobe para até 500, para a exportação puxar a lista em poucas idas ao banco.
--
-- A assinatura muda (um parâmetro a mais), então a antiga sai antes: com as duas, a API não sabe
-- qual chamar.

drop function if exists public.plataforma_clientes(text, text, uuid, integer, integer);
create or replace function public.plataforma_clientes(
  busca text default null, tipo_ text default 'todas', salao_ uuid default null,
  pagina integer default 1, por_pagina integer default 25, filtro_ text default null)
returns jsonb
language plpgsql
stable
security definer set search_path = public
as $$
declare
  b text := nullif(btrim(coalesce(busca, '')), '');
  digitos text := regexp_replace(coalesce(busca, ''), '\D', '', 'g');
  por integer := greatest(1, least(coalesce(por_pagina, 25), 500));
  pag integer := greatest(1, coalesce(pagina, 1));
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  r jsonb;
begin
  if not public.eh_plataforma() then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if filtro_ is not null and filtro_ not in ('nota_baixa', 'com_falta', 'com_horario', 'sumida') then raise exception 'Filtro desconhecido: %', filtro_; end if;
  with base as (
    select 'conta'::text as tipo, p.id, coalesce(nullif(btrim(p.full_name), ''), 'Sem nome') as nome,
           p.phone as telefone, u.email::text as email, p.created_at as desde, p.de_teste, null::uuid as salao_id
    from public.profiles p left join auth.users u on u.id = p.id
    where p.role = 'cliente'
    union all
    select 'ficha', f.id, btrim(f.nome || ' ' || coalesce(f.sobrenome, '')),
           f.telefone, f.email, f.criado_em, false, f.salon_id
    from public.salao_clientes f
    where f.client_id is null
  ), achadas as (
    select x.* from base x
    where (b is null
           or x.nome ilike '%' || b || '%'
           or x.email ilike '%' || b || '%'
           or (length(digitos) >= 3 and regexp_replace(coalesce(x.telefone, ''), '\D', '', 'g') like '%' || digitos || '%'))
      and (salao_ is null
           or (x.tipo = 'ficha' and x.salao_id = salao_)
           or (x.tipo = 'conta' and (
                 exists (select 1 from public.vinculos v where v.client_id = x.id and v.salon_id = salao_ and v.saiu_em is null)
                 or exists (select 1 from public.salao_clientes f where f.client_id = x.id and f.salon_id = salao_)
                 or exists (select 1 from public.appointments a where a.client_id = x.id and a.salon_id = salao_))))
  ), ag as (   -- cada horário, com a dona dele: a conta (direto ou pela ficha ligada a ela) ou a ficha sem conta
    select case when coalesce(a.client_id, fx.client_id) is not null then 'conta' else 'ficha' end as tipo,
           coalesce(a.client_id, fx.client_id, a.ficha_id) as id, a.status, a.date
    from public.appointments a left join public.salao_clientes fx on fx.id = a.ficha_id
  ), nums as (
    select g.tipo, g.id,
           count(*) filter (where g.status = 'concluido')::integer as atendimentos,
           count(*) filter (where g.status = 'faltou')::integer as faltas,
           max(g.date) filter (where g.status = 'concluido') as ultimo,
           min(g.date) filter (where g.date >= hoje and g.status in ('pendente', 'confirmado', 'aguardando_pagamento')) as proximo
    from ag g where g.id is not null group by g.tipo, g.id
  ), notas as (
    select v.client_id as id, count(*)::integer as quantas, round(avg(v.nota), 1) as media,
           count(*) filter (where v.nota <= 2)::integer as baixas
    from public.reviews v group by v.client_id
  ), com_tudo as (
    select x.*, coalesce(h.atendimentos, 0) as atendimentos, coalesce(h.faltas, 0) as faltas, h.ultimo, h.proximo,
           coalesce(n.quantas, 0) as avaliacoes, n.media as nota_media,
           coalesce(n.baixas, 0) > 0 as f_nota_baixa,
           coalesce(h.faltas, 0) > 0 as f_com_falta,
           h.proximo is not null as f_com_horario,
           (h.ultimo is not null and h.ultimo < hoje - 60 and h.proximo is null) as f_sumida
    from achadas x
    left join nums h on h.tipo = x.tipo and h.id = x.id
    left join notas n on x.tipo = 'conta' and n.id = x.id
  ), filtradas as (
    select * from com_tudo x
    where filtro_ is null
       or (filtro_ = 'nota_baixa' and x.f_nota_baixa) or (filtro_ = 'com_falta' and x.f_com_falta)
       or (filtro_ = 'com_horario' and x.f_com_horario) or (filtro_ = 'sumida' and x.f_sumida)
  ), pagina_ as (
    select * from filtradas x
    where coalesce(tipo_, 'todas') not in ('conta', 'ficha') or x.tipo = tipo_
    order by x.desde desc, x.id
    limit por offset (pag - 1) * por
  )
  select jsonb_build_object(
    'total', (select count(*) from filtradas x where coalesce(tipo_, 'todas') not in ('conta', 'ficha') or x.tipo = tipo_),
    'contas', (select count(*) from filtradas where tipo = 'conta'),
    'fichas', (select count(*) from filtradas where tipo = 'ficha'),
    'por_filtro', (select jsonb_build_object(
        'nota_baixa', count(*) filter (where f_nota_baixa), 'com_falta', count(*) filter (where f_com_falta),
        'com_horario', count(*) filter (where f_com_horario), 'sumida', count(*) filter (where f_sumida)) from com_tudo),
    'pagina', pag, 'por_pagina', por,
    'linhas', coalesce((
      select jsonb_agg(jsonb_build_object(
        'tipo', x.tipo, 'id', x.id, 'nome', x.nome, 'telefone', x.telefone, 'email', x.email,
        'desde', x.desde, 'de_teste', x.de_teste,
        'saloes', s.nomes, 'atendimentos', x.atendimentos, 'faltas', x.faltas,
        'ultimo', x.ultimo, 'proximo', x.proximo,
        'avaliacoes', x.avaliacoes, 'nota_media', x.nota_media
      ) order by x.desde desc, x.id)
      from pagina_ x
      left join lateral (
        select string_agg(distinct sl.name, ', ') as nomes
        from public.salons sl
        where (x.tipo = 'ficha' and sl.id = x.salao_id)
           or (x.tipo = 'conta' and (
                 exists (select 1 from public.vinculos v where v.client_id = x.id and v.salon_id = sl.id and v.saiu_em is null)
                 or exists (select 1 from public.salao_clientes f where f.client_id = x.id and f.salon_id = sl.id)
                 or exists (select 1 from public.appointments a where a.client_id = x.id and a.salon_id = sl.id)))
      ) s on true), '[]'::jsonb)
  ) into r;
  return r;
end;
$$;
revoke execute on function public.plataforma_clientes(text, text, uuid, integer, integer, text) from public, anon;
grant execute on function public.plataforma_clientes(text, text, uuid, integer, integer, text) to authenticated;

-- quem exportou a lista, quantas linhas e com que filtro (a planilha sai do navegador; aqui fica o rastro)
create or replace function public.plataforma_clientes_exportou(quantas integer, filtros jsonb default null)
returns void
language plpgsql
security definer set search_path = public
as $$
begin
  if not public.eh_plataforma() then raise exception 'Sem permissão' using errcode = '42501'; end if;
  perform public.plataforma_cliente_anotar('exportou', null, null, null,
    jsonb_build_object('quantas', greatest(coalesce(quantas, 0), 0)) || coalesce(filtros, '{}'::jsonb));
end;
$$;
revoke execute on function public.plataforma_clientes_exportou(integer, jsonb) from public, anon;
grant execute on function public.plataforma_clientes_exportou(integer, jsonb) to authenticated;
