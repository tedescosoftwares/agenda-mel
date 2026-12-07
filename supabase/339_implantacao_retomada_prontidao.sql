-- 339: retomar os dados originais da Clara, sem criar serviços ou profissionais fictícios.
-- O rascunho continua na ficha privada da implantação. Nenhum telefone é copiado
-- para a vitrine pública; os RPCs de revisão exigem a titularidade do salão.
create or replace function public.implantacao_v1_importar(salao_ uuid,o_ jsonb) returns void
language plpgsql security definer set search_path=public as $$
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
end $$;
revoke all on function public.implantacao_v1_importar(uuid,jsonb) from public,anon,authenticated;

-- Estado operacional derivado do que está realmente no banco, não da lista
-- de perguntas que a IA acumulou. Função interna, não exposta pela Data API.
create or replace function public.implantacao_v1_estado_interno(salao_ uuid) returns jsonb
language plpgsql stable security definer set search_path=public as $$
declare l public.guia_onboarding_leads; o jsonb; it jsonb; p jsonb; sv public.services%rowtype; prof public.professionals%rowtype; ls jsonb:='[]'; lp jsonb:='[]'; falta jsonb; nserv integer; nprof integer; hrs boolean; pronta boolean; prevista integer; inicio_teste timestamptz;
begin
 select * into l from public.guia_onboarding_leads where salao_id=salao_ and estado='concluido' and not teste and dados->>'implantacao_v1'='true' order by concluido_em desc nulls last,id desc limit 1;
 if l.id is null then return null;end if;
 o:=coalesce(l.dados->'operacao_v1','{}'::jsonb);
 for it in select value from jsonb_array_elements(coalesce(o->'servicos','[]'::jsonb)) loop
  select * into sv from public.services s where s.salon_id=salao_ and lower(btrim(s.name))=lower(btrim(it->>'nome')) order by s.active desc,s.id limit 1;
  if sv.id is null or not sv.active then ls:=ls||jsonb_build_array(it||jsonb_build_object('existe',sv.id is not null));end if;
 end loop;
 for p in select value from jsonb_array_elements(coalesce(o->'equipe','[]'::jsonb)) loop
  select * into prof from public.professionals x where x.salon_id=salao_ and lower(btrim(x.name))=lower(btrim(p->>'nome')) order by (public.telefone_e164(x.phone)=public.telefone_e164(p->>'telefone')) desc nulls last,x.active desc,x.id limit 1;
  falta:='[]'::jsonb;
  if public.telefone_e164(coalesce(prof.phone,p->>'telefone')) is null then falta:=falta||jsonb_build_array('WhatsApp');end if;
  if prof.id is null then
   if jsonb_array_length(coalesce(p->'servicos','[]'::jsonb))=0 or exists(select 1 from jsonb_array_elements_text(coalesce(p->'servicos','[]'::jsonb)) v where not exists(select 1 from public.services s where s.salon_id=salao_ and s.active and lower(btrim(s.name))=lower(btrim(v)))) then falta:=falta||jsonb_build_array('Serviços');end if;
   if p->>'herda' is null or (p->>'herda'='false' and jsonb_array_length(coalesce(p->'horarios','[]'::jsonb))<>7) then falta:=falta||jsonb_build_array('Horários');end if;
   if falta='[]'::jsonb then falta:=jsonb_build_array('Concluir cadastro');end if;
  elsif not prof.active or prof.situacao not in ('configurada','ativa') then falta:=falta||jsonb_build_array('Concluir cadastro');
  else
   if not exists(select 1 from public.professional_services ps join public.services sv on sv.id=ps.service_id and sv.salon_id=salao_ and sv.active where ps.professional_id=prof.id) or exists(select 1 from jsonb_array_elements_text(coalesce(p->'servicos','[]'::jsonb)) v where not exists(select 1 from public.professional_services ps join public.services sv on sv.id=ps.service_id and sv.salon_id=salao_ and sv.active where ps.professional_id=prof.id and lower(btrim(sv.name))=lower(btrim(v)))) then falta:=falta||jsonb_build_array('Serviços');end if;
   if (select count(distinct weekday) from public.professional_hours where professional_id=prof.id)<>7 or not exists(select 1 from public.professional_hours where professional_id=prof.id and open and start_time<end_time) then falta:=falta||jsonb_build_array('Horários');end if;
  end if;
  if falta<>'[]'::jsonb then lp:=lp||jsonb_build_array(p||jsonb_build_object('telefone',coalesce(prof.phone,p->>'telefone'),'existe',prof.id is not null,'faltam',falta));end if;
 end loop;
 select count(*) into nserv from public.services where salon_id=salao_ and active;
 select count(*) into nprof from public.professionals where salon_id=salao_ and active and situacao in ('configurada','ativa');
 hrs:=(select count(distinct weekday)=7 and coalesce(bool_or(open and start_time<end_time),false) from public.business_hours where salon_id=salao_);
 pronta:=hrs and exists(select 1 from public.professionals p join public.professional_services ps on ps.professional_id=p.id join public.services s on s.id=ps.service_id and s.salon_id=salao_ where p.salon_id=salao_ and p.active and p.situacao in ('configurada','ativa') and public.telefone_e164(p.phone) is not null and s.active and s.duration_minutes>0 and exists(select 1 from public.professional_hours h join public.business_hours b on b.salon_id=salao_ and b.weekday=h.weekday where h.professional_id=p.id and h.open and b.open and extract(epoch from (least(h.end_time,b.end_time)-greatest(h.start_time,b.start_time)))/60>=coalesce(ps.duracao_minutos,s.duration_minutes)));
 prevista:=greatest(coalesce((o->>'quantidade')::int,0),jsonb_array_length(coalesce(o->'equipe','[]'::jsonb)));
 select teste_comecou_em into inicio_teste from public.assinaturas where salon_id=salao_;
 return jsonb_build_object('servicos',ls,'equipe',lp,'servicos_prontos',nserv,'equipe_pronta',nprof,'equipe_prevista',prevista,'horarios_ok',hrs,'agenda_utilizavel',pronta,'teste_comecou_em',inicio_teste,'parcial_autorizado',coalesce((l.dados->>'implantacao_iniciar_parcial')::boolean,false));
