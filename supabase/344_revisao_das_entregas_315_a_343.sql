-- 344 · Revisão das entregas 315 a 343 (5.20)
--
-- Correções de defeitos encontrados na revisão de código. Nenhuma tabela nova; só funções recriadas a
-- partir da definição mais recente, com a mudança indicada.
--
--   1. Copiloto: a conversa era achada por igualdade exata de telefone. O WhatsApp entrega muitos números
--      sem o nono dígito (55 31 8765-4321), e a conversa é gravada com ele: a resposta da dona não entrava
--      na caixa, o Copiloto não sugeria nada e a implantação não a via. Agora compara por guia_whats_chave
--      em abordagem_capturar, abordagem_abrir_conversa e implantacao_pegar.
--   2. Push: (a) conta sem ambiente de destino (equipe da Plataforma) recebe em qualquer aparelho, inclusive
--      assinatura antiga sem ambiente; (b) o rastreio de entrega só é criado para a campanha manual da
--      Plataforma (push_plataforma_pro), a única que o histórico lê: aviso comum de cliente não gera linha.
--   3. Retenção: guia_onboarding_contexto volta a apagar fichas de teste com mais de 1 dia e fichas
--      encerradas/concluídas com mais de 180 dias (a 335 tinha tirado o bloco que a 203, 221 e 328 tinham).
--   4. Implantação: se o endereço escolhido na conversa foi tomado antes de a dona criar a senha, o cadastro
--      conclui e isso vira pendência; antes a finalização falhava para sempre.
--   5. Base de conhecimento: o registro mimo-068 dizia "Pro até 10 agendas" (o certo: 3 incluídas, da 4ª à
--      10ª com adicional). Só troca se ninguém editou o texto.

