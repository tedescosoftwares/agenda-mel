-- Autoriza a conta criada pelo servidor exclusivamente para a ficha de implantação.
-- Persistência da identidade confirmada e do endereço escolhido na Clara.
create or replace function public.implantacao_v1_finalizar(token_ text,aceites_ jsonb) returns jsonb language plpgsql security definer set search_path=public as $$
declare l public.guia_onboarding_leads; d jsonb; o jsonb; e jsonb; f jsonb; s uuid; u uuid:=auth.uid(); mail text; it jsonb; pro jsonb; categoria uuid; cat uuid; vinc jsonb; pend jsonb; quant integer;
begin
 if u is null then raise exception 'Entre na conta antes de finalizar.';end if;
 select lower(email) into mail from auth.users where id=u and email_confirmed_at is not null;
 if mail is null then raise exception 'Confirme seu e-mail.';end if;
 select * into l from public.guia_onboarding_leads where token=token_ and not teste for update;
 if l.id is null or l.dados->>'implantacao_v1'<>'true' or (lower(l.dados->>'email') is distinct from mail and not exists(select 1 from auth.users au where au.id=u and au.raw_app_meta_data->>'clara_lead_id'=l.id::text)) then raise exception 'Link inválido para esta conta.';end if;
 if l.estado='concluido' and exists(select 1 from public.salons where id=l.salao_id and owner_id=u) then return jsonb_build_object('ok',true,'salao_id',l.salao_id);end if;
 if l.estado<>'enviado' or l.token_expira is null or l.token_expira<=now() or l.dados->>'operacao_confirmada' is distinct from 'true' or coalesce((l.dados->>'lembrete_optout')::boolean,false) then raise exception 'Link vencido ou cadastro indisponível.';end if;
 d:=l.dados;mail:=lower(d->>'email');o:=coalesce(d->'operacao_v1','{}'::jsonb);e:=d->'endereco';f:=coalesce(d->'endereco_cnpj',e);
 if nullif(d->>'nome','') is null or nullif(d->>'responsavel_nome','') is null or nullif(d->>'telefone_salao','') is null or (nullif(d->>'cnpj','') is null and (nullif(d->>'cpf','') is null or nullif(d->>'responsavel_nascimento','') is null)) or nullif(e->>'cidade','') is null then raise exception 'Dados obrigatórios incompletos. Retome a implantação.';end if;
 if jsonb_typeof(aceites_) is distinct from 'object' or aceites_='{}'::jsonb then raise exception 'Aceite os documentos.';end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,335));
 if exists(select 1 from public.salons where owner_id=u) then raise exception 'Esta conta já possui negócio. Fale com o suporte.';end if;
 if exists(select 1 from public.salons x where (nullif(d->>'cnpj','') is not null and x.cnpj=d->>'cnpj') or (nullif(d->>'cpf','') is not null and x.responsavel_cpf=d->>'cpf')) then raise exception 'Documento já cadastrado.';end if;
 update public.profiles set phone=case when exists(select 1 from auth.users au where au.id=u and au.raw_app_meta_data->>'clara_lead_id'=l.id::text) then l.telefone else d->>'telefone_salao' end where id=u; s:=(public.abrir_negocio_interno(u,'salao',d->>'nome',e->>'cidade')->>'salao_id')::uuid;
 quant:=coalesce(nullif(o->>'quantidade','')::integer,1);
 perform public.onboarding_salvar_interno(s,jsonb_build_object('name',d->>'nome','nome_fantasia',d->>'nome','documento_tipo',case when nullif(d->>'cnpj','') is null then 'cpf' else 'cnpj' end,'cnpj',d->>'cnpj','responsavel_cpf',d->>'cpf','razao_social',d->>'razao_social','responsavel_nome',d->>'responsavel_nome','responsavel_nascimento',d->>'responsavel_nascimento','email',mail,'whatsapp',d->>'telefone_salao','address',coalesce(nullif(concat_ws(', ',nullif(e->>'logradouro',''),nullif(e->>'numero',''),nullif(e->>'complemento','')),''),e->>'texto'),'city',e->>'cidade','bairro',e->>'bairro','uf',e->>'uf','cep',e->>'cep','endereco_fiscal',jsonb_build_object('address',coalesce(nullif(concat_ws(', ',nullif(f->>'logradouro',''),nullif(f->>'numero','')),''),f->>'texto'),'city',f->>'cidade','bairro',f->>'bairro','uf',f->>'uf','cep',f->>'cep'),'equipe_prevista',quant),3);
 -- Vincular a ficha primeiro: a prontidão do teste já enxerga esta implantação.
 update public.guia_onboarding_leads set estado='concluido',salao_id=s,concluido_em=now(),atualizada_em=now() where id=l.id;
 if jsonb_array_length(coalesce(o->'horarios','[]'::jsonb))=7 then perform public.onboarding_horarios(s,o->'horarios');end if;
 perform public.implantacao_v1_importar(s,o);
 -- A identidade da profissional é confirmada pela responsável durante a implantação.
 if d->>'dona_atende'='true' then
   perform public.dona_atender(s,true);
   if not exists(select 1 from public.professionals p where p.salon_id=s and p.user_id=u) then raise exception 'Não foi possível vincular a agenda da responsável.';end if;
   insert into public.professional_services(professional_id,service_id)
   select p.id,sv.id from public.professionals p join public.services sv on sv.salon_id=p.salon_id and sv.active where p.salon_id=s and p.user_id=u and coalesce((o->>'quantidade')::int,0)=1 on conflict do nothing;
 elsif d->>'dona_atende'='false' then
   perform public.dona_atender(s,false);
 end if;
 if nullif(d->>'subdominio','') is not null then
   perform public.subdominio_definir(s,d->>'subdominio');
 end if;
 pend:='[]'::jsonb;
 update public.salons set implantacao_pendencias=pend where id=s;
 perform public.aceitar_documentos(aceites_,'implantacao');
 perform public.concluir_primeiro_acesso();
 perform public.onboarding_concluir(s);
 perform public.ativacao_inicial_preparar(s);
 perform public.ativacao_inicial_teste(s);
 update public.guia_onboarding_leads set estado='concluido',salao_id=s,concluido_em=now(),atualizada_em=now() where id=l.id;
 return jsonb_build_object('ok',true,'salao_id',s,'pendencias',pend);
end $$;

revoke all on function public.implantacao_v1_finalizar(text,jsonb) from public,anon;
grant execute on function public.implantacao_v1_finalizar(text,jsonb) to authenticated;
notify pgrst,'reload schema';
