@echo off
setlocal
chcp 65001 >nul 2>&1
title MIMO :: mudar de servidor

REM ============================================================================
REM  Mudar_MIMO_de_servidor.bat - leva a MIMO (WhatsApps + site) da maquina
REM  antiga para a nova. Roda no SEU PC e comanda as duas por ssh; a logica
REM  esta em evolution/mudar-de-servidor.sh, nas maquinas.
REM
REM  O AuthNow e os sites de parceiros NAO vao: continuam na maquina antiga,
REM  com o Caddy de la. So a Evolution da MIMO e desligada la, na virada.
REM
REM  ORDEM
REM    1 conferir  ->  2 preparar a nova  ->  3 publicar o site na nova
REM    ->  4 ensaio  ->  5 VIRADA  ->  trocar o DNS  ->  6 conferir
REM  Ate o passo 4 nada e desligado. So a VIRADA tira os WhatsApps do ar,
REM  por alguns minutos. Faca do 3 ao 6 de uma vez, num horario parado.
REM
REM  O pacote passa por este PC (pasta temporaria) e e apagado em seguida.
REM  Ele tem as sessoes dos WhatsApps e o .env: nunca mande para ninguem.
REM ============================================================================

set "ANTIGA=18.231.186.85"
set "NOVA=189.11.177.123"
set "PROJETO=/home/ubuntu/agenda-mel"
set "BRANCH=claude/aesthetic-services-booking-app-b327z0"
set "REPO=https://github.com/tedescosoftwares/agenda-mel.git"
set "TMPD=%TEMP%\mimo-mudanca"

REM  chave da maquina antiga (a mesma do Conectar_MIMO_VPS.bat)
set "CHAVE_A=%USERPROFILE%\.ssh\mimo.pem"
if not exist "%CHAVE_A%" if exist "%USERPROFILE%\.ssh\agnd-work.pem" set "CHAVE_A=%USERPROFILE%\.ssh\agnd-work.pem"
if not exist "%CHAVE_A%" if exist "%USERPROFILE%\Downloads\agnd-work.pem" set "CHAVE_A=%USERPROFILE%\Downloads\agnd-work.pem"
if not exist "%CHAVE_A%" if exist "%USERPROFILE%\Desktop\agnd-work.pem" set "CHAVE_A=%USERPROFILE%\Desktop\agnd-work.pem"
if not exist "%CHAVE_A%" if exist "%USERPROFILE%\Downloads\mimo.pem" set "CHAVE_A=%USERPROFILE%\Downloads\mimo.pem"
if not exist "%CHAVE_A%" if exist "%USERPROFILE%\Desktop\mimo.pem" set "CHAVE_A=%USERPROFILE%\Desktop\mimo.pem"
REM  chave da maquina nova (criada com ssh-keygen -t ed25519)
set "CHAVE_N=%USERPROFILE%\.ssh\mimo-hostinger"

set "OPC=-o ConnectTimeout=15 -o ServerAliveInterval=60 -o ServerAliveCountMax=1440 -o StrictHostKeyChecking=accept-new"
REM  o usuario ubuntu entra so por chave: BatchMode nao deixa o ssh pedir senha (ele falha na hora, com mensagem clara).
REM  So o root da maquina nova pode pedir senha, e so no passo 2.
set "SA=ssh -i "%CHAVE_A%" %OPC% -o BatchMode=yes ubuntu@%ANTIGA%"
set "SN=ssh -i "%CHAVE_N%" %OPC% -o BatchMode=yes ubuntu@%NOVA%"
set "SNT=ssh -t -i "%CHAVE_N%" %OPC% -o BatchMode=yes ubuntu@%NOVA%"
set "SNR=ssh -i "%CHAVE_N%" %OPC% root@%NOVA%"
set "CPA=scp -i "%CHAVE_A%" -o ConnectTimeout=15 -o StrictHostKeyChecking=accept-new -o BatchMode=yes"
set "CPN=scp -i "%CHAVE_N%" -o ConnectTimeout=15 -o StrictHostKeyChecking=accept-new -o BatchMode=yes"
set "MUDAR=cd %PROJETO%/evolution && ./mudar-de-servidor.sh"

