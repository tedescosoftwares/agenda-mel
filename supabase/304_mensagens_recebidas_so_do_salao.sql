-- 304 · "O que chegou" mostra só as mensagens do próprio salão (5.2)
--
-- DEFEITO DE PRIVACIDADE. leituras_recentes(salao) (WhatsApp › Mensagens › "O que chegou") tinha, desde a 240, a
-- condição `or i.via = 'ia'`: toda mensagem respondida pela assistente entrava na lista, de QUALQUER salão. Quem
-- administra um salão via o telefone e o texto de clientes de outros salões. A regra de "cliente que já marcou aqui"
-- também trazia mensagens que ela mandou para outro salão.
--
-- Agora a mensagem só aparece quando é comprovadamente deste salão:
--   chegou no número do salão ou foi atribuída a ele (whatsapp_inbox.salon_id, desde a 246); ou
--   responde a um horário deste salão (appointment_id); ou
--   é mensagem antiga, sem salão anotado, de um telefone para quem ESTE salão tinha escrito nos 3 dias anteriores.
-- Na dúvida, não mostra.

create or replace function public.leituras_recentes(salao uuid, quantas integer default 20)
returns table (
  quando timestamptz,
  telefone text,
  texto text,
  entendeu text,
  via text,
  intencao text
)
language sql
stable
security definer set search_path = public
as $$
  select i.recebido_em, i.telefone, i.texto, i.acao, i.via, i.intencao_ia
  from public.whatsapp_inbox i
  where salao is not null
    and (public.is_admin_do_salao(salao) or public.eh_plataforma())
    and (
      i.salon_id = salao
      or (i.salon_id is null and (
        exists (select 1 from public.appointments a where a.id = i.appointment_id and a.salon_id = salao)
        or (i.appointment_id is null and exists (
          select 1 from public.message_outbox o
           where o.telefone = i.telefone and o.salon_id = salao
             and o.criado_em <= i.recebido_em and o.criado_em > i.recebido_em - interval '3 days'))
      ))
    )
  order by i.recebido_em desc
  limit greatest(1, least(coalesce(quantas, 20), 100));
$$;
revoke execute on function public.leituras_recentes(uuid, integer) from public, anon;
grant execute on function public.leituras_recentes(uuid, integer) to authenticated;

notify pgrst, 'reload schema';
do $$ begin raise notice '304: leituras_recentes só devolve mensagens do próprio salão (tirado o "or via = ia" da 240)'; end $$;
