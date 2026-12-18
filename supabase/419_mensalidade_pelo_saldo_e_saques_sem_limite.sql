-- 419 — A mensalidade da MIMO paga com o saldo do Pix pelo app, e saques sem limite por dia
--
-- 1. Saques: acaba o "um por dia". Cada saque continua levando o saldo inteiro e pagando a tarifa do saque; como o
--    saldo já desconta o saque pedido, pedir dois seguidos não tira o mesmo dinheiro duas vezes.
-- 2. Mensalidade pelo saldo: o salão liberado no Pix pelo app paga o plano (mensal, semestral ou anual) com o saldo que
--    tem na MIMO. Não há Pix nem tarifa: o valor sai do saldo (sinal_usos) e a cobrança nasce paga (método 'saldo').
--    O dinheiro já está na conta da MIMO; nada é enviado ao Asaas. O Pix que estivesse aberto é cancelado e apagado lá.

-- ───────── 1. saques sem limite por dia
drop index if exists public.sinal_saques_um_por_dia;

-- ───────── 2. o que sai do saldo sem ser saque
create table if not exists public.sinal_usos (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons(id) on delete cascade,
  tipo text not null check (tipo in ('mensalidade')),
  valor_cents integer not null check (valor_cents > 0),
  cobranca_id uuid references public.cobrancas_mimo(id) on delete set null,
  criado_por uuid references public.profiles(id) on delete set null,
  criado_em timestamptz not null default now()
);
create index if not exists sinal_usos_salao_idx on public.sinal_usos (salon_id, criado_em desc);
create unique index if not exists sinal_usos_uma_por_cobranca on public.sinal_usos (cobranca_id) where cobranca_id is not null;
alter table public.sinal_usos enable row level security;
revoke all on public.sinal_usos from public, anon, authenticated;

alter table public.cobrancas_mimo drop constraint if exists cobrancas_mimo_metodo_check;
alter table public.cobrancas_mimo add constraint cobrancas_mimo_metodo_check check (metodo in ('pix', 'cartao', 'pix_automatico', 'saldo'));

