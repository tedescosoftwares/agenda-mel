-- 338: alinha a inteligência comercial à implantação V1 e evita a segunda pergunta de entrada.
create or replace function public.implantacao_iniciar(id_ uuid, ultimo_ bigint, autor_ uuid, intro_ text, sugestoes_ jsonb)
returns bigint language plpgsql security definer set search_path=public as $$
declare c public.abordagem_conversas; n bigint; k text; nome_salao text;
begin
 select * into c from public.abordagem_conversas where id=id_ for update;
 if not found or c.arquivada_em is not null or c.implantacao_estado<>'comercial' or c.implantacao_lead is not null then raise exception 'Conversa já encaminhada ou indisponível.'; end if;
 if ultimo_ is null or ultimo_ is distinct from (select max(id) from public.abordagem_mensagens where conversa_id=id_) then raise exception 'A conversa mudou. Revise antes de ativar.'; end if;
 k:=public.guia_whats_chave(c.telefone);
 if k is null then raise exception 'Telefone inválido.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(k,328));
 if not exists(select 1 from public.disparo_numeros where instancia=c.instancia) or exists(select 1 from public.guia_whats_saidas where chave=k) then raise exception 'Contato bloqueado ou chip indisponível.'; end if;
 if coalesce((public.guia_onboarding_conferir(tel_=>c.telefone)#>>'{numero,em_uso}')::boolean,false) then raise exception 'Este número já tem conta na MIMO. Encaminhe ao suporte.'; end if;
 -- Números de teste podem ter outra ficha em outro chip; esta fica isolada pelo ID da conversa.
 if not public.telefone_e_de_teste(c.telefone) and exists(select 1 from public.guia_onboarding_leads l where l.chave=k and not l.teste and l.estado not in ('encerrada','concluido') and (l.atualizada_em>now()-interval '48 hours' or exists(select 1 from public.abordagem_conversas a where a.implantacao_lead=l.id))) then raise exception 'Já há um cadastro em andamento para este número. Não duplique.'; end if;
 select nome into nome_salao from public.guia_lugares where id=c.lugar_id;
 insert into public.guia_onboarding_leads(telefone,chave,origem,estado,dados,mensagens,teste)
 values(c.telefone,k,'dona','coletando',jsonb_build_object('implantacao_v1',true,'tipo','salao','passo','documento','perguntado',jsonb_build_array('documento'),'implantacao_instancia',c.instancia,'ultimo_contato_em',now(),'implantacao_contexto',left(coalesce(c.perfil_comercial->>'resumo',''),2400),'implantacao_sugestoes',coalesce(sugestoes_,'{}'::jsonb),'nome_fantasia',left(coalesce(nome_salao,''),80)),jsonb_build_array(jsonb_build_object('q','mel','t',left(intro_,1000),'em',now())),false) returning id into n;
 update public.abordagem_conversas set implantacao_estado='iniciando',implantacao_lead=n,implantacao_ultimo=ultimo_,implantacao_autor=autor_,implantacao_desde=now(),implantacao_erro=null where id=id_;
 return n;
end $$;

update public.abordagem_conhecimento set resposta='A adesão pode ser realizada no mesmo WhatsApp com Clara, assistente de implantação, após aceite da cliente e confirmação da equipe no Copiloto. Clara recebe as informações comerciais já fornecidas e coleta os dados obrigatórios, serviços, preços, duração, profissionais, vínculos e horários. A cliente pode deixar as configurações opcionais para o painel. Ao final recebe link seguro de criação de senha e confirmação de e-mail. O site é alternativa, não obrigatório. Não pedir senha nem documentos na prospecção; não afirmar transferência executada antes da confirmação.',estado='confirmado',fonte='Fluxo de implantação V1: migrações 335–338, disparo e FinalizarCadastro.jsx',atualizado_em=now() where id='mimo-058';
notify pgrst,'reload schema';
