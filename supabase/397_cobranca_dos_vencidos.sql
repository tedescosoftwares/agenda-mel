-- 397 · Plataforma › Salões: quem está vencido, e a cobrança disparada à mão (5.92.0).
--
-- O que faltava: a lista de Salões não mostrava a situação do plano de cada um, e os avisos automáticos de fim de
-- teste (234) só chegam no app e no push (o WhatsApp deles depende de um horário/profissional, que esses avisos não
-- têm). A Plataforma não tinha como cobrar quem venceu.
--
-- Como fica:
--   • plataforma_saloes_cobranca()        a situação do plano de cada salão, para a lista (fase, dias, mensalidade,
--                                         Pix em aberto, último aviso de cobrança)
--   • plataforma_cobranca_texto()         o texto padrão da cobrança, com e sem Pix, já com o nome e os valores
--   • plataforma_cobranca_registrar()     anota o aviso enviado e avisa a dona também no app e no push
--   • cobrancas_avisos                    o histórico (quem mandou, quando, com ou sem Pix, se o WhatsApp saiu)
-- Quem manda o WhatsApp e gera o Pix é a função assinatura-metodo (ação "cobrar"); aqui ficam as contas e o registro.

create table if not exists public.cobrancas_avisos (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons(id) on delete cascade,
  com_pix boolean not null,
  cobranca_id uuid references public.cobrancas_mimo(id) on delete set null,
  whatsapp text not null check (whatsapp in ('enviado', 'falhou', 'sem_telefone')),
  erro text,
  remetente text,
  enviado_por uuid references public.profiles(id) on delete set null,
  em timestamptz not null default now()
);
create index if not exists cobrancas_avisos_salao on public.cobrancas_avisos (salon_id, em desc);
alter table public.cobrancas_avisos enable row level security;
revoke all on public.cobrancas_avisos from public, anon, authenticated;

insert into public.push_regras (kind, envia) values ('cobranca_lembrete', true) on conflict (kind) do nothing;

