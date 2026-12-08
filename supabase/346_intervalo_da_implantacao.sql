-- 346 · Intervalo de almoço combinado com a Clara vira bloqueio na agenda (5.20.2)
--
-- Numa conversa real, a dona disse que não atende das 11:30 às 12:45. A Clara respondeu "anotei" e mostrou
-- "08:00 às 11:30 e 12:45 às 22:00", mas o rascunho só guarda um início e um fim por dia: o dia virou
-- "começa às 12:45" e, corrigido, o intervalo sumiu. Agora o rascunho tem a lista `pausas`
-- ({weekday, start_time, end_time, profissional}) e, ao finalizar, cada pausa vira um bloqueio semanal em
-- professional_blocks (o mesmo que a dona cria em Equipe › Horários), sem mexer no horário do dia.
-- profissional nulo vale para todas as profissionais do salão. Repetir não duplica.

create or replace function public.implantacao_v1_aplicar_pausas(salao_ uuid, o_ jsonb)
returns integer
language plpgsql
security definer set search_path = public
as $$
declare q jsonb; ini time; fim time; dia integer; quem text; n integer := 0; feitos integer;
begin
 if jsonb_typeof(o_->'pausas') is distinct from 'array' then return 0; end if;
 for q in select value from jsonb_array_elements(o_->'pausas') loop
  begin
   dia := (q->>'weekday')::integer; ini := (q->>'start_time')::time; fim := (q->>'end_time')::time;
  exception when others then continue;
  end;
  if dia is null or dia not between 0 and 6 or ini is null or fim is null or fim <= ini then continue; end if;
  quem := nullif(btrim(coalesce(q->>'profissional','')),'');
  insert into public.professional_blocks (professional_id, kind, weekday, all_day, start_time, end_time, reason)
  select p.id, 'semanal', dia, false, ini, fim, 'Intervalo'
    from public.professionals p
   where p.salon_id = salao_ and p.active and p.situacao in ('configurada','ativa')
     and (quem is null or lower(btrim(p.name)) = lower(quem))
     and not exists (select 1 from public.professional_blocks b
                      where b.professional_id = p.id and b.kind = 'semanal' and b.weekday = dia
                        and not b.all_day and b.start_time = ini and b.end_time = fim);
  get diagnostics feitos = row_count; n := n + feitos;
 end loop;
 return n;
