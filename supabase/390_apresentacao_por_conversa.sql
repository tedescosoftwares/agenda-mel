-- 390: a assistente se apresenta uma vez por conversa, não uma vez por pessoa.
--
-- A 389 fazia ela se apresentar uma vez a cada 30 dias por número. O pedido é outro: se a mesma cliente chama hoje e
-- chama de novo amanhã, amanhã é outra conversa e ela se apresenta. "Conversa" aqui é o dia (horário de Brasília), com
-- 3 horas de folga para quem escreve às 23:50 e continua à 00:10. O resto da 5.81.1 (educada sempre: responde emoji,
-- "amém" e agradecimento uma vez; despede-se com uma frase em conversa pessoal) é das funções, não do banco.
-- Pode rodar de novo.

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
    -- 390: ela já falou com este número NESTA conversa (hoje, no horário de Brasília, ou nas últimas 3 h, para a
    -- conversa que atravessa a meia-noite): não se apresenta de novo. Amanhã é outra conversa e ela se apresenta.
    ja_falou := exists (select 1 from public.message_outbox o
                         where o.salon_id = salao and o.kind = 'agente' and public.telefone_chave(o.telefone) = tchave
                           and (coalesce(o.enviado_em, o.criado_em) > agora - interval '3 hours'
                             or (coalesce(o.enviado_em, o.criado_em) at time zone 'America/Sao_Paulo')::date = sp::date));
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
