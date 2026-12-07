-- Implantação assistida: rascunho privado, link de uso único, aplicação transacional.
alter table public.guia_onboarding_config add column if not exists implantacao_nome text not null default 'Clara';
alter table public.guia_onboarding_leads add column if not exists implantacao_lembrete_em timestamptz;
alter table public.guia_onboarding_leads add column if not exists implantacao_lembrete_id uuid;
alter table public.guia_onboarding_leads add column if not exists implantacao_lembrete_ok boolean;
alter table public.salons add column if not exists implantacao_pendencias jsonb not null default '[]'::jsonb;
create or replace function public.implantacao_v1_catalogo() returns jsonb language sql stable security definer set search_path=public as $$
 select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from (select i.id,i.nome,i.tipo,i.categoria_id,i.pai_id,i.duracao_sugerida,c.nome as categoria from public.catalogo_itens i join public.categorias_de_servico c on c.id=i.categoria_id where i.ativa and c.ativa and c.salon_id is null order by i.prioridade_sugestao desc nulls last,i.ordem,i.nome limit 600)x
$$;
revoke all on function public.implantacao_v1_catalogo() from public,anon,authenticated;
grant execute on function public.implantacao_v1_catalogo() to service_role;
create or replace function public.implantacao_v1_previa(token_ text) returns jsonb language sql security definer set search_path=public as $$
 select coalesce((select jsonb_build_object('ok',true,'nome',l.dados->>'nome','responsavel',l.dados->>'responsavel_nome','email',l.dados->>'email','whatsapp',l.dados->>'telefone_salao','pendencias',coalesce(l.dados#>'{operacao_v1,pendencias}','[]'::jsonb)) from public.guia_onboarding_leads l where l.token=token_ and not l.teste and l.estado='enviado' and l.token_expira>now() and l.dados->>'implantacao_v1'='true' and l.dados->>'operacao_confirmada'='true' and not coalesce((l.dados->>'lembrete_optout')::boolean,false)),jsonb_build_object('ok',false))
$$;
revoke all on function public.implantacao_v1_previa(text) from public;
grant execute on function public.implantacao_v1_previa(text) to anon,authenticated;
create or replace function public.implantacao_v1_finalizar(token_ text,aceites_ jsonb) returns jsonb language plpgsql security definer set search_path=public as $$
declare l public.guia_onboarding_leads; d jsonb; o jsonb; e jsonb; f jsonb; s uuid; u uuid:=auth.uid(); mail text; it jsonb; pro jsonb; categoria uuid; cat uuid; vinc jsonb; pend jsonb; quant integer;
begin
 if u is null then raise exception 'Entre na conta antes de finalizar.';end if;
 select lower(email) into mail from auth.users where id=u and email_confirmed_at is not null;
 if mail is null then raise exception 'Confirme seu e-mail.';end if;
 select * into l from public.guia_onboarding_leads where token=token_ and not teste for update;
 if l.id is null or l.dados->>'implantacao_v1'<>'true' or lower(l.dados->>'email') is distinct from mail then raise exception 'Link inválido para esta conta.';end if;
 if l.estado='concluido' and exists(select 1 from public.salons where id=l.salao_id and owner_id=u) then return jsonb_build_object('ok',true,'salao_id',l.salao_id);end if;
 if l.estado<>'enviado' or l.token_expira is null or l.token_expira<=now() or l.dados->>'operacao_confirmada' is distinct from 'true' or coalesce((l.dados->>'lembrete_optout')::boolean,false) then raise exception 'Link vencido ou cadastro indisponível.';end if;
 d:=l.dados;o:=coalesce(d->'operacao_v1','{}'::jsonb);e:=d->'endereco';f:=coalesce(d->'endereco_cnpj',e);
 if nullif(d->>'nome','') is null or nullif(d->>'responsavel_nome','') is null or nullif(d->>'telefone_salao','') is null or (nullif(d->>'cnpj','') is null and (nullif(d->>'cpf','') is null or nullif(d->>'responsavel_nascimento','') is null)) or nullif(e->>'cidade','') is null then raise exception 'Dados obrigatórios incompletos. Retome a implantação.';end if;
 if jsonb_typeof(aceites_) is distinct from 'object' or aceites_='{}'::jsonb then raise exception 'Aceite os documentos.';end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,335));
 if exists(select 1 from public.salons where owner_id=u) then raise exception 'Esta conta já possui negócio. Fale com o suporte.';end if;
 if exists(select 1 from public.salons x where (nullif(d->>'cnpj','') is not null and x.cnpj=d->>'cnpj') or (nullif(d->>'cpf','') is not null and x.responsavel_cpf=d->>'cpf')) then raise exception 'Documento já cadastrado.';end if;
 s:=(public.abrir_negocio_interno(u,'salao',d->>'nome',e->>'cidade')->>'salao_id')::uuid;
 quant:=coalesce(nullif(o->>'quantidade','')::integer,1);
 perform public.onboarding_salvar_interno(s,jsonb_build_object('name',d->>'nome','nome_fantasia',d->>'nome','documento_tipo',case when nullif(d->>'cnpj','') is null then 'cpf' else 'cnpj' end,'cnpj',d->>'cnpj','responsavel_cpf',d->>'cpf','razao_social',d->>'razao_social','responsavel_nome',d->>'responsavel_nome','responsavel_nascimento',d->>'responsavel_nascimento','email',mail,'whatsapp',d->>'telefone_salao','address',coalesce(nullif(concat_ws(', ',nullif(e->>'logradouro',''),nullif(e->>'numero',''),nullif(e->>'complemento','')),''),e->>'texto'),'city',e->>'cidade','bairro',e->>'bairro','uf',e->>'uf','cep',e->>'cep','endereco_fiscal',jsonb_build_object('address',coalesce(nullif(concat_ws(', ',nullif(f->>'logradouro',''),nullif(f->>'numero','')),''),f->>'texto'),'city',f->>'cidade','bairro',f->>'bairro','uf',f->>'uf','cep',f->>'cep'),'equipe_prevista',quant),3);
 pend:=coalesce(o->'pendencias','[]'::jsonb);
 if jsonb_array_length(coalesce(o->'horarios','[]'::jsonb))=7 then perform public.onboarding_horarios(s,o->'horarios');else pend:=pend||jsonb_build_array('horários gerais');end if;
 for it in select value from jsonb_array_elements(coalesce(o->'servicos','[]'::jsonb)) loop
  if nullif(it->>'nome','') is null or it->>'preco' is null or it->>'duracao' is null then continue;end if;
  categoria:=null;cat:=null;
  select i.id,i.categoria_id into cat,categoria from public.catalogo_itens i join public.categorias_de_servico c on c.id=i.categoria_id where i.id::text=it->>'catalogo_id' and i.ativa and c.ativa and c.salon_id is null;
  if categoria is null then select id into categoria from public.categorias_de_servico where id::text=it->>'categoria_id' and ativa and salon_id is null;end if;
  if not exists(select 1 from public.services where salon_id=s and lower(name)=lower(it->>'nome')) then
   insert into public.services(salon_id,name,price,duration_minutes,a_partir,categoria_id,catalogo_item_id,active) values(s,left(it->>'nome',120),(it->>'preco')::numeric,(it->>'duracao')::integer,coalesce((it->>'a_partir')::boolean,false),categoria,cat,true);
  end if;
 end loop;
 update public.salons set categorias_escolhidas=coalesce((select array_agg(distinct categoria_id) from public.services where salon_id=s and categoria_id is not null),'{}'::uuid[]) where id=s;
 for pro in select value from jsonb_array_elements(coalesce(o->'equipe','[]'::jsonb)) loop
  if nullif(pro->>'nome','') is null or public.telefone_e164(pro->>'telefone') is null then continue;end if;
  if exists(select 1 from public.professionals where salon_id=s and public.telefone_e164(phone)=public.telefone_e164(pro->>'telefone')) then continue;end if;
  select coalesce(jsonb_agg(jsonb_build_object('service_id',sv.id)),'[]'::jsonb) into vinc from public.services sv where sv.salon_id=s and exists(select 1 from jsonb_array_elements_text(coalesce(pro->'servicos','[]'::jsonb)) x where lower(x)=lower(sv.name));
  perform public.equipe_salvar_profissional(s,jsonb_build_object('name',pro->>'nome','phone',pro->>'telefone','servicos',vinc,'usa_horario_salao',coalesce((pro->>'herda')::boolean,false),'horarios',coalesce(pro->'horarios','[]'::jsonb),'situacao',case when jsonb_array_length(vinc)=0 or (pro->>'herda' is distinct from 'true' and jsonb_array_length(coalesce(pro->'horarios','[]'::jsonb))<>7) or (pro->>'herda'='true' and jsonb_array_length(coalesce(o->'horarios','[]'::jsonb))<>7) then 'rascunho' else 'configurada' end));
 end loop;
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
-- Protege o caminho legado contra consumo de um token V1.
create or replace function public.guia_onboarding_concluir(token_ text,salao_ uuid) returns boolean language plpgsql security definer set search_path=public as $$
begin
 if auth.uid() is null or not exists(select 1 from public.salons where id=salao_ and owner_id=auth.uid()) then return false;end if;
 update public.guia_onboarding_leads set estado='concluido',salao_id=salao_,concluido_em=coalesce(concluido_em,now()),atualizada_em=now() where token=token_ and token_expira>now() and not teste and estado<>'concluido' and dados->>'implantacao_v1' is distinct from 'true';
 return found;
end $$;
-- Uma tentativa automática após duas horas. Claim durável evita duplicação em cron concorrente.
create or replace function public.implantacao_v1_lembretes() returns jsonb language plpgsql security definer set search_path=public as $$
declare r jsonb;
begin
 with alvos as (select l.id,coalesce(a.instancia,l.dados->>'implantacao_instancia') instancia from public.guia_onboarding_leads l left join public.abordagem_conversas a on a.implantacao_lead=l.id where not l.teste and l.estado='coletando' and l.dados->>'implantacao_v1'='true' and l.implantacao_lembrete_em is null and l.atualizada_em<=now()-interval '2 hours' and l.dados->>'lembrete_optout' is distinct from 'true' and l.dados->>'pediu_ajuda_em' is null and (a.id is null or (a.implantacao_estado='ativa' and a.implantacao_lease is null)) and coalesce(a.instancia,l.dados->>'implantacao_instancia') is not null and not exists(select 1 from public.guia_whats_saidas k where k.chave=l.chave) and not exists(select 1 from public.comercial_conversas c where c.chave=l.chave and (c.pausada or c.humano_ate>now() or c.situacao='sem_interesse')) order by l.atualizada_em limit 20 for update of l skip locked), claimed as (update public.guia_onboarding_leads l set implantacao_lembrete_em=now(),implantacao_lembrete_id=gen_random_uuid() from alvos a where l.id=a.id returning l.id,l.telefone,a.instancia,l.implantacao_lembrete_id tentativa) select coalesce(jsonb_agg(to_jsonb(claimed)),'[]'::jsonb) into r from claimed;
 return r;
end $$;
create or replace function public.implantacao_v1_lembrete_resultado(id_ bigint,tentativa_ uuid,ok_ boolean,texto_ text) returns void language sql security definer set search_path=public as $$
 update public.guia_onboarding_leads set implantacao_lembrete_ok=ok_,mensagens=case when ok_ then mensagens||jsonb_build_array(jsonb_build_object('q','mel','t',left(texto_,500),'em',now())) else mensagens end where id=id_ and implantacao_lembrete_id=tentativa_
$$;
revoke all on function public.implantacao_v1_lembretes(),public.implantacao_v1_lembrete_resultado(bigint,uuid,boolean,text) from public,anon,authenticated;
grant execute on function public.implantacao_v1_lembretes(),public.implantacao_v1_lembrete_resultado(bigint,uuid,boolean,text) to service_role;
-- V1 não perde o rascunho após 48h; mantém o isolamento do chip de abordagem.
create or replace function public.guia_onboarding_contexto(tel_ text) returns jsonb language plpgsql security definer set search_path=public as $$
declare k text:=public.guia_whats_chave(tel_);cv public.guia_onboarding_leads;
begin
 select * into cv from public.guia_onboarding_leads l where l.chave=k and not exists(select 1 from public.abordagem_conversas a where a.implantacao_lead=l.id) and l.estado not in ('encerrada','concluido') and (l.atualizada_em>now()-interval '48 hours' or l.dados->>'implantacao_v1'='true') order by l.atualizada_em desc limit 1;
 return jsonb_build_object('config',(select to_jsonb(c)-'atualizado_por' from public.guia_onboarding_config c where c.id=1),'mel',(select jsonb_build_object('ligado',w.ligado,'numero',w.numero,'instancia',w.instancia,'numero_avisos',w.numero_avisos,'sobre_agenda',w.sobre_agenda) from public.guia_whats_config w where w.id=1),'conversa',case when cv.id is null then null else to_jsonb(cv)-'chave' end);
end $$;
notify pgrst,'reload schema';