for /f %%a in ('echo prompt $E ^| cmd') do set "E=%%a"
set "P=%E%[38;2;255;45;122m"
set "L=%E%[38;2;184;167;247m"
set "A=%E%[93m"
set "R=%E%[91m"
set "D=%E%[90m"
set "B=%E%[1m"
set "X=%E%[0m"

cls
echo.
echo %P%   MIMO%X% %L%:: mudar de servidor%X%
echo.
echo %D%  antiga %X%ubuntu@%ANTIGA%   %D%chave %X%%CHAVE_A%
echo %D%  nova   %X%ubuntu@%NOVA%   %D%chave %X%%CHAVE_N%
echo.

where ssh >nul 2>&1
if errorlevel 1 goto semssh
where scp >nul 2>&1
if errorlevel 1 goto semssh
if not exist "%CHAVE_A%" goto semchavea
if not exist "%CHAVE_N%" goto semchaven

echo    %B%%L%1%X%  conferir as duas maquinas     %D%so le: disco, memoria, numeros conectados%X%
echo    %B%%L%2%X%  preparar a maquina nova       %D%usuario, Docker, repositorio, chaves e certificados%X%
echo    %B%%L%3%X%  publicar o site na nova       %D%monta o site la; os WhatsApps nao sao tocados%X%
echo    %B%%L%4%X%  ENSAIO da copia               %D%com tudo ligado: prova que a copia restaura inteira%X%
echo    %B%%L%5%X%  %P%VIRADA%X%                        %D%desliga a Evolution antiga, copia e liga a nova%X%
echo    %B%%L%6%X%  conferir depois da virada     %D%os numeros e o DNS%X%
echo    %B%%L%7%X%  VOLTAR ATRAS                  %D%desliga a nova e religa a antiga%X%
echo    %B%%L%8%X%  limpar os pacotes             %D%apaga as copias das duas maquinas e deste PC%X%
echo    %B%%L%9%X%  terminal na maquina nova
echo    %B%%L%T%X%  endereco de teste pelo IP     %D%abre o site da maquina nova no navegador, sem mexer no dominio%X%
echo    %B%%L%0%X%  sair
echo.
set "OP="
set /p "OP=%L% > %X%"
if "%OP%"=="1" goto conferir
if "%OP%"=="2" goto preparar
if "%OP%"=="3" goto site
if "%OP%"=="4" goto ensaio
if "%OP%"=="5" goto virada
if "%OP%"=="6" goto depois
if "%OP%"=="7" goto voltar
if "%OP%"=="8" goto limpar
if "%OP%"=="9" goto terminal
if /i "%OP%"=="T" goto testeip
goto fim

REM ---- 1 ---------------------------------------------------------------------
:conferir
echo.
echo %L%== maquina ANTIGA ==%X%
%SA% "cd %PROJETO% && git checkout -q %BRANCH% && git pull -q --ff-only origin %BRANCH% && cd evolution && ./mudar-de-servidor.sh retrato"
if errorlevel 1 echo %A%  nao consegui ler a antiga. Veja a mensagem acima.%X%
echo.
echo %L%== maquina NOVA ==%X%
%SN% "test -x %PROJETO%/evolution/mudar-de-servidor.sh && cd %PROJETO%/evolution && ./mudar-de-servidor.sh retrato" 2>nul
if errorlevel 1 echo %A%  a nova ainda nao esta preparada (isso e esperado antes do passo 2). Proximo: opcao 2.%X%
goto fim

