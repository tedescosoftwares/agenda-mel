-- 442: saber quem das clientes tem conta e quem tem o app (Plataforma, Clientes).
--
-- A lista dizia "com conta" ou "sem conta", mas ter conta não é ter o app: muita cliente entra pelo
-- link no navegador. Duas evidências já existiam no banco e não chegavam aqui:
--   app da loja             o aparelho registrou o token de avisos (push_tokens_app, variante cliente; 152)
--   instalado pelo navegador  ela instalou ou abriu pelo ícone (instalacoes_cliente; 396)
-- As duas são evidência positiva: dizem que o app esteve lá, não que continua instalado.
--
-- plataforma_clientes ganha o parâmetro app_ ('com' = tem app; 'sem' = tem conta e não tem app), devolve
-- app_loja e app_web em cada linha e as contagens com_app e conta_sem_app. A assinatura muda, então a
-- anterior sai antes. plataforma_cliente (a da 441, inteira) devolve os aparelhos do app da loja em
-- cadastro.app_loja.

drop function if exists public.plataforma_clientes(text, text, uuid, integer, integer, text);
CREATE OR REPLACE FUNCTION public.plataforma_clientes(busca text DEFAULT NULL::text, tipo_ text DEFAULT 'todas'::text, salao_ uuid DEFAULT NULL::uuid, pagina integer DEFAULT 1, por_pagina integer DEFAULT 25, filtro_ text DEFAULT NULL::text, app_ text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  if app_ is not null and app_ not in ('com', 'sem') then raise exception 'Filtro de app desconhecido: %', app_; end if;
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
  ), lojas as (   -- o app da loja: o aparelho registrou o token de avisos (152)
    select t.user_id as id, array_agg(distinct t.plataforma order by t.plataforma) as onde
    from public.push_tokens_app t where t.variante = 'cliente' group by t.user_id
  ), webs as (    -- o app instalado pelo navegador: instalou ou abriu pelo ícone (396)
    select i.user_id as id, array_agg(i.sistema order by i.sistema) as onde
    from public.instalacoes_cliente i group by i.user_id
  ), com_tudo as (
    select x.*, coalesce(h.atendimentos, 0) as atendimentos, coalesce(h.faltas, 0) as faltas, h.ultimo, h.proximo,
           coalesce(n.quantas, 0) as avaliacoes, n.media as nota_media,
           lj.onde as app_loja, wb.onde as app_web, (lj.id is not null or wb.id is not null) as tem_app,
           coalesce(n.baixas, 0) > 0 as f_nota_baixa,
           coalesce(h.faltas, 0) > 0 as f_com_falta,
           h.proximo is not null as f_com_horario,
           (h.ultimo is not null and h.ultimo < hoje - 60 and h.proximo is null) as f_sumida
    from achadas x
    left join nums h on h.tipo = x.tipo and h.id = x.id
    left join notas n on x.tipo = 'conta' and n.id = x.id
    left join lojas lj on x.tipo = 'conta' and lj.id = x.id
    left join webs wb on x.tipo = 'conta' and wb.id = x.id
  ), sem_app_ as (   -- com o filtro de atenção, antes do filtro de app: é daqui que saem as contagens de app
    select * from com_tudo x
    where filtro_ is null
       or (filtro_ = 'nota_baixa' and x.f_nota_baixa) or (filtro_ = 'com_falta' and x.f_com_falta)
       or (filtro_ = 'com_horario' and x.f_com_horario) or (filtro_ = 'sumida' and x.f_sumida)
  ), filtradas as (
    select * from sem_app_ x
    where app_ is null or (app_ = 'com' and x.tem_app) or (app_ = 'sem' and x.tipo = 'conta' and not x.tem_app)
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
    'com_app', (select count(*) from sem_app_ where tem_app),
    'conta_sem_app', (select count(*) from sem_app_ where tipo = 'conta' and not tem_app),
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
        'avaliacoes', x.avaliacoes, 'nota_media', x.nota_media,
        'app_loja', coalesce(to_jsonb(x.app_loja), '[]'::jsonb), 'app_web', coalesce(to_jsonb(x.app_web), '[]'::jsonb)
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
$function$;
revoke execute on function public.plataforma_clientes(text, text, uuid, integer, integer, text, text) from public, anon;
grant execute on function public.plataforma_clientes(text, text, uuid, integer, integer, text, text) to authenticated;

CREATE OR REPLACE FUNCTION public.plataforma_cliente(tipo_ text, id_ uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  p public.profiles%rowtype;
  f public.salao_clientes%rowtype;
  chave text;
  meus text[] := '{}';   -- o telefone dela nas duas formas que o WhatsApp entrega: com e sem o 9
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  cadastro jsonb; r jsonb;
begin
  if not public.eh_plataforma() then raise exception 'Sem permissão' using errcode = '42501'; end if;
  if tipo_ = 'ficha' then
    select * into f from public.salao_clientes where id = id_;
    if not found then return null; end if;
    if f.client_id is not null then return public.plataforma_cliente('conta', f.client_id); end if;
    chave := f.telefone_chave;
    meus := public.telefone_variantes(f.telefone);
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
    meus := public.telefone_variantes(p.phone);
    cadastro := jsonb_build_object(
      'tipo', 'conta', 'id', p.id, 'nome', coalesce(nullif(btrim(p.full_name), ''), 'Sem nome'), 'papel', p.role,
      'telefone', p.phone, 'telefone_verificado', p.phone_verificado_em is not null,
      'email', (select u.email from auth.users u where u.id = p.id), 'nascimento', p.nascimento,
      'desde', p.created_at, 'primeiro_acesso', p.primeiro_acesso_em,
      'ultimo_acesso', (select (to_jsonb(u) ->> 'last_sign_in_at')::timestamptz from auth.users u where u.id = p.id),
      'cpf_informado', p.cpf is not null, 'de_teste', p.de_teste,
      'termos_em', p.aceitou_termos_em, 'termos_versao', p.termos_versao,
      'aceita_lembretes', p.accepts_reminders, 'aceita_email', p.aceita_email, 'aceita_ofertas', p.marketing_ok,
      'app', coalesce((select jsonb_agg(i.sistema order by i.sistema) from public.instalacoes_cliente i where i.user_id = p.id), '[]'::jsonb),
      'app_loja', coalesce((select jsonb_agg(jsonb_build_object('plataforma', t.plataforma, 'aparelho', t.aparelho, 'visto', coalesce(t.ultimo_ok, t.atualizado_em)) order by t.atualizado_em desc)
                            from public.push_tokens_app t where t.user_id = p.id and t.variante = 'cliente'), '[]'::jsonb));
  else
    raise exception 'Tipo inválido: use conta ou ficha';
  end if;

  -- o registro de quem consultou: uma linha por pessoa da equipe a cada meia hora, para não virar ruído
  if not exists (select 1 from public.plataforma_clientes_registro g
                 where g.por = auth.uid() and g.acao = 'abriu' and g.tipo = tipo_ and g.alvo = id_ and g.em > now() - interval '30 minutes') then
    perform public.plataforma_cliente_anotar('abriu', tipo_, id_, cadastro ->> 'nome', null);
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
       -- sem destinatária com conta, vale o telefone: o dela, ou o que o salão anotou naquele horário.
       -- O aviso que foi para a profissional sobre um horário dela tem outro telefone e fica de fora.
       or (o.client_id is null and (
             (cardinality(meus) > 0 and public.telefone_chave(o.telefone) = any(meus) and (tipo_ = 'conta' or o.salon_id = f.salon_id))
             or exists (select 1 from dela a where a.id = o.appointment_id and a.guest_phone is not null
                        and public.telefone_chave(o.telefone) = any(public.telefone_variantes(a.guest_phone)))))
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
    'avaliacoes_total', (select count(*) from public.reviews v where tipo_ = 'conta' and v.client_id = id_),
    'nota_media', (select round(avg(v.nota), 1) from public.reviews v where tipo_ = 'conta' and v.client_id = id_),
    'avaliacoes_por_nota', (select coalesce(jsonb_object_agg(g.nota::text, g.n), '{}'::jsonb)
        from (select v.nota, count(*) as n from public.reviews v where tipo_ = 'conta' and v.client_id = id_ group by v.nota) g),
    'avaliacoes_a_fazer', (select count(*) from dela a
        where a.status = 'concluido' and a.avaliacao_pedida_em is not null
          and not exists (select 1 from public.reviews v where v.appointment_id = a.id)),
    'avaliacoes', coalesce((select jsonb_agg(to_jsonb(t) order by t.quando desc) from (
        select v.id, v.created_at as quando, v.nota, nullif(btrim(v.comentario), '') as comentario,
               coalesce(v.salon_id, a.salon_id) as salao_id,
               (select name from public.salons where id = coalesce(v.salon_id, a.salon_id)) as salao,
               (select name from public.professionals where id = v.professional_id) as profissional,
               coalesce((select string_agg(i.name, ' + ' order by i.ordem) from public.appointment_services i where i.appointment_id = a.id),
                        a.service_name, (select name from public.services where id = a.service_id)) as servico,
               a.date as atendimento
        from public.reviews v left join public.appointments a on a.id = v.appointment_id
        where tipo_ = 'conta' and v.client_id = id_
        order by v.created_at desc limit 100) t), '[]'::jsonb),
    'pagamentos', coalesce((select jsonb_agg(to_jsonb(t) order by t.criado_em desc) from (
        select g.id, g.criado_em, g.valor_cents, g.total_cents, g.status, g.pago_em, g.expira_em,
               g.estorno_cents, g.estornado_em, g.motivo_estorno, g.erro, g.credito_ate,
               (select name from public.salons where id = g.salon_id) as salao, g.salon_id as salao_id,
               a.date as atendimento, to_char(a.start_time, 'HH24:MI') as hora,
               coalesce((select string_agg(i.name, ' + ' order by i.ordem) from public.appointment_services i where i.appointment_id = a.id), a.service_name) as servico
        from public.pagamentos g left join public.appointments a on a.id = g.appointment_id
        where (tipo_ = 'conta' and g.client_id = id_) or g.appointment_id in (select d.id from dela d)
        order by g.criado_em desc limit 100) t), '[]'::jsonb),
    'pagamentos_resumo', (select jsonb_build_object(
        'pago_cents', coalesce(sum(g.valor_cents) filter (where g.pago_em is not null), 0),
        'estornado_cents', coalesce(sum(g.estorno_cents) filter (where g.estornado_em is not null), 0),
        'aguardando', count(*) filter (where g.status = 'aguardando'),
        'estorno_pendente', count(*) filter (where g.status = 'estorno_pendente'),
        'total', count(*))
        from public.pagamentos g
        where (tipo_ = 'conta' and g.client_id = id_) or g.appointment_id in (select d.id from dela d)),
    'recebidas_total', (select count(*) from public.whatsapp_inbox w
        where (tipo_ = 'conta' and w.client_id = id_)
           or (cardinality(meus) > 0 and public.telefone_chave(w.telefone) = any(meus) and (tipo_ = 'conta' or w.salon_id = f.salon_id))),
    'recebidas', coalesce((select jsonb_agg(to_jsonb(t) order by t.quando desc) from (
        select w.id, w.recebido_em as quando, left(w.texto, 600) as texto, w.via, w.acao,
               (select name from public.salons where id = w.salon_id) as salao
        from public.whatsapp_inbox w
        where (tipo_ = 'conta' and w.client_id = id_)
           or (cardinality(meus) > 0 and public.telefone_chave(w.telefone) = any(meus) and (tipo_ = 'conta' or w.salon_id = f.salon_id))
        order by w.recebido_em desc limit 80) t), '[]'::jsonb),
    'retornos', coalesce((select jsonb_agg(to_jsonb(t) order by t.quando desc) from (
        select e.id, e.em as quando, e.tipo, e.appointment_id is not null as com_horario,
               (select name from public.salons where id = e.salon_id) as salao,
               (select name from public.services where id = e.service_id) as servico
        from public.retornos_eventos e
        where (tipo_ = 'conta' and (e.client_id = id_ or e.ficha_id in (select x.id from public.salao_clientes x where x.client_id = id_)))
           or (tipo_ = 'ficha' and e.ficha_id = id_)
        order by e.em desc limit 40) t), '[]'::jsonb),
    'fila', coalesce((select jsonb_agg(to_jsonb(t) order by t.criada_em desc) from (
        select w.id, w.created_at as criada_em, w.status, w.date_from as de, w.date_to as ate,
               to_char(w.window_start, 'HH24:MI') as das, to_char(w.window_end, 'HH24:MI') as as_,
               pr.name as profissional, (select name from public.salons where id = pr.salon_id) as salao,
               (select name from public.services where id = w.service_id) as servico
        from public.waitlist_entries w left join public.professionals pr on pr.id = w.professional_id
        where tipo_ = 'conta' and w.client_id = id_
        order by w.created_at desc limit 30) t), '[]'::jsonb),
    'acessos', coalesce((select jsonb_agg(to_jsonb(t) order by t.em desc) from (
        select g.id, g.em, g.acao, coalesce(g.por_nome, 'alguém da equipe') as por, g.detalhe
        from public.plataforma_clientes_registro g
        where g.tipo = tipo_ and g.alvo = id_
        order by g.em desc limit 20) t), '[]'::jsonb),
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
$function$;
revoke execute on function public.plataforma_cliente(text, uuid) from public, anon;
grant execute on function public.plataforma_cliente(text, uuid) to authenticated;
