-- 337: restaura controles de reinício e exportação da migração 331,
-- preservando os indicadores novos da implantação V1 (336).
create or replace function public.abordagem_conversa(id_ uuid) returns jsonb language sql stable security definer set search_path=public as $$
 select case when public.eh_plataforma() then (select (to_jsonb(c)-'implantacao_lease')||jsonb_build_object('implantacao_estado',case when l.estado='concluido' then 'concluida' else c.implantacao_estado end,'pode_reiniciar',c.arquivada_em is null and public.telefone_e_de_teste(c.telefone),'testes_anteriores',coalesce((select jsonb_agg(to_jsonb(a) order by a.arquivada_em desc) from (select h.id,h.arquivada_em from public.abordagem_conversas h where h.instancia=c.instancia and h.telefone=c.telefone and h.arquivada_em is not null order by h.arquivada_em desc limit 50)a),'[]'::jsonb),'implantacao_passo',l.dados->>'passo','implantacao_cadastro',l.estado,'implantacao_ultimo_contato',coalesce(l.dados->>'ultimo_contato_em',l.atualizada_em::text),'implantacao_lembrete_em',l.implantacao_lembrete_em,'implantacao_lembrete_ok',l.implantacao_lembrete_ok,'mensagens',coalesce((select jsonb_agg(to_jsonb(m) order by m.id) from (select id,direcao,texto,em from public.abordagem_mensagens where conversa_id=c.id order by id desc limit 100)m),'[]'::jsonb)) from public.abordagem_conversas c left join public.guia_onboarding_leads l on l.id=c.implantacao_lead where c.id=id_) end
$$;
revoke execute on function public.abordagem_conversa(uuid) from public,anon;
grant execute on function public.abordagem_conversa(uuid) to authenticated;

notify pgrst,'reload schema';
