-- Mídia em todas as etapas de coleta da Clara, mantendo autorização por chip,
-- lead ativo, opt-out e intervenção humana.
create or replace function public.implantacao_v1_midia_permitida(instancia_ text,tel_ text)
returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.guia_onboarding_leads l left join public.abordagem_conversas a on a.implantacao_lead=l.id where l.chave=public.guia_whats_chave(tel_) and not l.teste and l.estado='coletando' and l.dados->>'implantacao_v1'='true' and l.dados->>'passo' in ('documento','endereco','nome','responsavel','nascimento','email','telefone','operacao','subdominio','resumo') and l.dados->>'lembrete_optout' is distinct from 'true' and coalesce(a.instancia,l.dados->>'implantacao_instancia')=instancia_ and (a.id is null or a.implantacao_estado='ativa') and not exists(select 1 from public.guia_whats_saidas k where k.chave=l.chave) and not exists(select 1 from public.comercial_conversas c where c.chave=l.chave and (c.pausada or c.humano_ate>now() or c.situacao='sem_interesse')))
$$;
revoke all on function public.implantacao_v1_midia_permitida(text,text) from public,anon,authenticated;
grant execute on function public.implantacao_v1_midia_permitida(text,text) to service_role;
notify pgrst,'reload schema';
