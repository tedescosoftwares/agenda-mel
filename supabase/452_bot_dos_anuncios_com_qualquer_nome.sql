-- 452: a orientação do bot dos anúncios serve para qualquer nome.
--
-- O texto padrão da 446 dizia "Você é a {nome}, assistente virtual" e "diga ... que é uma assistente virtual". Com um
-- nome como Arthur, a IA se apresentava no feminino. As duas frases ficam neutras. Só mexe nessas duas frases, se
-- ainda estiverem lá: o que a equipe já reescreveu na orientação não é tocado.
update public.anuncios_bot_config
   set orientacao = replace(replace(orientacao,
         'Você é a {nome}, assistente virtual que atende pelo WhatsApp quem tocou', 'Você é {nome} e faz o atendimento virtual, pelo WhatsApp, de quem tocou'),
         'diga o seu nome e que é uma assistente virtual, e já responda', 'diga o seu nome e que este é um atendimento virtual, e já responda'),
       atualizado_em = now()
 where id = 1 and (orientacao like '%Você é a {nome}, assistente virtual que atende pelo WhatsApp quem tocou%' or orientacao like '%diga o seu nome e que é uma assistente virtual, e já responda%');