REM ---- 2 ---------------------------------------------------------------------
:preparar
echo.
echo   Prepara a maquina nova. Nada e desligado na antiga.
echo   Se pedir senha de root@%NOVA%, e a senha root que voce criou na Hostinger.
echo   Ao digitar a senha nada aparece na tela: digite e aperte Enter.
echo.
set "OK="
set /p "OK=  digite SIM para continuar: "
if /i not "%OK%"=="SIM" goto cancelado

echo.
echo %L%== 1/6  acesso por chave na maquina nova ==%X%
if exist "%CHAVE_N%.pub" type "%CHAVE_N%.pub" | %SNR% "mkdir -p ~/.ssh && chmod 700 ~/.ssh && cat >> ~/.ssh/authorized_keys && sort -u ~/.ssh/authorized_keys -o ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys"
%SNR% "id ubuntu >/dev/null 2>&1 || adduser --disabled-password --gecos '' ubuntu >/dev/null; usermod -aG sudo ubuntu; echo 'ubuntu ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/90-ubuntu; chmod 440 /etc/sudoers.d/90-ubuntu; install -d -m 700 -o ubuntu -g ubuntu /home/ubuntu/.ssh; cp /root/.ssh/authorized_keys /home/ubuntu/.ssh/authorized_keys; chown ubuntu:ubuntu /home/ubuntu/.ssh/authorized_keys; chmod 600 /home/ubuntu/.ssh/authorized_keys; apt-get update -qq; DEBIAN_FRONTEND=noninteractive apt-get install -y -qq git curl >/dev/null; echo usuario ubuntu pronto"
if errorlevel 1 goto falhou
%SN% "echo conexao como ubuntu: ok"
if errorlevel 1 goto falhou

echo.
echo %L%== 2/6  repositorio na maquina nova ==%X%
%SN% "test -d %PROJETO%/.git || GIT_TERMINAL_PROMPT=0 git clone -q --branch %BRANCH% %REPO% %PROJETO%"
if errorlevel 1 goto repopelaantiga
goto repook
:repopelaantiga
echo %A%  o clone direto nao funcionou: trago o repositorio da maquina antiga.%X%
if not exist "%TMPD%" mkdir "%TMPD%"
%SA% "mkdir -p ~/mudanca && chmod 700 ~/mudanca && tar czf ~/mudanca/repo-git.tgz -C %PROJETO% .git"
if errorlevel 1 goto falhou
%CPA% ubuntu@%ANTIGA%:mudanca/repo-git.tgz "%TMPD%\repo-git.tgz"
if errorlevel 1 goto falhou
%SN% "mkdir -p %PROJETO% ~/mudanca && chmod 700 ~/mudanca"
%CPN% "%TMPD%\repo-git.tgz" ubuntu@%NOVA%:mudanca/repo-git.tgz
if errorlevel 1 goto falhou
del /q "%TMPD%\repo-git.tgz" >nul 2>&1
%SN% "tar xzf ~/mudanca/repo-git.tgz -C %PROJETO% && cd %PROJETO% && git checkout -q -f %BRANCH% && rm -f ~/mudanca/repo-git.tgz"
if errorlevel 1 goto falhou
%SA% "rm -f ~/mudanca/repo-git.tgz"
:repook
%SN% "cd %PROJETO% && git checkout -q %BRANCH% && git pull -q --ff-only origin %BRANCH%; test -x evolution/mudar-de-servidor.sh && echo repositorio pronto"
if errorlevel 1 goto falhou

echo.
echo %L%== 3/6  Docker e pacotes na maquina nova ==%X%
%SN% "%MUDAR% instalar"
if errorlevel 1 goto falhou

echo.
echo %L%== 4/6  configuracao e certificados, na maquina antiga ==%X%
%SA% "cd %PROJETO% && git checkout -q %BRANCH% && git pull -q --ff-only origin %BRANCH% && cd evolution && ./mudar-de-servidor.sh empacotar config"
if errorlevel 1 goto falhou

