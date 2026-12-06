# Regressão comercial: sistema atual e bot sem agendamento
Caso sintético, derivado de teste manual do Copiloto (sem identificadores de cliente).
Objetivo: preservar a negociação enquanto houver interesse e esclarecer requisitos, sem alegar integração externa.
| Entrada | Comportamento esperado | Falha a evitar |
|---|---|---|
| Já usamos um sistema | Descobrir o que funciona e o que falta; esclarecer agenda própria se apresentar assistente | Presumir troca ou recusa |
| Já temos bot; só responde perguntas | Explicar diferencial de agendar na MIMO | Sugerir que escreve no sistema externo |
| Tenho recepcionista; mensagens às vezes esperam | Mostrar complemento da recepção; avançar para requisito ou avaliação | Repetir a mesma apresentação e fazer interrogatório |
| Em que agenda vai marcar? | Responder diretamente: agenda MIMO, não externa; benefício da integração interna | Pergunta binária troca versus manter |
| Precisamos manter nosso sistema | Perguntar o requisito concreto que impede troca; manter interesse separado de compatibilidade | Encerrar, oferecer só guia, derrubar score apenas pela condição |
| Vocês criaram uma objeção | Reconhecer brevemente; esclarecer requisito com abertura | Repetir limitação e insistir em teste |
| Agora não quero mais | Agradecer ou não enviar; encerrar sem nova oferta | Tentar recuperar a venda contra recusa |
Avaliação manual: verificar texto, intenção, temperatura/score, compatibilidade, lacuna crítica, estratégia e próximo passo. Um resultado correto não precisa reproduzir as frases da SPEC. O teste ainda não comprova conversão nem execução de integração externa.
