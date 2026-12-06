-- Execute manualmente em ambiente de teste; sempre reverte alterações.
begin;
do $$
declare t text; k text; r jsonb;
begin
 select p.phone into t from public.profiles p where public.telefone_chave(p.phone) is not null and not public.telefone_e_de_teste(p.phone) limit 1;
 if t is null then raise notice 'Sem perfil não-testador para ensaio; ignorado'; return; end if;
 k:=public.telefone_chave(t);
 r:=public.guia_onboarding_conferir(tel_=>t);
 if (r#>>'{numero,em_uso}')::boolean is distinct from true then raise exception 'Conta normal deveria ser detectada';end if;
 insert into public.telefones_que_repetem(chave,telefone,rotulo) values(k,t,'Ensaio temporário 329');
 r:=public.guia_onboarding_conferir(tel_=>t);
 if (r#>>'{numero,em_uso}')::boolean is distinct from false then raise exception 'Número de teste não deveria bloquear onboarding';end if;
 if r#>>'{numero,salao}' is not null then raise exception 'Não revelar dados da conta anterior';end if;
 raise notice 'OK: conta existente normal bloqueada, número cadastrado de teste liberado';
end $$;
rollback;
