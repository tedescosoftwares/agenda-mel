-- 345 · Relógio do teste, link de senha protegido, dona sem ficha duplicada, conta pela metade (5.20.1)
--
--   1. Teste grátis de salão vindo da Clara: começa quando a agenda pode receber horário. Antes só começava
--      sem nenhuma pendência ou por decisão da dona; com uma pendência aberta a agenda funcionava sem prazo.
--   2. Link de criar senha (/finalizar-cadastro?c=...):
--      a. no banco fica só o hash (coluna token_hash); a coluna token das fichas de implantação recebe um
--         valor de descarte (ela é obrigatória), que nunca foi enviado a ninguém.
--         Os links já enviados continuam valendo, porque a busca passa a ser pelo hash.
--      b. cada envio gera um link novo, e o anterior deixa de valer.
--      c. o texto guardado da conversa (ficha do onboarding e caixa do Copiloto) troca o link por
--         "[link enviado]", inclusive o que já estava gravado. A equipe e a IA não veem mais o link.
--      O fluxo antigo (/comecar?c=...) continua com o token como estava; só o texto guardado é mascarado.
--   3. Dona que atende: a ficha montada na conversa (nome dela, WhatsApp do salão) é ligada à conta dela
--      antes de dona_atender, que procurava pelo telefone do perfil (o número da conversa) e criava outra.
--   4. Conta pela metade: implantacao_v1_conta_orfa devolve a conta criada para a ficha que ficou sem
--      salão (queda entre criar a conta e finalizar), para a função `acesso` reaproveitar em vez de travar.

alter table public.guia_onboarding_leads add column if not exists token_hash text;
create unique index if not exists guia_onboarding_leads_token_hash on public.guia_onboarding_leads (token_hash) where token_hash is not null;

create or replace function public.implantacao_token_hash(t text)
returns text language sql immutable set search_path = public
as $$ select case when nullif(t,'') is null then null else encode(sha256(convert_to(t,'UTF8')),'hex') end $$;
revoke execute on function public.implantacao_token_hash(text) from public, anon, authenticated;

create or replace function public.mascarar_link_de_acesso(t text)
returns text language sql immutable set search_path = public
as $$ select regexp_replace(t, '((?:finalizar-cadastro|comecar)\?c=)[A-Za-z0-9_-]+', '\1[link enviado]', 'g') $$;
revoke execute on function public.mascarar_link_de_acesso(text) from public, anon, authenticated;

-- o que já está no banco
update public.guia_onboarding_leads
   set token_hash = public.implantacao_token_hash(token), token = replace(gen_random_uuid()::text,'-','')
 where dados->>'implantacao_v1' = 'true' and token_hash is null;
update public.guia_onboarding_leads l
   set mensagens = (select coalesce(jsonb_agg(case when jsonb_typeof(m->'t')='string' then m||jsonb_build_object('t',public.mascarar_link_de_acesso(m->>'t')) else m end order by o),'[]'::jsonb)
                      from jsonb_array_elements(l.mensagens) with ordinality e(m,o))
 where l.mensagens::text ~ '(finalizar-cadastro|comecar)\?c=[A-Za-z0-9_-]{8}';
update public.abordagem_mensagens set texto = public.mascarar_link_de_acesso(texto)
 where texto ~ '(finalizar-cadastro|comecar)\?c=[A-Za-z0-9_-]{8}';

-- cada envio gera um link novo para a implantação; o fluxo antigo segue como era
create or replace function public.guia_onboarding_gerar_link(id_ bigint)
returns text
language plpgsql
security definer set search_path = public
as $$
declare t text; v1 boolean; dias integer := (select link_dias from public.guia_onboarding_config where id=1);
begin
 select coalesce(dados->>'implantacao_v1'='true',false) into v1 from public.guia_onboarding_leads where id=id_ and estado<>'concluido' for update;
 if not found then return null; end if;
 if v1 then
  t := replace(gen_random_uuid()::text,'-','');
  -- a coluna token é obrigatória: recebe um valor de descarte, que nunca saiu do banco e não abre nada
  update public.guia_onboarding_leads set token=replace(gen_random_uuid()::text,'-',''),token_hash=public.implantacao_token_hash(t),token_expira=now()+make_interval(days=>dias),atualizada_em=now() where id=id_;
  return t;
 end if;
 update public.guia_onboarding_leads set token_expira=now()+make_interval(days=>dias),atualizada_em=now() where id=id_ returning token into t;
 return t;
end $$;
revoke execute on function public.guia_onboarding_gerar_link(bigint) from public, anon, authenticated;

-- a função `acesso` lê a ficha pelo link sem conhecer o hash
create or replace function public.implantacao_v1_ficha_do_link(token_ text)
returns jsonb
language sql
stable security definer set search_path = public
as $$
 select (select jsonb_build_object('id',l.id,'telefone',l.telefone,'dados',l.dados,'estado',l.estado,'token_expira',l.token_expira,'teste',l.teste)
           from public.guia_onboarding_leads l where l.token_hash=public.implantacao_token_hash(token_) limit 1)
$$;
revoke execute on function public.implantacao_v1_ficha_do_link(text) from public, anon, authenticated;

create or replace function public.implantacao_v1_conta_orfa(lead_ bigint)
returns uuid
language sql
stable security definer set search_path = public
as $$
 select au.id from auth.users au
  where au.raw_app_meta_data->>'clara_lead_id' = lead_::text
    and not exists (select 1 from public.salons s where s.owner_id = au.id)
    and not exists (select 1 from public.salon_members m where m.user_id = au.id)
    and not exists (select 1 from public.professionals p where p.user_id = au.id)
  order by au.created_at desc limit 1
