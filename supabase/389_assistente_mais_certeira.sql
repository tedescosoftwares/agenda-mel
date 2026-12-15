-- 389: a assistente dos salões mais certeira.
--
-- Leitura de 60 conversas reais (14 dias) mostrou seis problemas. O que é do banco vai aqui; as regras de conversa e a
-- espera pela rajada vão nas funções (5.81.0):
--   1. Ela não via o horário que o salão marcou para quem não tem conta no app (fica em guest_phone): a cliente
--      respondia "Confirmar" ou "não vou conseguir ir" ao aviso e ouvia "não encontrei horário". bot_contexto passa a
--      trazer esses horários pelo telefone; bot_cancelar cancela por ele; a troca de horário dessas segue com a equipe.
--   2. Ela se metia em conversa pessoal (em muito salão o número conectado é o WhatsApp de quem atende). Quando a equipe
--      responde à mão, o silêncio com aquele número passa de 2 h para 12 h; bot_silenciar é o silêncio que ela mesma
--      pede (ferramenta ficar_quieta), e bot_voltar_a_ouvir o desfaz quando a pessoa fala de serviço ou horário.
--      Número da própria MIMO (guia, comercial, disparo) ou de outro salão conectado nunca recebe resposta.
--   3. Ela se apresentava de novo a cada dia: bot_contexto diz se ela já falou com aquele número (ja_falou).
--   4. Ela dizia "cancelei" e, na mensagem seguinte, "o cancelamento não foi feito": a conferência só conhecia o que
--      foi feito naquela rodada. bot_contexto passa a dizer o que ela fez nas últimas 6 horas (feitos).
--   5. Duas mensagens seguidas viravam duas respostas: assistente_chegou_outra deixa a função desistir da resposta
--      velha quando chegou mensagem nova enquanto ela escrevia.
-- Pode rodar de novo.

create or replace function public.numero_da_plataforma(tel text, salao uuid default null)
returns boolean language sql stable security definer set search_path = public as $$
  with k as (select public.telefone_chave(tel) chave)
  select k.chave is not null and (
       exists (select 1 from public.guia_whats_numeros g where public.telefone_chave(g.numero) = k.chave)
    or exists (select 1 from public.guia_whats_config g where public.telefone_chave(g.numero) = k.chave)
    or exists (select 1 from public.comercial_config c where public.telefone_chave(c.numero) = k.chave)
    or exists (select 1 from public.disparo_numeros d where public.telefone_chave(d.numero) = k.chave)
    or exists (select 1 from public.whatsapp_channels w
                where w.ativo and w.numero_proprio and w.salon_id is distinct from salao and public.telefone_chave(w.numero_exibicao) = k.chave))
  from k;