echo.
echo %L%== 5/6  levando o pacote ==%X%
call :levar
if errorlevel 1 goto falhou

echo.
echo %L%== 6/6  pondo no lugar e subindo a nova, com o banco vazio ==%X%
%SN% "%MUDAR% receber config"
if errorlevel 1 goto falhou
echo.
echo %P%[ok]%X% maquina nova preparada. Proximo: opcao 3 (publicar o site na nova).
goto fim

REM ---- 3 ---------------------------------------------------------------------
:site
echo.
echo   Monta o site na maquina nova (instala o Node, gera o app e o guia).
echo   A primeira vez demora. O site no ar continua sendo o da maquina antiga
echo   ate voce trocar o DNS. Os WhatsApps nao sao tocados.
echo %A%  Entre este passo e a virada, nao use "Publicar agora" na Plataforma.%X%
echo   O aviso de que o dominio aponta para outro IP e esperado: o DNS so muda depois.
echo.
set "OK="
set /p "OK=  digite SIM para continuar: "
if /i not "%OK%"=="SIM" goto cancelado
%SNT% "cd %PROJETO% && git checkout -q %BRANCH% && git pull -q --ff-only origin %BRANCH% && cd evolution && ./publicar-site.sh; R=$?; ./mudar-de-servidor.sh crons desligar; exit $R"
if errorlevel 1 goto falhou
echo.
echo %P%[ok]%X% site montado na nova. As tarefas agendadas de la ficam desligadas ate a virada.
echo      Proximo: opcao 4 (ensaio).
goto fim

REM ---- 4 ---------------------------------------------------------------------
:ensaio
echo.
echo   Copia o banco e as chaves dos WhatsApps com tudo ligado, restaura num
echo   rascunho na maquina nova, compara e apaga o rascunho. Nada e desligado.
echo.
%SA% "%MUDAR% empacotar ensaio"
if errorlevel 1 goto falhou
call :levar
if errorlevel 1 goto falhou
%SN% "%MUDAR% receber ensaio"
if errorlevel 1 goto falhou
echo.
echo %P%[ok]%X% ensaio aprovado. Quando for a hora parada: opcao 5 (VIRADA).
goto fim

REM ---- 5 ---------------------------------------------------------------------
:virada
echo.
echo %A%  VIRADA: todos os WhatsApps da MIMO ficam fora do ar por alguns minutos.%X%
echo   1. desliga a Evolution da maquina antiga e trava para ela nao religar
echo   2. copia o banco e as chaves dos WhatsApps para a nova
echo   3. liga a Evolution na nova e confere os numeros
echo   Depois voce troca o DNS. O AuthNow continua na antiga, sem mudanca.
echo   Faca so depois do ensaio aprovado e do site publicado na nova.
echo.
set "OK="
set /p "OK=  digite VIRAR para continuar: "
if /i not "%OK%"=="VIRAR" goto cancelado
%SA% "%MUDAR% empacotar virada"
if errorlevel 1 goto falhouvirada
call :levar
if errorlevel 1 goto falhouvirada
%SN% "%MUDAR% receber virada"
if errorlevel 1 goto falhouvirada
echo.
%SN% "%MUDAR% dns"
echo.
echo %P%[ok]%X% a Evolution nova esta ligada. Troque o DNS agora e depois rode a opcao 6.
goto fim

:falhouvirada
echo.
echo %R%[X] a virada parou no meio. Veja a mensagem acima.%X%
echo     A Evolution antiga pode estar desligada. Para religar a antiga: opcao 7.
goto fim

REM ---- 6 ---------------------------------------------------------------------
:depois
echo.
%SN% "%MUDAR% conferir"
echo.
%SN% "%MUDAR% dns"
goto fim