end $$;
revoke all on function public.implantacao_v1_estado_interno(uuid) from public,anon,authenticated;
create or replace function public.implantacao_v1_estado(salao_ uuid) returns jsonb
language plpgsql stable security definer set search_path=public as $$
begin
 if auth.uid() is null or not exists(select 1 from public.salons where id=salao_ and owner_id=auth.uid()) then return null;end if;
 return public.implantacao_v1_estado_interno(salao_);
end $$;
revoke all on function public.implantacao_v1_estado(uuid) from public,anon;
grant execute on function public.implantacao_v1_estado(uuid) to authenticated;

-- O relógio já existente só começa quando há agenda utilizável e os dados
-- pendentes foram concluídos ou a dona decidiu começar com o que está pronto.
-- Preserva integralmente a regra antiga dos cadastros sem Clara.
create or replace function public.salao_configurado(salao uuid) returns boolean
language plpgsql stable security definer set search_path=public as $$
declare e jsonb;
begin
 e:=public.implantacao_v1_estado_interno(salao);
 if e is null then return exists(select 1 from public.services sv where sv.salon_id=salao and sv.active) and exists(select 1 from public.professionals p where p.salon_id=salao and p.active and coalesce(p.situacao,'ativa') in ('configurada','ativa'));end if;
 return coalesce((e->>'agenda_utilizavel')::boolean,false) and (coalesce((e->>'parcial_autorizado')::boolean,false) or (jsonb_array_length(e->'servicos')=0 and jsonb_array_length(e->'equipe')=0 and (e->>'equipe_pronta')::int>=greatest(1,(e->>'equipe_prevista')::int)));
end $$;

