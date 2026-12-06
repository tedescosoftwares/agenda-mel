-- 330: documento institucional permitido apenas em testes autorizados.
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
    -- Exceção restrita ao CNPJ institucional e ao telefone cadastrado de teste.
    -- A consulta só pode ser feita pela Edge Function, com o remetente real.
    if d = '69089327000188' and public.telefone_e_de_teste(tel_) then
      r := r || jsonb_build_object('documento', jsonb_build_object('em_uso', false, 'tipo', 'cnpj', 'salao', null));
    else
    s := null;
    if length(d) = 14 then
      select sa.name, sa.city into s from public.salons sa where regexp_replace(coalesce(sa.cnpj, ''), '\D', '', 'g') = d limit 1;
    elsif length(d) = 11 then
      select sa.name, sa.city into s from public.salons sa where regexp_replace(coalesce(sa.responsavel_cpf, ''), '\D', '', 'g') = d limit 1;
    end if;
    r := r || jsonb_build_object('documento', jsonb_build_object('em_uso', s.name is not null, 'tipo', case when length(d) = 14 then 'cnpj' when length(d) = 11 then 'cpf' else null end, 'salao', s.name));
    end if;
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
create or replace function public.implantacao_controle(id_ uuid,acao_ text)
returns boolean language plpgsql security definer set search_path=public as $$
declare c public.abordagem_conversas; l public.guia_onboarding_leads;
begin
 select * into c from public.abordagem_conversas where id=id_ for update;
 if not found then return false; end if;
 if acao_='pausar' and c.implantacao_estado='ativa' then
  update public.abordagem_conversas set implantacao_estado='pausada' where id=id_;return true;
 elsif acao_='retomar' and c.implantacao_estado='pausada'
   and (c.implantacao_lease is null or c.implantacao_desde<now()-interval '4 minutes')
   and exists(select 1 from public.disparo_numeros where instancia=c.instancia)
   and not exists(select 1 from public.guia_whats_saidas where chave=public.guia_whats_chave(c.telefone)) then
   select * into l from public.guia_onboarding_leads where id=c.implantacao_lead for update;
   if not found or l.estado='concluido' or l.salao_id is not null then return false; end if;
   if l.estado='encerrada' then
    -- Reabre somente a ficha bloqueada por documento duplicado, antes do link.
    -- Preserva a memória, o tipo do negócio e os dados comerciais.
    if l.dados->>'encerrada_por' is distinct from 'ja_cadastrado'
       or l.dados->>'passo' is distinct from 'documento'
       or l.token_expira is not null then return false; end if;
    -- O operador deve autorizar a retomada; a próxima mensagem traz o documento.
    update public.guia_onboarding_leads set estado='coletando',
     dados=(dados - array['encerrada_por','cnpj','cpf','sem_cnpj','confirmando','erros','erros_cnpj','erros_consulta','sem_avanco']) || jsonb_build_object('passo','documento'),
     atualizada_em=now() where id=l.id;
   end if;
   update public.abordagem_conversas set implantacao_estado='ativa',implantacao_lease=null,implantacao_erro=null,
    implantacao_ultimo=coalesce((select max(id) from public.abordagem_mensagens where conversa_id=id_),c.implantacao_ultimo) where id=id_;
   return true;
 end if;
 return false;
end $$;
revoke execute on function public.implantacao_controle(uuid,text) from public,anon,authenticated;
grant execute on function public.implantacao_controle(uuid,text) to service_role;
notify pgrst,'reload schema';
