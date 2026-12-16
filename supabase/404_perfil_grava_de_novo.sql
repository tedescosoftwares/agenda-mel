-- 404: a cliente volta a conseguir gravar o próprio perfil (CPF do Pix, nascimento, foto, lembretes, avisos por e-mail).
--
-- O erro na tela: "permission denied for function telefone_chave", ao informar o CPF para pagar o sinal.
--
-- Por quê: profiles.phone_chave é uma coluna calculada por telefone_chave(phone) (067), e a 042 tirou de quem está
-- logada a permissão de executar essa função. Enquanto a tabela não tinha gatilho de "antes de atualizar", o Postgres
-- só recalculava a coluna quando o telefone mudava, e ninguém esbarrava nisso. A 296 criou o gatilho aa_perfil_de_teste
-- (antes de inserir ou de atualizar o telefone): com QUALQUER gatilho desse tipo na tabela, o Postgres recalcula as
-- colunas calculadas em TODA atualização, com a permissão de quem atualiza. Desde então, toda gravação direta do
-- perfil por quem está logada falha: o CPF (ClientePagamento), o nascimento, a foto e os lembretes (ClientePerfil), os
-- avisos por e-mail (AvisosPorEmail). O que passa por função do banco (nome, telefone) não era afetado.
--
-- O conserto: devolver a execução. telefone_chave só normaliza um telefone escrito (tira símbolos, ajusta o 9 da
-- Argentina e o 1 do México); não lê tabela nenhuma, então não expõe dado de ninguém.
grant execute on function public.telefone_chave(text) to authenticated, service_role;

do $$ begin raise notice '404: quem está logada volta a gravar o próprio perfil (telefone_chave liberada para a coluna calculada).'; end $$;
