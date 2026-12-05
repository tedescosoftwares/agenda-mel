-- 320: separa assinaturas por ambiente real. Legado não pode ser inferido pelo papel.
alter table public.push_subscriptions add column if not exists ambiente text check (ambiente in ('cliente','pro'));
create index if not exists push_subscriptions_user_ambiente on public.push_subscriptions(user_id,ambiente);
-- O ambiente vem da rota específica quando existe; caso contrário, do papel.
-- Plataforma tem testes em ambos os ambientes, com rota /plataforma.
create or replace function public.ambiente_do_push(uid_ uuid, tipo_ text, rota_ text)
returns text language sql stable security definer set search_path=public as $$
  select case
    when tipo_='push_plataforma_pro' then 'pro'
    when p.role='plataforma' then case when rota_ like '/pro/%' or rota_ like '/admin/%' then 'pro' when rota_ like '/cliente/%' then 'cliente' else null end
    when rota_='/cliente' or rota_ like '/cliente/%' then 'cliente'
    when rota_ in ('/pro','/admin') or rota_ like '/pro/%' or rota_ like '/admin/%' then 'pro'
    when p.role='cliente' then 'cliente'
    when p.role in ('admin','profissional') then 'pro'
    else null end from public.profiles p where p.id=uid_;
$$;
revoke execute on function public.ambiente_do_push(uuid,text,text) from public, anon, authenticated;
create or replace function public.registrar_celular_ambiente(endpoint_ text, p256dh_ text, auth_ text, agente_ text, ambiente_ text)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  eu uuid := auth.uid();
  antes uuid;
begin
  if eu is null then raise exception 'Entre na conta para ligar os avisos.'; end if;
  if coalesce(endpoint_, '') !~ '^https://' or length(endpoint_) > 2000
     or coalesce(p256dh_, '') = '' or coalesce(auth_, '') = '' then
    raise exception 'Assinatura de avisos inválida.';
  end if;
  if ambiente_ is null or ambiente_ not in ('cliente','pro') then raise exception 'Ambiente inválido.'; end if;
  if not exists (select 1 from public.profiles p where p.id=eu and (p.role='plataforma' or (p.role='cliente' and ambiente_='cliente') or (p.role in ('admin','profissional') and ambiente_='pro'))) then
    delete from public.push_subscriptions where endpoint=endpoint_ and user_id=eu;
    return jsonb_build_object('ok',false,'motivo','ambiente incompatível');
  end if;
  select s.user_id into antes from public.push_subscriptions s where s.endpoint = endpoint_;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, agente, ambiente)
  values (eu, endpoint_, p256dh_, auth_, left(agente_, 200), ambiente_)
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
        agente = excluded.agente, ambiente=excluded.ambiente, falhas = 0;
  return jsonb_build_object('ok', true, 'novo', antes is null, 'trocou_de_conta', antes is not null and antes <> eu);
end;
$$;
revoke execute on function public.registrar_celular_ambiente(text, text, text, text, text) from public, anon;
grant execute on function public.registrar_celular_ambiente(text, text, text, text, text) to authenticated;

