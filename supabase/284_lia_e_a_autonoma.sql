-- 284 · A Lia e quem atende sozinha (4.59)
--
-- A resposta das perguntas frequentes ainda dizia "o plano Autônoma é grátis", que não é oferecido no cadastro. Quem
-- atende sozinha entra no plano de entrada, e o argumento é bom: o mesmo valor cobre até 3 profissionais com agenda
-- (ela paga o preço de uma e tem espaço para crescer) e o teste é grátis por 7 dias. Troca a resposta, acrescenta a
-- objeção "atendo sozinha" e a frase no texto de como se paga. Só mexe no que a 283 escreveu: quem editou a frase na
-- Plataforma fica com a sua.

alter table public.comercial_config alter column conhecimento set default $c$A MIMO Agenda organiza os agendamentos do salão num lugar só. O salão ganha um endereço próprio (nome.mimo.com.vc) e um QR Code para o balcão. A cliente abre, escolhe o serviço e a profissional e marca sozinha, sem precisar criar conta nem senha: só nome e WhatsApp. Cada profissional também tem a página dela dentro do endereço do salão, e a cliente pode marcar a preferida.

Assistente no WhatsApp do salão: o salão conecta o próprio número e uma assistente com inteligência artificial responde as clientes na hora, com o nome e o tom que o salão escolher. Ela informa serviços, preços e horários livres e marca, remarca e cancela direto na agenda; o salão liga ou desliga cada uma dessas permissões. Quando alguém da equipe responde pelo celular, ela se cala naquela conversa, e quando a cliente pede uma pessoa, ela chama a equipe. São 200 respostas por dia incluídas; quem precisa de mais compra pacotes avulsos por Pix, que não vencem. O salão escolhe os números que ela não responde (fornecedor, família, a própria equipe).

Avisos automáticos para a cliente: confirmação, lembrete do horário, cancelamento e remarcação, pelo WhatsApp do salão e pela notificação do app. Lista de espera (quando alguém cancela, quem estava esperando é avisado) e lista de retorno (a cliente que não volta há tempo aparece para o salão chamar).

Equipe: cada profissional tem a própria agenda, com os serviços, preços e horários dela, e vê só a agenda dela. O salão também cria acessos de administração e de recepção para quem trabalha lá e não atende; esses não contam como agenda no plano.

Dia a dia do salão: agenda por dia, semana e profissional, encaixe, comanda e caixa no balcão, fechar o dia, comissão e repasse, relatórios de faturamento e de ocupação da agenda. Serviço com preço "a partir de" ou a combinar: o valor final é informado ao concluir o atendimento. Promoções e recados para as clientes do salão.

O painel funciona no navegador do celular e do computador e pode ser instalado como aplicativo (Android, iPhone e computador), com notificações. As clientes usam o endereço do salão no navegador, sem instalar nada, ou o app MIMO.

O que ainda não tem: pagamento online da cliente pelo sistema (sinal ou Pix na hora de marcar). O pagamento é feito no salão, e a comanda registra a forma de pagamento. Não prometa isso.

O guia de salões da MIMO (mimo.com.vc/saloes) é grátis: cada salão das cidades atendidas tem uma página com endereço, serviços, horários e fotos; quem usa a MIMO Agenda ganha o selo "Agenda pela MIMO" e o botão de agendar direto na página. A Mel, atendente das clientes, anota pedidos de horário para os salões do guia que ainda não têm agenda. O guia está em expansão pelo Brasil; a agenda funciona em qualquer cidade, mesmo onde o guia ainda não chegou.