end $$;
revoke execute on function public.implantacao_v1_aplicar_pausas(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.implantacao_v1_aplicar_pausas(uuid, jsonb) to service_role;

CREATE OR REPLACE FUNCTION public.implantacao_v1_importar(salao_ uuid, o_ jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare it jsonb; p jsonb; sv uuid; pid uuid; categoria uuid; cat uuid; tel text; vinc jsonb; novos uuid[]:='{}'; novos_pro uuid[]:='{}'; alvo uuid; nomes integer; vinculados integer; herda boolean;
begin
 if auth.uid() is null or not exists(select 1 from public.salons where id=salao_ and owner_id=auth.uid()) then raise exception 'Só a pessoa responsável pode concluir a implantação.';end if;
 -- Primeiro os serviços com dados completos. Nunca reativa nem sobrescreve
 -- um serviço que a dona já alterou no painel.
 for it in select value from jsonb_array_elements(coalesce(o_->'servicos','[]'::jsonb)) loop
  if nullif(btrim(it->>'nome'),'') is null or jsonb_typeof(it->'preco') is distinct from 'number' or jsonb_typeof(it->'duracao') is distinct from 'number' then continue;end if;
  if (it->>'preco')::numeric not between 0 and 100000 or (it->>'duracao')::numeric not between 1 and 1440 or trunc((it->>'duracao')::numeric)<>(it->>'duracao')::numeric then continue;end if;
  if exists(select 1 from public.services where salon_id=salao_ and lower(btrim(name))=lower(btrim(it->>'nome'))) then continue;end if;
  categoria:=null;cat:=null;
  select i.id,i.categoria_id into cat,categoria from public.catalogo_itens i join public.categorias_de_servico c on c.id=i.categoria_id where i.id::text=it->>'catalogo_id' and i.ativa and c.ativa and c.salon_id is null;
  if categoria is null then select id into categoria from public.categorias_de_servico where id::text=it->>'categoria_id' and ativa and salon_id is null;end if;
  insert into public.services(salon_id,name,price,duration_minutes,a_partir,categoria_id,catalogo_item_id,active,description)
  values(salao_,left(btrim(it->>'nome'),120),(it->>'preco')::numeric,(it->>'duracao')::integer,coalesce((it->>'a_partir')::boolean,false),categoria,cat,true,left(nullif(it->>'observacao',''),800)) returning id into sv;
  novos:=array_append(novos,sv);
 end loop;
 update public.salons s set categorias_escolhidas=coalesce((select array_agg(distinct x) from unnest(coalesce(s.categorias_escolhidas,'{}'::uuid[])||coalesce((select array_agg(distinct categoria_id) from public.services where salon_id=salao_ and categoria_id is not null),'{}'::uuid[])) x),'{}'::uuid[]) where id=salao_;
 -- Uma profissional só sai do rascunho quando telefone, serviços e horários
 -- estiverem completos. O nome e os vínculos que faltam continuam na ficha.
 for p in select value from jsonb_array_elements(coalesce(o_->'equipe','[]'::jsonb)) loop
  tel:=public.telefone_e164(p->>'telefone');
  if tel is null or nullif(btrim(p->>'nome'),'') is null then continue;end if;
  if (select count(*) from jsonb_array_elements(coalesce(o_->'equipe','[]'::jsonb)) q where public.telefone_e164(q->>'telefone')=tel)<>1 then continue;end if;
  select x.id into pid from public.professionals x where x.salon_id=salao_ and public.telefone_e164(x.phone)=tel and lower(btrim(x.name))=lower(btrim(p->>'nome')) and x.situacao in ('configurada','ativa') and x.active limit 1;
  if pid is not null then
   -- Somente vínculos referentes a serviços novos desta operação; não
   -- restaura vínculos que a dona removeu de serviços antigos.
   insert into public.professional_services(professional_id,service_id)
   select pid,s.id from public.services s where s.id=any(novos) and s.salon_id=salao_ and exists(select 1 from jsonb_array_elements_text(coalesce(p->'servicos','[]'::jsonb)) v where lower(btrim(v))=lower(btrim(s.name)))
   on conflict do nothing;
   continue;
  end if;
  -- Não assume controle de uma profissional existente com mesmo telefone/nome.
  if exists(select 1 from public.professionals x where x.salon_id=salao_ and (public.telefone_e164(x.phone)=tel or lower(btrim(x.name))=lower(btrim(p->>'nome')))) then continue;end if;
  select count(distinct lower(btrim(v))) into nomes from jsonb_array_elements_text(coalesce(p->'servicos','[]'::jsonb)) v;
  select count(distinct lower(btrim(s.name))),coalesce(jsonb_agg(jsonb_build_object('service_id',s.id)),'[]'::jsonb) into vinculados,vinc from public.services s where s.salon_id=salao_ and s.active and exists(select 1 from jsonb_array_elements_text(coalesce(p->'servicos','[]'::jsonb)) v where lower(btrim(v))=lower(btrim(s.name)));
  if nomes=0 or vinculados<>nomes then continue;end if;
  if p->>'herda' not in ('true','false') or p->>'herda' is null then continue;end if;
  herda:=(p->>'herda')::boolean;
  if herda and ((select count(distinct weekday) from public.business_hours where salon_id=salao_)<>7 or not exists(select 1 from public.business_hours where salon_id=salao_ and open and start_time<end_time)) then continue;end if;
  if not herda and (jsonb_array_length(coalesce(p->'horarios','[]'::jsonb))<>7 or not exists(select 1 from jsonb_array_elements(p->'horarios') h where h->>'open'='true')) then continue;end if;
  perform public.equipe_salvar_profissional(salao_,jsonb_build_object('name',p->>'nome','phone',p->>'telefone','servicos',vinc,'usa_horario_salao',herda,'horarios',coalesce(p->'horarios','[]'::jsonb),'situacao','configurada'));
 end loop;
 -- 346: o intervalo combinado na conversa entra como bloqueio semanal de quem já está na agenda
 perform public.implantacao_v1_aplicar_pausas(salao_,o_);
end $function$;

CREATE OR REPLACE FUNCTION public.implantacao_v1_finalizar(token_ text, aceites_ jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare l public.guia_onboarding_leads; d jsonb; o jsonb; e jsonb; f jsonb; s uuid; u uuid:=auth.uid(); mail text; it jsonb; pro jsonb; categoria uuid; cat uuid; vinc jsonb; pend jsonb; quant integer;
begin
 if u is null then raise exception 'Entre na conta antes de finalizar.';end if;
 select lower(email) into mail from auth.users where id=u and email_confirmed_at is not null;
 if mail is null then raise exception 'Confirme seu e-mail.';end if;
 select * into l from public.guia_onboarding_leads where token_hash=public.implantacao_token_hash(token_) and not teste for update;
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
   -- 345: a Clara monta a ficha da dona com o nome dela e o WhatsApp do salão; o perfil fica com o número da
   -- conversa. dona_atender procura pelo telefone do perfil, não achava e criava uma segunda ficha.
   update public.professionals p set user_id=u,situacao='ativa',ativada_em=coalesce(p.ativada_em,now())
    where p.id=(select x.id from public.professionals x where x.salon_id=s and x.user_id is null and x.situacao<>'inativa'
                  and (lower(btrim(x.name))=lower(btrim(d->>'responsavel_nome')) or public.telefone_e164(x.phone)=public.telefone_e164(d->>'telefone_salao'))
                order by (lower(btrim(x.name))=lower(btrim(d->>'responsavel_nome'))) desc,x.created_at limit 1)
      and not exists(select 1 from public.professionals y where y.salon_id=s and y.user_id=u);
   perform public.dona_atender(s,true);
   if not exists(select 1 from public.professionals p where p.salon_id=s and p.user_id=u) then raise exception 'Não foi possível vincular a agenda da responsável.';end if;
   insert into public.professional_services(professional_id,service_id)
   select p.id,sv.id from public.professionals p join public.services sv on sv.salon_id=p.salon_id and sv.active where p.salon_id=s and p.user_id=u and coalesce((o->>'quantidade')::int,0)=1 on conflict do nothing;
 elsif d->>'dona_atende'='false' then
   perform public.dona_atender(s,false);
 end if;
 -- 346: de novo depois de ligar a ficha da dona (a importação roda antes de ela existir)
 perform public.implantacao_v1_aplicar_pausas(s,o);
 pend:='[]'::jsonb;
 if nullif(d->>'subdominio','') is not null then
   -- o nome foi só consultado na conversa, não reservado: se outro salão pegou nesse meio tempo, o cadastro
   -- conclui com o endereço padrão e a dona escolhe outro em Ajustes
   begin
     perform public.subdominio_definir(s,d->>'subdominio');
   exception when others then
     pend:=pend||jsonb_build_array('Escolher o endereço do salão (o nome combinado na conversa já estava em uso)');
   end;
 end if;
 update public.salons set implantacao_pendencias=pend where id=s;
 perform public.aceitar_documentos(aceites_,'implantacao');
 perform public.concluir_primeiro_acesso();
 perform public.onboarding_concluir(s);
 perform public.ativacao_inicial_preparar(s);
 perform public.ativacao_inicial_teste(s);
 update public.guia_onboarding_leads set estado='concluido',salao_id=s,concluido_em=now(),atualizada_em=now() where id=l.id;
 return jsonb_build_object('ok',true,'salao_id',s,'pendencias',pend);
end $function$;

revoke execute on function public.implantacao_v1_importar(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.implantacao_v1_importar(uuid, jsonb) to service_role;
revoke execute on function public.implantacao_v1_finalizar(text, jsonb) from public, anon;
grant execute on function public.implantacao_v1_finalizar(text, jsonb) to authenticated;

do $$ begin raise notice '346: intervalo combinado na implantação vira bloqueio semanal da profissional.'; end $$;
