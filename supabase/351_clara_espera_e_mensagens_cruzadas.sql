-- 351 · Clara à prova de quem atropela a conversa.
-- Numa implantação real (08/12) a dona respondia enquanto a Clara ainda mandava a resposta anterior. Dois defeitos:
--   1. a Clara respondia antes de a dona terminar de escrever (três mensagens curtas viravam três respostas);
--   2. uma mensagem escrita ANTES de a pergunta chegar era lida como resposta a ela: "Tá ótimo" (sobre os tempos)
--      virou "pode deixar o Diagnóstico sem valor", pergunta que a dona nem tinha visto.
-- Aqui: (a) implantacao_espera diz se ainda vale aguardar (ela está digitando ou acabou de mandar algo);
--       (b) implantacao_pegar avisa quando as mensagens pendentes cruzaram com a última mensagem enviada a ela.

-- (a) ainda vale esperar? Só leitura; a função de borda pergunta algumas vezes antes de pegar a vez.
create or replace function public.implantacao_espera(instancia_ text, tel_ text)
 returns boolean language sql stable security definer set search_path to 'public' as $function$
 select coalesce((
  select coalesce(c.digitando_em>now()-interval '8 seconds',false)
      or exists(select 1 from public.abordagem_mensagens m where m.conversa_id=c.id and m.direcao='cliente' and m.id>c.implantacao_ultimo and m.em>now()-interval '3 seconds')
    from public.abordagem_conversas c
   where c.instancia=instancia_ and public.guia_whats_chave(c.telefone)=public.guia_whats_chave(tel_) and c.arquivada_em is null and c.implantacao_estado='ativa'
   order by c.id limit 1),false)
$function$;
revoke execute on function public.implantacao_espera(text,text) from public, anon, authenticated;
grant execute on function public.implantacao_espera(text,text) to service_role;

-- (b) a vez da Clara, agora com o aviso de mensagens cruzadas
CREATE OR REPLACE FUNCTION public.implantacao_pegar(instancia_ text, tel_ text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c public.abordagem_conversas; l public.guia_onboarding_leads; vez uuid; texto_ text; ultimo_ bigint; total_ int; cruz_ int; enviada_ timestamptz;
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
 -- 351: a última mensagem que saiu para ela. O que a dona escreveu antes disso (ou até 2 s depois: ninguém lê e
 -- responde nesse tempo) foi escrito sem ter lido essa mensagem.
 select max(em) into enviada_ from public.abordagem_mensagens where conversa_id=c.id and direcao='equipe';
 -- 350: todas as mensagens da cliente ainda não atendidas viram uma leitura só (até 8, na ordem em que chegaram)
 select string_agg(x.texto, E'\n' order by x.id), max(x.id), count(*), count(*) filter (where enviada_ is not null and x.em<enviada_+interval '2 seconds')
   into texto_, ultimo_, total_, cruz_
   from (select id, texto, em from public.abordagem_mensagens where conversa_id=c.id and id>c.implantacao_ultimo and direcao='cliente' order by id limit 8) x;
 if ultimo_ is null then return null;end if;
 vez:=gen_random_uuid();
 update public.abordagem_conversas set implantacao_lease=vez,implantacao_desde=now(),implantacao_ultimo=ultimo_ where id=c.id;
 return jsonb_build_object('id',c.id,'lead',l.id,'vez',vez,'telefone',c.telefone,'texto',left(texto_,8000),'msg_id',ultimo_,'videos',c.implantacao_videos,
  'cruzou',case when cruz_=0 then null when cruz_=total_ then 'tudo' else 'parte' end);
end $function$;

-- cenário do laboratório: a dona que responde por cima (dados fictícios)
insert into public.abordagem_cenarios (nome, tipo, descricao, roteiro, padrao) values
 ('Cliente que atropela a conversa','clara','Sou Bruna, do Espaço Bruna, atendo sozinha. Respondo muito rápido, em mensagens picadas, e muitas vezes escrevo antes de ler a última pergunta.',
  '["não tenho","529.982.247-25","11740000","20","sim","sim","Espaço Bruna","sim","Bruna Lima Souza","ok","10/05/1990","bruna@exemplo.com","sim","sim","Escova 50 reais","45 min","Tá ótimo","sim"]'::jsonb, true)
on conflict (tipo, lower(btrim(nome))) do nothing;

do $$ begin raise notice '351: a Clara espera quem está digitando e reconhece mensagens cruzadas.'; end $$;