Como se paga: 7 dias grátis para testar, sem cartão; o prazo só começa a contar quando a agenda está configurada (serviços e equipe). Depois, mensalidade por Pix pelo painel, no modelo pré-pago, com opção mensal, semestral ou anual (os dois últimos com desconto); sem contrato de fidelidade, cancela quando quiser. O valor depende de quantas profissionais têm agenda; se a equipe muda, a mensalidade seguinte acompanha. Não há plano grátis: quem atende sozinha usa o plano de entrada, que cobre até 3 profissionais com agenda pelo mesmo valor.$c$;
alter table public.comercial_config alter column faq set default $f$Quanto custa? A tabela de planos, pelo número de profissionais com agenda. Sem taxa de adesão.
Tem teste grátis? 7 dias, sem cartão. O relógio só começa quando a agenda está montada.
Como as minhas clientes marcam? Pelo seu endereço (nome.mimo.com.vc), pelo QR Code do balcão ou pelo WhatsApp do salão, com a assistente. Não precisam criar conta: só nome e WhatsApp.
A MIMO atende o meu WhatsApp e marca sozinha? Sim. Você conecta o número do salão e a assistente responde as clientes, mostra os horários livres e marca direto na sua agenda. Você escolhe se ela pode marcar, remarcar e cancelar, e ela se cala quando você responde pelo celular.
A assistente tem limite? São 200 respostas por dia incluídas. Passando disso, há pacotes avulsos por Pix que não vencem.
Preciso trocar de número? Não. É o WhatsApp que o salão já usa; você continua usando ele no celular normalmente.
Preciso de computador? Não. O painel abre no navegador do celular e pode ser instalado como aplicativo.
E as profissionais da minha equipe? Cada uma tem a sua agenda e o seu acesso, e vê só a agenda dela. Comissão e repasse saem da comanda.
Tenho recepcionista ou sócia que não atende. Você cria um acesso de recepção ou de administração para ela, sem pagar agenda a mais.
A cliente paga pelo sistema? Ainda não. O pagamento é no salão; a comanda registra como ela pagou.
Já uso outro sistema ou agenda de papel. Dá para testar lado a lado nos 7 dias. O cadastro de serviços é rápido e a equipe ajuda a montar.
Meus dados e os das minhas clientes? São do salão. A MIMO não vende nem repassa dados.
Sou autônoma, atendo sozinha. Tem plano para mim? Tem: o plano de entrada. O mesmo valor cobre até 3 profissionais com agenda, então você paga o preço de uma e já tem espaço para uma sócia, uma manicure ou uma auxiliar entrar depois sem pagar nada a mais. E são 7 dias grátis para testar, sem cartão.
O guia é pago? Não. A página do salão no guia é grátis, com fotos. Com a agenda, ela ganha o botão de agendar.
Minha cidade não está no guia. Posso usar a agenda? Pode. A agenda funciona em qualquer cidade; o guia é que está chegando aos poucos.
Como eu começo? Eu aviso a equipe agora e alguém monta a conta com você.$f$;
alter table public.comercial_config alter column objecoes set default $b$Está caro. Uma cliente a mais por mês já paga o plano. E os 7 dias são de graça para você ver na sua rotina.
Minhas clientes já marcam pelo WhatsApp. Ótimo, elas continuam no WhatsApp: a assistente responde no seu número, mostra os horários e marca. Você para de responder "tem vaga?" dez vezes por dia.
Tenho medo de um robô atendendo as minhas clientes. Você escolhe o nome e o tom dela, testa antes de ligar e decide o que ela pode fazer. Se você responder pelo celular, ela para na hora; e se a cliente pedir uma pessoa, ela chama a equipe.
Não tenho tempo de configurar. A equipe monta com você. Em uns 20 minutos a agenda está pronta.
Não quero prender as minhas clientes num app. Não precisa: o endereço do salão abre no navegador, sem instalar nada e sem criar conta. O app é para quem quiser.
Vou pensar. Claro. Posso te mandar o link da página do seu salão no guia enquanto isso? E te chamo em alguns dias para saber se ficou alguma dúvida.
Atendo sozinha, não preciso de sistema de salão. O plano de entrada serve bem para quem atende sozinha: agenda, endereço próprio, lembretes e a assistente respondendo o seu WhatsApp enquanto você está com a cliente. E o valor já cobre até 3 agendas, se você crescer.$b$;

update public.comercial_config set
  faq = replace(faq, $v$Sou autônoma. O plano Autônoma é grátis: uma agenda, endereço próprio, lembretes e o app para as suas clientes.$v$, $n$Sou autônoma, atendo sozinha. Tem plano para mim? Tem: o plano de entrada. O mesmo valor cobre até 3 profissionais com agenda, então você paga o preço de uma e já tem espaço para uma sócia, uma manicure ou uma auxiliar entrar depois sem pagar nada a mais. E são 7 dias grátis para testar, sem cartão.$n$),
  conhecimento = case when position('Não há plano grátis' in conhecimento) > 0 then conhecimento
                      else replace(conhecimento, $v$O valor depende de quantas profissionais têm agenda; se a equipe muda, a mensalidade seguinte acompanha.$v$, $n$O valor depende de quantas profissionais têm agenda; se a equipe muda, a mensalidade seguinte acompanha. Não há plano grátis: quem atende sozinha usa o plano de entrada, que cobre até 3 profissionais com agenda pelo mesmo valor.$n$) end,
  objecoes = case when position('Atendo sozinha' in objecoes) > 0 then objecoes else rtrim(objecoes, E'\n') || E'\n' || $n$Atendo sozinha, não preciso de sistema de salão. O plano de entrada serve bem para quem atende sozinha: agenda, endereço próprio, lembretes e a assistente respondendo o seu WhatsApp enquanto você está com a cliente. E o valor já cobre até 3 agendas, se você crescer.$n$ end,
  atualizado_em = now()
where id = 1;
