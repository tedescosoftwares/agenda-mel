-- 376 · A janela de mensagem sabe quando o salão está em implantação com a assistente.
-- Durante a implantação o envio manual é travado, para não atravessar a assistente. Antes a pessoa só descobria ao
-- tentar enviar ("Pause a implantação…"). abordagem_chips_do_lugar passa a devolver também a situação da implantação
-- de cada conversa: estado, etapa e desde quando. A tela avisa e oferece interromper e chamar.

create or replace function public.abordagem_chips_do_lugar(lugar_ uuid)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select case when public.eh_plataforma() then coalesce((
    select jsonb_agg(jsonb_build_object('conversa', c.id, 'instancia', c.instancia, 'rotulo', coalesce(nullif(btrim(s.rotulo), ''), c.instancia),
                                        'ultima_em', m.em, 'mensagens', m.n, 'no_ar', s.instancia is not null,
                                        'implantacao_estado', case when o.estado = 'concluido' then 'concluida' else c.implantacao_estado end,
                                        'implantacao_passo', o.dados ->> 'passo', 'implantacao_desde', o.criado_em,
                                        'implantacao_ultimo_contato', coalesce(o.dados ->> 'ultimo_contato_em', o.atualizada_em::text)) order by m.em desc)
      from public.abordagem_conversas c
      left join public.disparo_numeros s on s.instancia = c.instancia
      left join public.guia_onboarding_leads o on o.id = c.implantacao_lead
      join lateral (select max(em) as em, count(*) as n from public.abordagem_mensagens where conversa_id = c.id) m on m.n > 0
     where c.lugar_id = lugar_ and c.arquivada_em is null), '[]'::jsonb) end
$$;
revoke execute on function public.abordagem_chips_do_lugar(uuid) from public, anon;
grant execute on function public.abordagem_chips_do_lugar(uuid) to authenticated, service_role;
