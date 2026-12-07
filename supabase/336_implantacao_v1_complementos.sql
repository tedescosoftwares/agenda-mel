-- Complementos: mídia limitada ao fluxo autorizado, pendências e segurança do link.
create or replace function public.implantacao_v1_midia_permitida(instancia_ text,tel_ text) returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.guia_onboarding_leads l left join public.abordagem_conversas a on a.implantacao_lead=l.id where l.chave=public.guia_whats_chave(tel_) and not l.teste and l.estado='coletando' and l.dados->>'implantacao_v1'='true' and l.dados->>'passo'='operacao' and l.dados->>'lembrete_optout' is distinct from 'true' and coalesce(a.instancia,l.dados->>'implantacao_instancia')=instancia_ and (a.id is null or a.implantacao_estado='ativa') and not exists(select 1 from public.guia_whats_saidas k where k.chave=l.chave) and not exists(select 1 from public.comercial_conversas c where c.chave=l.chave and (c.pausada or c.humano_ate>now() or c.situacao='sem_interesse')))
$$;
create or replace function public.implantacao_v1_lembrete_autorizado(id_ bigint,tentativa_ uuid) returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.guia_onboarding_leads l left join public.abordagem_conversas a on a.implantacao_lead=l.id where l.id=id_ and l.implantacao_lembrete_id=tentativa_ and l.implantacao_lembrete_ok is null and l.atualizada_em<=l.implantacao_lembrete_em-interval '2 hours' and l.estado='coletando' and l.dados->>'lembrete_optout' is distinct from 'true' and l.dados->>'pediu_ajuda_em' is null and (a.id is null or (a.implantacao_estado='ativa' and a.implantacao_lease is null)) and not exists(select 1 from public.guia_whats_saidas k where k.chave=l.chave) and not exists(select 1 from public.comercial_conversas c where c.chave=l.chave and (c.pausada or c.humano_ate>now() or c.situacao='sem_interesse')))
$$;
revoke all on function public.implantacao_v1_midia_permitida(text,text),public.implantacao_v1_lembrete_autorizado(bigint,uuid) from public,anon,authenticated;
grant execute on function public.implantacao_v1_midia_permitida(text,text),public.implantacao_v1_lembrete_autorizado(bigint,uuid) to service_role;
create or replace function public.implantacao_v1_pendencias_revisadas(salao_ uuid) returns boolean language plpgsql security definer set search_path=public as $$
begin
 if auth.uid() is null then return false;end if;
 update public.salons set implantacao_pendencias='[]'::jsonb where id=salao_ and owner_id=auth.uid();
 return found;
end $$;
revoke all on function public.implantacao_v1_pendencias_revisadas(uuid) from public,anon;
grant execute on function public.implantacao_v1_pendencias_revisadas(uuid) to authenticated;
create or replace function public.guia_onboarding_gerar_link(id_ bigint) returns text language plpgsql security definer set search_path=public as $$
declare t text;
begin
 update public.guia_onboarding_leads set token=case when dados->>'implantacao_v1'='true' and (token_expira is null or token_expira<=now() or length(token)<32) then replace(gen_random_uuid()::text,'-','') else token end,token_expira=now()+make_interval(days=>(select link_dias from public.guia_onboarding_config where id=1)),atualizada_em=now() where id=id_ and estado<>'concluido' returning token into t;
 return t;
end $$;
create or replace function public.guia_onboarding_por_token(token_ text) returns jsonb language plpgsql security definer set search_path=public as $$
declare ld public.guia_onboarding_leads;
begin
 if token_ is null or length(token_) not between 8 and 40 then return jsonb_build_object('ok',false,'motivo','token');end if;
 select * into ld from public.guia_onboarding_leads where token=token_ and not teste and dados->>'implantacao_v1' is distinct from 'true';
 if ld.id is null or ld.token_expira is null then return jsonb_build_object('ok',false,'motivo','nao_existe');end if;
 if ld.estado='concluido' then return jsonb_build_object('ok',false,'motivo','concluido');end if;
 if ld.token_expira<now() then return jsonb_build_object('ok',false,'motivo','expirado');end if;
 update public.guia_onboarding_leads set aberto_em=coalesce(aberto_em,now()) where id=ld.id;
 return jsonb_build_object('ok',true,'expira',ld.token_expira,'dados',jsonb_build_object('tipo',ld.dados->>'tipo','cnpj',ld.dados->>'cnpj','cpf',ld.dados->>'cpf','razao_social',ld.dados->>'razao_social','nome',ld.dados->>'nome','endereco',ld.dados->'endereco','profissionais',ld.dados->'profissionais','servicos',ld.dados->'servicos','horarios',ld.dados->>'horarios','email',ld.dados->>'email','whatsapp',ld.telefone));
end $$;
create or replace function public.abordagem_conversa(id_ uuid) returns jsonb language sql stable security definer set search_path=public as $$
 select case when public.eh_plataforma() then (select (to_jsonb(c)-'implantacao_lease')||jsonb_build_object('implantacao_estado',case when l.estado='concluido' then 'concluida' else c.implantacao_estado end,'implantacao_passo',l.dados->>'passo','implantacao_cadastro',l.estado,'implantacao_ultimo_contato',coalesce(l.dados->>'ultimo_contato_em',l.atualizada_em::text),'implantacao_lembrete_em',l.implantacao_lembrete_em,'implantacao_lembrete_ok',l.implantacao_lembrete_ok,'mensagens',coalesce((select jsonb_agg(to_jsonb(m) order by m.id) from (select id,direcao,texto,em from public.abordagem_mensagens where conversa_id=c.id order by id desc limit 100)m),'[]'::jsonb)) from public.abordagem_conversas c left join public.guia_onboarding_leads l on l.id=c.implantacao_lead where c.id=id_) end
$$;
revoke execute on function public.abordagem_conversa(uuid) from public,anon;
grant execute on function public.abordagem_conversa(uuid) to authenticated;
-- A finalização atualiza o perfil somente após validar o e-mail e a titularidade do link.
do $$
declare f text;
begin
 select pg_get_functiondef('public.implantacao_v1_finalizar(text,jsonb)'::regprocedure) into f;
 if position('s:=(public.abrir_negocio_interno' in f)>0 and position('update public.profiles set phone=' in f)=0 then
  f:=replace(f,'s:=(public.abrir_negocio_interno','update public.profiles set phone=d->>''telefone_salao'' where id=u; s:=(public.abrir_negocio_interno');
  execute f;
 end if;
end $$;
notify pgrst,'reload schema';
