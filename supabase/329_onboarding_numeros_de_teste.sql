-- 329: os números autorizados pela Plataforma (296) não são bloqueados
-- por já terem conta no onboarding. E-mail, documento, nome, opt-out,
-- consentimento e vínculo da própria conversa continuam validados.
create or replace function public.guia_onboarding_conferir(tel_ text default null, email_ text default null, documento_ text default null, nome_ text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r jsonb := '{}'::jsonb;
  k text;
  d text;
  s record;
begin
  if tel_ is not null then
    if public.telefone_e_de_teste(tel_) then
      -- Mesma exceção do cadastro e da equipe (296). Não expor conta antiga.
      r := r || jsonb_build_object('numero', jsonb_build_object('em_uso', false, 'salao', null, 'cidade', null));
    else
    k := public.guia_whats_chave(tel_);
    select sa.name, sa.city into s from public.salons sa
     where k is not null and (public.guia_whats_chave(sa.phone) = k or public.guia_whats_chave(sa.whatsapp) = k or sa.owner_id in (select p.id from public.profiles p where public.guia_whats_chave(p.phone) = k))
     limit 1;
    r := r || jsonb_build_object('numero', jsonb_build_object(
      'em_uso', k is not null and (s.name is not null or exists (select 1 from public.profiles p where public.guia_whats_chave(p.phone) = k)),
      'salao', s.name, 'cidade', s.city));
    end if;
  end if;
  if email_ is not null then
    r := r || jsonb_build_object('email', jsonb_build_object('em_uso',
      exists (select 1 from auth.users u where lower(u.email) = lower(btrim(email_)))
      or exists (select 1 from public.salons sa where lower(sa.email) = lower(btrim(email_)))));
  end if;
  if documento_ is not null then
    d := regexp_replace(documento_, '\D', '', 'g');
    s := null;
    if length(d) = 14 then
      select sa.name, sa.city into s from public.salons sa where regexp_replace(coalesce(sa.cnpj, ''), '\D', '', 'g') = d limit 1;
    elsif length(d) = 11 then
      select sa.name, sa.city into s from public.salons sa where regexp_replace(coalesce(sa.responsavel_cpf, ''), '\D', '', 'g') = d limit 1;
    end if;
    r := r || jsonb_build_object('documento', jsonb_build_object('em_uso', s.name is not null, 'tipo', case when length(d) = 14 then 'cnpj' when length(d) = 11 then 'cpf' else null end, 'salao', s.name));
  end if;
  if nome_ is not null then
    s := null;
    select sa.name, sa.city into s from public.salons sa
     where length(public.slug_de(nome_)) >= 2 and (public.slug_de(sa.name) = public.slug_de(nome_) or sa.subdominio = public.slug_de(nome_) or sa.slug = public.slug_de(nome_))
     limit 1;
    r := r || jsonb_build_object('nome', jsonb_build_object('em_uso', s.name is not null, 'nome', s.name, 'cidade', s.city));
  end if;
  return r;
end $$;
revoke execute on function public.guia_onboarding_conferir(text, text, text, text) from public, anon, authenticated;
grant execute on function public.guia_onboarding_conferir(text,text,text,text) to service_role;

create or replace function public.implantacao_iniciar(id_ uuid, ultimo_ bigint, autor_ uuid, intro_ text, sugestoes_ jsonb)
returns bigint language plpgsql security definer set search_path=public as $$
declare c public.abordagem_conversas; n bigint; k text; nome_salao text;
begin
 select * into c from public.abordagem_conversas where id=id_ for update;
 if not found or c.implantacao_estado<>'comercial' or c.implantacao_lead is not null then raise exception 'Conversa já encaminhada ou indisponível.'; end if;
 if ultimo_ is null or ultimo_ is distinct from (select max(id) from public.abordagem_mensagens where conversa_id=id_) then raise exception 'A conversa mudou. Revise antes de ativar.'; end if;
 k:=public.guia_whats_chave(c.telefone);
 if k is null then raise exception 'Telefone inválido.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(k,328));
 if not exists(select 1 from public.disparo_numeros where instancia=c.instancia) or exists(select 1 from public.guia_whats_saidas where chave=k) then raise exception 'Contato bloqueado ou chip indisponível.'; end if;
 if coalesce((public.guia_onboarding_conferir(tel_=>c.telefone)#>>'{numero,em_uso}')::boolean,false) then raise exception 'Este número já tem conta na MIMO. Encaminhe ao suporte.'; end if;
 -- Números de teste podem ter outra ficha em outro chip; esta fica isolada pelo ID da conversa.
 if not public.telefone_e_de_teste(c.telefone) and exists(select 1 from public.guia_onboarding_leads l where l.chave=k and not l.teste and l.estado not in ('encerrada','concluido') and (l.atualizada_em>now()-interval '48 hours' or exists(select 1 from public.abordagem_conversas a where a.implantacao_lead=l.id))) then raise exception 'Já há um cadastro em andamento para este número. Não duplique.'; end if;
 select nome into nome_salao from public.guia_lugares where id=c.lugar_id;
 insert into public.guia_onboarding_leads(telefone,chave,origem,estado,dados,mensagens,teste)
 values(c.telefone,k,'dona','confirmando',jsonb_build_object('implantacao_contexto',left(coalesce(c.perfil_comercial->>'resumo',''),2400),'implantacao_sugestoes',coalesce(sugestoes_,'{}'::jsonb),'nome_fantasia',left(coalesce(nome_salao,''),80)),jsonb_build_array(jsonb_build_object('q','mel','t',left(intro_,1000),'em',now())),false) returning id into n;
 update public.abordagem_conversas set implantacao_estado='iniciando',implantacao_lead=n,implantacao_ultimo=ultimo_,implantacao_autor=autor_,implantacao_desde=now(),implantacao_erro=null where id=id_;
 return n;
end $$;
revoke execute on function public.implantacao_iniciar(uuid,bigint,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.implantacao_iniciar(uuid,bigint,uuid,text,jsonb) to service_role;
notify pgrst,'reload schema';