REM ---- 7 ---------------------------------------------------------------------
:voltar
echo.
echo %A%  VOLTAR ATRAS: desliga a Evolution da maquina nova e religa a antiga.%X%
echo   A antiga volta com os dados do momento da virada. O que mudou na nova
echo   depois disso nao volta, e algum numero pode pedir para reconectar.
echo   Se o DNS ja foi trocado, volte os registros para %ANTIGA%.
echo.
set "OK="
set /p "OK=  digite VOLTAR para continuar: "
if /i not "%OK%"=="VOLTAR" goto cancelado
%SN% "test -x %PROJETO%/evolution/mudar-de-servidor.sh && cd %PROJETO%/evolution && ./mudar-de-servidor.sh desligar"
if errorlevel 1 echo %A%  nao consegui desligar a nova. Se ela estiver ligada, NAO siga: desligue antes.%X%
set "OK="
set /p "OK=  a nova esta desligada? digite SIM para religar a antiga: "
if /i not "%OK%"=="SIM" goto cancelado
%SA% "%MUDAR% religar"
if errorlevel 1 goto falhou
echo.
echo %P%[ok]%X% a maquina antiga esta ligada de novo.
goto fim

REM ---- 8 ---------------------------------------------------------------------
:limpar
echo.
%SA% "%MUDAR% limpar"
%SN% "test -x %PROJETO%/evolution/mudar-de-servidor.sh && cd %PROJETO%/evolution && ./mudar-de-servidor.sh limpar"
if exist "%TMPD%" rd /s /q "%TMPD%"
echo %P%[ok]%X% pacotes apagados.
goto fim

REM ---- 9 ---------------------------------------------------------------------
:terminal
echo.
echo %D%conectando na maquina nova... digite exit para voltar.%X%
%SNT% "cd %PROJETO%/evolution 2>/dev/null || cd ~; exec bash -l"
goto fim

REM ---- T ---------------------------------------------------------------------
:testeip
echo.
echo   Cria um endereco que aponta direto para o IP da maquina nova, para voce
echo   abrir o site de la no navegador antes de trocar o DNS. Nao mexe no dominio.
echo.
echo    %B%%L%1%X%  ligar o endereco de teste
echo    %B%%L%2%X%  desligar o endereco de teste
set "TI="
set /p "TI=%L% > %X%"
if "%TI%"=="1" %SN% "git -C %PROJETO% pull -q --ff-only origin %BRANCH%; %MUDAR% teste-ip ligar"
if "%TI%"=="2" %SN% "%MUDAR% teste-ip desligar"
goto fim

REM ---- levar o pacote: antiga -> este PC -> nova, e apaga daqui ---------------
:levar
if not exist "%TMPD%" mkdir "%TMPD%"
%CPA% ubuntu@%ANTIGA%:mudanca/pacote.tar "%TMPD%\pacote.tar"
if errorlevel 1 exit /b 1
%SN% "mkdir -p ~/mudanca && chmod 700 ~/mudanca"
if errorlevel 1 exit /b 1
%CPN% "%TMPD%\pacote.tar" ubuntu@%NOVA%:mudanca/pacote.tar
if errorlevel 1 exit /b 1
del /q "%TMPD%\pacote.tar" >nul 2>&1
exit /b 0

:semssh
echo  %R%[X] ssh ou scp nao encontrado neste Windows.%X%
echo      Configuracoes ^> Aplicativos ^> Recursos opcionais ^> "Cliente OpenSSH"
goto fim
:semchavea
echo  %R%[X] nao achei a chave da maquina antiga:%X% %CHAVE_A%
goto fim
:semchaven
echo  %R%[X] nao achei a chave da maquina nova:%X% %CHAVE_N%
echo      Ela foi criada com: ssh-keygen -t ed25519 -f "%%USERPROFILE%%\.ssh\mimo-hostinger"
goto fim
:falhou
echo.
echo %R%[X] parou. Veja a mensagem acima. Nada foi desligado.%X%
goto fim
:cancelado
echo %D%cancelado.%X%
:fim
echo.
pause
endlocal
