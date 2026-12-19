-- 427: a resposta ao lembrete vale mesmo quando o WhatsApp entrega o número sem o nono dígito
--
-- O lembrete diz "responda 1 pra confirmar". Em boa parte do Brasil (os DDDs fora de 11 a 28) o WhatsApp
-- identifica o celular antigo SEM o nono dígito: a resposta chega de 55 87 8888-1234 para um cadastro que está
-- como 55 87 98888-1234. O sistema comparava os dois números ao pé da letra, não achava a cliente
-- ("sem_cadastro") e passava o "1" para a assistente, que respondia "Não entendi bem o 1". O horário não
-- era confirmado. O mesmo valia para a profissional que responde 1/2 ao pedido de horário, para a lista
-- "não responder" do salão e para reconhecer quem é da equipe.
--
-- telefone_variantes(numero) devolve o número e o seu par com/sem o 9 (só celular brasileiro de faixa antiga:
-- o 1º dígito depois do 9 de 6 a 9; fixo e número de fora ficam como estão). As buscas de quem ESCREVEU passam
-- a aceitar qualquer um dos dois. Nada muda no que está gravado.

create or replace function public.telefone_variantes(bruto text)
returns text[] language sql immutable set search_path = public as $$
  select case
    when x.d is null then '{}'::text[]
    when x.d ~ '^55[1-9][0-9]9[6-9][0-9]{7}$' then array[x.d, left(x.d, 4) || substr(x.d, 6)]
    when x.d ~ '^55[1-9][0-9][6-9][0-9]{7}$' then array[x.d, left(x.d, 4) || '9' || substr(x.d, 5)]
    else array[x.d] end
  from (select public.telefone_chave(bruto) as d) x;
$$;

CREATE OR REPLACE FUNCTION public.cliente_pelo_telefone(tel text)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select p.id
  from public.profiles p
  where public.telefone_chave(p.phone) = any(public.telefone_variantes(tel))
  order by
    (public.telefone_chave(p.phone) = public.telefone_chave(tel)) desc,   -- 427: o número idêntico ganha do que só difere no 9
    case p.role when 'cliente' then 0 when 'admin' then 1 else 2 end,
    p.created_at
  limit 1;
$function$;