-- Concluir um rascunho específico, mantendo preço/duração e vínculos já
-- informados. Usa a ficha original bloqueada; não aceita IDs de outros salões.
create or replace function public.implantacao_v1_completar(salao_ uuid,tipo_ text,nome_ text,valores_ jsonb) returns jsonb
language plpgsql security definer set search_path=public as $$
declare l public.guia_onboarding_leads; o jsonb; item jsonb; idx integer; campo text; tel text; a jsonb; e jsonb; p jsonb;
begin
 if auth.uid() is null or not exists(select 1 from public.salons where id=salao_ and owner_id=auth.uid()) then raise exception 'Só a pessoa responsável pode completar os dados.';end if;
 select * into l from public.guia_onboarding_leads where salao_id=salao_ and estado='concluido' and not teste and dados->>'implantacao_v1'='true' order by concluido_em desc nulls last,id desc limit 1 for update;
 if l.id is null then raise exception 'Implantação não encontrada.';end if;
 o:=coalesce(l.dados->'operacao_v1','{}'::jsonb);
 if tipo_ in ('servico','profissional') then
  campo:=case when tipo_='servico' then 'servicos' else 'equipe' end;
  select v,(ord-1)::int into item,idx from jsonb_array_elements(coalesce(o->campo,'[]'::jsonb)) with ordinality q(v,ord) where lower(btrim(v->>'nome'))=lower(btrim(nome_)) limit 1;
  if item is null then raise exception 'Rascunho não encontrado.';end if;
  if tipo_='servico' then
   if exists(select 1 from public.services where salon_id=salao_ and lower(btrim(name))=lower(btrim(nome_))) then raise exception 'Este serviço já existe. Ajuste-o na área de serviços.';end if;
   if jsonb_typeof(valores_->'preco') is distinct from 'number' or jsonb_typeof(valores_->'duracao') is distinct from 'number' then raise exception 'Informe valor e duração.';end if;
   if (valores_->>'preco')::numeric not between 0 and 100000 or (valores_->>'duracao')::numeric not between 1 and 1440 or trunc((valores_->>'duracao')::numeric)<>(valores_->>'duracao')::numeric then raise exception 'Confira valor e duração.';end if;
   item:=item||jsonb_build_object('preco',valores_->'preco','duracao',valores_->'duracao');
  else
   if exists(select 1 from public.professionals where salon_id=salao_ and lower(btrim(name))=lower(btrim(nome_))) then raise exception 'Esta profissional já está na equipe. Ajuste a ficha dela na área de equipe.';end if;
   tel:=public.telefone_e164(valores_->>'telefone');
   if tel is null then raise exception 'Informe um WhatsApp válido com DDD.';end if;
   if exists(select 1 from public.professionals where salon_id=salao_ and public.telefone_e164(phone)=tel) or exists(select 1 from jsonb_array_elements(coalesce(o->'equipe','[]'::jsonb)) p where lower(btrim(p->>'nome'))<>lower(btrim(nome_)) and public.telefone_e164(p->>'telefone')=tel) then raise exception 'Esse WhatsApp já está vinculado a outra profissional.';end if;
   item:=item||jsonb_build_object('telefone',tel);
   if valores_?'herda' then
    if jsonb_typeof(valores_->'herda') is distinct from 'boolean' then raise exception 'Confira o horário.';end if;
    item:=item||jsonb_build_object('herda',valores_->'herda');
   end if;
   if valores_?'horarios' then
    if jsonb_typeof(valores_->'horarios') is distinct from 'array' or jsonb_array_length(valores_->'horarios')<>7 then raise exception 'Informe os sete dias da semana.';end if;
    if (select count(distinct (h->>'weekday')::int) from jsonb_array_elements(valores_->'horarios') h)<>7 or exists(select 1 from jsonb_array_elements(valores_->'horarios') h where (h->>'weekday')::int not between 0 and 6 or jsonb_typeof(h->'open') is distinct from 'boolean' or h->>'start_time' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]
  end if;
  o:=jsonb_set(o,array[campo,idx::text],item);
  update public.guia_onboarding_leads set dados=jsonb_set(dados,'{operacao_v1}',o) where id=l.id;
 elsif tipo_='atualizar' then null;
 elsif tipo_='iniciar' then
  e:=public.implantacao_v1_estado_interno(salao_);
  if not coalesce((e->>'agenda_utilizavel')::boolean,false) then raise exception 'Primeiro conclua pelo menos um serviço com profissional e horários disponíveis.';end if;
  update public.guia_onboarding_leads set dados=jsonb_set(dados,'{implantacao_iniciar_parcial}','true'::jsonb) where id=l.id;
 else raise exception 'Ação inválida.';end if;
 if tipo_<>'iniciar' then perform public.implantacao_v1_importar(salao_,o);end if;
 perform public.teste_relogio(salao_);
 return public.implantacao_v1_estado_interno(salao_);
