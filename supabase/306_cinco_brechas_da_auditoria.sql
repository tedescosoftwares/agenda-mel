-- 306 · As cinco brechas que a auditoria de privacidade achou (5.4)
--
-- Nenhuma aparecia sozinha na tela; todas precisavam de alguém tentando de propósito, ou de uma cliente que frequenta
-- dois salões. As definições abaixo são as vigentes, inteiras, com a mudança marcada "306".
--
--  1. A resposta "1 / 2 / cancelar" da cliente de dois salões mexia no próximo horário dela em QUALQUER salão.
--     Agora, dentro de uma mensagem recebida, só conta o horário e o aviso do salão que recebeu a mensagem.
--  2. A bancada de testes do painel (simular_recebida) aceitava o telefone de gente de outro salão e agia por ela.
--  3. Funções antigas liberavam com is_admin(), que é verdadeiro para QUALQUER dona de salão. Passam a exigir o salão certo.
--  4. acesso_do_salao devolvia a cobrança pendente (com o Pix copia e cola) a qualquer conta logada.
--  5. plataforma_trocar_dona deixava a dona antiga como administradora do salão.

-- ---- 1. a resposta da cliente vale só para o salão que recebeu ---------------------------------------------------------
-- receber_mensagem (246) anota o salão da mensagem em mimo.salao_da_mensagem pelo resto da transação.
create or replace function public.salao_da_mensagem_atual()
returns uuid language plpgsql stable as $$
begin
  return nullif(current_setting('mimo.salao_da_mensagem', true), '')::uuid;
exception when others then return null;
end $$;
revoke execute on function public.salao_da_mensagem_atual() from public, anon, authenticated;

create or replace function public.proximo_agendamento_da_cliente(cliente uuid)
returns uuid
language sql
stable
security definer set search_path = public
as $$
  select a.id
  from public.appointments a
  where a.client_id = cliente
    and a.status in ('pendente', 'confirmado')
    and (a.date + a.start_time) > public.agora_local()
    and (public.salao_da_mensagem_atual() is null or a.salon_id = public.salao_da_mensagem_atual())   -- 306
  order by a.date, a.start_time
  limit 1;
$$;

create or replace function public.ultimo_assunto_enviado(tel text)
returns text
language sql
stable
security definer set search_path = public
as $$
  select o.kind
  from public.message_outbox o
  where o.telefone = public.telefone_e164(tel)
    and o.status in ('enviado', 'entregue', 'lido')
    and o.enviado_em > now() - interval '48 hours'
    and (public.salao_da_mensagem_atual() is null or o.salon_id = public.salao_da_mensagem_atual())   -- 306
  order by o.enviado_em desc
  limit 1;
$$;

-- ---- 2. a bancada de testes ----------------------------------------------------------------------------------------
create or replace function public.simular_recebida(
  salao uuid,
  tel text,
  texto text,
  intencao text default null
)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  -- Os ids que JÁ existiam, não um horário de corte. A primeira versão
  -- comparava criado_em >= clock_timestamp() e não pegava nada: o
  -- criado_em das linhas novas é now(), que numa transação é o instante
  -- em que ela COMEÇOU — sempre anterior. Errei nisso e a bancada
  -- devolvia lista vazia enquanto as mensagens saíam de verdade.
  ja_existiam uuid[];
  r jsonb;
  saidas jsonb;