create or replace function public.puxar_push(quantos integer default 30)
returns table (
  notification_id uuid, user_id uuid, kind text, title text, body text, action_url text,
  celulares jsonb, nao_lidos integer, aparelhos jsonb
)
language plpgsql
security definer set search_path = public
as $$
begin
  return query
  with lote as (
    select n.id from public.notifications n
    where n.push_em is null
      and n.created_at > now() - interval '24 hours'
      and (exists (select 1 from public.push_subscriptions s where s.user_id = n.user_id and (s.ambiente=public.ambiente_do_push(n.user_id,n.kind,n.action_url) or (public.ambiente_do_push(n.user_id,n.kind,n.action_url) is null and s.ambiente is not null)))
        or exists (select 1 from public.push_tokens_app t where t.user_id = n.user_id and (t.variante=public.ambiente_do_push(n.user_id,n.kind,n.action_url) or (public.ambiente_do_push(n.user_id,n.kind,n.action_url) is null and t.variante is not null))))
    order by n.created_at
    limit greatest(1, least(coalesce(quantos, 30), 100))
    for update skip locked
  ),
  marcados as (
    update public.notifications n set push_em = now()
    from lote where n.id = lote.id
    returning n.*
  )
  select m.id, m.user_id, m.kind, m.title, m.body, m.action_url,
         (select jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth))
          from public.push_subscriptions s where s.user_id = m.user_id and (s.ambiente=public.ambiente_do_push(m.user_id,m.kind,m.action_url) or (public.ambiente_do_push(m.user_id,m.kind,m.action_url) is null and s.ambiente is not null))),
         (select count(*)::integer from public.notifications x
           where x.user_id = m.user_id and x.read_at is null
             and (x.expires_at is null or x.expires_at > now())),
         (select jsonb_agg(jsonb_build_object('id', t.id, 'token', t.token, 'plataforma', t.plataforma))
          from public.push_tokens_app t where t.user_id = m.user_id and (t.variante=public.ambiente_do_push(m.user_id,m.kind,m.action_url) or (public.ambiente_do_push(m.user_id,m.kind,m.action_url) is null and t.variante is not null)))
  from marcados m;

  -- avisos antigos de quem não tem celular nem app cadastrado: não ficam na fila
  update public.notifications set push_em = now(), push_resultado = 'sem celular'
  where push_em is null and created_at <= now() - interval '24 hours';
end;
$$;
revoke execute on function public.puxar_push(integer) from public, anon, authenticated;


grant execute on function public.puxar_push(integer) to service_role;
create or replace function public.chutar_push()
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  url text; chave text; pedido bigint;
begin
  if not exists (select 1 from public.notifications n where n.push_em is null and n.created_at > now() - interval '24 hours'
                 and (exists (select 1 from public.push_subscriptions s where s.user_id = n.user_id and (s.ambiente=public.ambiente_do_push(n.user_id,n.kind,n.action_url) or (public.ambiente_do_push(n.user_id,n.kind,n.action_url) is null and s.ambiente is not null)))
                   or exists (select 1 from public.push_tokens_app t where t.user_id = n.user_id and (t.variante=public.ambiente_do_push(n.user_id,n.kind,n.action_url) or (public.ambiente_do_push(n.user_id,n.kind,n.action_url) is null and t.variante is not null))))) then
    return jsonb_build_object('ok', true, 'vazio', true);
  end if;
  begin
    execute $q$ select decrypted_secret from vault.decrypted_secrets where name = 'mimo_url' $q$ into url;
    execute $q$ select decrypted_secret from vault.decrypted_secrets where name = 'mimo_service_role' $q$ into chave;
  exception when others then
    return jsonb_build_object('ok', false, 'motivo', 'Vault indisponível: ' || sqlerrm);
  end;
  if url is null or chave is null then
    return jsonb_build_object('ok', false, 'motivo', 'sem credenciais — rode select public.ligar_relogio(url, chave)');
  end if;
  begin
    execute format(
      $q$ select net.http_post(url := %L, headers := %L::jsonb, body := '{}'::jsonb, timeout_milliseconds := 30000) $q$,
      rtrim(url, '/') || '/functions/v1/enviar-push',
      jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || chave)::text)
    into pedido;
  exception when others then
    return jsonb_build_object('ok', false, 'motivo', 'pg_net indisponível: ' || sqlerrm);
  end;
  return jsonb_build_object('ok', true, 'pedido', pedido);
end;
$$;
revoke execute on function public.chutar_push() from public, anon, authenticated;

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
  cross join lateral (select count(*) n, max(z.ultimo_ok) ultimo from public.push_subscriptions z where z.user_id=p.id and z.ambiente='pro') a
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
  select count(*), coalesce(sum((select count(*) from public.push_subscriptions s where s.user_id=novos.user_id and s.ambiente='pro')),0) into n,devices from novos;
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
    'push_aparelhos', (select count(*) from public.push_subscriptions z where z.user_id=p.id and z.ambiente='pro'),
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

notify pgrst,'reload schema';

create or replace function public.registrar_celular(endpoint_ text, p256dh_ text, auth_ text, agente_ text default null)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  eu uuid := auth.uid();
  antes uuid;
