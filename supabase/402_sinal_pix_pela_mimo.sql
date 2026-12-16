-- 402 · Sinal por Pix recebido pela MIMO e repassado ao salão (5.97.0). EM TESTE: só para o salão que a Plataforma liberar.
--
-- O Pix de antes (subconta do salão no Asaas, estorno automático) continua no banco, desligado como estava. Este é
-- outro modelo, lado a lado:
--   • a cliente paga o sinal; o Pix entra na conta da MIMO (sem subconta por salão)
--   • vira saldo do salão: valor recebido, menos a tarifa do Pix, menos a taxa da MIMO
--   • o salão pede o saque (um por dia) para a chave Pix dele; a tarifa do saque é descontada
--   • a Plataforma envia o saque (aprovação manual no Asaas) ou marca como pago
--   • cancelou: a MIMO NÃO devolve. Avisa a cliente e o salão; a devolução é combinada entre os dois
--
-- Quem está neste modelo: sinal_modelo_do_salao() devolve 'mimo' só quando o salão foi LIBERADO pela Plataforma,
-- aceitou o termo, tem a chave Pix conferida (titular com o mesmo CPF/CNPJ do cadastro) e ligou o sinal.
-- Para todos os outros salões nada muda: as funções abaixo só ganharam o desvio para quem é 'mimo'.

-- ---------------------------------------------------------------------------
-- 1. A taxa da MIMO e a tarifa do saque: a Plataforma muda quando quiser
-- ---------------------------------------------------------------------------
create table if not exists public.sinal_config (
  id integer primary key default 1 check (id = 1),
  taxa_modo text not null default 'pct' check (taxa_modo in ('pct', 'fixo')),
  taxa_pct numeric(5,2) not null default 5.00 check (taxa_pct >= 0 and taxa_pct <= 50),
  taxa_fixo_cents integer not null default 200 check (taxa_fixo_cents >= 0 and taxa_fixo_cents <= 10000),
  saque_tarifa_cents integer not null default 200 check (saque_tarifa_cents >= 0 and saque_tarifa_cents <= 5000),
  atualizado_por uuid references public.profiles(id) on delete set null,
  atualizado_em timestamptz not null default now()
);
insert into public.sinal_config (id) values (1) on conflict (id) do nothing;
alter table public.sinal_config enable row level security;
revoke all on public.sinal_config from public, anon, authenticated;

-- a taxa da MIMO sobre um pagamento, pela regra que vale agora (fica gravada no pagamento: mudar a taxa depois
-- não mexe no que já foi cobrado)
create or replace function public.sinal_taxa_de(valor_cents integer)
returns integer language sql stable security definer set search_path = public as $$
  select greatest(0, least(coalesce(valor_cents, 0),
    case when c.taxa_modo = 'fixo' then c.taxa_fixo_cents else round(coalesce(valor_cents, 0) * c.taxa_pct / 100.0)::integer end))
  from public.sinal_config c where c.id = 1;
$$;
revoke execute on function public.sinal_taxa_de(integer) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. O salão neste modelo: liberação, termo, chave Pix
-- ---------------------------------------------------------------------------
create table if not exists public.sinal_contas (
  salon_id uuid primary key references public.salons(id) on delete cascade,
  liberado boolean not null default false,
  liberado_por uuid references public.profiles(id) on delete set null,
  liberado_em timestamptz,
  termo_versao text,
  termo_aceito_em timestamptz,
  termo_aceito_por uuid references public.profiles(id) on delete set null,
  chave_tipo text check (chave_tipo in ('CPF', 'CNPJ', 'EMAIL', 'PHONE', 'EVP')),
  chave text,
  titular_nome text,
  titular_doc text,
  chave_confere boolean not null default false,
  chave_conferida_em timestamptz,
  chave_conferida_por text,
  consultas_dia date,
  consultas integer not null default 0,
  ativo boolean not null default false,
  atualizado_em timestamptz not null default now()
);
alter table public.sinal_contas enable row level security;
revoke all on public.sinal_contas from public, anon, authenticated;

alter table public.pagamentos add column if not exists modelo text not null default 'subconta';
alter table public.pagamentos drop constraint if exists pagamentos_modelo_check;
alter table public.pagamentos add constraint pagamentos_modelo_check check (modelo in ('subconta', 'mimo'));
alter table public.pagamentos add column if not exists devolucao_com_salao_em timestamptz;

