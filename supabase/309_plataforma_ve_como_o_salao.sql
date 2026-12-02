-- 309 · A Plataforma pode olhar as mensagens "como o salão vê" (5.8)
--
-- A 308 separou: o salão vê só o que o sistema tratou, a Plataforma vê tudo. Para conferir o que a dona está vendo
-- (e achar erro da regra), leituras_recentes ganha um terceiro argumento:
--   como_salao = true    a Plataforma recebe exatamente a lista que o salão recebe
--   como_salao = false   (o padrão) a Plataforma vê tudo
-- Para quem é do salão o argumento não muda nada: ele nunca dá acesso a mais.
-- A assinatura muda (2 para 3 argumentos), então a função antiga sai antes; quem chama com salao e quantas segue igual.

drop function if exists public.leituras_recentes(uuid, integer);

create or replace function public.leituras_recentes(salao uuid, quantas integer default 20, como_salao boolean default false)
returns table (quando timestamptz, telefone text, texto text, entendeu text, via text, intencao text)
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
           where o.telefone = i.telefone and o.salon_id = salao and o.status in ('enviado', 'entregue', 'lido')
             and o.criado_em <= i.recebido_em and o.criado_em > i.recebido_em - interval '3 days'))
      ))
    )
    and (
      (public.eh_plataforma() is true and coalesce(como_salao, false) is false)
      or i.acao in ('confirmado', 'cancelado', 'remarcado', 'sair', 'quer_agendar', 'conversa_encerrada')
      or i.acao like 'aceite%' or i.acao like 'bot%'
      or i.via = 'ia'
      or exists (
        select 1 from public.message_outbox r
         where r.salon_id = salao and r.telefone = i.telefone and r.kind in ('agente', 'resposta_do_bot')
           and r.criado_em >= i.recebido_em and r.criado_em < i.recebido_em + interval '2 hours')
    )
  order by i.recebido_em desc
  limit greatest(1, least(coalesce(quantas, 20), 100));
$$;
revoke execute on function public.leituras_recentes(uuid, integer, boolean) from public, anon;
grant execute on function public.leituras_recentes(uuid, integer, boolean) to authenticated;

notify pgrst, 'reload schema';
do $$ begin raise notice '309: leituras_recentes(salao, quantas, como_salao): a Plataforma pode ver como o salão vê'; end $$;
