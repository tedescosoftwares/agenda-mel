-- Ensaio somente de leitura; execute depois da migração 330 em ambiente de teste.
do $$
declare t text; r jsonb; normal jsonb; esperado boolean;
begin
 select telefone into t from public.telefones_que_repetem limit 1;
 if t is null then raise notice 'Cadastre um número de teste antes do ensaio'; return; end if;
 r:=public.guia_onboarding_conferir(tel_=>t,documento_=>'69.089.327/0001-88');
 if (r#>>'{documento,em_uso}')::boolean is distinct from false or r#>>'{documento,salao}' is not null then
   raise exception 'CNPJ institucional deve estar disponível sem revelar conta existente';
 end if;
 normal:=public.guia_onboarding_conferir(documento_=>'69089327000188');
 select exists(select 1 from public.salons where regexp_replace(coalesce(cnpj,''),'\D','','g')='69089327000188') into esperado;
 if (normal#>>'{documento,em_uso}')::boolean is distinct from esperado then raise exception 'Consulta normal não pode ganhar exceção de teste';end if;
 raise notice 'OK: exceção institucional restrita ao número de teste';
end $$;