end $$;
revoke all on function public.implantacao_v1_completar(uuid,text,text,jsonb) from public,anon;
grant execute on function public.implantacao_v1_completar(uuid,text,text,jsonb) to authenticated;

-- Quando horários ou vínculos são concluídos nas áreas normais do painel,
-- reavaliar a prontidão do relógio também sem depender de um botão de atualização.
create or replace function public.implantacao_v1_relogio_config() returns trigger
language plpgsql security definer set search_path=public as $
declare sid uuid;
begin
 if tg_table_name='business_hours' then sid:=new.salon_id;
 elsif tg_table_name='professional_hours' then select salon_id into sid from public.professionals where id=new.professional_id;
 else select salon_id into sid from public.professionals where id=new.professional_id;end if;
 if sid is not null and exists(select 1 from public.guia_onboarding_leads l where l.salao_id=sid and l.estado='concluido' and not l.teste and l.dados->>'implantacao_v1'='true') then perform public.teste_relogio(sid);end if;
 return new;
end $;
revoke all on function public.implantacao_v1_relogio_config() from public,anon,authenticated;
drop trigger if exists zz_implantacao_relogio on public.business_hours;
create trigger zz_implantacao_relogio after insert or update on public.business_hours for each row execute function public.implantacao_v1_relogio_config();
drop trigger if exists zz_implantacao_relogio on public.professional_services;
create trigger zz_implantacao_relogio after insert or update on public.professional_services for each row execute function public.implantacao_v1_relogio_config();
drop trigger if exists zz_implantacao_relogio on public.professional_hours;
create trigger zz_implantacao_relogio after insert or update on public.professional_hours for each row execute function public.implantacao_v1_relogio_config();

-- A página pública recebe apenas o necessário para criar a senha.
create or replace function public.implantacao_v1_previa(token_ text) returns jsonb language sql stable security definer set search_path=public as $$
 select coalesce((select jsonb_build_object('ok',true,'nome',l.dados->>'nome','responsavel',l.dados->>'responsavel_nome','email',l.dados->>'email') from public.guia_onboarding_leads l where l.token=token_ and not l.teste and l.estado='enviado' and l.token_expira>now() and l.dados->>'implantacao_v1'='true' and l.dados->>'operacao_confirmada'='true' and not coalesce((l.dados->>'lembrete_optout')::boolean,false)),jsonb_build_object('ok',false))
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
 update public.profiles set phone=d->>'telefone_salao' where id=u; s:=(public.abrir_negocio_interno(u,'salao',d->>'nome',e->>'cidade')->>'salao_id')::uuid;
 quant:=coalesce(nullif(o->>'quantidade','')::integer,1);
 perform public.onboarding_salvar_interno(s,jsonb_build_object('name',d->>'nome','nome_fantasia',d->>'nome','documento_tipo',case when nullif(d->>'cnpj','') is null then 'cpf' else 'cnpj' end,'cnpj',d->>'cnpj','responsavel_cpf',d->>'cpf','razao_social',d->>'razao_social','responsavel_nome',d->>'responsavel_nome','responsavel_nascimento',d->>'responsavel_nascimento','email',mail,'whatsapp',d->>'telefone_salao','address',coalesce(nullif(concat_ws(', ',nullif(e->>'logradouro',''),nullif(e->>'numero',''),nullif(e->>'complemento','')),''),e->>'texto'),'city',e->>'cidade','bairro',e->>'bairro','uf',e->>'uf','cep',e->>'cep','endereco_fiscal',jsonb_build_object('address',coalesce(nullif(concat_ws(', ',nullif(f->>'logradouro',''),nullif(f->>'numero','')),''),f->>'texto'),'city',f->>'cidade','bairro',f->>'bairro','uf',f->>'uf','cep',f->>'cep'),'equipe_prevista',quant),3);
 -- Vincular a ficha primeiro: a prontidão do teste já enxerga esta implantação.
 update public.guia_onboarding_leads set estado='concluido',salao_id=s,concluido_em=now(),atualizada_em=now() where id=l.id;
 if jsonb_array_length(coalesce(o->'horarios','[]'::jsonb))=7 then perform public.onboarding_horarios(s,o->'horarios');end if;
 perform public.implantacao_v1_importar(s,o);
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
 or h->>'end_time' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]
  end if;
  o:=jsonb_set(o,array[campo,idx::text],item);
  update public.guia_onboarding_leads set dados=jsonb_set(dados,'{operacao_v1}',o) where id=l.id;
 elsif tipo_='atualizar' then null;
 elsif tipo_='iniciar' then
  e:=public.implantacao_v1_estado_interno(salao_);
  if not coalesce((e->>'agenda_utilizavel')::boolean,false) then raise exception 'Primeiro conclua pelo menos um serviço com profissional e horários disponíveis.';end if;
  update public.guia_onboarding_leads set dados=jsonb_set(dados,'{implantacao_iniciar_parcial}','true'::jsonb) where id=l.id;
 else raise exception 'Ação inválida.';end if;
 if tipo_<>'iniciar' then perform public.implantacao_v1_importar(salao_,o);end if;
 perform public.teste_relogio(salao_);
 return public.implantacao_v1_estado_interno(salao_);
