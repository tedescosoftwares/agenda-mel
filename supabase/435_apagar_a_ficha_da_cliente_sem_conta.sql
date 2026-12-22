-- 435 · Apagar a ficha da cliente que o salão cadastrou e que não tem conta na MIMO.
-- A cliente com conta sai da lista por "Desvincular" (que já existia). A que o próprio salão cadastrou (encaixe, nova
-- cliente) só podia ser editada: cadastro errado ou em dobro ficava para sempre na lista. Agora quem administra o
-- salão apaga a ficha, desde que ela não tenha horário marcado para a frente. Os atendimentos que ela já fez continuam
-- na agenda e nos números, com o nome que estava no horário; só a ficha (telefone, endereço, observações) some.
create or replace function public.salao_cliente_apagar(salao uuid, ficha uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare f public.salao_clientes%rowtype; futuros integer; passados integer; nome_ text;
begin
  if public.is_admin_do_salao(salao) is not true then raise exception 'Sem permissão.'; end if;
  select * into f from public.salao_clientes where id = ficha and salon_id = salao;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'Cliente não encontrada neste salão.'); end if;
  if f.client_id is not null or public.conta_da_ficha(f) is not null then
    return jsonb_build_object('ok', false, 'motivo', 'Essa cliente tem conta na MIMO. Para tirar da lista, use Desvincular.');
  end if;
  select count(*) filter (where a.status in ('pendente', 'confirmado', 'aguardando_pagamento') and (a.date + a.start_time) > public.agora_local()),
         count(*) filter (where a.status not in ('pendente', 'confirmado', 'aguardando_pagamento') or (a.date + a.start_time) <= public.agora_local())
    into futuros, passados from public.appointments a where a.ficha_id = f.id and a.salon_id = salao;
  if futuros > 0 then
    return jsonb_build_object('ok', false, 'motivo', format('Ela tem %s marcado para a frente. Cancele na agenda antes de apagar a ficha.', case when futuros = 1 then '1 horário' else futuros || ' horários' end));
  end if;
  nome_ := btrim(f.nome || ' ' || coalesce(f.sobrenome, ''));
  -- o aviso de horário marcado que ainda esperava na fila para esse número não sai mais
  if public.telefone_e164(f.telefone) is not null then
    update public.message_outbox set status = 'cancelado', erro = 'a ficha da cliente foi apagada'
     where salon_id = salao and kind = 'encaixe_convite' and status = 'na_fila' and telefone = public.telefone_e164(f.telefone);
  end if;
  delete from public.salao_clientes where id = f.id;   -- os horários antigos ficam (appointments.ficha_id vira nulo)
  return jsonb_build_object('ok', true, 'nome', nome_, 'atendimentos_guardados', passados);
end $$;
revoke execute on function public.salao_cliente_apagar(uuid, uuid) from public, anon;
grant execute on function public.salao_cliente_apagar(uuid, uuid) to authenticated, service_role;