CREATE OR REPLACE FUNCTION public.ultimo_assunto_enviado(tel text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select o.kind
  from public.message_outbox o
  where o.telefone = any(public.telefone_variantes(tel))   -- 427: com ou sem o nono dígito
    and o.status in ('enviado', 'entregue', 'lido')
    and o.enviado_em > now() - interval '48 hours'
    and (public.salao_da_mensagem_atual() is null or o.salon_id = public.salao_da_mensagem_atual())   -- 306
  order by o.enviado_em desc
  limit 1;
$function$;

CREATE OR REPLACE FUNCTION public.profissional_do_telefone(tel text)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select o.professional_id
  from public.message_outbox o
  where public.telefone_chave(o.telefone) = any(public.telefone_variantes(tel))
    and o.professional_id is not null
  order by o.criado_em desc
  limit 1;
$function$;

CREATE OR REPLACE FUNCTION public.numero_sem_resposta(salao uuid, tel text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare chave text := public.telefone_chave(tel); vars text[] := public.telefone_variantes(tel); s public.salons%rowtype;
begin
  if chave is null then return false; end if;
  if exists (select 1 from public.assistente_nao_responder n where n.salon_id = salao and public.telefone_chave(n.telefone) = any(vars)) then
    return true;
  end if;
  -- 389: número da própria MIMO (guia, comercial, disparo) ou de outro salão conectado: nunca é cliente
  if public.numero_da_plataforma(tel, salao) then return true; end if;
  select * into s from public.salons where id = salao;
  if not coalesce(s.assistente_ignora_equipe, true) then return false; end if;
  return exists (select 1 from public.professionals p where p.salon_id = salao and p.situacao <> 'inativa' and public.telefone_chave(p.phone) = any(vars))
      or exists (select 1 from public.professionals p join public.profiles pf on pf.id = p.user_id
                  where p.salon_id = salao and p.situacao <> 'inativa' and public.telefone_chave(pf.phone) = any(vars))
      or exists (select 1 from public.salon_members m join public.profiles pf on pf.id = m.user_id
                  where m.salon_id = salao and m.papel = 'admin' and public.telefone_chave(pf.phone) = any(vars))
      or exists (select 1 from public.profiles pf where pf.id = s.owner_id and public.telefone_chave(pf.phone) = any(vars));
end;
$function$;

CREATE OR REPLACE FUNCTION public.canal_para_responder(tel text, instancia text DEFAULT NULL::text, salao uuid DEFAULT NULL::uuid)
 RETURNS TABLE(canal text, identificador text, salon_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- as três origens, cada uma com sua prioridade; ganha a menor que
  -- tiver resposta. Sem o número da prioridade, o `order by` ordenaria
  -- por nome de canal e a escolha viraria sorteio.
  select x.canal, x.identificador, x.salon_id
  from (
    -- 1. a instância que recebeu: é fato, não dedução
    select 1 as prioridade, c.canal, c.identificador, c.salon_id
    from public.whatsapp_channels c
    where instancia is not null
      and c.identificador = instancia
      and c.ativo

    union all

    -- 2. o salão que o porteiro já resolveu
    select 2, c.canal, c.identificador, c.salon_id
    from public.whatsapp_channels c
    where salao is not null
      and c.salon_id = salao
      and c.ativo

    union all

    -- 3. o histórico de envios: era a única fonte, agora é a última
    select 3, u.canal, u.identificador, u.salon_id
    from (
      select c.canal, c.identificador, c.salon_id
      from public.message_outbox o
      join public.whatsapp_channels c on c.salon_id = o.salon_id
      where public.telefone_chave(o.telefone) = any(public.telefone_variantes(tel))
        and o.status in ('enviado', 'entregue', 'lido')
      order by o.enviado_em desc nulls last
      limit 1
    ) u
  ) x
  order by x.prioridade
  limit 1;
$function$;

CREATE OR REPLACE FUNCTION public.receber_mensagem(tel text, texto text, id_provedor text DEFAULT NULL::text, id_enquete text DEFAULT NULL::text, intencao_do_modelo text DEFAULT NULL::text, salao uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  e164 text := public.telefone_e164(tel);
  bot_ligado boolean := false;
  tem_conversa boolean := false;
  pedido uuid; acao text; r jsonb; avisou boolean; extra text; base text;
begin
  if e164 is null then return jsonb_build_object('acao', 'ignorado', 'motivo', 'telefone invalido'); end if;
  -- 246: o que chegar daqui em diante, nesta mensagem, é deste salão (o gatilho do whatsapp_inbox grava o salon_id)
  perform set_config('mimo.salao_da_mensagem', coalesce(salao::text, ''), true);
  if id_provedor is not null and exists (select 1 from public.whatsapp_inbox where provider_id = id_provedor) then
    return jsonb_build_object('acao', 'ignorado', 'motivo', 'repetida');
  end if;

  select ac.appointment_id into pedido from public.aceites ac
   where ac.telefone_prof = any(public.telefone_variantes(e164)) and ac.resultado is null and ac.expira_em > now()   -- 427
   order by ac.pedido_em limit 1;

  if pedido is not null then
    acao := public.interpretar_resposta(texto);
    if acao = 'nada' and intencao_do_modelo is not null then acao := public.acao_da_intencao(intencao_do_modelo); end if;
    if acao in ('confirma', 'cancela', 'remarca') then
      r := public.resolver_aceite(pedido, acao = 'confirma');
      avisou := coalesce((r ->> 'avisou_cliente')::boolean, false);
      insert into public.whatsapp_inbox (telefone, texto, provider_id, acao, appointment_id, via, intencao_ia)
      values (e164, texto, id_provedor, 'aceite:' || coalesce(r ->> 'resultado','?'), pedido, 'regra', intencao_do_modelo);
      return jsonb_build_object('acao', 'aceite_' || coalesce(r ->> 'resultado','?'), 'appointment_id', pedido,
        'responder', public.texto_modelo('resposta.aceite_' || case when acao = 'confirma' then 'confirma' else 'recusa' end
                                          || case when avisou then '_avisou' else '_sem_aviso' end));
    end if;
  end if;

  -- 237 (3.95.2): a assistente desligada é desligada de verdade. Nenhum atendimento automático à cliente: nem a IA,
  -- nem o menu de marcar, nem o "não entendi". A mensagem fica registrada para a equipe responder pelo celular. Só vale o
  -- que responde a uma pergunta nossa: o 1/2 do lembrete e o SAIR (este sempre; o aceite da profissional, acima, também).
  -- 239: a conversa que a assistente encerrou (ofensiva, fora do assunto) também fica em silêncio até a pausa acabar
  if salao is not null and (
       not coalesce((select c.usa_ia and c.numero_proprio from public.whatsapp_channels c where c.salon_id = salao), false)
       or exists (select 1 from public.bot_pausas p where p.telefone = e164 and p.salon_id = salao and p.ate > now() and p.motivo like 'encerrada%')) then
    acao := public.interpretar_resposta(texto);
    if acao in ('sair', 'confirma', 'cancela', 'remarca') then
      r := public.receber_resposta_whatsapp(e164, texto, id_provedor, id_enquete, null, salao);
      if (r ->> 'acao') in ('sair', 'confirmado', 'cancelado', 'remarcado', 'voto_repetido') then return r; end if;
      return r - 'responder';   -- não era resposta a um lembrete: fica registrada, sem resposta
    end if;
    if exists (select 1 from public.bot_pausas p where p.telefone = e164 and p.salon_id = salao and p.ate > now() and p.motivo like 'encerrada%') then
      insert into public.whatsapp_inbox (telefone, texto, provider_id, client_id, acao, enquete_id, via)
      values (e164, texto, id_provedor, public.cliente_pelo_telefone(e164), 'conversa_encerrada', id_enquete, 'regra');
      return jsonb_build_object('acao', 'conversa_encerrada');
    end if;
    insert into public.whatsapp_inbox (telefone, texto, provider_id, client_id, acao, enquete_id, via)
    values (e164, texto, id_provedor, public.cliente_pelo_telefone(e164), 'assistente_desligada', id_enquete, 'regra');
    return jsonb_build_object('acao', 'assistente_desligada');
  end if;

  select c.usa_bot into bot_ligado from public.whatsapp_channels c where c.salon_id = salao;
  select exists (select 1 from public.conversas where telefone = e164 and expira_em > now()) into tem_conversa;

  if tem_conversa or (coalesce(bot_ligado, false) and public.acao_da_intencao(intencao_do_modelo) = 'quer_agendar') then
    r := public.avancar_conversa(e164, texto, salao);
    if (r ->> 'acao') <> 'sem_cadastro' then
      insert into public.whatsapp_inbox (telefone, texto, provider_id, client_id, acao, appointment_id, via, intencao_ia)
      values (e164, texto, id_provedor, public.cliente_pelo_telefone(e164), 'bot:' || coalesce(r ->> 'acao', '?'),
              nullif(r ->> 'appointment_id', '')::uuid, case when tem_conversa then 'bot' else 'ia' end, intencao_do_modelo);
      return r;
    end if;
  end if;

  r := public.receber_resposta_whatsapp(e164, texto, id_provedor, id_enquete, intencao_do_modelo, salao);

  -- os dois silêncios viram resposta se a plataforma escreveu uma
  if (r ->> 'responder') is null and (r ->> 'acao') in ('sem_cadastro', 'nada') then
    base := public.app_base();
    extra := public.texto_modelo(case when (r ->> 'acao') = 'sem_cadastro' then 'bot.sem_cadastro' else 'bot.nao_entendi' end,
      jsonb_build_object('link_app', base || '/',
        'nome', (select nullif(split_part(coalesce(p.full_name, ''), ' ', 1), '') from public.profiles p where p.id = public.cliente_pelo_telefone(e164))));
    if extra is not null and btrim(extra) <> '' then r := r || jsonb_build_object('responder', extra); end if;
  end if;
  return r;
end;
$function$;