CREATE OR REPLACE FUNCTION public.sinal_saldo(salao uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select (coalesce((select sum(p.valor_cents - coalesce(p.pix_cents, greatest(0, p.valor_cents - coalesce(p.liquido_cents, p.valor_cents))) - coalesce(p.mimo_cents, 0)) from public.pagamentos p
                     where p.salon_id = salao and p.modelo = 'mimo' and p.status = 'pago'), 0)
        - coalesce((select sum(q.valor_cents) from public.sinal_saques q where q.salon_id = salao and q.status not in ('falhou', 'recusado')), 0)
        - coalesce((select sum(u.valor_cents) from public.sinal_usos u where u.salon_id = salao), 0))::integer;
$function$;

CREATE OR REPLACE FUNCTION public.sinal_saque_pedir(salao uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  k public.sinal_contas%rowtype;
  c public.sinal_config%rowtype;
  saldo integer;
  novo uuid;
  quem record;
  nome text;
begin
  if not public.is_admin_do_salao(salao) then raise exception 'Sem permissão.'; end if;
  select * into k from public.sinal_contas where salon_id = salao for update;
  if k.salon_id is null then raise exception 'O Pix pelo app ainda não está liberado para este salão.'; end if;
  if not k.chave_confere or k.chave is null then raise exception 'Cadastre e confira a chave Pix primeiro.'; end if;
  select * into c from public.sinal_config where id = 1;
  saldo := public.sinal_saldo(salao);
  if saldo <= c.saque_tarifa_cents then raise exception 'O saldo precisa ser maior que a tarifa do saque (%).', public.reais(c.saque_tarifa_cents); end if;
  insert into public.sinal_saques (salon_id, valor_cents, tarifa_cents, liquido_cents, chave_tipo, chave, titular_nome, chave_banco, solicitado_por)
  values (salao, saldo, c.saque_tarifa_cents, saldo - c.saque_tarifa_cents, k.chave_tipo, k.chave, k.titular_nome, k.chave_banco, auth.uid())
  returning id into novo;
  -- a equipe da MIMO é avisada: o saque sai com a aprovação dela
  select s.name into nome from public.salons s where s.id = salao;
  for quem in select p.id from public.profiles p where p.role = 'plataforma' loop
    perform public.notificar(quem.id, 'saque_pedido', 'Saque pedido', format('%s pediu um saque de %s (vai %s para a chave Pix).', coalesce(nome, 'Um salão'), public.reais(saldo), public.reais(saldo - c.saque_tarifa_cents)),
      '/plataforma/sinal', jsonb_build_object('salon_id', salao));
  end loop;
  return public.sinal_painel(salao);
end $function$;

CREATE OR REPLACE FUNCTION public.sinal_painel(salao uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  k public.sinal_contas%rowtype;
  s public.salons%rowtype;
  c public.sinal_config%rowtype;
  t public.sinal_chave_trocas%rowtype;
  saldo integer;
  doc text;
  motivo text;
  proposta jsonb;
  ult timestamptz;
  comp jsonb;
  usos_desde integer;
begin
  if not public.is_admin_do_salao(salao) then raise exception 'Sem permissão.'; end if;
  select * into k from public.sinal_contas where salon_id = salao;
  if k.salon_id is null or not k.liberado then return jsonb_build_object('liberado', false); end if;
  select * into s from public.salons where id = salao;
  select * into c from public.sinal_config where id = 1;
  -- o último pedido de troca: aparece enquanto está aberto, ou por 7 dias se foi recusado (para ela ler o motivo)
  select * into t from public.sinal_chave_trocas x where x.salon_id = salao order by (x.status in ('pedido', 'liberado')) desc, x.pedido_em desc limit 1;
  if t.id is not null and not (t.status in ('pedido', 'liberado') or (t.status = 'recusado' and t.resolvido_em > now() - interval '7 days')) then t := null; end if;
  saldo := public.sinal_saldo(salao);
  doc := public.sinal_documento_do_salao(salao);
  motivo := case
    when not k.chave_confere then 'Registre a chave Pix do saque primeiro.'
    when saldo <= c.saque_tarifa_cents then 'O saldo precisa ser maior que a tarifa do saque.'
  end;
  -- a proposta que ela ainda não declarou vale 30 minutos (os dados do titular têm de estar frescos)
  if k.proposta_chave is not null and (k.proposta_declarada_em is not null or k.proposta_em > now() - interval '30 minutes') then
    proposta := jsonb_build_object('tipo', k.proposta_tipo, 'chave', k.proposta_chave, 'titular_nome', k.proposta_titular_nome, 'titular_doc', k.proposta_titular_doc, 'banco', k.proposta_banco,
      'situacao', k.proposta_situacao, 'em', k.proposta_em, 'declarada_em', k.proposta_declarada_em);
  end if;
  -- de onde vem o saldo de agora: os sinais pagos depois do último saque (o saque leva o saldo inteiro), com o que saiu
  -- de cada um. A tela mostra a diferença para o saldo, se houver, como "saldo anterior" (saque devolvido, Pix devolvido).
  select max(q.solicitado_em) into ult from public.sinal_saques q where q.salon_id = salao and q.status not in ('falhou', 'recusado');
  select jsonb_build_object(
      'desde', ult,
      'quantos', count(*),
      'bruto_cents', coalesce(sum(x.valor_cents), 0),
      'pix_cents', coalesce(sum(x.tarifa_pix_cents), 0),
      'mimo_cents', coalesce(sum(x.taxa_mimo_cents), 0),
      'liquido_cents', coalesce(sum(x.liquido_cents), 0),
      'sinais', coalesce(jsonb_agg(to_jsonb(x) order by x.quando desc) filter (where x.ordem <= 30), '[]'::jsonb))
    into comp
    from (
      select p.id, coalesce(p.pago_em, p.criado_em) as quando, p.valor_cents,
             coalesce(p.pix_cents, greatest(0, p.valor_cents - coalesce(p.liquido_cents, p.valor_cents))) as tarifa_pix_cents,
             coalesce(p.mimo_cents, 0) as taxa_mimo_cents,
             p.valor_cents - coalesce(p.pix_cents, greatest(0, p.valor_cents - coalesce(p.liquido_cents, p.valor_cents))) - coalesce(p.mimo_cents, 0) as liquido_cents,
             coalesce(nullif(btrim(pf.full_name), ''), 'Cliente') as cliente, a.service_name as servico,
             row_number() over (order by coalesce(p.pago_em, p.criado_em) desc) as ordem
        from public.pagamentos p
        left join public.appointments a on a.id = p.appointment_id
        left join public.profiles pf on pf.id = p.client_id
       where p.salon_id = salao and p.modelo = 'mimo' and p.status = 'pago'
         and (ult is null or coalesce(p.pago_em, p.criado_em) > ult)) x;
  -- 419: o que saiu do saldo sem ser saque (a mensalidade da MIMO paga com o saldo), desde o último saque
  select coalesce(sum(u.valor_cents), 0) into usos_desde from public.sinal_usos u where u.salon_id = salao and (ult is null or u.criado_em > ult);
  comp := comp || jsonb_build_object('usos_cents', usos_desde);
  return jsonb_build_object(
    'liberado', true, 'ativo', k.ativo, 'no_ar', public.sinal_modelo_do_salao(salao) = 'mimo',
    'termo_versao', k.termo_versao, 'termo_aceito_em', k.termo_aceito_em,
    -- quem pode registrar a chave: a titular, ou a equipe da MIMO pelo modo master (407)
    'eh_titular', public.sinal_eh_titular(salao),
    'pela_plataforma', public.eh_plataforma() and not (s.owner_id is not null and s.owner_id = auth.uid()),
    'documento', doc, 'documento_tipo', case when length(coalesce(doc, '')) = 14 then 'CNPJ' when length(coalesce(doc, '')) = 11 then 'CPF' end,
    'chave', case when k.chave is null then null else jsonb_build_object('tipo', k.chave_tipo, 'chave', k.chave, 'titular_nome', k.titular_nome,
      'titular_doc', k.titular_doc, 'banco', k.chave_banco, 'confere', k.chave_confere, 'conferida_em', k.chave_conferida_em, 'registrada_em', k.chave_registrada_em) end,
    'proposta', proposta,
    -- a Plataforma retirou a chave: a titular lê o motivo enquanto não registra outra
    'chave_zerada', case when k.chave is null and k.proposta_chave is null then (select jsonb_build_object('em', e.em, 'motivo', e.detalhe)
        from public.sinal_chave_eventos e where e.salon_id = salao and e.evento = 'zerada' and e.em > now() - interval '30 days' order by e.em desc limit 1) end,
    'troca_liberada', k.troca_liberada,
    'troca', case when t.id is null then null else jsonb_build_object('id', t.id, 'status', t.status, 'motivo', t.motivo, 'nota', t.nota, 'pedido_em', t.pedido_em, 'resolvido_em', t.resolvido_em) end,
    'taxa', jsonb_build_object('modo', c.taxa_modo, 'pct', c.taxa_pct, 'fixo_cents', c.taxa_fixo_cents),
    'saque_tarifa_cents', c.saque_tarifa_cents,
    'pix_tarifa_cents', c.pix_tarifa_cents,
    'saldo_cents', saldo, 'pode_sacar', motivo is null, 'motivo_saque', motivo,
    'composicao', comp,
    'sinal', jsonb_build_object('pagamento_modo', s.pagamento_modo, 'sinal_modo', coalesce(s.sinal_modo, 'pct'), 'sinal_pct', s.sinal_pct,
      'sinal_fixo_cents', s.sinal_fixo_cents, 'politica', coalesce(s.politica_cancelamento, 'moderada')),
    'saques', coalesce((select jsonb_agg(to_jsonb(x) order by x.solicitado_em desc) from (
      select q.id, q.valor_cents, q.tarifa_cents, q.liquido_cents, q.status, q.solicitado_em, q.resolvido_em, q.nota,
             case when q.status = 'falhou' then q.erro end as erro
        from public.sinal_saques q where q.salon_id = salao order by q.solicitado_em desc limit 20) x), '[]'::jsonb),
    'usos', coalesce((select jsonb_agg(to_jsonb(x) order by x.quando desc) from (
      select u.id, u.tipo, u.valor_cents, u.criado_em as quando, cm.meses, cm.periodo_fim as ate
        from public.sinal_usos u left join public.cobrancas_mimo cm on cm.id = u.cobranca_id
       where u.salon_id = salao order by u.criado_em desc limit 20) x), '[]'::jsonb),
    'extrato', coalesce((select jsonb_agg(to_jsonb(x) order by x.quando desc) from (
      select p.id, p.status, coalesce(p.pago_em, p.criado_em) as quando, p.valor_cents,
             coalesce(p.pix_cents, greatest(0, p.valor_cents - coalesce(p.liquido_cents, p.valor_cents))) as tarifa_pix_cents,
             coalesce(p.mimo_cents, 0) as taxa_mimo_cents,
             p.valor_cents - coalesce(p.pix_cents, greatest(0, p.valor_cents - coalesce(p.liquido_cents, p.valor_cents))) - coalesce(p.mimo_cents, 0) as liquido_cents,
             p.devolucao_com_salao_em is not null as cancelado,
             coalesce(nullif(btrim(pf.full_name), ''), 'Cliente') as cliente, a.service_name as servico, a.date as dia, a.start_time as hora
        from public.pagamentos p
        left join public.appointments a on a.id = p.appointment_id
        left join public.profiles pf on pf.id = p.client_id
       where p.salon_id = salao and p.modelo = 'mimo' and p.status in ('pago', 'estorno_pendente', 'estornado')
       order by coalesce(p.pago_em, p.criado_em) desc limit 60) x), '[]'::jsonb));
end $function$;

-- ───────── 3. confirmar a cobrança: o miolo fica numa função interna, que o pagamento pelo saldo também usa
CREATE OR REPLACE FUNCTION public.cobranca_mimo_confirmar_interna(cobranca uuid, cobranca_asaas text, quando timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  c public.cobrancas_mimo%rowtype;
  s public.salons%rowtype;
  a public.assinaturas%rowtype;
  pago_ate_ timestamptz;
  ini date;
  fim date;
begin
  select * into c from public.cobrancas_mimo where id = cobranca for update;
  if c.id is null then return jsonb_build_object('ok', false, 'motivo', 'cobrança desconhecida'); end if;
  if c.status = 'pago' then return jsonb_build_object('ok', true, 'repetido', true); end if;

  -- 234: a que começa no pagamento ganha o período a partir do dia em que foi paga (sem engolir dias já pagos)
  ini := c.periodo_inicio;
  fim := c.periodo_fim;
  if c.inicio_no_pagamento then
    ini := (quando at time zone 'America/Sao_Paulo')::date;
    select * into a from public.assinaturas where salon_id = c.salon_id;
    if a.salon_id is not null and a.situacao = 'ativa' and a.pago_ate is not null and a.pago_ate > quando then
      ini := (a.pago_ate at time zone 'America/Sao_Paulo')::date;
    end if;
    fim := ini + make_interval(months => greatest(1, c.meses));
  end if;

  update public.cobrancas_mimo
     set status = 'pago', pago_em = quando,
         cobranca_id = coalesce(cobranca_asaas, cobranca_id),
         periodo_inicio = ini, periodo_fim = fim,
         erro = null, atualizado_em = now()
   where id = cobranca;

  pago_ate_ := (fim::timestamp + interval '23 hours 59 minutes') at time zone 'America/Sao_Paulo';

  -- pagou esta: qualquer outra aberta do salão vence ontem, e a assinatura-cuidar a apaga no Asaas (sem pagar duas)
  update public.cobrancas_mimo
     set cancelar_em = (now() at time zone 'America/Sao_Paulo')::date - 1, atualizado_em = now() - interval '2 hours'
   where salon_id = c.salon_id and id <> c.id and status in ('a_criar', 'aguardando');

  if c.tipo = 'inicial' then
    insert into public.assinaturas (
      salon_id, situacao, teste_ate, pago_ate, metodo, referencia,
      desconto_pct, cartao_token, cartao_final, cartao_bandeira,
      autorizacao_id, autorizacao_status, autorizacao_qr, autorizacao_imagem,
      bonus_usado, cancelada_em, escolha_inicial, oferta_inicial_usada_em,
      avisos, atualizado_em
    )
    values (
      c.salon_id, 'ativa', null, pago_ate_, c.metodo, coalesce(cobranca_asaas, c.cobranca_id),
      0, null, null, null, null, null, null, null,
      true, null, 'pago', now(), '{}'::jsonb, now()
    )
    on conflict (salon_id) do update set
      situacao = 'ativa',
      teste_ate = null,
      pago_ate = greatest(coalesce(public.assinaturas.pago_ate, '-infinity'::timestamptz), excluded.pago_ate),
      metodo = excluded.metodo,
      referencia = excluded.referencia,
      desconto_pct = 0,
      cartao_token = null,
      cartao_final = null,
      cartao_bandeira = null,
      autorizacao_id = null,
      autorizacao_status = null,
      autorizacao_qr = null,
      autorizacao_imagem = null,
      bonus_usado = true,
      cancelada_em = null,
      escolha_inicial = 'pago',
      oferta_inicial_usada_em = coalesce(public.assinaturas.oferta_inicial_usada_em, now()),
      avisos = '{}'::jsonb,
      atualizado_em = now();

    update public.salons
       set ativado_em = coalesce(ativado_em, now()), ativacao_pendente_em = null
     where id = c.salon_id;
  else
    -- renovação, ou o "pagar agora" do teste: o salão fica ativo na hora
    update public.assinaturas
       set situacao = 'ativa',
           pago_ate = greatest(coalesce(pago_ate, '-infinity'::timestamptz), pago_ate_),
           metodo = c.metodo,
           referencia = coalesce(cobranca_asaas, c.cobranca_id, referencia),
           desconto_pct = 0,
           cartao_token = null,
           cartao_final = null,
           cartao_bandeira = null,
           autorizacao_id = null,
           autorizacao_status = null,
           autorizacao_qr = null,
           autorizacao_imagem = null,
           bonus_usado = true,
           cancelada_em = null,
           avisos = '{}'::jsonb,
           atualizado_em = now()
     where salon_id = c.salon_id;
  end if;

  select * into s from public.salons where id = c.salon_id;
  if s.owner_id is not null then
    begin
      perform public.notificar(
        s.owner_id, 'cobranca_paga', 'Pagamento confirmado',
        format('%s está em dia até %s. Obrigada por ficar com a gente 💗', s.name, to_char(fim, 'DD/MM/YYYY')),
        '/admin/assinatura', jsonb_build_object('salon_id', s.id, 'cobranca', c.id)
      );
    exception when others then null;
    end;
  end if;

  return jsonb_build_object('ok', true, 'pago_ate', fim);
end;
$function$;
revoke execute on function public.cobranca_mimo_confirmar_interna(uuid, text, timestamptz) from public, anon, authenticated;

create or replace function public.cobranca_mimo_confirmar(cobranca uuid, cobranca_asaas text default null, quando timestamptz default now())
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
begin
  if auth.uid() is not null and not public.eh_plataforma() then raise exception 'Só a plataforma.'; end if;
  return public.cobranca_mimo_confirmar_interna(cobranca, cobranca_asaas, quando);
end;
$function$;

CREATE OR REPLACE FUNCTION public.cobranca_renovacao_preparar(salao uuid, metodo_ text, meses_ integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  s public.salons%rowtype;
  a public.assinaturas%rowtype;
  m jsonb;
  r jsonb := public.regras_da_assinatura();
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  fim_atual timestamptz;
  ini date;
  fim date;
  venc date;
  no_pagamento boolean;
  cheio integer;
  pct integer;
  total integer;
  nova uuid;
  existente record;
  anteriores jsonb := '[]'::jsonb;
  k record;
begin
  if metodo_ not in ('pix', 'cartao', 'saldo') then raise exception 'Escolha Pix ou cartão.'; end if;
  if coalesce(meses_, 1) not in (1, 6, 12) then raise exception 'Escolha o plano mensal, semestral ou anual.'; end if;
  meses_ := coalesce(meses_, 1);

  select * into s from public.salons where id = salao for update;
  if not found then raise exception 'Salão não encontrado.'; end if;
  if s.tipo = 'autonoma' then raise exception 'A agenda autônoma é grátis.'; end if;
  select * into a from public.assinaturas where salon_id = salao;
  if a.salon_id is null then raise exception 'Ative o salão primeiro.'; end if;

  -- o "dia X": o período novo começa quando o atual acaba (o teste ou o período pago) e vence nesse dia
  fim_atual := case when a.situacao = 'teste' then a.teste_ate else a.pago_ate end;
  if fim_atual is not null and fim_atual > now() then
    ini := (fim_atual at time zone 'America/Sao_Paulo')::date;
    venc := greatest(ini, hoje);
    no_pagamento := false;
  else
    -- passou do prazo (ou o teste nem começou a contar): o período começa no dia do pagamento
    ini := hoje;
    venc := hoje + (r ->> 'prazo_pix_dias')::int;
    no_pagamento := true;
  end if;
  fim := ini + make_interval(months => meses_);

  m := public.mensalidade_do_salao(salao);
  cheio := (m ->> 'valor_cents')::int;
  if cheio <= 0 then raise exception 'Nada a cobrar.'; end if;
  pct := public.desconto_do_plano(meses_, false);
  total := public.preco_do_plano(cheio, meses_, pct);

  -- já existe uma aberta igual, no prazo: é ela (não cria outra no Asaas)
  select c.id, c.status, c.metodo, c.meses, c.total_cents, c.copia_cola, c.link_url, c.vencimento, c.periodo_inicio,
         c.periodo_fim, c.cobranca_id, c.cancelar_em, c.inicio_no_pagamento
    into existente
    from public.cobrancas_mimo c
   where c.salon_id = salao and c.tipo = 'renovacao' and c.status in ('a_criar', 'aguardando')
   order by c.criado_em desc limit 1;
  -- 419: pagando com o saldo, nada é reaproveitado: a cobrança nasce e é paga na hora, e a que estava aberta sai
  if existente.id is not null and metodo_ <> 'saldo' and existente.metodo <> metodo_ then raise exception 'Já há outra renovação em andamento.'; end if;
  if existente.id is not null and metodo_ <> 'saldo'
     and existente.meses = meses_ and existente.total_cents = total
     and existente.inicio_no_pagamento = no_pagamento
     and (no_pagamento or existente.periodo_inicio = ini)
     and hoje <= coalesce(existente.cancelar_em, existente.vencimento + 3) then
    update public.cobrancas_mimo set atualizado_em = now() where id = existente.id and status = 'a_criar';
    return jsonb_build_object(
      'id', existente.id, 'existente', true, 'status', existente.status,
      'metodo', existente.metodo, 'meses', existente.meses, 'total_cents', existente.total_cents,
      'desconto_pct', pct, 'copia_cola', existente.copia_cola, 'link_url', existente.link_url,
      'vencimento', existente.vencimento, 'periodo_inicio', existente.periodo_inicio,
      'periodo_fim', existente.periodo_fim, 'cobranca_id', existente.cobranca_id,
      'cancelar_em', existente.cancelar_em, 'anteriores', '[]'::jsonb
    );
  end if;

  -- qualquer outra aberta sai (e a função apaga no Asaas as que já tinham ido para lá)
  for k in
    select c.id, c.cobranca_id from public.cobrancas_mimo c
     where c.salon_id = salao and c.tipo = 'renovacao' and c.status in ('a_criar', 'aguardando')
  loop
    -- pelo saldo não há função para apagar o Pix no Asaas: fica marcado e a assinatura-cuidar apaga
    update public.cobrancas_mimo set status = 'cancelado', erro = 'substituída por outra cobrança', atualizado_em = now(),
           apagar_no_asaas = (metodo_ = 'saldo' and k.cobranca_id is not null) where id = k.id;
    if k.cobranca_id is not null then anteriores := anteriores || jsonb_build_array(k.cobranca_id); end if;
  end loop;

  insert into public.cobrancas_mimo (
    salon_id, tipo, periodo_inicio, periodo_fim, agendas, plano,
    valor_cents, desconto_cents, total_cents, metodo, vencimento,
    meses, inicio_no_pagamento, cancelar_em
  )
  values (
    salao, 'renovacao', ini, fim, (m ->> 'agendas')::int, m ->> 'plano',
    cheio * meses_, cheio * meses_ - total, total, metodo_, venc,
    meses_, no_pagamento, venc + (r ->> 'cancelar_apos_dias')::int
  )
  returning id into nova;

  return jsonb_build_object(
    'id', nova, 'existente', false, 'status', 'a_criar', 'metodo', metodo_, 'meses', meses_,
    'valor_cents', cheio * meses_, 'desconto_cents', cheio * meses_ - total, 'desconto_pct', pct,
    'total_cents', total, 'periodo_inicio', ini, 'periodo_fim', fim, 'vencimento', venc,
    'cancelar_em', venc + (r ->> 'cancelar_apos_dias')::int, 'inicio_no_pagamento', no_pagamento,
    'anteriores', anteriores
  );
end;
$function$;

-- ───────── 4. o que a tela mostra antes de pagar: o saldo, os planos e até quando cada um deixa em dia
create or replace function public.assinatura_pelo_saldo(salao uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare
  k public.sinal_contas%rowtype;
  s public.salons%rowtype;
  a public.assinaturas%rowtype;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  fim_atual timestamptz;
  ini date;
  saldo integer;
  pl jsonb;
begin
  if not public.is_admin_do_salao(salao) then raise exception 'Sem permissão.'; end if;
  select * into k from public.sinal_contas where salon_id = salao;
  if k.salon_id is null or not k.liberado then return jsonb_build_object('disponivel', false); end if;
  select * into s from public.salons where id = salao;
  select * into a from public.assinaturas where salon_id = salao;
  if s.tipo = 'autonoma' or a.salon_id is null then return jsonb_build_object('disponivel', false); end if;
  pl := public.planos_do_salao(salao, false);
  if coalesce((pl ->> 'mes_cents')::int, 0) <= 0 then return jsonb_build_object('disponivel', false); end if;
  saldo := public.sinal_saldo(salao);
  -- a mesma conta da cobranca_renovacao_preparar: o período novo começa quando o atual acaba
  fim_atual := case when a.situacao = 'teste' then a.teste_ate else a.pago_ate end;
  ini := case when fim_atual is not null and fim_atual > now() then (fim_atual at time zone 'America/Sao_Paulo')::date else hoje end;
  return jsonb_build_object(
    'disponivel', true, 'saldo_cents', saldo, 'mes_cents', (pl ->> 'mes_cents')::int,
    'em_dia_ate', case when fim_atual is not null and fim_atual > now() then (fim_atual at time zone 'America/Sao_Paulo')::date end,
    'no_teste', a.situacao = 'teste',
    'planos', (select jsonb_agg(p || jsonb_build_object(
        'cobre', saldo >= (p ->> 'total_cents')::int,
        'falta_cents', greatest(0, (p ->> 'total_cents')::int - saldo),
        'ate', ini + make_interval(months => (p ->> 'meses')::int)) order by (p ->> 'meses')::int)
      from jsonb_array_elements(pl -> 'planos') p));
end $function$;
revoke execute on function public.assinatura_pelo_saldo(uuid) from public, anon;
grant execute on function public.assinatura_pelo_saldo(uuid) to authenticated;

-- ───────── 5. pagar: confere o saldo com a conta travada (a mesma trava do saque), tira do saldo e confirma
create or replace function public.assinatura_pagar_com_saldo(salao uuid, meses_ integer default 1)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare
  k public.sinal_contas%rowtype;
  prep jsonb;
  total integer;
  saldo integer;
  r jsonb;
  nome text;
begin
  if not public.is_admin_do_salao(salao) then raise exception 'Sem permissão.'; end if;
  select * into k from public.sinal_contas where salon_id = salao for update;
  if k.salon_id is null or not k.liberado then raise exception 'O Pix pelo app ainda não está liberado para este salão.'; end if;
  prep := public.cobranca_renovacao_preparar(salao, 'saldo', coalesce(meses_, 1));
  total := (prep ->> 'total_cents')::int;
  saldo := public.sinal_saldo(salao);
  if saldo < total then raise exception 'O saldo (%) não cobre este plano (%).', public.reais(saldo), public.reais(total); end if;
  insert into public.sinal_usos (salon_id, tipo, valor_cents, cobranca_id, criado_por)
  values (salao, 'mensalidade', total, (prep ->> 'id')::uuid, auth.uid());
  r := public.cobranca_mimo_confirmar_interna((prep ->> 'id')::uuid, null, now());
  if not coalesce((r ->> 'ok')::boolean, false) then raise exception 'Não deu para confirmar o pagamento.'; end if;
  select s.name into nome from public.salons s where s.id = salao;
  perform public.sinal_avisar_plataforma('mensalidade_pelo_saldo', 'Mensalidade paga com o saldo',
    format('%s pagou %s de mensalidade com o saldo do Pix pelo app.', coalesce(nome, 'Um salão'), public.reais(total)), salao);
  return jsonb_build_object('ok', true, 'total_cents', total, 'meses', coalesce(meses_, 1), 'ate', r ->> 'pago_ate', 'saldo_cents', public.sinal_saldo(salao));
end $function$;
revoke execute on function public.assinatura_pagar_com_saldo(uuid, integer) from public, anon;
grant execute on function public.assinatura_pagar_com_saldo(uuid, integer) to authenticated;
