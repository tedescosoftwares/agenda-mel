-- 438: a ficha da cliente na Plataforma fica completa, e a MIMO passa a registrar quem a consulta.
--
--   plataforma_clientes_registro  quem da equipe abriu a ficha de quem, e o que fez nela (corrigiu,
--                                 juntou cadastros, mexeu nos avisos, reenviou mensagem, exportou a
--                                 lista). Guarda quem, quando e o quê. Não guarda IP.
--   plataforma_cliente            a da 437, inteira, com mais: os pagamentos pelo Pix do app, o que ela
--                                 escreveu no WhatsApp, os convites de retorno, a fila de espera e o
--                                 registro de consultas daquela ficha. Passa a gravar a consulta, por
--                                 isso deixa de ser "stable".

create table if not exists public.plataforma_clientes_registro (
  id uuid primary key default gen_random_uuid(),
  por uuid references public.profiles(id) on delete set null,
  por_nome text,
  acao text not null check (acao in ('abriu', 'corrigiu', 'juntou', 'separou', 'avisos', 'reenviou', 'exportou')),
  tipo text check (tipo in ('conta', 'ficha')),
  alvo uuid,
  alvo_nome text,
  detalhe jsonb,
  em timestamptz not null default now()
);
create index if not exists plataforma_clientes_registro_alvo on public.plataforma_clientes_registro (tipo, alvo, em desc);
create index if not exists plataforma_clientes_registro_em on public.plataforma_clientes_registro (em desc);
alter table public.plataforma_clientes_registro enable row level security;   -- sem política: só as funções abaixo leem e gravam
revoke all on public.plataforma_clientes_registro from anon, authenticated;

-- grava uma linha no registro; só as funções da plataforma chamam
create or replace function public.plataforma_cliente_anotar(acao_ text, tipo_ text, alvo_ uuid, nome_ text, detalhe_ jsonb)
returns void
language sql
security definer set search_path = public
as $$
  insert into public.plataforma_clientes_registro (por, por_nome, acao, tipo, alvo, alvo_nome, detalhe)
  select auth.uid(), (select full_name from public.profiles where id = auth.uid()), acao_, tipo_, alvo_, nome_, detalhe_
  where public.eh_plataforma();
$$;
revoke execute on function public.plataforma_cliente_anotar(text, text, uuid, text, jsonb) from public, anon, authenticated;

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
           or (chave is not null and public.telefone_chave(w.telefone) = chave and (tipo_ = 'conta' or w.salon_id = f.salon_id))),
    'recebidas', coalesce((select jsonb_agg(to_jsonb(t) order by t.quando desc) from (
        select w.id, w.recebido_em as quando, left(w.texto, 600) as texto, w.via, w.acao,
               (select name from public.salons where id = w.salon_id) as salao
        from public.whatsapp_inbox w
        where (tipo_ = 'conta' and w.client_id = id_)
           or (chave is not null and public.telefone_chave(w.telefone) = chave and (tipo_ = 'conta' or w.salon_id = f.salon_id))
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
