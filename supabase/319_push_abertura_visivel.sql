-- 319 · Abertura v2: confirmação do primeiro plano e fallback pelo link.
-- Os eventos antigos continuam registrados, mas não são confirmação v2.
alter table public.push_entregas add column if not exists aberta_v2_em timestamptz;
alter table public.push_entregas add column if not exists clique_via_link_em timestamptz;
create or replace function public.push_evento(token_ uuid, evento_ text)
returns boolean language plpgsql security definer set search_path=public as $$
begin
  if evento_ not in ('recebida','exibida','clicada','aberta','aberta_v2') then return false; end if;
  update public.push_entregas set
    recebida_em=case when evento_ in ('recebida','exibida','clicada') then coalesce(recebida_em,now()) else recebida_em end,
    exibida_em=case when evento_ in ('exibida','clicada') then coalesce(exibida_em,now()) else exibida_em end,
    clicada_em=case when evento_='clicada' then coalesce(clicada_em,now()) else clicada_em end,
    aberta_em=case when evento_='aberta' then coalesce(aberta_em,now()) else aberta_em end,
    aberta_v2_em=case when evento_='aberta_v2' then coalesce(aberta_v2_em,now()) else aberta_v2_em end,
    clique_via_link_em=case when evento_='aberta_v2' and clicada_em is null then coalesce(clique_via_link_em,now()) else clique_via_link_em end
  where token=token_ and criada_em>now()-interval '30 days';
  return found;
end $$;
revoke execute on function public.push_evento(uuid,text) from public;
grant execute on function public.push_evento(uuid,text) to anon, authenticated;
create or replace function public.plataforma_historico_push_pro()
returns jsonb language sql stable security definer set search_path=public as $$
  with campanhas as (
    select n.data->>'pedido' pedido, min(n.created_at) quando
    from public.notifications n where public.eh_plataforma() and n.kind='push_plataforma_pro' and n.data->>'pedido' is not null
    group by n.data->>'pedido' order by min(n.created_at) desc limit 50
  ), pessoas as (
    select c.pedido,c.quando,n.id,n.user_id,n.title,n.body,n.push_em,n.push_resultado,p.full_name nome,
      coalesce(e.total,0) tentativas,e.aceita,e.falhou,e.recebida,e.exibida,e.clicada,e.aberta,e.aberta_legada,e.clique_via_link,
      (select string_agg(distinct s.name, ', ') from public.salons s where s.owner_id=n.user_id or exists
        (select 1 from public.professionals f where f.salon_id=s.id and f.user_id=n.user_id and f.active)) saloes
    from campanhas c join public.notifications n on n.kind='push_plataforma_pro' and n.data->>'pedido'=c.pedido
    join public.profiles p on p.id=n.user_id
    left join lateral (select count(*) total,min(aceita_em) aceita,min(falhou_em) falhou,min(recebida_em) recebida,
      min(exibida_em) exibida,min(clicada_em) clicada,min(aberta_v2_em) aberta,min(aberta_em) aberta_legada,min(clique_via_link_em) clique_via_link from public.push_entregas x where x.notification_id=n.id) e on true
  ), grupos as (
    select pedido,quando,min(title) titulo,min(body) texto,count(*) total,
      count(*) filter(where aceita is not null or push_resultado ~ '^[1-9][0-9]*/') aceitas,
      count(*) filter(where recebida is not null) recebidas,
      count(*) filter(where exibida is not null) exibidas,
      count(*) filter(where clicada is not null or clique_via_link is not null) clicadas,
      count(*) filter(where aberta is not null) abertas,
      jsonb_agg(to_jsonb(pessoas) order by nome,id) pessoas
    from pessoas group by pedido,quando
  )
  select case when public.eh_plataforma() then coalesce(jsonb_agg(to_jsonb(grupos) order by quando desc),'[]'::jsonb) end from grupos;
$$;
revoke execute on function public.plataforma_historico_push_pro() from public, anon;
grant execute on function public.plataforma_historico_push_pro() to authenticated;

notify pgrst,'reload schema';
