-- 423: desistir na tela de pagamento não é cancelamento em cima da hora
--
-- Com o Pix obrigatório, o horário nasce como reserva ("aguardando_pagamento") e só vira horário
-- marcado quando o Pix cai. A cliente que abria a tela de pagar e tocava em "Desistir do horário"
-- tinha a reserva gravada como cancelada POR ELA. Como quase sempre faltam menos de 24 h, isso:
--   · abria a página "Sobre o cancelamento em cima da hora" para ela concordar;
--   · contava um "em cima da hora" na ficha dela no salão;
--   · avisava a profissional de um cancelamento de horário que ela nunca chegou a ver.
-- Agora a reserva que cai antes de pagar é solta pelo sistema, como a que vence sozinha em 15 minutos.

CREATE OR REPLACE FUNCTION public.marca_quem_cancelou()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.status = 'cancelado' and old.status is distinct from 'cancelado' then
    if old.status = 'aguardando_pagamento' and new.cancelado_por is null and new.remarcado_para is null then
      -- 423: a reserva que ainda esperava o Pix nunca virou horário marcado. Quem desiste na tela de pagar
      -- não "cancelou": a reserva só foi solta, igual à que vence sozinha
      new.cancelado_por := 'sistema';
      new.motivo_cancelamento := coalesce(new.motivo_cancelamento, 'desistiu antes de pagar');
    end if;
    new.cancelado_por := coalesce(new.cancelado_por,
      case when new.remarcado_para is not null then 'remarcacao' else public.quem_age_e(new) end);
    new.cancelado_em := coalesce(new.cancelado_em, now());
  end if;
  if new.status = 'faltou' and old.status is distinct from 'faltou' then
    new.faltou_em := now();
  end if;
  if new.status not in ('faltou') and old.status = 'faltou' then
    new.faltou_em := null;
  end if;
  if new.status in ('concluido', 'faltou') and old.status is distinct from new.status and new.baixa_por is null then
    new.baixa_por := case public.quem_age_e(new) when 'sistema' then 'sistema' when 'salao' then 'salao' else 'profissional' end;
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.avisa_profissional_do_cancelamento()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  conta uuid;
  agiu text;
  tinha_pedido boolean := false;
  so_casa boolean;
begin
  if new.status <> 'cancelado' or old.status = 'cancelado' then
    return new;
  end if;

  -- um pedido aberto para um horário que não existe mais não pode
  -- continuar esperando resposta
  update public.aceites
  set resultado = 'desistiu', resolvido_em = now()
  where appointment_id = new.id and resultado is null;
  tinha_pedido := found;

  -- 245: pedido só da casa que caiu antes de confirmar (a casa recusou, a cliente desistiu, venceu): a profissional
  -- nunca soube dele, então não tem o que avisar
  select coalesce(bool_or(x.so_a_casa), false) into so_casa from public.aceites x where x.appointment_id = new.id;
  if old.status = 'pendente' and so_casa then
    return new;
  end if;

  -- 423: a reserva que esperava o Pix nunca chegou para a profissional (o aviso de horário novo só sai
  -- depois de pago), então soltar a reserva também não tem o que avisar
  if old.status = 'aguardando_pagamento' then
    return new;
  end if;

  if public.gatilho_silenciado() then
    return new;
  end if;

  agiu := public.quem_age_e(new);
  if agiu in ('profissional', 'salao') then
    return new;
  end if;

  conta := public.conta_da_profissional(new.professional_id);
  if conta is null or conta = new.client_id then
    return new;
  end if;

  perform public.notificar(
    conta, 'cancelou_comigo',
    case when tinha_pedido then 'A cliente desistiu do pedido'
         else 'Cancelaram um horário' end,
    null, '/pro',
    jsonb_build_object('appointment_id', new.id,
                       'professional_id', new.professional_id,
                       'desistiu', tinha_pedido));
  return new;
end;
$function$;

-- conserto do que já ficou gravado errado: reservas de salão com pagamento obrigatório, nunca pagas,
-- "canceladas pela cliente" dentro da janela da reserva (15 min, com folga). Só tira a marca; não mexe em mais nada.
do $$
declare
  ids uuid[];
begin
  select array_agg(a.id) into ids
  from public.appointments a
  join public.salons s on s.id = a.salon_id
  where a.status = 'cancelado' and a.cancelado_por = 'cliente'
    and coalesce(a.pago_cents, 0) = 0
    and a.sinal_pedido_em is null and a.remarca_de is null and a.remarcado_para is null
    and s.pagamento_modo = 'obrigatorio'
    and a.cancelado_em is not null and a.cancelado_em - a.created_at <= interval '20 minutes'
    and not exists (select 1 from public.pagamentos p where p.appointment_id = a.id and p.status not in ('aguardando', 'expirado', 'cancelado', 'falhou'));
  if ids is null then return; end if;
  perform public.silenciar_gatilho();
  update public.appointments set cancelado_por = 'sistema', motivo_cancelamento = coalesce(motivo_cancelamento, 'desistiu antes de pagar') where id = any(ids);
  update public.ciencias set anulada_em = now() where appointment_id = any(ids) and motivo = 'cancelamento_tardio' and anulada_em is null;
end $$;