begin
  if not public.is_admin_do_salao(salao) then
    raise exception 'esse salão não é seu';
  end if;

  if public.telefone_e164(tel) is null then
    return jsonb_build_object('erro', 'telefone inválido: ' || coalesce(tel, '(vazio)'));
  end if;

  -- 306: a bancada só simula quem é deste salão, ou um número que não é de ninguém. Com o telefone de uma cliente ou
  -- profissional de OUTRO salão, o teste respondia de verdade em nome dela (aceitava pedido, cancelava horário).
  if exists (
    select 1 from public.profiles p
     where p.phone_chave = public.telefone_chave(tel)
       and not exists (select 1 from public.vinculos v where v.client_id = p.id and v.salon_id = salao)
       and not exists (select 1 from public.professionals f where f.user_id = p.id and f.salon_id = salao)
       and not exists (select 1 from public.salon_members m where m.user_id = p.id and m.salon_id = salao)
  ) and not exists (
    select 1 from public.profiles p
     where p.phone_chave = public.telefone_chave(tel)
       and (exists (select 1 from public.vinculos v where v.client_id = p.id and v.salon_id = salao)
         or exists (select 1 from public.professionals f where f.user_id = p.id and f.salon_id = salao)
         or exists (select 1 from public.salon_members m where m.user_id = p.id and m.salon_id = salao))
  ) then
    return jsonb_build_object('erro', 'Esse número é de alguém que não é cliente nem da equipe deste salão. Na bancada, use o número de uma cliente sua, de alguém da equipe, ou um número que ainda não tem cadastro.');
  end if;

  select coalesce(array_agg(id), '{}') into ja_existiam
  from public.message_outbox where salon_id = salao;

  -- Apagar QUEM está chamando, pelo resto desta transação.
  --
  -- Quem usa a bancada é a dona do salão, logada. Quem chama isto na
  -- vida real é o webhook, com a chave de serviço e sem usuário nenhum.
  -- E há regras que olham auth.uid() para decidir — o gatilho do
  -- agendamento, por exemplo, não pede aceite quando quem marcou foi a
  -- casa. Sem apagar o ator aqui, a bancada testaria um caminho que
  -- nenhuma cliente percorre, e diria que está tudo bem.
  --
  -- Foi assim que ela mentiu no primeiro teste: nenhum pedido de aceite
  -- nasceu, porque o banco achou que a dona é que estava marcando.
  -- 'true' = só nesta transação; ao terminar, volta ao normal.
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);

  -- o caminho de verdade, sem atalho
  r := public.receber_mensagem(tel, texto, null, null, intencao, salao);

  -- e agora o único fingimento: nada disto vai para o WhatsApp
  update public.message_outbox
  set status = 'cancelado',
      erro = 'bancada de testes — não foi enviado'
  where salon_id = salao
    and not (id = any (ja_existiam))
    and status in ('na_fila', 'enviando');

  select jsonb_agg(jsonb_build_object(
           'telefone', o.telefone,
           'tipo', o.kind,
           'corpo', o.corpo,
           'para', coalesce(pf.name, p.full_name, '(desconhecido)')
         ) order by o.criado_em)
    into saidas
  from public.message_outbox o
  left join public.profiles p on p.id = o.client_id
  left join public.professionals pf on pf.id = o.professional_id
  where o.salon_id = salao and not (o.id = any (ja_existiam));

  -- o 'avisar' é o aviso que o webhook mandaria na hora, fora da fila;
  -- na bancada ele também é só texto para ler
  return jsonb_build_object(
    'acao',      r ->> 'acao',
    'responder', r ->> 'responder',
    'avisar',    r -> 'avisar',
    'appointment_id', r ->> 'appointment_id',
    'motivo',    r ->> 'motivo',
    'mensagens', coalesce(saidas, '[]'::jsonb));
end;
$$;

-- ---- 3. is_admin() geral sai; entra o salão certo ------------------------------------------------------------------
create or replace function public.faltas_da_cliente(cliente uuid)
returns integer
language plpgsql
stable
security definer set search_path = public
as $$
begin
  if not (
    cliente = auth.uid()
    or public.eh_plataforma()
    or exists (select 1 from public.vinculos v where v.client_id = cliente and public.is_admin_do_salao(v.salon_id))
    or public.atende_esta_cliente(cliente)
  ) then
    raise exception 'Sem permissão';
  end if;

  return (
    select count(*)::integer
    from public.appointments
    where client_id = cliente
      and status = 'faltou'
      and date >= (public.agora_local()::date - interval '6 months')
  );
end;
$$;

create or replace function public.saldo_creditos(cliente uuid default auth.uid())
returns integer
language plpgsql
stable
security definer set search_path = public
as $$
begin
  if cliente is null then
    return 0;
  end if;
  if not (
    cliente = auth.uid()
    or public.eh_plataforma()
    or exists (select 1 from public.vinculos v where v.client_id = cliente and public.is_admin_do_salao(v.salon_id))
    or public.atende_esta_cliente(cliente)
  ) then
    raise exception 'Sem permissão para ver este saldo';
  end if;

  return greatest(0, (
    select coalesce(sum(amount_cents), 0)::integer
    from public.credit_transactions
    where client_id = cliente
      and (expires_at is null or expires_at > now())
  ));
end;
$$;