begin
  if eu is null then raise exception 'Entre na conta para ligar os avisos.'; end if;
  if coalesce(endpoint_, '') !~ '^https://' or length(endpoint_) > 2000
     or coalesce(p256dh_, '') = '' or coalesce(auth_, '') = '' then
    raise exception 'Assinatura de avisos inválida.';
  end if;
  select s.user_id into antes from public.push_subscriptions s where s.endpoint = endpoint_;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, agente)
  values (eu, endpoint_, p256dh_, auth_, left(agente_, 200))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
        agente = excluded.agente, ambiente = case when push_subscriptions.user_id=excluded.user_id then push_subscriptions.ambiente else null end, falhas = 0;
  return jsonb_build_object('ok', true, 'novo', antes is null, 'trocou_de_conta', antes is not null and antes <> eu);
end;
$$;
revoke execute on function public.registrar_celular(text, text, text, text) from public, anon;
grant execute on function public.registrar_celular(text, text, text, text) to authenticated;


create or replace function public.plataforma_celulares_push(email_ text default null)
returns jsonb
language plpgsql
stable
security definer set search_path = public
as $$
declare alvo uuid; n integer; nome text;
begin
  if not public.eh_plataforma() then raise exception 'Só a plataforma.'; end if;
  if nullif(btrim(coalesce(email_, '')), '') is null then
    alvo := auth.uid();
  else
    select u.id into alvo from auth.users u where lower(u.email) = lower(btrim(email_));
    if alvo is null then return jsonb_build_object('ok', false, 'motivo', 'Ninguém com esse e-mail.'); end if;
  end if;
  select count(*) into n from public.push_subscriptions s where s.user_id = alvo and s.ambiente is not null and (public.ambiente_do_push(alvo,'teste_push',null) is null or s.ambiente=public.ambiente_do_push(alvo,'teste_push',null));
  select p.full_name into nome from public.profiles p where p.id = alvo;
  return jsonb_build_object('ok', true, 'celulares', n, 'nome', nome);
end;
$$;
revoke execute on function public.plataforma_celulares_push(text) from public, anon;
grant execute on function public.plataforma_celulares_push(text) to authenticated;

-- manda o modelo (com os dados de exemplo) para os aparelhos de quem está logada, ou de alguém pelo e-mail
create or replace function public.plataforma_testar_push(chave_ text, texto_ text, email_ text default null)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare alvo uuid; n integer; saida text; linhas text[]; tit text; corpo text; nome text;
begin
  if not public.eh_plataforma() then raise exception 'Só a plataforma.'; end if;
  if nullif(btrim(coalesce(email_, '')), '') is null then
    alvo := auth.uid();
  else
    select u.id into alvo from auth.users u where lower(u.email) = lower(btrim(email_));
    if alvo is null then raise exception 'Ninguém com o e-mail %.', btrim(email_); end if;
  end if;
  select count(*) into n from public.push_subscriptions s where s.user_id = alvo and s.ambiente is not null and (public.ambiente_do_push(alvo,'teste_push',null) is null or s.ambiente=public.ambiente_do_push(alvo,'teste_push',null));
  if n = 0 then
    raise exception 'Nenhum aparelho com avisos ligados. Instale o app, entre com essa conta e permita os avisos.';
  end if;
  saida := public.plataforma_previa(texto_, chave_);
  linhas := regexp_split_to_array(coalesce(saida, ''), E'\n');
  tit := coalesce(nullif(btrim(coalesce(linhas[1], '')), ''), 'Teste do MIMO');
  corpo := nullif(btrim(array_to_string(linhas[2:], E'\n')), '');
  perform public.notificar(alvo, 'teste_push', tit, corpo, case when public.ambiente_do_push(alvo,'teste_push',null) is null then '/plataforma/mensagens' else '/' end, jsonb_build_object('teste', true));
  select p.full_name into nome from public.profiles p where p.id = alvo;
  return jsonb_build_object('ok', true, 'celulares', n, 'nome', nome, 'titulo', tit, 'texto', corpo);
end;
$$;
revoke execute on function public.plataforma_testar_push(text, text, text) from public, anon;
grant execute on function public.plataforma_testar_push(text, text, text) to authenticated;

notify pgrst,'reload schema';
