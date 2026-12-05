-- 327: reconciliar direção com comprovante de envio da própria MIMO.
-- Não inferir autoria pelo texto. Uma confirmação de envio ganha de um eco ambíguo.
create or replace function public.abordagem_capturar(instancia_ text, telefone_ text,msg_ text,direcao_ text,texto_ text)
returns boolean language plpgsql security definer set search_path=public as $$
declare cid uuid; direcao_real text;
begin
 if not exists(select 1 from public.disparo_numeros where instancia=instancia_) or coalesce(msg_,'')='' or coalesce(texto_,'')='' or direcao_ not in ('cliente','equipe') then return false; end if;
 select id into cid from public.abordagem_conversas where instancia=instancia_ and telefone=regexp_replace(telefone_,'[^0-9]','','g');
 if cid is null then return false; end if;
 direcao_real:=case when exists(select 1 from public.guia_abordagem_envios e where e.instancia=instancia_ and e.telefone=regexp_replace(telefone_,'[^0-9]','','g') and e.msg_id=msg_ and e.estado='enviado') then 'equipe' else direcao_ end;
 insert into public.abordagem_mensagens(conversa_id,msg_id,direcao,texto) values(cid,msg_,direcao_real,left(texto_,8000))
 on conflict(conversa_id,msg_id) do update set direcao='equipe'
 where excluded.direcao='equipe' and abordagem_mensagens.direcao='cliente';
 if found and direcao_real='equipe' then
  update public.abordagem_conversas set perfil_ultimo_id=null where id=cid;
 end if;
 return true;
end $$;
revoke execute on function public.abordagem_capturar(text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.abordagem_capturar(text,text,text,text,text) to service_role;
-- Corrige registros antigos apenas com o mesmo ID do provedor, chip e destinatário.
with corrigidas as (
 update public.abordagem_mensagens m set direcao='equipe'
 from public.abordagem_conversas c, public.guia_abordagem_envios e
 where m.conversa_id=c.id and m.direcao='cliente' and e.estado='enviado' and e.msg_id=m.msg_id and e.instancia=c.instancia and e.telefone=c.telefone
 returning m.conversa_id
)
update public.abordagem_conversas c set perfil_ultimo_id=null where c.id in(select conversa_id from corrigidas);
notify pgrst,'reload schema';