CREATE OR REPLACE FUNCTION public.abordagem_capturar(instancia_ text, telefone_ text, msg_ text, direcao_ text, texto_ text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare cid uuid; direcao_real text;
begin
 if not exists(select 1 from public.disparo_numeros where instancia=instancia_) or coalesce(msg_,'')='' or coalesce(texto_,'')='' or direcao_ not in ('cliente','equipe') then return false; end if;
 -- Serializa captura com reinício; ecos antigos não entram no novo teste.
 select id into cid from public.abordagem_conversas where instancia=instancia_ and public.guia_whats_chave(telefone)=public.guia_whats_chave(telefone_) and arquivada_em is null order by id limit 1 for update;
 if exists(select 1 from public.abordagem_mensagens m join public.abordagem_conversas c on c.id=m.conversa_id where c.instancia=instancia_ and public.guia_whats_chave(c.telefone)=public.guia_whats_chave(telefone_) and c.arquivada_em is not null and m.msg_id=msg_) then return false;end if;
 if cid is null then return false; end if;
 direcao_real:=case when exists(select 1 from public.guia_abordagem_envios e where e.instancia=instancia_ and public.guia_whats_chave(e.telefone)=public.guia_whats_chave(telefone_) and e.msg_id=msg_ and e.estado='enviado') then 'equipe' else direcao_ end;
 insert into public.abordagem_mensagens(conversa_id,msg_id,direcao,texto) values(cid,msg_,direcao_real,left(texto_,8000))
 on conflict(conversa_id,msg_id) do update set direcao='equipe'
 where excluded.direcao='equipe' and abordagem_mensagens.direcao='cliente';
 if found and direcao_real='equipe' then
  update public.abordagem_conversas set perfil_ultimo_id=null where id=cid;
 end if;
 return true;
end $function$;

CREATE OR REPLACE FUNCTION public.abordagem_abrir_conversa(instancia_ text, telefone_ text, lugar_ uuid, para_ text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c public.abordagem_conversas;
begin
 if not exists(select 1 from public.disparo_numeros where instancia=instancia_) then raise exception 'Número não autorizado'; end if;
 -- o mesmo número com e sem o nono dígito é a mesma conversa
 select * into c from public.abordagem_conversas where instancia=instancia_ and public.guia_whats_chave(telefone)=public.guia_whats_chave(telefone_) and arquivada_em is null order by id limit 1;
 if c.id is null then
  insert into public.abordagem_conversas(instancia,telefone,lugar_id,para) values(instancia_,telefone_,lugar_,para_) on conflict(instancia,telefone) where arquivada_em is null do nothing;
  select * into c from public.abordagem_conversas where instancia=instancia_ and public.guia_whats_chave(telefone)=public.guia_whats_chave(telefone_) and arquivada_em is null order by id limit 1;
 end if;
 if c.lugar_id<>lugar_ then raise exception 'Número já vinculado a outro salão na caixa de entrada'; end if;
 return c.id;
end $function$;

CREATE OR REPLACE FUNCTION public.implantacao_pegar(instancia_ text, tel_ text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c public.abordagem_conversas; m public.abordagem_mensagens; l public.guia_onboarding_leads; vez uuid;
begin
 select * into c from public.abordagem_conversas where instancia=instancia_ and public.guia_whats_chave(telefone)=public.guia_whats_chave(tel_) and arquivada_em is null order by id limit 1 for update;
 if not found or c.implantacao_estado<>'ativa' then return null; end if;
 if c.implantacao_lease is not null then
  if c.implantacao_desde<now()-interval '4 minutes' then update public.abordagem_conversas set implantacao_estado='pausada',implantacao_lease=null,implantacao_erro='Execução interrompida; confira a conversa antes de retomar.' where id=c.id; end if;
  return null;
 end if;
 select * into l from public.guia_onboarding_leads where id=c.implantacao_lead;
 if l.id is null or l.estado in ('encerrada','concluido') then update public.abordagem_conversas set implantacao_estado=case when l.estado='concluido' then 'concluida' else 'pausada' end where id=c.id; return null; end if;
 if exists(select 1 from public.guia_whats_saidas where chave=public.guia_whats_chave(c.telefone)) then update public.abordagem_conversas set implantacao_estado='pausada',implantacao_erro='Contato bloqueado.' where id=c.id;return null;end if;
 select * into m from public.abordagem_mensagens where conversa_id=c.id and id>c.implantacao_ultimo and direcao='cliente' order by id limit 1;
 if not found then return null;end if;
 vez:=gen_random_uuid();
 update public.abordagem_conversas set implantacao_lease=vez,implantacao_desde=now(),implantacao_ultimo=m.id where id=c.id;
 return jsonb_build_object('id',c.id,'lead',l.id,'vez',vez,'telefone',c.telefone,'texto',m.texto,'msg_id',m.id,'videos',c.implantacao_videos);
end $function$;

CREATE OR REPLACE FUNCTION public.push_web_elegivel(uid_ uuid, ambiente_ text, cadastrado_ text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when ambiente_ is null then true
    when cadastrado_=ambiente_ then true
    when cadastrado_ is null then not exists (
      select 1 from public.push_subscriptions s where s.user_id=uid_ and s.ambiente=ambiente_
    ) else false end;
$function$;

CREATE OR REPLACE FUNCTION public.push_iniciar_entrega(aviso_ uuid, assinatura_ uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare t uuid;
begin
  insert into public.push_entregas(notification_id,assinatura_id)
  select n.id,s.id from public.notifications n join public.push_subscriptions s on s.user_id=n.user_id
  where n.id=aviso_ and s.id=assinatura_ and n.kind='push_plataforma_pro'
  on conflict(notification_id,assinatura_id) do update set assinatura_id=excluded.assinatura_id
  returning token into t;
  return t;
end $function$;

CREATE OR REPLACE FUNCTION public.guia_onboarding_contexto(tel_ text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare k text:=public.guia_whats_chave(tel_);cv public.guia_onboarding_leads;
begin
 if random()<0.02 then
  delete from public.guia_onboarding_leads where (teste and atualizada_em<now()-interval '1 day') or (estado in ('encerrada','concluido') and atualizada_em<now()-interval '180 days');
 end if;
 select * into cv from public.guia_onboarding_leads l where l.chave=k and not exists(select 1 from public.abordagem_conversas a where a.implantacao_lead=l.id) and l.estado not in ('encerrada','concluido') and (l.atualizada_em>now()-interval '48 hours' or l.dados->>'implantacao_v1'='true') order by l.atualizada_em desc limit 1;
 return jsonb_build_object('config',(select to_jsonb(c)-'atualizado_por' from public.guia_onboarding_config c where c.id=1),'mel',(select jsonb_build_object('ligado',w.ligado,'numero',w.numero,'instancia',w.instancia,'numero_avisos',w.numero_avisos,'sobre_agenda',w.sobre_agenda) from public.guia_whats_config w where w.id=1),'conversa',case when cv.id is null then null else to_jsonb(cv)-'chave' end);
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

-- as recriações mantêm os grants; reafirmo os das internas para o caso de banco instalado por outro caminho
revoke execute on function public.abordagem_capturar(text,text,text,text,text) from public, anon, authenticated;
revoke execute on function public.abordagem_abrir_conversa(text,text,uuid,text) from public, anon, authenticated;
revoke execute on function public.implantacao_pegar(text,text) from public, anon, authenticated;
revoke execute on function public.push_web_elegivel(uuid,text,text) from public, anon, authenticated;
revoke execute on function public.push_iniciar_entrega(uuid,uuid) from public, anon, authenticated;
revoke execute on function public.guia_onboarding_contexto(text) from public, anon, authenticated;
revoke execute on function public.implantacao_v1_finalizar(text,jsonb) from public, anon;
grant execute on function public.abordagem_capturar(text,text,text,text,text), public.abordagem_abrir_conversa(text,text,uuid,text), public.implantacao_pegar(text,text), public.push_web_elegivel(uuid,text,text), public.push_iniciar_entrega(uuid,uuid), public.guia_onboarding_contexto(text) to service_role;
grant execute on function public.implantacao_v1_finalizar(text,jsonb) to authenticated;

update public.abordagem_conhecimento
   set resposta = 'O MIMO Pro inclui até 3 agendas. Da 4ª à 10ª há um adicional por agenda. A partir de 11 agendas o plano é o MIMO Pro+. Os valores vêm sempre da tabela dinâmica de planos; não cite preço de memória.'
 where id = 'mimo-068' and resposta ilike '%até 10 agendas%';

do $$ begin raise notice '344: telefone por chave no Copiloto, push sem ambiente e rastreio só da campanha, retenção das fichas, endereço em uso vira pendência, mimo-068.'; end $$;