end $$;
revoke all on function public.implantacao_v1_completar(uuid,text,text,jsonb) from public,anon;
grant execute on function public.implantacao_v1_completar(uuid,text,text,jsonb) to authenticated;

-- A página pública recebe apenas o necessário para criar a senha.
create or replace function public.implantacao_v1_previa(token_ text) returns jsonb language sql stable security definer set search_path=public as $$
 select coalesce((select jsonb_build_object('ok',true,'nome',l.dados->>'nome','responsavel',l.dados->>'responsavel_nome','email',l.dados->>'email') from public.guia_onboarding_leads l where l.token=token_ and not l.teste and l.estado='enviado' and l.token_expira>now() and l.dados->>'implantacao_v1'='true' and l.dados->>'operacao_confirmada'='true' and not coalesce((l.dados->>'lembrete_optout')::boolean,false)),jsonb_build_object('ok',false))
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
 update public.profiles set phone=d->>'telefone_salao' where id=u; s:=(public.abrir_negocio_interno(u,'salao',d->>'nome',e->>'cidade')->>'salao_id')::uuid;
 quant:=coalesce(nullif(o->>'quantidade','')::integer,1);
 perform public.onboarding_salvar_interno(s,jsonb_build_object('name',d->>'nome','nome_fantasia',d->>'nome','documento_tipo',case when nullif(d->>'cnpj','') is null then 'cpf' else 'cnpj' end,'cnpj',d->>'cnpj','responsavel_cpf',d->>'cpf','razao_social',d->>'razao_social','responsavel_nome',d->>'responsavel_nome','responsavel_nascimento',d->>'responsavel_nascimento','email',mail,'whatsapp',d->>'telefone_salao','address',coalesce(nullif(concat_ws(', ',nullif(e->>'logradouro',''),nullif(e->>'numero',''),nullif(e->>'complemento','')),''),e->>'texto'),'city',e->>'cidade','bairro',e->>'bairro','uf',e->>'uf','cep',e->>'cep','endereco_fiscal',jsonb_build_object('address',coalesce(nullif(concat_ws(', ',nullif(f->>'logradouro',''),nullif(f->>'numero','')),''),f->>'texto'),'city',f->>'cidade','bairro',f->>'bairro','uf',f->>'uf','cep',f->>'cep'),'equipe_prevista',quant),3);
 -- Vincular a ficha primeiro: a prontidão do teste já enxerga esta implantação.
 update public.guia_onboarding_leads set estado='concluido',salao_id=s,concluido_em=now(),atualizada_em=now() where id=l.id;
 if jsonb_array_length(coalesce(o->'horarios','[]'::jsonb))=7 then perform public.onboarding_horarios(s,o->'horarios');end if;
 perform public.implantacao_v1_importar(s,o);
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
 or (h->>'open'='true' and (h->>'start_time')::time >= (h->>'end_time')::time)) or not exists(select 1 from jsonb_array_elements(valores_->'horarios') h where h->>'open'='true') then raise exception 'Confira os horários de atendimento.';end if;
    item:=item||jsonb_build_object('horarios',valores_->'horarios');
   end if;
   if valores_?'servicos' then
    if jsonb_typeof(valores_->'servicos') is distinct from 'array' or exists(select 1 from jsonb_array_elements_text(valores_->'servicos') v where not exists(select 1 from public.services s where s.salon_id=salao_ and s.active and s.name=v) and not exists(select 1 from jsonb_array_elements(coalesce(o->'servicos','[]'::jsonb)) sv where sv->>'nome'=v)) then raise exception 'Confira os serviços selecionados.';end if;
    item:=item||jsonb_build_object('servicos',valores_->'servicos');
   end if;
  end if;
  o:=jsonb_set(o,array[campo,idx::text],item);
  update public.guia_onboarding_leads set dados=jsonb_set(dados,'{operacao_v1}',o) where id=l.id;
 elsif tipo_='atualizar' then null;
 elsif tipo_='iniciar' then
  e:=public.implantacao_v1_estado_interno(salao_);
  if not coalesce((e->>'agenda_utilizavel')::boolean,false) then raise exception 'Primeiro conclua pelo menos um serviço com profissional e horários disponíveis.';end if;
  update public.guia_onboarding_leads set dados=jsonb_set(dados,'{implantacao_iniciar_parcial}','true'::jsonb) where id=l.id;
 else raise exception 'Ação inválida.';end if;
 if tipo_<>'iniciar' then perform public.implantacao_v1_importar(salao_,o);end if;
 perform public.teste_relogio(salao_);
 return public.implantacao_v1_estado_interno(salao_);