create or replace function public.informar_valor(appt uuid, valor_cents integer default null, cortesia_ boolean default false)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare a public.appointments%rowtype;
begin
  select * into a from public.appointments where id = appt;
  if a.id is null or not (public.is_admin_do_salao(a.salon_id) or public.is_professional(a.professional_id)) then
    raise exception 'Atendimento não encontrado.';
  end if;
  if a.status in ('cancelado', 'faltou') then raise exception 'Esse horário não aconteceu: não tem valor para informar.'; end if;
  if exists (select 1 from public.comandas c where c.status = 'fechada' and (c.appointment_id = a.id or a.id = any(c.appointment_ids))) then
    raise exception 'Esse atendimento já foi fechado no caixa: o valor é o da comanda.';
  end if;
  if coalesce(cortesia_, false) then
    update public.appointments set price_cents = 0, cortesia = true where id = a.id;
    return jsonb_build_object('ok', true, 'cortesia', true);
  end if;
  if valor_cents is null or valor_cents <= 0 or valor_cents > 100000000 then raise exception 'Informe o valor cobrado.'; end if;
  if coalesce(a.pago_cents, 0) > valor_cents then raise exception 'O valor não pode ser menor que o sinal que a cliente já pagou.'; end if;
  update public.appointments set price_cents = valor_cents, cortesia = false where id = a.id;
  return jsonb_build_object('ok', true, 'price_cents', valor_cents);
end;
$$;

create or replace function public.cancelar_antecipacao(oferta_id uuid)
returns void
language plpgsql
security definer set search_path = public
as $$
declare
  oferta public.appointment_offers%rowtype;
  appt public.appointments%rowtype;
begin
  select * into oferta from public.appointment_offers where id = oferta_id;
  if not found then
    raise exception 'Convite não encontrado';
  end if;

  select * into appt from public.appointments where id = oferta.appointment_id;

  if not (public.is_admin_do_salao(appt.salon_id) or public.is_professional(appt.professional_id)) then
    raise exception 'Sem permissão';
  end if;

  if oferta.status = 'pendente' then
    update public.appointment_offers
    set status = 'cancelada', responded_at = now()
    where id = oferta_id;
    return;
  end if;

  -- desfazer um adiantamento já aceito, se o horário antigo estiver livre
  if oferta.status = 'aceita' then
    if exists (
      select 1 from public.appointments a
      where a.professional_id = appt.professional_id
        and a.date = oferta.previous_date
        and a.id <> appt.id
        and a.status <> 'cancelado'
        and oferta.previous_start_time < a.end_time
        and oferta.previous_end_time > a.start_time
    ) then
      raise exception 'O horário original já foi ocupado';
    end if;

    update public.appointments
    set date = oferta.previous_date,
        start_time = oferta.previous_start_time,
        end_time = oferta.previous_end_time
    where id = appt.id;

    update public.appointment_offers
    set status = 'cancelada'
    where id = oferta_id;

    perform public.notificar(
      appt.client_id, 'agenda_adiantada', 'Seu horário voltou ao original',
      format('Voltamos para as %s.', to_char(oferta.previous_start_time, 'HH24:MI')),
      '/', jsonb_build_object('appointment_id', appt.id), null
    );
  end if;
end;
$$;

create or replace function public.propor_antecipacao(
  appt_id uuid,
  novo_inicio time,
  minutos_para_responder integer default 15
)
returns uuid
language plpgsql
security definer set search_path = public
as $$
declare
  appt public.appointments%rowtype;
  duracao interval;
  novo_fim time;
  expediente_inicio time;
  prof_nome text;
  serv_nome text;
  oferta_id uuid;
  agora timestamp := public.agora_local();