-- o CPF ou CNPJ do cadastro do salão (só dígitos): é com ele que o titular da chave Pix tem de bater
create or replace function public.sinal_documento_do_salao(salao uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(nullif(regexp_replace(coalesce(s.cnpj, ''), '\D', '', 'g'), ''),
                  nullif(regexp_replace(coalesce(s.responsavel_cpf, ''), '\D', '', 'g'), ''),
                  nullif(regexp_replace(coalesce(p.cpf, ''), '\D', '', 'g'), ''))
    from public.salons s left join public.profiles p on p.id = s.owner_id where s.id = salao;
$$;
revoke execute on function public.sinal_documento_do_salao(uuid) from public, anon, authenticated;

-- 'mimo' (este modelo, tudo em ordem), 'subconta' (o Pix antigo, com conta no Asaas) ou nulo (não recebe pelo app)
create or replace function public.sinal_modelo_do_salao(salao uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from public.sinal_contas k where k.salon_id = salao and k.liberado and k.ativo and k.chave_confere and k.termo_aceito_em is not null) then 'mimo'
    when exists (select 1 from public.contas_de_recebimento c where c.salon_id = salao and c.conta_id is not null) then 'subconta'
  end;
$$;
revoke execute on function public.sinal_modelo_do_salao(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. O saldo e os saques
-- ---------------------------------------------------------------------------
create table if not exists public.sinal_saques (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons(id) on delete cascade,
  valor_cents integer not null check (valor_cents > 0),
  tarifa_cents integer not null default 0 check (tarifa_cents >= 0),
  liquido_cents integer not null check (liquido_cents > 0),
  chave_tipo text not null,
  chave text not null,
  titular_nome text,
  status text not null default 'solicitado' check (status in ('solicitado', 'aguardando_aprovacao', 'pago', 'falhou', 'recusado')),
  transfer_id text,
  enviando_em timestamptz,
  erro text,
  nota text,
  dia date not null default (now() at time zone 'America/Sao_Paulo')::date,
  solicitado_por uuid references public.profiles(id) on delete set null,
  solicitado_em timestamptz not null default now(),
  resolvido_por uuid references public.profiles(id) on delete set null,
  resolvido_em timestamptz
);
alter table public.sinal_saques add column if not exists enviando_em timestamptz;
-- um saque por dia por salão (os que falharam ou foram recusados não contam: ela pode pedir de novo)
create unique index if not exists sinal_saques_um_por_dia on public.sinal_saques (salon_id, dia) where status not in ('falhou', 'recusado');
create index if not exists sinal_saques_fila on public.sinal_saques (status, solicitado_em) where status in ('solicitado', 'aguardando_aprovacao');
alter table public.sinal_saques enable row level security;
revoke all on public.sinal_saques from public, anon, authenticated;

-- o saldo do salão: o que entrou (pago) líquido da tarifa do Pix e da taxa da MIMO, menos o que já saiu ou está saindo
create or replace function public.sinal_saldo(salao uuid)
returns integer language sql stable security definer set search_path = public as $$
  select (coalesce((select sum(coalesce(p.liquido_cents, p.valor_cents) - coalesce(p.mimo_cents, 0)) from public.pagamentos p
                     where p.salon_id = salao and p.modelo = 'mimo' and p.status = 'pago'), 0)
        - coalesce((select sum(q.valor_cents) from public.sinal_saques q where q.salon_id = salao and q.status not in ('falhou', 'recusado')), 0))::integer;
$$;
revoke execute on function public.sinal_saldo(uuid) from public, anon, authenticated;

insert into public.push_regras (kind, envia) values ('sinal_com_o_salao', true), ('sinal_cancelado', true), ('saque_pedido', true), ('saque_pago', true), ('saque_recusado', true)
on conflict (kind) do nothing;
insert into public.whatsapp_regras (kind, envia, natureza, sufixo) values ('sinal_com_o_salao', true, 'utilidade', null) on conflict (kind) do nothing;

-- ---------------------------------------------------------------------------
-- 4. As funções do Pix que já existiam, com o desvio para quem é 'mimo' (o resto é o texto de antes, igual)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.pagamento_do_salao(salao uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'modo', case when public.sinal_modelo_do_salao(s.id) is not null then s.pagamento_modo else 'nao' end,
    'modelo', public.sinal_modelo_do_salao(s.id),
    'salao_nome', s.name,
    'sinal_pct', s.sinal_pct,
    'politica', s.politica_cancelamento,
    'estorno_horas', public.horas_da_politica(s.politica_cancelamento),
    'credito_dias', 30,
    'carencia_min', 60,
    'permite_remarcar', coalesce(s.permite_remarcar, true),
    'antecedencia_min', coalesce(s.antecedencia_min_minutos, 0),
    'sinal_modo', coalesce(s.sinal_modo, 'pct'), 'sinal_fixo_cents', s.sinal_fixo_cents)
  from public.salons s
  left join public.contas_de_recebimento c on c.salon_id = s.id
  where s.id = salao;
$function$;

CREATE OR REPLACE FUNCTION public.pagamento_dos_saloes(ids uuid[])
 RETURNS TABLE(salon_id uuid, modo text, sinal_pct smallint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select s.id, case when public.sinal_modelo_do_salao(s.id) is not null then s.pagamento_modo else 'nao' end, s.sinal_pct
  from public.salons s
  left join public.contas_de_recebimento c on c.salon_id = s.id
  where s.id = any(ids);
$function$;

CREATE OR REPLACE FUNCTION public.pagamento_preparar(appt uuid, cliente uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  a public.appointments%rowtype;
  s public.salons%rowtype;
  c public.contas_de_recebimento%rowtype;
  p public.pagamentos%rowtype;
  cli public.profiles%rowtype;
  prof_nome text;
  valor integer;
  pct smallint;
  modelo_ text;
begin
  select * into a from public.appointments where id = appt;
  if a.id is null or a.client_id is distinct from cliente then return jsonb_build_object('ok', false, 'motivo', 'Horário não encontrado.'); end if;
  if a.status not in ('aguardando_pagamento', 'pendente', 'confirmado') then return jsonb_build_object('ok', false, 'motivo', 'Este horário não aceita pagamento.'); end if;
  if (a.date + a.start_time) < public.agora_local() then return jsonb_build_object('ok', false, 'motivo', 'Este horário já passou.'); end if;
  if a.pago_cents > 0 then return jsonb_build_object('ok', false, 'motivo', 'Este horário já está pago.'); end if;
  select * into s from public.salons where id = a.salon_id;
  select * into c from public.contas_de_recebimento where salon_id = a.salon_id;
  modelo_ := public.sinal_modelo_do_salao(a.salon_id);
  if modelo_ is null or s.pagamento_modo = 'nao' then return jsonb_build_object('ok', false, 'motivo', 'Esta profissional não recebe pelo app.'); end if;
  select * into cli from public.profiles where id = cliente;
  if cli.cpf is null then return jsonb_build_object('ok', false, 'motivo', 'sem_cpf'); end if;

  -- um pagamento aguardando já existe? devolve ele
  select * into p from public.pagamentos where appointment_id = appt and status = 'aguardando' order by criado_em desc limit 1;
  if p.id is not null then
    return jsonb_build_object('ok', true, 'pagamento_id', p.id, 'existente', true, 'cobranca_id', p.cobranca_id, 'copia_cola', p.copia_cola, 'valor_cents', p.valor_cents, 'expira_em', p.expira_em, 'sinal_pct', p.sinal_pct, 'modelo', p.modelo, 'salon_id', p.salon_id);
  end if;

  pct := case when a.status = 'aguardando_pagamento' then s.sinal_pct else 100 end;
  -- sinal em valor fixo (onboarding): vale quando o salão escolheu 'fixo' e é o sinal (não o pagamento do total)
  if a.status = 'aguardando_pagamento' and coalesce(s.sinal_modo, 'pct') = 'fixo' and coalesce(s.sinal_fixo_cents, 0) > 0 then
    valor := least(a.price_cents, greatest(100, s.sinal_fixo_cents));
    pct := greatest(1, least(100, round(valor * 100.0 / greatest(1, a.price_cents))))::smallint;
  else
    valor := greatest(100, round(a.price_cents * pct / 100.0)::integer);
    if valor > a.price_cents then valor := a.price_cents; end if;
  end if;
  select p2.name into prof_nome from public.professionals p2 where p2.id = a.professional_id;

  insert into public.pagamentos (appointment_id, salon_id, client_id, valor_cents, total_cents, sinal_pct, modelo, mimo_cents, expira_em)
  values (appt, a.salon_id, cliente, valor, a.price_cents, pct, modelo_, case when modelo_ = 'mimo' then public.sinal_taxa_de(valor) end,
          case when a.status = 'aguardando_pagamento' then a.created_at + interval '15 minutes'
               else (a.date + a.start_time) at time zone 'America/Sao_Paulo' end)
  returning * into p;

  return jsonb_build_object(
    'ok', true, 'pagamento_id', p.id, 'existente', false,
    'valor_cents', valor, 'total_cents', a.price_cents, 'sinal_pct', pct, 'expira_em', p.expira_em,
    'salon_id', a.salon_id, 'conta_id', c.conta_id, 'wallet_id', c.wallet_id, 'modelo', modelo_,
    'descricao', coalesce(a.service_name, 'Atendimento') || ' com ' || coalesce(prof_nome, 'a profissional') || ' · ' || to_char(a.date, 'DD/MM') || ' ' || to_char(a.start_time, 'HH24:MI')
                 || case when pct < 100 then ' (sinal de ' || pct || '%)' else '' end,
    'cliente', jsonb_build_object('nome', cli.full_name, 'cpf', cli.cpf, 'telefone', cli.phone),
    'customer_id', (select customer_id from public.pagadores where client_id = cliente and salon_id = a.salon_id));
end;
$function$;

CREATE OR REPLACE FUNCTION public.agenda_estorno_ao_cancelar()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  p public.pagamentos%rowtype;
  s public.salons%rowtype;
  horas integer;
  limite timestamp;
  pela_casa boolean;
  quanto integer;
  taxa integer;
  ate date;
  res record;
begin
  if new.status <> 'cancelado' or old.status = 'cancelado' or coalesce(new.pago_cents, 0) <= 0 then return new; end if;
  select * into p from public.pagamentos where appointment_id = new.id and status = 'pago' order by pago_em desc limit 1;
  if p.id is null then return new; end if;

  -- troca aceita (ou remarcada pela casa): o sinal vai junto para o novo horário
  if new.remarcado_para is not null then
    update public.pagamentos set appointment_id = new.remarcado_para, remarcado_de = coalesce(remarcado_de, new.id), atualizado_em = now() where id = p.id;
    update public.appointments set pago_cents = coalesce(pago_cents, 0) + p.valor_cents where id = new.remarcado_para;
    return new;
  end if;

  -- 5.97.0 (402): sinal recebido pela MIMO e repassado ao salão. A MIMO não devolve: o pagamento continua "pago"
  -- (o dinheiro é do salão) e a devolução, se houver, é combinada entre a cliente e o salão. Os dois são avisados.
  if p.modelo = 'mimo' then
    select * into s from public.salons where id = new.salon_id;
    pela_casa := coalesce(new.cancelado_por, 'sistema') <> 'cliente';
    update public.pagamentos set devolucao_com_salao_em = now(), motivo_estorno = 'devolução tratada direto com o salão', atualizado_em = now() where id = p.id;
    if new.client_id is not null then
      select * into res from public.resumo_do_agendamento(new.id);
      perform public.notificar(new.client_id, 'sinal_com_o_salao', 'Sobre o seu sinal',
        'O sinal de R$ ' || to_char(p.valor_cents / 100.0, 'FM999G999D00') || ' de ' || res.servico || ' foi pago para ' || coalesce(s.name, 'o salão')
          || '. A devolução é combinada direto com ' || coalesce(s.name, 'o salão') || ', conforme a política de cancelamento dele. A MIMO só processa o pagamento.',
        '/cliente/agendamento/' || new.id, jsonb_build_object('appointment_id', new.id, 'salon_id', new.salon_id));
    end if;
    if s.owner_id is not null then
      perform public.notificar(s.owner_id, 'sinal_cancelado', 'Horário com sinal foi cancelado',
        coalesce((select nullif(btrim(pf.full_name), '') from public.profiles pf where pf.id = new.client_id), 'A cliente')
          || case when pela_casa then ' teve o horário cancelado pelo salão' else ' cancelou o horário' end
          || ' (' || to_char(new.date, 'DD/MM') || ' ' || to_char(new.start_time, 'HH24:MI') || ') que tinha sinal de R$ ' || to_char(p.valor_cents / 100.0, 'FM999G999D00')
          || ' pago. A devolução, se for o caso, é combinada por você direto com ela.',
        '/admin/sinal', jsonb_build_object('salon_id', new.salon_id));
    end if;
    return new;
  end if;

  select * into s from public.salons where id = new.salon_id;
  horas := public.horas_da_politica(coalesce(s.politica_cancelamento, 'moderada'));
  limite := public.limite_devolucao(new.date + new.start_time, p.pago_em, horas);
  pela_casa := coalesce(new.cancelado_por, 'sistema') <> 'cliente';
  taxa := greatest(0, p.valor_cents - coalesce(p.liquido_cents, p.valor_cents));
  quanto := p.valor_cents - taxa;
  if new.client_id is not null then select * into res from public.resumo_do_agendamento(new.id); end if;

  if pela_casa or public.agora_local() <= limite then
    update public.pagamentos set status = 'estorno_pendente', estorno_cents = quanto, tentativas_estorno = 0, proxima_tentativa_em = null, erro = null,
      motivo_estorno = case when pela_casa then 'cancelado pela casa' else 'cancelado com antecedência' end, atualizado_em = now() where id = p.id;
    if new.client_id is not null then
      perform public.notificar(new.client_id, 'estorno_a_caminho', 'Seu dinheiro está voltando',
        'R$ ' || to_char(quanto / 100.0, 'FM999G999D00') || ' de ' || res.servico || ' voltam para a sua conta em até 1 dia útil.'
          || case when taxa > 0 then ' A taxa do PIX, R$ ' || to_char(taxa / 100.0, 'FM999G999D00') || ', não é devolvida.' else '' end,
        '/cliente/agendamento/' || new.id, jsonb_build_object('appointment_id', new.id));
    end if;
  else
    ate := greatest(new.date, public.agora_local()::date) + 30;
    update public.pagamentos set status = 'credito', credito_ate = ate, motivo_estorno = 'cancelado depois do prazo: virou crédito', atualizado_em = now() where id = p.id;
    if new.client_id is not null then
      perform public.notificar(new.client_id, 'sinal_em_credito', 'Seu sinal virou crédito',
        'Como faltavam menos de ' || horas || ' h, o sinal de R$ ' || to_char(p.valor_cents / 100.0, 'FM999G999D00') || ' não volta, mas fica como crédito com '
          || coalesce(s.name, 'a profissional') || ' até ' || to_char(ate, 'DD/MM') || '. Marque de novo e ele entra como sinal.',
        '/cliente/agendamento/' || new.id, jsonb_build_object('appointment_id', new.id, 'salon_id', new.salon_id));
    end if;
  end if;
  return new;
end;
$function$;

-- a cliente, antes de cancelar, sabe se a devolução é automática (Pix antigo) ou combinada com o salão ('mimo')
CREATE OR REPLACE FUNCTION public.regras_do_agendamento(appt uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  a public.appointments%rowtype;
  p public.pagamentos%rowtype;
  s public.salons%rowtype;
  horas integer;
  limite timestamp;
  taxa integer;
begin
  select * into a from public.appointments where id = appt;
  if a.id is null or a.client_id is distinct from auth.uid() then return null; end if;
  select * into s from public.salons where id = a.salon_id;
  select * into p from public.pagamentos where appointment_id = appt order by criado_em desc limit 1;
  horas := public.horas_da_politica(coalesce(s.politica_cancelamento, 'moderada'));
  limite := public.limite_devolucao(a.date + a.start_time, p.pago_em, horas);
  taxa := greatest(0, coalesce(p.valor_cents, 0) - coalesce(p.liquido_cents, p.valor_cents, 0));
  return jsonb_build_object(
    'politica', coalesce(s.politica_cancelamento, 'moderada'),
    'horas', horas,
    'credito_dias', 30,
    'limite', limite,
    'dentro_do_prazo', public.agora_local() <= limite,
    'pago_cents', coalesce(a.pago_cents, 0),
    'taxa_cents', taxa,
    'volta_cents', greatest(0, coalesce(p.valor_cents, 0) - taxa),
    'credito_ate', case when p.status = 'credito' then p.credito_ate else null end,
    'credito_ate_se_cancelar', greatest(a.date, public.agora_local()::date) + 30,
    'salao', s.name,
    'modelo', coalesce(p.modelo, public.sinal_modelo_do_salao(s.id)),
    'salon_id', s.id);
end;
$function$;

-- ---------------------------------------------------------------------------
-- 5. O salão: ver, aceitar o termo, ligar e pedir o saque
-- ---------------------------------------------------------------------------
-- o menu do painel só mostra "Sinal por Pix" para quem foi liberado
create or replace function public.sinal_liberado(salao uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin_do_salao(salao) and exists (select 1 from public.sinal_contas k where k.salon_id = salao and k.liberado);
$$;
revoke execute on function public.sinal_liberado(uuid) from public, anon;
grant execute on function public.sinal_liberado(uuid) to authenticated;

create or replace function public.sinal_painel(salao uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  k public.sinal_contas%rowtype;
  s public.salons%rowtype;
  c public.sinal_config%rowtype;
  saldo integer;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  doc text;
  motivo text;
begin
  if not public.is_admin_do_salao(salao) then raise exception 'Sem permissão.'; end if;
  select * into k from public.sinal_contas where salon_id = salao;
  if k.salon_id is null or not k.liberado then return jsonb_build_object('liberado', false); end if;
  select * into s from public.salons where id = salao;
  select * into c from public.sinal_config where id = 1;
  saldo := public.sinal_saldo(salao);
  doc := public.sinal_documento_do_salao(salao);
  motivo := case
    when not k.chave_confere then 'Cadastre e confira a chave Pix primeiro.'
    when exists (select 1 from public.sinal_saques q where q.salon_id = salao and q.dia = hoje and q.status not in ('falhou', 'recusado')) then 'Você já pediu um saque hoje. É um por dia.'
    when saldo <= c.saque_tarifa_cents then 'O saldo precisa ser maior que a tarifa do saque.'
  end;
  return jsonb_build_object(
    'liberado', true, 'ativo', k.ativo, 'no_ar', public.sinal_modelo_do_salao(salao) = 'mimo',
    'termo_versao', k.termo_versao, 'termo_aceito_em', k.termo_aceito_em,
    'documento', doc, 'documento_tipo', case when length(coalesce(doc, '')) = 14 then 'CNPJ' when length(coalesce(doc, '')) = 11 then 'CPF' end,
    'chave', case when k.chave is null then null else jsonb_build_object('tipo', k.chave_tipo, 'chave', k.chave, 'titular_nome', k.titular_nome,
      'titular_doc', k.titular_doc, 'confere', k.chave_confere, 'conferida_em', k.chave_conferida_em) end,
    'taxa', jsonb_build_object('modo', c.taxa_modo, 'pct', c.taxa_pct, 'fixo_cents', c.taxa_fixo_cents),
    'saque_tarifa_cents', c.saque_tarifa_cents,
    'saldo_cents', saldo, 'pode_sacar', motivo is null, 'motivo_saque', motivo,
    'sinal', jsonb_build_object('pagamento_modo', s.pagamento_modo, 'sinal_modo', coalesce(s.sinal_modo, 'pct'), 'sinal_pct', s.sinal_pct,
      'sinal_fixo_cents', s.sinal_fixo_cents, 'politica', coalesce(s.politica_cancelamento, 'moderada')),
    'saques', coalesce((select jsonb_agg(to_jsonb(x) order by x.solicitado_em desc) from (
      select q.id, q.valor_cents, q.tarifa_cents, q.liquido_cents, q.status, q.solicitado_em, q.resolvido_em, q.nota,
             case when q.status = 'falhou' then q.erro end as erro
        from public.sinal_saques q where q.salon_id = salao order by q.solicitado_em desc limit 20) x), '[]'::jsonb),
    'extrato', coalesce((select jsonb_agg(to_jsonb(x) order by x.quando desc) from (
      select p.id, p.status, coalesce(p.pago_em, p.criado_em) as quando, p.valor_cents,
             greatest(0, p.valor_cents - coalesce(p.liquido_cents, p.valor_cents)) as tarifa_pix_cents,
             coalesce(p.mimo_cents, 0) as taxa_mimo_cents,
             coalesce(p.liquido_cents, p.valor_cents) - coalesce(p.mimo_cents, 0) as liquido_cents,
             p.devolucao_com_salao_em is not null as cancelado,
             coalesce(nullif(btrim(pf.full_name), ''), 'Cliente') as cliente, a.service_name as servico, a.date as dia, a.start_time as hora
        from public.pagamentos p
        left join public.appointments a on a.id = p.appointment_id
        left join public.profiles pf on pf.id = p.client_id
       where p.salon_id = salao and p.modelo = 'mimo' and p.status in ('pago', 'estorno_pendente', 'estornado')
       order by coalesce(p.pago_em, p.criado_em) desc limit 60) x), '[]'::jsonb));
end $$;
revoke execute on function public.sinal_painel(uuid) from public, anon;
grant execute on function public.sinal_painel(uuid) to authenticated;

create or replace function public.sinal_termo_aceitar(salao uuid, versao text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin_do_salao(salao) then raise exception 'Sem permissão.'; end if;
  if coalesce(btrim(versao), '') = '' then raise exception 'Qual versão do termo?'; end if;
  update public.sinal_contas set termo_versao = left(versao, 40), termo_aceito_em = now(), termo_aceito_por = auth.uid(), atualizado_em = now()
   where salon_id = salao and liberado;
  if not found then raise exception 'O sinal por Pix ainda não está liberado para este salão.'; end if;
  return public.sinal_painel(salao);
end $$;
revoke execute on function public.sinal_termo_aceitar(uuid, text) from public, anon;
grant execute on function public.sinal_termo_aceitar(uuid, text) to authenticated;

-- liga ou desliga. Ligar exige o termo aceito e a chave conferida; desligar não mexe no saldo (ela continua podendo sacar)
create or replace function public.sinal_ativar(salao uuid, ligar boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare k public.sinal_contas%rowtype;
begin
  if not public.is_admin_do_salao(salao) then raise exception 'Sem permissão.'; end if;
  select * into k from public.sinal_contas where salon_id = salao;
  if k.salon_id is null or not k.liberado then raise exception 'O sinal por Pix ainda não está liberado para este salão.'; end if;
  if coalesce(ligar, false) then
    if k.termo_aceito_em is null then raise exception 'Aceite o termo primeiro.'; end if;
    if not k.chave_confere then raise exception 'Cadastre uma chave Pix no mesmo CPF ou CNPJ do cadastro primeiro.'; end if;
  end if;
  update public.sinal_contas set ativo = coalesce(ligar, false), atualizado_em = now() where salon_id = salao;
  return public.sinal_painel(salao);
end $$;
revoke execute on function public.sinal_ativar(uuid, boolean) from public, anon;
grant execute on function public.sinal_ativar(uuid, boolean) to authenticated;

-- o que a função sinal-pix precisa para conferir a chave: o documento do cadastro e quantas consultas já fez hoje
-- (cada consulta gasta do limite da MIMO no Asaas: 5 por dia por salão)
create or replace function public.sinal_chave_preparar(salao uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare k public.sinal_contas%rowtype; hoje date := (now() at time zone 'America/Sao_Paulo')::date; doc text;
begin
  if not public.is_admin_do_salao(salao) then raise exception 'Sem permissão.'; end if;
  select * into k from public.sinal_contas where salon_id = salao;
  if k.salon_id is null or not k.liberado then raise exception 'O sinal por Pix ainda não está liberado para este salão.'; end if;
  doc := public.sinal_documento_do_salao(salao);
  if doc is null then return jsonb_build_object('ok', false, 'motivo', 'O cadastro do salão está sem CPF ou CNPJ. Preencha em Dados do salão primeiro.'); end if;
  if k.consultas_dia = hoje and k.consultas >= 5 then return jsonb_build_object('ok', false, 'motivo', 'Você já conferiu 5 chaves hoje. Tente de novo amanhã.'); end if;
  update public.sinal_contas set consultas_dia = hoje, consultas = case when consultas_dia = hoje then consultas + 1 else 1 end where salon_id = salao;
  return jsonb_build_object('ok', true, 'documento', doc);
end $$;
revoke execute on function public.sinal_chave_preparar(uuid) from public, anon;
grant execute on function public.sinal_chave_preparar(uuid) to authenticated;

-- só a função (chave de serviço) grava o resultado da conferência. Chave que não confere desliga o sinal.
create or replace function public.sinal_chave_guardar(salao uuid, tipo text, chave_ text, titular_nome_ text, titular_doc_ text, confere boolean, por text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if tipo not in ('CPF', 'CNPJ', 'EMAIL', 'PHONE', 'EVP') then raise exception 'Tipo de chave desconhecido.'; end if;
  update public.sinal_contas
     set chave_tipo = tipo, chave = left(chave_, 120), titular_nome = left(titular_nome_, 120), titular_doc = left(titular_doc_, 30),
         chave_confere = coalesce(confere, false), chave_conferida_em = now(), chave_conferida_por = left(por, 40),
         ativo = ativo and coalesce(confere, false), atualizado_em = now()
   where salon_id = salao;
end $$;
revoke execute on function public.sinal_chave_guardar(uuid, text, text, text, text, boolean, text) from public, anon, authenticated;
grant execute on function public.sinal_chave_guardar(uuid, text, text, text, text, boolean, text) to service_role;

create or replace function public.sinal_saque_pedir(salao uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  k public.sinal_contas%rowtype;
  c public.sinal_config%rowtype;
  saldo integer;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  novo uuid;
  quem record;
  nome text;
begin
  if not public.is_admin_do_salao(salao) then raise exception 'Sem permissão.'; end if;
  select * into k from public.sinal_contas where salon_id = salao for update;
  if k.salon_id is null then raise exception 'O sinal por Pix ainda não está liberado para este salão.'; end if;
  if not k.chave_confere or k.chave is null then raise exception 'Cadastre e confira a chave Pix primeiro.'; end if;
  select * into c from public.sinal_config where id = 1;
  if exists (select 1 from public.sinal_saques q where q.salon_id = salao and q.dia = hoje and q.status not in ('falhou', 'recusado')) then
    raise exception 'Você já pediu um saque hoje. É um por dia.';
  end if;
  saldo := public.sinal_saldo(salao);
  if saldo <= c.saque_tarifa_cents then raise exception 'O saldo precisa ser maior que a tarifa do saque (%).', public.reais(c.saque_tarifa_cents); end if;
  insert into public.sinal_saques (salon_id, valor_cents, tarifa_cents, liquido_cents, chave_tipo, chave, titular_nome, solicitado_por)
  values (salao, saldo, c.saque_tarifa_cents, saldo - c.saque_tarifa_cents, k.chave_tipo, k.chave, k.titular_nome, auth.uid())
  returning id into novo;
  -- a equipe da MIMO é avisada: o saque sai com a aprovação dela
  select s.name into nome from public.salons s where s.id = salao;
  for quem in select p.id from public.profiles p where p.role = 'plataforma' loop
    perform public.notificar(quem.id, 'saque_pedido', 'Saque pedido', format('%s pediu um saque de %s (vai %s para a chave Pix).', coalesce(nome, 'Um salão'), public.reais(saldo), public.reais(saldo - c.saque_tarifa_cents)),
      '/plataforma/saloes', jsonb_build_object('salon_id', salao));
  end loop;
  return public.sinal_painel(salao);
end $$;
revoke execute on function public.sinal_saque_pedir(uuid) from public, anon;
grant execute on function public.sinal_saque_pedir(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. A Plataforma: liberar o salão, mudar a taxa, cuidar dos saques
-- ---------------------------------------------------------------------------
create or replace function public.plataforma_sinal()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.eh_plataforma() then jsonb_build_object(
    'config', (select jsonb_build_object('taxa_modo', c.taxa_modo, 'taxa_pct', c.taxa_pct, 'taxa_fixo_cents', c.taxa_fixo_cents, 'saque_tarifa_cents', c.saque_tarifa_cents, 'atualizado_em', c.atualizado_em) from public.sinal_config c where c.id = 1),
    'saloes', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'nome', s.name, 'liberado', coalesce(k.liberado, false), 'ativo', coalesce(k.ativo, false),
        'termo_aceito_em', k.termo_aceito_em, 'chave_tipo', k.chave_tipo, 'chave_confere', coalesce(k.chave_confere, false), 'titular_nome', k.titular_nome,
        'no_ar', public.sinal_modelo_do_salao(s.id) = 'mimo' and s.pagamento_modo <> 'nao', 'saldo_cents', public.sinal_saldo(s.id)) order by coalesce(k.liberado, false) desc, s.name)
      from public.salons s left join public.sinal_contas k on k.salon_id = s.id where s.active and s.tipo <> 'autonoma' or k.liberado), '[]'::jsonb),
    'saques', coalesce((select jsonb_agg(to_jsonb(x) order by x.solicitado_em desc) from (
      select q.id, q.salon_id, s.name as salao, q.valor_cents, q.tarifa_cents, q.liquido_cents, q.chave_tipo, q.chave, q.titular_nome, q.status,
             q.transfer_id, q.erro, q.nota, q.solicitado_em, q.resolvido_em
        from public.sinal_saques q join public.salons s on s.id = q.salon_id
       order by (q.status in ('solicitado', 'aguardando_aprovacao')) desc, q.solicitado_em desc limit 60) x), '[]'::jsonb),
    'saldo_total_cents', coalesce((select sum(public.sinal_saldo(k.salon_id)) from public.sinal_contas k), 0)
  ) end;
$$;
revoke execute on function public.plataforma_sinal() from public, anon;
grant execute on function public.plataforma_sinal() to authenticated;

create or replace function public.plataforma_sinal_config_salvar(cfg jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_plataforma() then raise exception 'Só a Plataforma.'; end if;
  if coalesce(cfg ->> 'taxa_modo', '') not in ('pct', 'fixo') then raise exception 'Escolha porcentagem ou valor fixo.'; end if;
  update public.sinal_config set taxa_modo = cfg ->> 'taxa_modo',
         taxa_pct = coalesce((cfg ->> 'taxa_pct')::numeric, taxa_pct),
         taxa_fixo_cents = coalesce((cfg ->> 'taxa_fixo_cents')::integer, taxa_fixo_cents),
         saque_tarifa_cents = coalesce((cfg ->> 'saque_tarifa_cents')::integer, saque_tarifa_cents),
         atualizado_por = auth.uid(), atualizado_em = now()
   where id = 1;
  return public.plataforma_sinal();
end $$;
revoke execute on function public.plataforma_sinal_config_salvar(jsonb) from public, anon;
grant execute on function public.plataforma_sinal_config_salvar(jsonb) to authenticated;

-- libera (ou tira) o sinal por Pix de um salão. Tirar esconde a tela e para os sinais novos; o saldo continua lá.
create or replace function public.plataforma_sinal_liberar(salao uuid, ligar boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_plataforma() then raise exception 'Só a Plataforma.'; end if;
  if not exists (select 1 from public.salons s where s.id = salao) then raise exception 'Salão não encontrado.'; end if;
  insert into public.sinal_contas (salon_id, liberado, liberado_por, liberado_em) values (salao, coalesce(ligar, false), auth.uid(), now())
  on conflict (salon_id) do update set liberado = excluded.liberado, liberado_por = excluded.liberado_por, liberado_em = now(), atualizado_em = now();
  return public.plataforma_sinal();
end $$;
revoke execute on function public.plataforma_sinal_liberar(uuid, boolean) from public, anon;
grant execute on function public.plataforma_sinal_liberar(uuid, boolean) to authenticated;

-- a Plataforma conferiu a chave por fora (quando a consulta automática do Asaas não está disponível)
create or replace function public.plataforma_sinal_chave_confirmar(salao uuid, confere boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_plataforma() then raise exception 'Só a Plataforma.'; end if;
  update public.sinal_contas set chave_confere = coalesce(confere, false), chave_conferida_em = now(), chave_conferida_por = 'plataforma',
         ativo = ativo and coalesce(confere, false), atualizado_em = now()
   where salon_id = salao and chave is not null;
  if not found then raise exception 'Este salão ainda não informou a chave.'; end if;
  return public.plataforma_sinal();
end $$;
revoke execute on function public.plataforma_sinal_chave_confirmar(uuid, boolean) from public, anon;
grant execute on function public.plataforma_sinal_chave_confirmar(uuid, boolean) to authenticated;

-- o desfecho de um saque. Chamado pela Plataforma ("já paguei por fora", "recusar") e pela função sinal-pix (a
-- transferência foi criada no Asaas, foi paga, falhou). Pago e recusado avisam a dona.
create or replace function public.sinal_saque_resolver(saque uuid, novo_status text, transfer text default null, erro_ text default null, nota_ text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare q public.sinal_saques%rowtype; dona uuid; nome text;
begin
  if not (public.eh_plataforma() or coalesce(auth.role(), '') = 'service_role') then raise exception 'Só a Plataforma.'; end if;
  if novo_status not in ('aguardando_aprovacao', 'pago', 'falhou', 'recusado', 'solicitado') then raise exception 'Situação desconhecida.'; end if;
  select * into q from public.sinal_saques where id = saque for update;
  if q.id is null then raise exception 'Saque não encontrado.'; end if;
  if q.status in ('pago', 'recusado') then return jsonb_build_object('ok', true, 'repetido', true, 'status', q.status); end if;
  update public.sinal_saques
     set status = novo_status, transfer_id = coalesce(transfer, transfer_id),
         erro = case when novo_status in ('falhou', 'solicitado') then nullif(left(coalesce(erro_, ''), 300), '') else null end,
         nota = coalesce(nullif(left(coalesce(nota_, ''), 300), ''), nota),
         enviando_em = case when novo_status = 'solicitado' then null else enviando_em end,
         resolvido_em = case when novo_status in ('pago', 'falhou', 'recusado') then now() end,
         resolvido_por = case when novo_status in ('pago', 'recusado') then auth.uid() else resolvido_por end
   where id = saque;
  if novo_status in ('pago', 'recusado') then
    select s.owner_id, s.name into dona, nome from public.salons s where s.id = q.salon_id;
    if dona is not null then
      perform public.notificar(dona, case when novo_status = 'pago' then 'saque_pago' else 'saque_recusado' end,
        case when novo_status = 'pago' then 'Seu saque foi enviado' else 'Seu saque não foi enviado' end,
        case when novo_status = 'pago' then format('%s foram enviados por Pix para a sua chave (saque de %s, tarifa de %s).', public.reais(q.liquido_cents), public.reais(q.valor_cents), public.reais(q.tarifa_cents))
             else format('O saque de %s não foi enviado e o valor voltou para o seu saldo.%s', public.reais(q.valor_cents), coalesce(' Motivo: ' || nullif(btrim(coalesce(nota_, '')), ''), '')) end,
        '/admin/sinal', jsonb_build_object('salon_id', q.salon_id));
    end if;
  end if;
  return jsonb_build_object('ok', true, 'status', novo_status);
end $$;
revoke execute on function public.sinal_saque_resolver(uuid, text, text, text, text) from public, anon;
grant execute on function public.sinal_saque_resolver(uuid, text, text, text, text) to authenticated, service_role;

-- trava o saque para envio: só um envio por vez (dois cliques não viram duas transferências). Devolve true para
-- quem pegou a vez. A trava solta sozinha em 3 minutos se o envio morrer no meio.
create or replace function public.sinal_saque_travar(saque uuid)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not (public.eh_plataforma() or coalesce(auth.role(), '') = 'service_role') then raise exception 'Só a Plataforma.'; end if;
  update public.sinal_saques set enviando_em = now()
   where id = saque and status = 'solicitado' and transfer_id is null and (enviando_em is null or enviando_em < now() - interval '3 minutes');
  return found;
end $$;
revoke execute on function public.sinal_saque_travar(uuid) from public, anon;
grant execute on function public.sinal_saque_travar(uuid) to authenticated, service_role;

-- o que a função sinal-pix precisa para mandar um saque (a chave inteira): só Plataforma ou chave de serviço
create or replace function public.sinal_saque_dados(saque uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare q public.sinal_saques%rowtype;
begin
  if not (public.eh_plataforma() or coalesce(auth.role(), '') = 'service_role') then raise exception 'Só a Plataforma.'; end if;
  select * into q from public.sinal_saques where id = saque;
  if q.id is null then raise exception 'Saque não encontrado.'; end if;
  return to_jsonb(q) || jsonb_build_object('salao', (select s.name from public.salons s where s.id = q.salon_id));
end $$;
revoke execute on function public.sinal_saque_dados(uuid) from public, anon;
grant execute on function public.sinal_saque_dados(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
