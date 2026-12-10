-- 375 · Antes de enviar, a tela sabe por qual número de vendas o salão já está conversando.
-- Cada conversa pertence a um número. Com dois números, dava para abordar pelo segundo um salão que já conversava pelo
-- primeiro (nascia outra conversa, e o salão recebia de um número que não conhecia), ou tentar responder por um número
-- e o envio ser recusado sem explicação clara. A janela de mensagem passa a perguntar isto ao banco ao abrir.

create or replace function public.abordagem_chips_do_lugar(lugar_ uuid)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select case when public.eh_plataforma() then coalesce((
    select jsonb_agg(jsonb_build_object('conversa', c.id, 'instancia', c.instancia, 'rotulo', coalesce(nullif(btrim(s.rotulo), ''), c.instancia),
                                        'ultima_em', m.em, 'mensagens', m.n, 'no_ar', s.instancia is not null) order by m.em desc)
      from public.abordagem_conversas c
      left join public.disparo_numeros s on s.instancia = c.instancia
      join lateral (select max(em) as em, count(*) as n from public.abordagem_mensagens where conversa_id = c.id) m on m.n > 0
     where c.lugar_id = lugar_ and c.arquivada_em is null), '[]'::jsonb) end
$$;
revoke execute on function public.abordagem_chips_do_lugar(uuid) from public, anon;
grant execute on function public.abordagem_chips_do_lugar(uuid) to authenticated, service_role;