begin
  select * into appt from public.appointments where id = appt_id;
  if not found then
    raise exception 'Agendamento não encontrado';
  end if;

  if not (public.is_admin_do_salao(appt.salon_id) or public.is_professional(appt.professional_id)) then
    raise exception 'Só a profissional do atendimento pode propor adiantar';
  end if;

  if appt.status not in ('pendente', 'confirmado') then
    raise exception 'Este agendamento não está mais aberto';
  end if;

  if novo_inicio >= appt.start_time then
    raise exception 'O novo horário precisa ser mais cedo que o atual';
  end if;

  -- nunca para o passado
  if (appt.date + novo_inicio) <= agora then
    raise exception 'Esse horário já passou';
  end if;

  -- nem antes de a profissional abrir
  select h.start_time into expediente_inicio
  from public.professional_hours h
  where h.professional_id = appt.professional_id
    and h.weekday = extract(dow from appt.date)
    and h.open;
  if expediente_inicio is null or novo_inicio < expediente_inicio then
    raise exception 'Esse horário está fora do seu expediente';
  end if;

  if minutos_para_responder < 5 or minutos_para_responder > 240 then
    raise exception 'O prazo de resposta deve ficar entre 5 e 240 minutos';
  end if;

  duracao := appt.end_time - appt.start_time;
  novo_fim := novo_inicio + duracao;

  if exists (
    select 1 from public.appointments a
    where a.professional_id = appt.professional_id
      and a.date = appt.date
      and a.id <> appt.id
      and a.status not in ('cancelado', 'faltou')
      and novo_inicio < a.end_time
      and novo_fim > a.start_time
  ) then
    raise exception 'Esse horário conflita com outro atendimento';
  end if;

  update public.appointment_offers
  set status = 'cancelada', responded_at = now()
  where appointment_id = appt_id and status = 'pendente';

  insert into public.appointment_offers (
    appointment_id, proposed_date, proposed_start_time, proposed_end_time,
    previous_date, previous_start_time, previous_end_time,
    expires_at, created_by
  ) values (
    appt_id, appt.date, novo_inicio, novo_fim,
    appt.date, appt.start_time, appt.end_time,
    -- o prazo nunca passa do próprio horário proposto
    least(now() + make_interval(mins => minutos_para_responder),
          now() + greatest(
            interval '1 minute',
            (appt.date + novo_inicio) - agora - interval '5 minutes')),
    auth.uid()
  )
  returning id into oferta_id;

  select p.name into prof_nome from public.professionals p where p.id = appt.professional_id;
  select s.name into serv_nome from public.services s where s.id = appt.service_id;

  perform public.notificar(
    appt.client_id,
    'agenda_adiantada',
    'Dá para adiantar seu horário?',
    format('%s pode te atender às %s em vez de %s (%s).',
           coalesce(prof_nome, 'Sua profissional'),
           to_char(novo_inicio, 'HH24:MI'),
           to_char(appt.start_time, 'HH24:MI'),
           coalesce(serv_nome, 'seu serviço')),
    '/',
    jsonb_build_object('offer_id', oferta_id, 'appointment_id', appt_id),
    now() + make_interval(mins => minutos_para_responder)
  );

  return oferta_id;
end;
$$;

-- ---- 4. a cobrança pendente só para quem é do salão --------------------------------------------------------------------
-- O cálculo de sempre passa a se chamar acesso_do_salao_cru (fechado). acesso_do_salao continua com o mesmo nome e o
-- mesmo formato, porque muita coisa a usa só para saber a fase; a cobrança, o método e a mensalidade só vão para a
-- equipe do salão, a Plataforma e as rotinas do servidor (sem usuário).
create or replace function public.acesso_do_salao_cru(salao uuid)
returns jsonb
language plpgsql
stable
security definer set search_path = public
as $$
declare
  s public.salons%rowtype;
  a public.assinaturas%rowtype;
  r jsonb := public.regras_da_assinatura();
  agora timestamptz := now();
  fim timestamptz;
  tol timestamptz;
  fase text;
  extra jsonb;
  pend record;