$$;
revoke execute on function public.implantacao_v1_conta_orfa(bigint) from public, anon, authenticated;
grant execute on function public.implantacao_token_hash(text), public.mascarar_link_de_acesso(text), public.guia_onboarding_gerar_link(bigint), public.implantacao_v1_ficha_do_link(text), public.implantacao_v1_conta_orfa(bigint) to service_role;

CREATE OR REPLACE FUNCTION public.salao_configurado(salao uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare e jsonb;
begin
 e:=public.implantacao_v1_estado_interno(salao);
 if e is null then return exists(select 1 from public.services sv where sv.salon_id=salao and sv.active) and exists(select 1 from public.professionals p where p.salon_id=salao and p.active and coalesce(p.situacao,'ativa') in ('configurada','ativa'));end if;
 -- 345: salão vindo da Clara. O teste começa quando a agenda pode receber horário de verdade (serviço ativo,
 -- profissional com WhatsApp e horário que cabe o serviço). Antes só começava sem nenhum rascunho pendente ou
 -- por decisão da dona: com uma pendência aberta a agenda funcionava sem prazo.
 return coalesce((e->>'agenda_utilizavel')::boolean,false);
end $function$;

CREATE OR REPLACE FUNCTION public.implantacao_v1_previa(token_ text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
 select coalesce((select jsonb_build_object('ok',true,'nome',l.dados->>'nome','responsavel',l.dados->>'responsavel_nome','email',l.dados->>'email') from public.guia_onboarding_leads l where l.token_hash=public.implantacao_token_hash(token_) and not l.teste and l.estado='enviado' and l.token_expira>now() and l.dados->>'implantacao_v1'='true' and l.dados->>'operacao_confirmada'='true' and not coalesce((l.dados->>'lembrete_optout')::boolean,false)),jsonb_build_object('ok',false))
$function$;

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
 insert into public.abordagem_mensagens(conversa_id,msg_id,direcao,texto) values(cid,msg_,direcao_real,left(public.mascarar_link_de_acesso(texto_),8000))
 on conflict(conversa_id,msg_id) do update set direcao='equipe'
 where excluded.direcao='equipe' and abordagem_mensagens.direcao='cliente';
 if found and direcao_real='equipe' then
  update public.abordagem_conversas set perfil_ultimo_id=null where id=cid;
 end if;
 return true;
end $function$;

CREATE OR REPLACE FUNCTION public.guia_onboarding_conversa_salvar(id_ bigint, tel_ text, estado_ text, dados_ jsonb, novas_ jsonb, origem_ text DEFAULT NULL::text, teste_ boolean DEFAULT false)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  n bigint;
  novas jsonb := case when jsonb_typeof(novas_) = 'array' then (select coalesce(jsonb_agg(case when jsonb_typeof(m->'t')='string' then m||jsonb_build_object('t',public.mascarar_link_de_acesso(m->>'t')) else m end order by o),'[]'::jsonb) from jsonb_array_elements(novas_) with ordinality e(m,o)) else '[]'::jsonb end;
begin
  if id_ is null then
    insert into public.guia_onboarding_leads (telefone, chave, origem, estado, dados, mensagens, teste)
    values (left(tel_, 60), public.guia_whats_chave(tel_), coalesce(origem_, 'intencao'), coalesce(estado_, 'confirmando'), coalesce(dados_, '{}'::jsonb), novas, coalesce(teste_, false))
    returning id into n;
    return n;
  end if;
  update public.guia_onboarding_leads c set
    estado = coalesce(estado_, c.estado),
    dados = coalesce(dados_, c.dados),
    mensagens = (select coalesce(jsonb_agg(m order by o), '[]'::jsonb) from (
                   select m, o from jsonb_array_elements(c.mensagens || novas) with ordinality as e(m, o)
                   order by o desc limit 80) t),
    atualizada_em = now()
   where c.id = id_
  returning c.id into n;
  return n;
end $function$;

revoke execute on function public.abordagem_capturar(text,text,text,text,text) from public, anon, authenticated;
revoke execute on function public.guia_onboarding_conversa_salvar(bigint,text,text,jsonb,jsonb,text,boolean) from public, anon, authenticated;
grant execute on function public.abordagem_capturar(text,text,text,text,text), public.guia_onboarding_conversa_salvar(bigint,text,text,jsonb,jsonb,text,boolean) to service_role;
revoke execute on function public.implantacao_v1_finalizar(text,jsonb) from public, anon;
grant execute on function public.implantacao_v1_finalizar(text,jsonb) to authenticated;

-- quem já tem a agenda utilizável e estava esperando: o relógio começa agora
do $$
declare r record;
begin
  for r in select l.salao_id from public.guia_onboarding_leads l
            where l.estado='concluido' and not l.teste and l.dados->>'implantacao_v1'='true' and l.salao_id is not null loop
    -- teste_relogio só carimba o início quando o salão está em teste, sem início marcado e já configurado
    begin perform public.teste_relogio(r.salao_id); exception when others then null; end;
  end loop;
end $$;

do $$ begin raise notice '345: teste começa com agenda utilizável; link de senha só em hash, novo a cada envio e mascarado no histórico; dona sem ficha duplicada; conta órfã recuperável.'; end $$;