$$;
revoke execute on function public.numero_da_plataforma(text, uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.numero_sem_resposta(salao uuid, tel text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare chave text := public.telefone_chave(tel); s public.salons%rowtype;
begin
  if chave is null then return false; end if;
  if exists (select 1 from public.assistente_nao_responder n where n.salon_id = salao and public.telefone_chave(n.telefone) = chave) then
    return true;
  end if;
  -- 389: número da própria MIMO (guia, comercial, disparo) ou de outro salão conectado: nunca é cliente
  if public.numero_da_plataforma(tel, salao) then return true; end if;
  select * into s from public.salons where id = salao;
  if not coalesce(s.assistente_ignora_equipe, true) then return false; end if;
  return exists (select 1 from public.professionals p where p.salon_id = salao and p.situacao <> 'inativa' and public.telefone_chave(p.phone) = chave)
      or exists (select 1 from public.professionals p join public.profiles pf on pf.id = p.user_id
                  where p.salon_id = salao and p.situacao <> 'inativa' and public.telefone_chave(pf.phone) = chave)
      or exists (select 1 from public.salon_members m join public.profiles pf on pf.id = m.user_id
                  where m.salon_id = salao and m.papel = 'admin' and public.telefone_chave(pf.phone) = chave)
      or exists (select 1 from public.profiles pf where pf.id = s.owner_id and public.telefone_chave(pf.phone) = chave);
end;
$function$;

CREATE OR REPLACE FUNCTION public.bot_contexto(salao uuid, tel text, instancia text DEFAULT NULL::text, sem_espera boolean DEFAULT false, rascunho jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  e164 text := public.telefone_e164(tel);
  cli uuid;
  s record; c record; canal record;
  agora timestamptz := now();
  sp timestamp := (now() at time zone 'America/Sao_Paulo');
  dias text[] := array['domingo','segunda-feira','terça-feira','quarta-feira','quinta-feira','sexta-feira','sábado'];
  historico jsonb := '[]'::jsonb; proximos jsonb := '[]'::jsonb; pausado boolean; gastas integer := 0;
  ensaio boolean := rascunho is not null;
  ass jsonb; proprio boolean := false; aberto boolean;
  cliente jsonb;
  recado text;
  tchave text := public.telefone_chave(public.telefone_e164(tel));
  convidada text; ja_falou boolean := false; feitos jsonb := '{}'::jsonb;
begin
  select * into s from public.salons where id = salao;
  if not found then return jsonb_build_object('permitido', false, 'motivo', 'salao_desconhecido'); end if;
  select * into canal from public.whatsapp_channels where salon_id = salao;
  ass := public.assistente_config(salao);
  aberto := public.salao_aberto_agora(salao);
  recado := canal.orientacao_ia;

  if ensaio then
    if jsonb_typeof(rascunho -> 'assistente') = 'object' then
      ass := ass || coalesce((select jsonb_object_agg(e.k, e.v) from jsonb_each(rascunho -> 'assistente') e(k, v)
                               where e.k in ('nome', 'tom', 'emojis', 'tratamento', 'tamanho', 'preco', 'pode_marcar', 'pode_remarcar', 'pode_cancelar', 'saudacao')), '{}'::jsonb);
    end if;
    if rascunho ? 'recado' then recado := nullif(btrim(coalesce(rascunho ->> 'recado', '')), ''); end if;
    -- o teste mostra como ela fala no número do salão (é lá que nome e tom valem)
    proprio := true;
    if (select count(*) from public.ia_chamadas i where i.salon_id = salao and i.ensaio and i.criado_em > now() - interval '1 hour') >= 40 then
      return jsonb_build_object('permitido', false, 'motivo', 'teto_do_teste');
    end if;
    cliente := jsonb_build_object('id', '00000000-0000-0000-0000-000000000000', 'nome', coalesce(nullif(btrim(rascunho ->> 'cliente_nome'), ''), 'Cliente de teste'),
                                  'primeiro_nome', nullif(split_part(btrim(coalesce(rascunho ->> 'cliente_nome', '')), ' ', 1), ''), 'vinculada', true);
  else
    if canal.salon_id is null or not canal.ativo or not coalesce(canal.usa_ia, false) then
      return jsonb_build_object('permitido', false, 'motivo', 'ia_desligada');
    end if;
    if coalesce((select valor from public.config_publica where chave = 'ia_agente'), 'ligado') <> 'ligado' then
      return jsonb_build_object('permitido', false, 'motivo', 'agente_desligado');
    end if;
    -- 3.95.1: a assistente só atende salão que conectou o próprio WhatsApp (o número da MIMO é só reserva de envio)
    if not coalesce(canal.numero_proprio, false) then
      return jsonb_build_object('permitido', false, 'motivo', 'sem_numero_proprio');
    end if;
    select exists (select 1 from public.bot_pausas p where p.telefone = e164 and p.salon_id = salao and p.ate > now()) into pausado;
    if pausado then return jsonb_build_object('permitido', false, 'motivo', 'pausado_para_humano'); end if;
    -- 246: freio de laço: muitas respostas para o mesmo número em poucos minutos é robô conversando com robô
    if (select count(*) from public.message_outbox o
         where o.salon_id = salao and o.kind = 'agente' and public.telefone_chave(o.telefone) = public.telefone_chave(e164)
           and o.enviado_em > now() - interval '5 minutes') >= 15 then
      return jsonb_build_object('permitido', false, 'motivo', 'muitas_respostas');
    end if;
    -- 248: os números que ela não responde (a equipe do salão, a lista do salão)
    if public.numero_sem_resposta(salao, e164) then
      return jsonb_build_object('permitido', false, 'motivo', 'nao_responder');
    end if;
    gastas := coalesce(public.ia_gastas_hoje(salao), 0);
    -- 248: passou das incluídas no dia, segue enquanto houver saldo extra
    if gastas >= coalesce(canal.teto_ia_diario, 200) and coalesce(s.respostas_extras, 0) <= 0 then
      return jsonb_build_object('permitido', false, 'motivo', 'teto_do_dia');
    end if;

    proprio := coalesce(canal.numero_proprio, false) and (instancia is null or canal.identificador = instancia);
    -- quando responde (só no número próprio: no da casa a equipe nem vê a conversa)
    if proprio and not coalesce(sem_espera, false) then
      if ass ->> 'quando' = 'fora_do_horario' and aberto then
        return jsonb_build_object('permitido', false, 'motivo', 'em_expediente');
      end if;
      if ass ->> 'quando' = 'sem_resposta' and aberto then
        return jsonb_build_object('permitido', false, 'motivo', 'esperar',
                                  'responder_em', now() + make_interval(mins => coalesce((ass ->> 'espera_min')::int, 10)));
      end if;
    end if;

    cli := public.cliente_pelo_telefone(tel);
    if cli is not null then select id, full_name, phone into c from public.profiles where id = cli; end if;

    select coalesce(jsonb_agg(jsonb_build_object('quem', x.quem, 'texto', x.texto, 'quando', x.quando) order by x.quando), '[]'::jsonb)
      into historico
    from (
      select * from (
        select 'cliente' as quem, i.texto, i.recebido_em as quando from public.whatsapp_inbox i
         where public.telefone_chave(i.telefone) = public.telefone_chave(e164) and i.recebido_em > agora - interval '24 hours'
           and i.salon_id = salao   -- 246: só a conversa com este salão
        union all
        select 'mimo', o.corpo, coalesce(o.enviado_em, o.liberado_em) from public.message_outbox o
         where public.telefone_chave(o.telefone) = public.telefone_chave(e164) and o.status in ('enviado','entregue','lido')
           and o.salon_id = salao   -- 246: só o que este salão mandou
           and coalesce(o.enviado_em, o.liberado_em) > agora - interval '24 hours'
      ) h order by h.quando desc limit 12
    ) x;

    -- 389: os horários de quem escreve: os da conta dela e os que o salão marcou só com o telefone (sem conta no app)
    select coalesce(jsonb_agg(jsonb_build_object(
             'appointment_id', a.id, 'servico', coalesce(a.service_name, sv.name), 'profissional', pr.name, 'profissional_id', pr.id,
             'dia', to_char(a.date, 'YYYY-MM-DD'), 'dia_semana', dias[extract(dow from a.date)::int + 1],
             'hora', to_char(a.start_time, 'HH24:MI'), 'status', a.status, 'pelo_salao', a.client_id is null) order by a.date, a.start_time), '[]'::jsonb),
           max(a.guest_name) filter (where a.client_id is null)
      into proximos, convidada
    from (select a0.* from public.appointments a0
           where a0.salon_id = salao and a0.status in ('pendente', 'confirmado')
             and (a0.date + a0.start_time) >= sp - interval '1 hour'
             and ((cli is not null and a0.client_id = cli)
               or (a0.client_id is null and tchave is not null and public.telefone_chave(a0.guest_phone) = tchave))
           order by a0.date, a0.start_time limit 6) a
    join public.professionals pr on pr.id = a.professional_id
    left join public.services sv on sv.id = a.service_id;
    if cli is not null then
      cliente := jsonb_build_object('id', cli, 'nome', c.full_name,
                   'primeiro_nome', nullif(split_part(coalesce(c.full_name, ''), ' ', 1), ''),
                   'vinculada', exists (select 1 from public.vinculos v where v.client_id = cli and v.salon_id = salao and v.saiu_em is null));
    end if;
    -- 389: ela já falou com este número (não se apresenta de novo) e o que já fez nas últimas horas (para não se desdizer)
    ja_falou := exists (select 1 from public.message_outbox o
                         where o.salon_id = salao and o.kind = 'agente' and public.telefone_chave(o.telefone) = tchave
                           and coalesce(o.enviado_em, o.criado_em) > agora - interval '30 days');
    select jsonb_build_object('marcou', coalesce(sum((i.acoes ->> 'marcou')::int), 0), 'cancelou', coalesce(sum((i.acoes ->> 'cancelou')::int), 0),
                              'remarcou', coalesce(sum((i.acoes ->> 'remarcou')::int), 0))
      into feitos
      from public.ia_chamadas i
     where i.salon_id = salao and public.telefone_chave(i.telefone) = tchave and not coalesce(i.ensaio, false)
       and i.criado_em > agora - interval '6 hours' and jsonb_typeof(i.acoes) = 'object';
  end if;

  return jsonb_build_object(
    'permitido', true,
    'ensaio', ensaio,
    'provedor', coalesce((select valor from public.config_publica where chave = 'ia_provedor'), 'claude'),
    'modelo', coalesce((select valor from public.config_publica where chave = 'ia_modelo'), 'openai/gpt-oss-120b'),
    'modelo_claude', coalesce((select valor from public.config_publica where chave = 'ia_modelo_claude'), 'claude-haiku-5-5'),
    'orientacao', coalesce(public.modelo_editado('ia.orientacao'), (select padrao from public.modelos_de_mensagem where chave = 'ia.orientacao')),
    'orientacao_salao', recado,
    'assistente', ass,
    'numero_proprio', proprio,
    'salao', jsonb_build_object('id', s.id, 'nome', s.name, 'cidade', s.city, 'endereco', s.address, 'tipo', s.tipo,
                                'app', rtrim(coalesce(s.app_url, public.app_base()), '/'),
                                'horario', public.salao_horario_texto(salao), 'aberto_agora', aberto),
    'agora', jsonb_build_object('data', to_char(sp, 'YYYY-MM-DD'), 'hora', to_char(sp, 'HH24:MI'),
                                'dia_semana', dias[extract(dow from sp)::int + 1], 'texto', to_char(sp, 'DD/MM/YYYY HH24:MI')),
    'cliente', cliente,
    'proximos', coalesce(proximos, '[]'::jsonb),
    'convidada', case when convidada is not null and cli is null then jsonb_build_object('nome', convidada) end,
    'ja_falou', ja_falou,
    'feitos', coalesce(feitos, '{}'::jsonb),
    'historico', coalesce(historico, '[]'::jsonb),
    'gastas_hoje', gastas);
end;
$function$;

CREATE OR REPLACE FUNCTION public.assistente_fromme(instancia_ text, tel text, texto_ text, id_provedor_ text DEFAULT NULL::text, registrar boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  canal record;
  e164 text := public.telefone_e164(tel);
  t text := btrim(coalesce(texto_, ''));
begin
  select * into canal from public.whatsapp_channels c where c.ativo and c.numero_proprio and c.identificador = instancia_ limit 1;
  if canal.salon_id is null or e164 is null then return jsonb_build_object('proprio', false); end if;
  if (id_provedor_ is not null and (
        exists (select 1 from public.message_outbox o where o.provider_id = id_provedor_)
     or exists (select 1 from public.whatsapp_saidas w where w.id_provedor = id_provedor_)))
     or exists (select 1 from public.whatsapp_saidas w
                 where w.telefone = e164 and w.texto_md5 = md5(t) and w.em > now() - interval '10 minutes')
     or exists (select 1 from public.message_outbox o
                 where o.salon_id = canal.salon_id and o.telefone = e164 and btrim(o.corpo) = t
                   and coalesce(o.enviado_em, o.liberado_em) > now() - interval '10 minutes') then
    return jsonb_build_object('proprio', true, 'eco', true, 'salon_id', canal.salon_id);
  end if;
  if not coalesce(registrar, true) then
    return jsonb_build_object('proprio', true, 'eco', false, 'salon_id', canal.salon_id);
  end if;
  insert into public.bot_pausas (telefone, salon_id, ate, motivo)
  values (e164, canal.salon_id, now() + interval '12 hours', 'a equipe respondeu pelo celular')
  on conflict (telefone, salon_id) do update set ate = excluded.ate, motivo = excluded.motivo;
  delete from public.assistente_esperas e where e.salon_id = canal.salon_id and e.telefone = e164;
  return jsonb_build_object('proprio', true, 'eco', false, 'intervencao', true, 'salon_id', canal.salon_id);
end;
$function$;

-- o painel (aba Assistente, "com quem ela está quieta"): o silêncio dela aparece como conversa pessoal
CREATE OR REPLACE FUNCTION public.assistente_limites(salao uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare s public.salons%rowtype; teto integer;
begin
  if not (public.is_admin_do_salao(salao) or public.eh_plataforma()) then raise exception 'Só quem manda no salão vê isso.'; end if;
  select * into s from public.salons where id = salao;
  select coalesce(c.teto_ia_diario, 200) into teto from public.whatsapp_channels c where c.salon_id = salao;
  return jsonb_build_object(
    'usadas', coalesce(public.ia_gastas_hoje(salao), 0),
    'teto', coalesce(teto, 200),
    'extras', coalesce(s.respostas_extras, 0),
    'pacotes', public.respostas_pacotes(),
    'pausas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'telefone', p.telefone,
               'nome', (select nullif(btrim(pf.full_name), '') from public.profiles pf where pf.id = public.cliente_pelo_telefone(p.telefone)),
               'tipo', case when p.motivo = 'encerrada: ofensiva' then 'ofensiva'
                            when p.motivo like 'encerrada%' then 'fora_do_assunto'
                            when p.motivo = 'a equipe respondeu pelo celular' then 'equipe_respondeu'
                            when p.motivo like 'quieta:%' then 'conversa_pessoal'
                            else 'chamou_equipe' end,
               'ate', p.ate) order by p.ate)
        from public.bot_pausas p where p.salon_id = salao and p.ate > now()), '[]'::jsonb),
    'compras', coalesce((
      select jsonb_agg(jsonb_build_object('respostas', r.respostas, 'valor_cents', r.valor_cents, 'pago_em', r.pago_em) order by r.pago_em desc)
        from (select * from public.respostas_compras r where r.salon_id = salao and r.status = 'pago' order by r.pago_em desc limit 5) r), '[]'::jsonb));
end;
$function$;

-- o silêncio que a própria assistente pede: a mensagem não é para o salão (conversa pessoal, mensagem automática)
create or replace function public.bot_silenciar(salao uuid, tel text, motivo text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  e164 text := public.telefone_e164(tel);
  m text := case when motivo in ('conversa_pessoal', 'mensagem_automatica', 'nao_e_cliente') then motivo else 'conversa_pessoal' end;
begin
  if e164 is null then return jsonb_build_object('erro', 'telefone inválido'); end if;
  insert into public.bot_pausas (telefone, salon_id, ate, motivo)
  values (e164, salao, now() + interval '12 hours', 'quieta: ' || m)
  on conflict (telefone, salon_id) do update set ate = greatest(public.bot_pausas.ate, excluded.ate),
        motivo = case when public.bot_pausas.ate > now() and public.bot_pausas.motivo not like 'quieta:%' then public.bot_pausas.motivo else excluded.motivo end;
  delete from public.assistente_esperas e where e.salon_id = salao and e.telefone = e164;
  return jsonb_build_object('ok', true, 'motivo', m);
end $$;
revoke execute on function public.bot_silenciar(uuid, text, text) from public, anon, authenticated;

-- a pessoa com quem ela estava quieta falou de serviço ou horário: volta a ouvir (só desfaz o silêncio que ela mesma pôs)
create or replace function public.bot_voltar_a_ouvir(salao uuid, tel text)
returns boolean language plpgsql security definer set search_path = public as $$
declare e164 text := public.telefone_e164(tel); n int;
begin
  delete from public.bot_pausas p where p.salon_id = salao and p.telefone = e164 and p.motivo like 'quieta:%';
  get diagnostics n = row_count;
  return n > 0;
end $$;
revoke execute on function public.bot_voltar_a_ouvir(uuid, text) from public, anon, authenticated;

-- chegou mensagem mais nova deste número depois da que estou respondendo?
create or replace function public.assistente_chegou_outra(salao uuid, tel text, msg text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.whatsapp_inbox minha
      join public.whatsapp_inbox i on i.salon_id = salao and i.recebido_em > minha.recebido_em and i.provider_id is distinct from msg
       and public.telefone_chave(i.telefone) = public.telefone_chave(coalesce(public.telefone_e164(tel), tel))
     where minha.provider_id = msg);
$$;
revoke execute on function public.assistente_chegou_outra(uuid, text, text) from public, anon, authenticated;

-- cancelar: também o horário que o salão marcou só com o telefone dela
drop function if exists public.bot_cancelar(uuid, uuid, uuid);
create or replace function public.bot_cancelar(salao uuid, cliente uuid, appt uuid, tel text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a record;
begin
  select * into a from public.appointments
   where id = appt and salon_id = salao
     and ((cliente is not null and client_id = cliente)
       or (client_id is null and tel is not null and public.telefone_chave(guest_phone) = public.telefone_chave(public.telefone_e164(tel))));
  if not found then return jsonb_build_object('erro', 'esse horário não é da cliente'); end if;
  if a.status in ('cancelado', 'concluido') then return jsonb_build_object('erro', 'esse horário já está ' || a.status); end if;
  if a.client_id is not null then
    perform set_config('request.jwt.claim.sub', a.client_id::text, true);
    update public.appointments set status = 'cancelado' where id = appt;
  else
    update public.appointments set status = 'cancelado', cancelado_por = 'cliente',
           motivo_cancelamento = coalesce(motivo_cancelamento, 'a cliente cancelou pelo WhatsApp, com a assistente') where id = appt;
  end if;
  return jsonb_build_object('ok', true, 'dia', to_char(a.date, 'DD/MM'), 'hora', to_char(a.start_time, 'HH24:MI'));
end $$;
revoke execute on function public.bot_cancelar(uuid, uuid, uuid, text) from public, anon, authenticated;