begin
  select * into s from public.salons where id = salao;
  if not found then return null; end if;
  if s.tipo = 'autonoma' then return jsonb_build_object('fase', 'gratis', 'tipo', s.tipo, 'recorrente', false); end if;

  select * into a from public.assinaturas where salon_id = salao;
  if a.salon_id is null then
    return jsonb_build_object(
      'fase', 'configurando', 'tipo', s.tipo, 'recorrente', false,
      'ativacao_pendente', s.ativacao_pendente_em is not null,
      'teste_dias', r ->> 'teste_dias',
      'desconto_inicial_pct', r ->> 'desconto_inicial_pct',
      'mensalidade', public.mensalidade_do_salao(salao)
    );
  end if;

  select c.id, c.copia_cola, c.total_cents, c.vencimento, c.status, c.metodo, c.periodo_fim, c.tipo
    into pend
    from public.cobrancas_mimo c
   where c.salon_id = salao and c.status in ('a_criar', 'aguardando', 'falhou')
   order by c.criado_em desc limit 1;

  extra := jsonb_build_object(
    'metodo', a.metodo,
    'recorrente', false,
    'escolha_inicial', a.escolha_inicial,
    'oferta_inicial_usada', a.oferta_inicial_usada_em is not null,
    'mensalidade', public.mensalidade_do_salao(salao),
    'pendente', case when pend.id is null then null else jsonb_build_object(
      'id', pend.id, 'tipo', pend.tipo, 'copia_cola', pend.copia_cola,
      'total_cents', pend.total_cents, 'vencimento', pend.vencimento,
      'status', pend.status, 'metodo', pend.metodo, 'periodo_fim', pend.periodo_fim
    ) end
  );

  if a.situacao = 'ativa' and a.pago_ate is null then
    return jsonb_build_object('fase', 'ativa', 'tipo', s.tipo, 'situacao', a.situacao, 'sem_prazo', true) || extra;
  end if;

  -- em teste, mas a agenda ainda não está pronta: o relógio não começou
  if a.situacao = 'teste' and a.teste_ate is null then
    return jsonb_build_object(
      'fase', 'teste', 'tipo', s.tipo, 'situacao', a.situacao,
      'ate', null, 'tolerancia_ate', null,
      'dias', (r ->> 'teste_dias')::int, 'dias_tolerancia', (r ->> 'tolerancia_dias')::int,
      'teste', true, 'aguardando_configuracao', true, 'cobrar_em', null
    ) || extra;
  end if;

  fim := case when a.situacao = 'teste' then a.teste_ate else a.pago_ate end;
  tol := fim + make_interval(days => (r ->> 'tolerancia_dias')::int);
  fase := case
    when agora < fim then case when a.situacao = 'teste' then 'teste' else 'ativa' end
    when agora < tol then 'leitura'
    else 'bloqueado'
  end;

  return jsonb_build_object(
    'fase', fase, 'tipo', s.tipo, 'situacao', a.situacao,
    'ate', fim, 'tolerancia_ate', tol,
    'dias', greatest(0, ceil(extract(epoch from (fim - agora)) / 86400.0))::int,
    'dias_tolerancia', greatest(0, ceil(extract(epoch from (tol - agora)) / 86400.0))::int,
    'teste', a.situacao = 'teste',
    'cobrar_em', null
  ) || extra;
end;
$$;
revoke execute on function public.acesso_do_salao_cru(uuid) from public, anon, authenticated;

create or replace function public.acesso_do_salao(salao uuid)
returns jsonb
language plpgsql
stable
security definer set search_path = public
as $$
declare r jsonb := public.acesso_do_salao_cru(salao);
begin
  if r is null then return null; end if;
  if auth.uid() is null or public.eh_plataforma() or public.is_admin_do_salao(salao)
     or exists (select 1 from public.professionals p where p.salon_id = salao and p.user_id = auth.uid()) then
    return r;
  end if;
  return r - 'pendente' - 'metodo' - 'mensalidade' - 'escolha_inicial' - 'oferta_inicial_usada';
end $$;

-- ---- 5. trocar a dona tira o acesso da antiga ---------------------------------------------------------------------------
create or replace function public.plataforma_trocar_dona(salao uuid, email_ text)
returns text
language plpgsql
security definer set search_path = public
as $$
declare
  uid uuid;
  antiga uuid;
begin
  if not public.eh_plataforma() then raise exception 'só a plataforma'; end if;
  select id into uid from auth.users where lower(email) = lower(btrim(email_));
  if uid is null then raise exception 'não existe conta com o e-mail %', email_; end if;
  select owner_id into antiga from public.salons where id = salao;
  update public.salons set owner_id = uid where id = salao;
  insert into public.salon_members (salon_id, user_id, papel) values (salao, uid, 'admin') on conflict do nothing;
  update public.profiles set role = 'admin' where id = uid and role = 'cliente';
  -- 306: a dona antiga deixa de administrar este salão (a conta dela continua existindo; se atende nele, a ficha de
  -- profissional fica)
  if antiga is not null and antiga <> uid then
    delete from public.salon_members where salon_id = salao and user_id = antiga;
  end if;
  return 'ok';
end;
$$;

notify pgrst, 'reload schema';
do $$ begin raise notice '306: cinco brechas da auditoria fechadas (resposta por salão, bancada, is_admin geral, cobrança, troca de dona)'; end $$;