-- A fase de cobrança de um salão, numa palavra: gratis, configurando, teste, em_dia, vencido (modo leitura),
-- pausado (passou da tolerância) ou cancelou (a dona cancelou a assinatura: não se cobra).
create or replace function public.fase_de_cobranca(salao uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when a.salon_id is not null and a.situacao = 'cancelada' then 'cancelou'
    when x.fase = 'leitura' then 'vencido'
    when x.fase = 'bloqueado' then 'pausado'
    when x.fase = 'ativa' then 'em_dia'
    else coalesce(x.fase, 'configurando') end
  from (select public.acesso_do_salao_cru(salao) ->> 'fase' as fase) x
  left join public.assinaturas a on a.salon_id = salao;
$$;
revoke execute on function public.fase_de_cobranca(uuid) from public, anon, authenticated;

-- o telefone para cobrar: o da dona; sem ele, o WhatsApp ou o telefone do salão
create or replace function public.telefone_de_cobranca(salao uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(public.telefone_e164(p.phone), public.telefone_e164(s.whatsapp), public.telefone_e164(s.phone))
    from public.salons s left join public.profiles p on p.id = s.owner_id
   where s.id = salao;
$$;
revoke execute on function public.telefone_de_cobranca(uuid) from public, anon, authenticated;

create or replace function public.plataforma_saloes_cobranca()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.eh_plataforma() then coalesce(jsonb_object_agg(s.id::text, jsonb_build_object(
    'fase', public.fase_de_cobranca(s.id),
    'teste', a.situacao = 'teste',
    'ate', case when a.situacao = 'teste' then a.teste_ate else a.pago_ate end,
    'mensalidade_cents', case when s.tipo = 'autonoma' then null else (public.mensalidade_do_salao(s.id) ->> 'total_cents')::int end,
    'tem_telefone', public.telefone_de_cobranca(s.id) is not null,
    'telefone_final', right(public.telefone_de_cobranca(s.id), 4),
    'pix', (select jsonb_build_object('total_cents', c.total_cents, 'vencimento', c.vencimento, 'pronto', c.copia_cola is not null)
              from public.cobrancas_mimo c where c.salon_id = s.id and c.status in ('a_criar', 'aguardando') order by c.criado_em desc limit 1),
    'ultimo_pagamento', (select max(c.pago_em) from public.cobrancas_mimo c where c.salon_id = s.id and c.status = 'pago'),
    'avisos', (select count(*) from public.cobrancas_avisos v where v.salon_id = s.id),
    'ultimo_aviso', (select jsonb_build_object('em', v.em, 'com_pix', v.com_pix, 'whatsapp', v.whatsapp)
                       from public.cobrancas_avisos v where v.salon_id = s.id order by v.em desc limit 1)
  )), '{}'::jsonb) end
  from public.salons s left join public.assinaturas a on a.salon_id = s.id
  where public.eh_plataforma();
$$;
revoke execute on function public.plataforma_saloes_cobranca() from public, anon;
grant execute on function public.plataforma_saloes_cobranca() to authenticated;

-- O texto padrão. {pix} não entra aqui: o código do Pix vai numa segunda mensagem, sozinho, para copiar fácil.
create or replace function public.plataforma_cobranca_texto(salao uuid, com_pix boolean)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s public.salons%rowtype;
  a public.assinaturas%rowtype;
  fase text;
  nome text;
  valor text;
  fim timestamptz;
  dia text;
  abre text;
  meio text;
  fecho text;
begin
  if not public.eh_plataforma() then raise exception 'Só a Plataforma.'; end if;
  select * into s from public.salons where id = salao;
  if not found then raise exception 'Salão não encontrado.'; end if;
  select * into a from public.assinaturas where salon_id = salao;
  fase := public.fase_de_cobranca(salao);
  if fase not in ('vencido', 'pausado') then
    return jsonb_build_object('pode', false, 'fase', fase, 'motivo', case fase
      when 'gratis' then 'A agenda autônoma é grátis: não há o que cobrar.'
      when 'cancelou' then 'A dona cancelou a assinatura. Não se cobra quem cancelou.'
      when 'configurando' then 'Este salão ainda não começou o teste.'
      when 'teste' then 'O teste grátis ainda não acabou.'
      else 'A mensalidade está em dia.' end);
  end if;
  nome := nullif(split_part(btrim(coalesce((select p.full_name from public.profiles p where p.id = s.owner_id), '')), ' ', 1), '');
  valor := public.reais((public.mensalidade_do_salao(salao) ->> 'total_cents')::int);
  fim := case when a.situacao = 'teste' then a.teste_ate else a.pago_ate end;
  dia := to_char(fim at time zone 'America/Sao_Paulo', 'DD/MM');

  abre := 'Oi' || coalesce(', ' || nome, '') || '! Aqui é da MIMO. 💗' || E'\n\n';
  meio := case when a.situacao = 'teste'
      then 'O teste grátis de ' || s.name || ' acabou no dia ' || dia || '.'
      else 'A mensalidade de ' || s.name || ' venceu no dia ' || dia || '.' end
    || ' ' || case when fase = 'pausado'
      then 'O painel está pausado. Nada foi apagado: a agenda, as clientes e o histórico continuam guardados.'
      else 'A agenda está em modo leitura: os horários já marcados continuam valendo, mas as clientes não conseguem marcar novos.' end
    || E'\n\n';
  fecho := case when com_pix
      then 'Para voltar ao normal, a mensalidade é de ' || valor || '. Para facilitar, a próxima mensagem é o Pix copia e cola: é só copiar e colar no app do banco. Assim que o pagamento cair, a agenda volta sozinha.'
      else 'Para voltar ao normal, é só pagar a mensalidade de ' || valor || ' pelo painel, em Plano e mensalidade:' || E'\n' || public.url_do_painel('/admin/assinatura') end
    || E'\n\n' || 'Qualquer dúvida, é só responder por aqui.';

  return jsonb_build_object('pode', true, 'fase', fase, 'salao', s.name, 'dona', nome,
    'tem_telefone', public.telefone_de_cobranca(salao) is not null,
    'telefone_final', right(public.telefone_de_cobranca(salao), 4),
    'mensalidade_cents', (public.mensalidade_do_salao(salao) ->> 'total_cents')::int,
    'texto', abre || meio || fecho);
end $$;
revoke execute on function public.plataforma_cobranca_texto(uuid, boolean) from public, anon;
grant execute on function public.plataforma_cobranca_texto(uuid, boolean) to authenticated;

-- O telefone inteiro, só para a função que envia (a tela recebe apenas o final).
create or replace function public.plataforma_cobranca_telefone(salao uuid)
returns text language plpgsql stable security definer set search_path = public as $$
begin
  if not public.eh_plataforma() then raise exception 'Só a Plataforma.'; end if;
  return public.telefone_de_cobranca(salao);
end $$;
revoke execute on function public.plataforma_cobranca_telefone(uuid) from public, anon;
grant execute on function public.plataforma_cobranca_telefone(uuid) to authenticated;

-- Anota o aviso e avisa a dona também no app (sino e push). O WhatsApp já foi (ou não) pela função.
create or replace function public.plataforma_cobranca_registrar(salao uuid, com_pix_ boolean, cobranca uuid, whatsapp_ text, erro_ text, remetente_ text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  s public.salons%rowtype;
  novo uuid;
  valor text;
begin
  if not public.eh_plataforma() then raise exception 'Só a Plataforma.'; end if;
  select * into s from public.salons where id = salao;
  if not found then raise exception 'Salão não encontrado.'; end if;
  if public.fase_de_cobranca(salao) not in ('vencido', 'pausado') then raise exception 'Este salão não está vencido.'; end if;
  if whatsapp_ not in ('enviado', 'falhou', 'sem_telefone') then raise exception 'Resultado desconhecido.'; end if;
  insert into public.cobrancas_avisos (salon_id, com_pix, cobranca_id, whatsapp, erro, remetente, enviado_por)
  values (salao, coalesce(com_pix_, false), cobranca, whatsapp_, nullif(left(coalesce(erro_, ''), 300), ''), nullif(remetente_, ''), auth.uid())
  returning id into novo;
  if s.owner_id is not null then
    valor := public.reais((public.mensalidade_do_salao(salao) ->> 'total_cents')::int);
    perform public.notificar(s.owner_id, 'cobranca_lembrete', 'Sua mensalidade está em aberto',
      format('%s: a mensalidade de %s está em aberto. %s', s.name, valor,
        case when com_pix_ then 'O Pix já está pronto em Plano e mensalidade.' else 'Pague por Pix em Plano e mensalidade para a agenda voltar ao normal.' end),
      '/admin/assinatura', jsonb_build_object('salon_id', salao));
  end if;
  return novo;
end $$;
revoke execute on function public.plataforma_cobranca_registrar(uuid, boolean, uuid, text, text, text) from public, anon;
grant execute on function public.plataforma_cobranca_registrar(uuid, boolean, uuid, text, text, text) to authenticated;

notify pgrst, 'reload schema';
