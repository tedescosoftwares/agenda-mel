-- 436: a cliente na Plataforma, do jeito que o salão já aparece.
--
-- Pessoas mostra as contas, mas a ficha da cliente parava em nome, e-mail, telefone e salões.
-- Quem o salão cadastrou só com nome e telefone (sem conta no app) nem aparecia.
--
--   plataforma_clientes  a lista de todas as clientes: as que têm conta e as fichas sem conta
--                        dos salões, com busca, filtro por tipo e por salão, e paginação no banco
--   plataforma_cliente   a ficha inteira de uma delas: cadastro, salões, agendamentos (para a
--                        frente e o histórico), mensagens que a MIMO mandou e os avisos que ela aceita
--
-- Só a equipe da plataforma chama. O CPF não sai daqui (só "informado ou não"), nem o endereço
-- e as observações que o salão anotou na ficha.

-- 1. a lista ---------------------------------------------------------------------------------
create or replace function public.plataforma_clientes(
  busca text default null, tipo_ text default 'todas', salao_ uuid default null,
  pagina integer default 1, por_pagina integer default 25)
returns jsonb
language plpgsql
stable
security definer set search_path = public
as $$
declare
  b text := nullif(btrim(coalesce(busca, '')), '');
  digitos text := regexp_replace(coalesce(busca, ''), '\D', '', 'g');
  por integer := greatest(1, least(coalesce(por_pagina, 25), 100));
  pag integer := greatest(1, coalesce(pagina, 1));
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  r jsonb;
begin
  if not public.eh_plataforma() then raise exception 'Sem permissão' using errcode = '42501'; end if;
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
  ), pagina_ as (
    select * from achadas x
    where coalesce(tipo_, 'todas') not in ('conta', 'ficha') or x.tipo = tipo_
    order by x.desde desc, x.id
    limit por offset (pag - 1) * por
  )
  select jsonb_build_object(
    'total', (select count(*) from achadas x where coalesce(tipo_, 'todas') not in ('conta', 'ficha') or x.tipo = tipo_),
    'contas', (select count(*) from achadas where tipo = 'conta'),
    'fichas', (select count(*) from achadas where tipo = 'ficha'),
    'pagina', pag, 'por_pagina', por,
    'linhas', coalesce((
      select jsonb_agg(jsonb_build_object(
        'tipo', x.tipo, 'id', x.id, 'nome', x.nome, 'telefone', x.telefone, 'email', x.email,
        'desde', x.desde, 'de_teste', x.de_teste,
        'saloes', s.nomes, 'atendimentos', coalesce(h.atendimentos, 0), 'faltas', coalesce(h.faltas, 0),
        'ultimo', h.ultimo, 'proximo', h.proximo
      ) order by x.desde desc, x.id)
      from pagina_ x
      left join lateral (
        select count(*) filter (where a.status = 'concluido')::integer as atendimentos,
               count(*) filter (where a.status = 'faltou')::integer as faltas,
               max(a.date) filter (where a.status = 'concluido') as ultimo,
               min(a.date) filter (where a.date >= hoje and a.status in ('pendente', 'confirmado', 'aguardando_pagamento')) as proximo
        from public.appointments a
        where (x.tipo = 'conta' and (a.client_id = x.id or a.ficha_id in (select f.id from public.salao_clientes f where f.client_id = x.id)))
           or (x.tipo = 'ficha' and a.ficha_id = x.id)
      ) h on true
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
revoke execute on function public.plataforma_clientes(text, text, uuid, integer, integer) from public, anon;
grant execute on function public.plataforma_clientes(text, text, uuid, integer, integer) to authenticated;

-- 2. a ficha inteira --------------------------------------------------------------------------
-- tipo_ 'conta' (id do perfil) ou 'ficha' (id da ficha que o salão criou). Ficha que já virou
-- conta devolve a ficha da conta: é a mesma pessoa.
create or replace function public.plataforma_cliente(tipo_ text, id_ uuid)
returns jsonb
language plpgsql
stable
security definer set search_path = public
as $$
declare
  p public.profiles%rowtype;
  f public.salao_clientes%rowtype;
  chave text;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  cadastro jsonb; r jsonb;
begin
  if not public.eh_plataforma() then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if tipo_ = 'ficha' then
    select * into f from public.salao_clientes where id = id_;
    if not found then return null; end if;
    if f.client_id is not null then return public.plataforma_cliente('conta', f.client_id); end if;
    chave := f.telefone_chave;
    cadastro := jsonb_build_object(
      'tipo', 'ficha', 'id', f.id, 'nome', btrim(f.nome || ' ' || coalesce(f.sobrenome, '')),
      'telefone', f.telefone, 'sem_whatsapp', f.sem_whatsapp, 'email', f.email, 'nascimento', f.nascimento,
      'cidade', nullif(btrim(concat_ws(' / ', nullif(btrim(f.cidade), ''), nullif(btrim(f.uf), ''))), ''),
      'desde', f.criado_em, 'salao_id', f.salon_id,
      'salao', (select name from public.salons where id = f.salon_id),
      'cadastrada_por', (select full_name from public.profiles where id = f.criado_por));
  elsif tipo_ = 'conta' then
    select * into p from public.profiles where id = id_;
    if not found then return null; end if;
    chave := p.phone_chave;
    cadastro := jsonb_build_object(
      'tipo', 'conta', 'id', p.id, 'nome', coalesce(nullif(btrim(p.full_name), ''), 'Sem nome'), 'papel', p.role,
      'telefone', p.phone, 'telefone_verificado', p.phone_verificado_em is not null,
      'email', (select u.email from auth.users u where u.id = p.id), 'nascimento', p.nascimento,
      'desde', p.created_at, 'primeiro_acesso', p.primeiro_acesso_em,
      'ultimo_acesso', (select (to_jsonb(u) ->> 'last_sign_in_at')::timestamptz from auth.users u where u.id = p.id),
      'cpf_informado', p.cpf is not null, 'de_teste', p.de_teste,
      'termos_em', p.aceitou_termos_em, 'termos_versao', p.termos_versao,
      'aceita_lembretes', p.accepts_reminders, 'aceita_email', p.aceita_email, 'aceita_ofertas', p.marketing_ok,
      'app', coalesce((select jsonb_agg(i.sistema order by i.sistema) from public.instalacoes_cliente i where i.user_id = p.id), '[]'::jsonb));
  else
    raise exception 'Tipo inválido: use conta ou ficha';
  end if;

  with dela as (   -- todos os horários dela: pela conta, pelas fichas ligadas à conta, ou pela ficha sem conta
    select a.* from public.appointments a
    where (tipo_ = 'conta' and (a.client_id = id_ or a.ficha_id in (select x.id from public.salao_clientes x where x.client_id = id_)))
       or (tipo_ = 'ficha' and a.ficha_id = id_)
  ), casas as (
    select sl.id, sl.name,
           v.como, v.criado_em as vinculo_em, v.saiu_em,
           (select x.id from public.salao_clientes x where x.salon_id = sl.id and ((tipo_ = 'conta' and x.client_id = id_) or (tipo_ = 'ficha' and x.id = id_))) as ficha_id
    from public.salons sl
    left join public.vinculos v on v.salon_id = sl.id and tipo_ = 'conta' and v.client_id = id_
    where v.id is not null
       or exists (select 1 from dela a where a.salon_id = sl.id)
       or exists (select 1 from public.salao_clientes x where x.salon_id = sl.id and ((tipo_ = 'conta' and x.client_id = id_) or (tipo_ = 'ficha' and x.id = id_)))
  ), recados as (
    select o.* from public.message_outbox o
    where (tipo_ = 'conta' and o.client_id = id_)
       or o.appointment_id in (select a.id from dela a)
       or (chave is not null and o.client_id is null and public.telefone_chave(o.telefone) = chave
           and (tipo_ = 'conta' or o.salon_id = f.salon_id))
  )
  select jsonb_build_object(
    'cadastro', cadastro,
    'resumo', (select jsonb_build_object(
        'concluidos', count(*) filter (where status = 'concluido'),
        'faltas', count(*) filter (where status = 'faltou'),
        'cancelados', count(*) filter (where status = 'cancelado'),
        'proximos', count(*) filter (where date >= hoje and status in ('pendente', 'confirmado', 'aguardando_pagamento')),
        'primeiro', min(date) filter (where status = 'concluido'),
        'ultimo', max(date) filter (where status = 'concluido'),
        'gasto_cents', coalesce(sum(price_cents) filter (where status = 'concluido'), 0)) from dela),
    'saloes', coalesce((select jsonb_agg(jsonb_build_object(
        'salao_id', c.id, 'nome', c.name, 'como', c.como, 'vinculo_em', c.vinculo_em, 'saiu_em', c.saiu_em, 'ficha_id', c.ficha_id,
        'atendimentos', (select count(*) from dela a where a.salon_id = c.id and a.status = 'concluido'),
        'ultimo', (select max(a.date) from dela a where a.salon_id = c.id and a.status = 'concluido'),
        'proximo', (select min(a.date) from dela a where a.salon_id = c.id and a.date >= hoje and a.status in ('pendente', 'confirmado', 'aguardando_pagamento'))
      ) order by c.name) from casas c), '[]'::jsonb),
    'agendamentos_total', (select count(*) from dela),
    'agendamentos', coalesce((select jsonb_agg(to_jsonb(t) order by t.data desc, t.hora desc) from (
        select a.id, a.date as data, to_char(a.start_time, 'HH24:MI') as hora, to_char(a.end_time, 'HH24:MI') as fim,
               a.status, a.date >= hoje and a.status in ('pendente', 'confirmado', 'aguardando_pagamento') as futuro,
               a.salon_id as salao_id, (select name from public.salons where id = a.salon_id) as salao,
               coalesce((select string_agg(i.name, ' + ' order by i.ordem) from public.appointment_services i where i.appointment_id = a.id),
                        a.service_name, (select name from public.services where id = a.service_id)) as servico,
               (select name from public.professionals where id = a.professional_id) as profissional,
               a.price_cents as preco_cents, a.cancelado_por, a.motivo_cancelamento as motivo,
               a.remarcado_para is not null as remarcado, a.created_at as marcado_em
        from dela a order by a.date desc, a.start_time desc limit 300) t), '[]'::jsonb),
    'mensagens_total', (select count(*) from recados),
    'mensagens', coalesce((select jsonb_agg(to_jsonb(t) order by t.quando desc) from (
        select o.id, coalesce(o.enviado_em, o.criado_em) as quando, o.kind as tipo, o.titulo, o.status, o.erro, o.canal,
               (select name from public.salons where id = o.salon_id) as salao, left(o.corpo, 600) as corpo
        from recados o order by coalesce(o.enviado_em, o.criado_em) desc limit 80) t), '[]'::jsonb),
    'mesmo_telefone', case when chave is null then '[]'::jsonb else coalesce((select jsonb_agg(to_jsonb(t)) from (
        select 'ficha'::text as tipo, x.id, btrim(x.nome || ' ' || coalesce(x.sobrenome, '')) as nome,
               (select name from public.salons where id = x.salon_id) as salao
        from public.salao_clientes x
        where x.telefone_chave = chave and x.client_id is null and not (tipo_ = 'ficha' and x.id = id_)
        union all
        select 'conta', q.id, coalesce(nullif(btrim(q.full_name), ''), 'Sem nome'), null
        from public.profiles q
        where q.phone_chave = chave and q.role = 'cliente' and not (tipo_ = 'conta' and q.id = id_)
        limit 20) t), '[]'::jsonb) end
  ) into r;
  return r;
end;
$$;
revoke execute on function public.plataforma_cliente(text, uuid) from public, anon;
grant execute on function public.plataforma_cliente(text, uuid) to authenticated;
