-- 317 · Central de push manual da Plataforma, sem expor endpoints ou chaves.
-- A instalação é uma evidência histórica; a assinatura push é a disponibilidade atual observada.
create or replace function public.plataforma_publico_push_pro()
returns table (user_id uuid, nome text, salao_id uuid, salao text, papel text, sistemas jsonb, aparelhos bigint, ultimo_ok timestamptz)
language sql stable security definer set search_path = public as $$
  with membros as (
    select s.owner_id as uid, s.id as sid, 'dona'::text as tipo
    from public.salons s where s.active and s.owner_id is not null
    union
    select f.user_id, f.salon_id, 'profissional'
    from public.professionals f join public.salons s on s.id=f.salon_id
    where f.active and s.active and f.user_id is not null
      and s.owner_id is distinct from f.user_id
  )
  select p.id, p.full_name, s.id, s.name, m.tipo,
    coalesce(i.sistemas, '[]'::jsonb), a.n, a.ultimo
  from membros m join public.profiles p on p.id=m.uid join public.salons s on s.id=m.sid
  left join lateral (select jsonb_agg(z.sistema order by z.sistema) sistemas from public.instalacoes_pro z where z.user_id=p.id) i on true
  cross join lateral (select count(*) n, max(z.ultimo_ok) ultimo from public.push_subscriptions z where z.user_id=p.id) a
  where public.eh_plataforma() and p.role in ('admin','profissional')
  order by s.name, m.tipo, p.full_name;
$$;
revoke execute on function public.plataforma_publico_push_pro() from public, anon;
grant execute on function public.plataforma_publico_push_pro() to authenticated;

create or replace function public.plataforma_enviar_push_pro(contas_ uuid[], titulo_ text, texto_ text, pedido_ uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n integer; solicitados integer; existentes integer; devices bigint;
begin
  if not public.eh_plataforma() then raise exception 'Só a plataforma.'; end if;
  titulo_ := btrim(coalesce(titulo_, '')); texto_ := btrim(coalesce(texto_, ''));
  if length(titulo_) not between 3 and 80 or length(texto_) not between 1 and 300 then raise exception 'Título de 3 a 80 e texto de 1 a 300 caracteres.'; end if;
  if pedido_ is null or coalesce(cardinality(contas_),0) not between 1 and 500 then raise exception 'Selecione de 1 a 500 contas.'; end if;
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
  select count(*) into existentes from public.notifications x where x.kind='push_plataforma_pro' and x.data->>'pedido'=pedido_::text and x.data->>'autor'=auth.uid()::text;
  if existentes > 0 then return jsonb_build_object('enfileiradas', existentes, 'repetido', true); end if;
  select count(distinct x) into solicitados from unnest(contas_) x;
  with alvos as (
    select distinct a.user_id from public.plataforma_publico_push_pro() a where a.user_id=any(contas_) and a.aparelhos>0
  ), novos as (
    insert into public.notifications(user_id,kind,title,body,action_url,data)
    select user_id,'push_plataforma_pro',titulo_,texto_,'/',jsonb_build_object('pedido',pedido_,'autor',auth.uid()) from alvos
    returning user_id
  )
  select count(*), coalesce(sum((select count(*) from public.push_subscriptions s where s.user_id=novos.user_id)),0) into n,devices from novos;
  if n>0 then perform public.chutar_agora(); end if;
  return jsonb_build_object('enfileiradas',n,'ignoradas',solicitados-n,'assinaturas',devices);
end $$;
revoke execute on function public.plataforma_enviar_push_pro(uuid[],text,text,uuid) from public, anon;
grant execute on function public.plataforma_enviar_push_pro(uuid[],text,text,uuid) to authenticated;

-- Acrescenta a disponibilidade ao mesmo retorno que abastece Pessoas.
-- 316 · Pessoas: instalações por conta e destinos reais, sem procurar pelo nome.
create or replace function public.plataforma_pessoas_detalhes(contas_ uuid[])
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.eh_plataforma() then coalesce(jsonb_object_agg(p.id::text, jsonb_build_object(
    'id', p.id, 'nome', p.full_name, 'email', u.email, 'telefone', p.phone, 'papel', p.role,
    'sistemas', case when p.role in ('admin','profissional') and
      (exists (select 1 from public.salons s where s.owner_id = p.id)
       or exists (select 1 from public.professionals f where f.user_id = p.id and f.active))
      then coalesce((select jsonb_agg(i.sistema order by i.sistema) from public.instalacoes_pro i where i.user_id = p.id), '[]'::jsonb) end,
    'push_aparelhos', (select count(*) from public.push_subscriptions z where z.user_id=p.id),
    'destinos', coalesce((select jsonb_agg(to_jsonb(d) order by d.ordem, d.nome, d.salao_id, d.ficha_id)
      from (
        select s.id as salao_id, s.name as nome, 'dona'::text as tipo, null::uuid as ficha_id, 1 as ordem
        from public.salons s where s.owner_id = p.id
        union all
        select s.id, s.name, 'profissional', f.id, 2
        from public.professionals f join public.salons s on s.id = f.salon_id where f.user_id = p.id and f.active
        union all
        select distinct s.id, s.name, m.papel, null::uuid, 3
        from public.salon_members m join public.salons s on s.id = m.salon_id
        where m.user_id = p.id and m.papel in ('admin','recepcao') and s.owner_id is distinct from p.id
        union all
        select distinct s.id, s.name, 'cliente', null::uuid, 4
        from public.vinculos v join public.salons s on s.id = v.salon_id where v.client_id = p.id and v.saiu_em is null
      ) d), '[]'::jsonb)
  )), '{}'::jsonb) end
  from public.profiles p left join auth.users u on u.id = p.id
  where public.eh_plataforma() and p.id = any(contas_) and cardinality(contas_) <= 500;
$$;
revoke execute on function public.plataforma_pessoas_detalhes(uuid[]) from public, anon;
grant execute on function public.plataforma_pessoas_detalhes(uuid[]) to authenticated;
notify pgrst, 'reload schema';
