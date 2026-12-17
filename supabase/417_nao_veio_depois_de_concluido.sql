-- 417 — "Não veio" depois de concluído: 30 dias para o salão, sem prazo para a equipe da MIMO
--
-- Quando ninguém dá baixa e o horário passa, o sistema conclui o atendimento (baixa_por = 'sistema'). O salão podia
-- corrigir para falta só por 72 horas (077); depois disso a mensagem mandava "falar com a plataforma", que não tinha
-- tela para isso. Na prática, quem só percebia dias depois ficava com um atendimento concluído que não aconteceu,
-- contando no faturamento.
--
-- Agora: o salão corrige por até 30 dias; a equipe da MIMO, no modo master, corrige sem prazo. O limite para o salão
-- continua existindo porque a falta entra no histórico da cliente, que outros salões consultam. O resto da função é
-- o mesmo; entra também a recusa quando há comanda fechada (a cliente veio e pagou). Quem já avaliou o atendimento,
-- ou gerou indicação creditada, continua barrando. A lista de Fechar o dia segue mostrando as últimas 72 horas.

CREATE OR REPLACE FUNCTION public.dar_baixa(appt uuid, resultado text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare a public.appointments%rowtype; troca public.appointments%rowtype; quem text;
begin
  if resultado not in ('veio', 'nao_veio') then raise exception 'Resultado desconhecido.'; end if;
  select * into a from public.appointments where id = appt;
  if not found then raise exception 'Agendamento não encontrado.'; end if;
  if not (public.is_professional(a.professional_id) or public.is_admin_do_salao(a.salon_id)) then raise exception 'Sem permissão.'; end if;
  quem := case when public.is_professional(a.professional_id) then 'profissional' else 'salao' end;
  select * into troca from public.appointments t where t.remarca_de = appt and t.status = 'pendente' limit 1;

  if a.status = 'confirmado' then
    if resultado = 'veio' then
      if (a.date + a.start_time) > public.agora_local() then raise exception 'Só dá para concluir depois que o horário começou.'; end if;
      if troca.id is not null then
        -- ela veio: a troca perdeu o sentido
        update public.aceites set resultado = 'recusado', resolvido_em = now() where appointment_id = troca.id and resultado is null;
        perform public.silenciar_gatilho();
        update public.appointments set status = 'cancelado', cancelado_por = 'sistema', motivo_cancelamento = 'veio_no_horario_original' where id = troca.id;
      end if;
      update public.appointments set status = 'concluido', baixa_por = quem where id = appt;
      return jsonb_build_object('ok', true, 'status', 'concluido');
    else
      if troca.id is not null then
        -- ela tinha pedido para trocar e ninguém respondeu: não é falta dela
        perform public.vencer_aceite(troca.id);
        return jsonb_build_object('ok', true, 'status', 'cancelado', 'motivo', 'troca_sem_resposta');
      end if;
      update public.appointments set status = 'faltou', baixa_por = quem where id = appt;
      return jsonb_build_object('ok', true, 'status', 'faltou');
    end if;
  end if;

  if a.status = 'concluido' and resultado = 'nao_veio' then
    if a.baixa_por is distinct from 'sistema' then raise exception 'Este atendimento foi concluído por você. Para desfazer, fale com a plataforma.'; end if;
    -- 417: o prazo para o salão passou de 3 para 30 dias; a equipe da MIMO (modo master) corrige sem prazo
    if (a.date + a.end_time) < public.agora_local() - interval '30 days' and public.eh_plataforma() is not true then
      raise exception 'Passaram mais de 30 dias. Fale com a equipe da MIMO.';
    end if;
    if exists (select 1 from public.comandas c where c.appointment_id = appt and c.status = 'fechada') then
      raise exception 'Este atendimento tem comanda fechada: ela veio e pagou.';
    end if;
    if exists (select 1 from public.reviews r where r.appointment_id = appt) then raise exception 'A cliente já avaliou este atendimento.'; end if;
    if exists (select 1 from public.referrals r where r.appointment_id = appt and r.status = 'creditada') then
      raise exception 'Este atendimento creditou uma indicação. Fale com a plataforma para reverter.';
    end if;
    update public.appointments set status = 'faltou', baixa_por = quem where id = appt;
    return jsonb_build_object('ok', true, 'status', 'faltou');
  end if;

  raise exception 'Este atendimento não está esperando baixa.';
end;
$function$;
