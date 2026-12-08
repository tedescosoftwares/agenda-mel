-- 350 · Clara: mensagens em sequência são lidas juntas.
-- A dona costuma responder em duas ou três mensagens curtas ("Aim", "Sim"; "Não é salão", "151"). Cada uma era
-- atendida sozinha, e saíam duas respostas que se contradiziam (uma perguntando de novo, outra já na etapa seguinte).
-- Agora a função que entrega a vez para a Clara junta tudo o que chegou e ainda não foi atendido; a função de
-- implantação espera alguns segundos antes de pegar a vez, para dar tempo de a segunda mensagem chegar.

CREATE OR REPLACE FUNCTION public.implantacao_pegar(instancia_ text, tel_ text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c public.abordagem_conversas; l public.guia_onboarding_leads; vez uuid; texto_ text; ultimo_ bigint;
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
 -- 350: todas as mensagens da cliente ainda não atendidas viram uma leitura só (até 8, na ordem em que chegaram)
 select string_agg(x.texto, E'\n' order by x.id), max(x.id) into texto_, ultimo_
   from (select id, texto from public.abordagem_mensagens where conversa_id=c.id and id>c.implantacao_ultimo and direcao='cliente' order by id limit 8) x;
 if ultimo_ is null then return null;end if;
 vez:=gen_random_uuid();
 update public.abordagem_conversas set implantacao_lease=vez,implantacao_desde=now(),implantacao_ultimo=ultimo_ where id=c.id;
 return jsonb_build_object('id',c.id,'lead',l.id,'vez',vez,'telefone',c.telefone,'texto',left(texto_,8000),'msg_id',ultimo_,'videos',c.implantacao_videos);
end $function$;

-- cenário do laboratório que refaz, com dados fictícios, a conversa em que a Clara parou no nome do salão (08/12)
insert into public.abordagem_cenarios (nome, tipo, descricao, roteiro, padrao) values
 ('Cadastro com respostas picadas','clara','Sou Marina, respondo pelo salão Studio Azul, não tenho CNPJ, estou com pouco tempo e respondo em mensagens curtas, às vezes com erro de digitação.',
  '["não tenho","529.982.247-25","11740000","159","151","não, é o número","151","Rua das Acácias 151","Aim","Sim","Studio Azul","Precisa mais de algo pq tô sem tempo","Isso mesmo studio azul","Continuar"]'::jsonb, true)
on conflict (tipo, lower(btrim(nome))) do nothing;

do $$ begin raise notice '350: implantacao_pegar junta as mensagens pendentes da cliente.'; end $$;