end $$;
revoke all on function public.implantacao_v1_completar(uuid,text,text,jsonb) from public,anon;
grant execute on function public.implantacao_v1_completar(uuid,text,text,jsonb) to authenticated;

-- A página pública recebe apenas o necessário para criar a senha.
create or replace function public.implantacao_v1_previa(token_ text) returns jsonb language sql stable security definer set search_path=public as $$
 select coalesce((select jsonb_build_object('ok',true,'nome',l.dados->>'nome','responsavel',l.dados->>'responsavel_nome','email',l.dados->>'email') from public.guia_onboarding_leads l where l.token=token_ and not l.teste and l.estado='enviado' and l.token_expira>now() and l.dados->>'implantacao_v1'='true' and l.dados->>'operacao_confirmada'='true' and not coalesce((l.dados->>'lembrete_optout')::boolean,false)),jsonb_build_object('ok',false))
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
 update public.profiles set phone=d->>'telefone_salao' where id=u; s:=(public.abrir_negocio_interno(u,'salao',d->>'nome',e->>'cidade')->>'salao_id')::uuid;
 quant:=coalesce(nullif(o->>'quantidade','')::integer,1);
 perform public.onboarding_salvar_interno(s,jsonb_build_object('name',d->>'nome','nome_fantasia',d->>'nome','documento_tipo',case when nullif(d->>'cnpj','') is null then 'cpf' else 'cnpj' end,'cnpj',d->>'cnpj','responsavel_cpf',d->>'cpf','razao_social',d->>'razao_social','responsavel_nome',d->>'responsavel_nome','responsavel_nascimento',d->>'responsavel_nascimento','email',mail,'whatsapp',d->>'telefone_salao','address',coalesce(nullif(concat_ws(', ',nullif(e->>'logradouro',''),nullif(e->>'numero',''),nullif(e->>'complemento','')),''),e->>'texto'),'city',e->>'cidade','bairro',e->>'bairro','uf',e->>'uf','cep',e->>'cep','endereco_fiscal',jsonb_build_object('address',coalesce(nullif(concat_ws(', ',nullif(f->>'logradouro',''),nullif(f->>'numero','')),''),f->>'texto'),'city',f->>'cidade','bairro',f->>'bairro','uf',f->>'uf','cep',f->>'cep'),'equipe_prevista',quant),3);
 -- Vincular a ficha primeiro: a prontidão do teste já enxerga esta implantação.
 update public.guia_onboarding_leads set estado='concluido',salao_id=s,concluido_em=now(),atualizada_em=now() where id=l.id;
 if jsonb_array_length(coalesce(o->'horarios','[]'::jsonb))=7 then perform public.onboarding_horarios(s,o->'horarios');end if;
 perform public.implantacao_v1_importar(s,o);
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
