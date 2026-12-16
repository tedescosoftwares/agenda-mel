@echo off
setlocal EnableDelayedExpansion
chcp 65001 >nul 2>&1
title MIMO :: VPS (Evolution + site)

REM ============================================================================
REM  Conectar_MIMO_VPS.bat - acesso rapido a VPS do MIMO a partir do Windows
REM
REM  MORA NO REPOSITORIO DE PROPOSITO: sobrevive a formatacao e quem entrar no
REM  time ja acha pronto.
REM
REM  COMO USAR
REM    1. deixe a chave em  %USERPROFILE%\.ssh\mimo-hostinger
REM       (ou troque a linha CHAVE abaixo pelo caminho onde ela esta)
REM    2. de dois cliques neste arquivo
REM
REM  A sessao NAO cai por inatividade: o ssh manda um sinal de vida a cada
REM  60 s, o dia inteiro (ServerAlive*). Fecha quando VOCE fechar.
REM
REM  Se o IP da VPS mudar, troque HOST.
REM ============================================================================

set "HOST=189.11.177.123"
set "USUARIO=ubuntu"
set "CHAVE=%USERPROFILE%\.ssh\mimo-hostinger"
set "PROJETO=/home/ubuntu/agenda-mel"
set "BRANCH=claude/aesthetic-services-booking-app-b327z0"
set "SITE=https://mimo.com.vc"

REM  5.77.1: a MIMO mudou de servidor (da EC2 para a VPS nova). A chave e a criada com
REM  ssh-keygen -t ed25519 -f "%USERPROFILE%\.ssh\mimo-hostinger". As chaves .pem da AWS nao abrem esta maquina;
REM  a EC2 antiga continua no ar so para os outros projetos (AuthNow), com a Evolution da MIMO travada.

REM  manter viva: sinal a cada 60 s, ate 1440 sem resposta = 24 h.
REM  TCPKeepAlive tambem, para o roteador/NAT nao derrubar o socket.
set "SSH=ssh -i "%CHAVE%" -o ServerAliveInterval=60 -o ServerAliveCountMax=1440 -o TCPKeepAlive=yes -o ConnectTimeout=15 -t %USUARIO%@%HOST%"

REM --- caractere de escape, para as cores ANSI do Windows 10+ ---
for /f %%a in ('echo prompt $E ^| cmd') do set "E=%%a"

REM  rosa e ameixa do MIMO, em 24 bits
set "P=%E%[38;2;255;45;122m"
set "L=%E%[38;2;184;167;247m"
set "A=%E%[93m"
set "R=%E%[91m"
set "D=%E%[90m"
set "B=%E%[1m"
set "X=%E%[0m"

color 07
cls
echo.
echo %P%   ███╗   ███╗██╗███╗   ███╗ ██████╗ %X%
echo %P%   ████╗ ████║██║████╗ ████║██╔═══██╗%X%
echo %P%   ██╔████╔██║██║██╔████╔██║██║   ██║%X%
echo %P%   ██║╚██╔╝██║██║██║╚██╔╝██║██║   ██║%X%
echo %P%   ██║ ╚═╝ ██║██║██║ ╚═╝ ██║╚██████╔╝%X%
echo %P%   ╚═╝     ╚═╝╚═╝╚═╝     ╚═╝ ╚═════╝ %X%
echo %L%   ════ beleza na palma da mao ════%X%
echo.
echo %D% ───────────────────────────────────────────────────────────%X%
echo %D%  alvo   %X%%L%%USUARIO%@%HOST%%X%   %D%(Evolution + site)%X%
echo %D%  chave  %X%%CHAVE%
echo %D%  site   %X%%SITE%
echo %D% ───────────────────────────────────────────────────────────%X%
echo.

where ssh >nul 2>&1
if errorlevel 1 (
  echo  %R%[X] ssh nao encontrado neste Windows.%X%
  echo      Configuracoes ^> Aplicativos ^> Recursos opcionais ^> "Cliente OpenSSH"
  echo.
  pause
  exit /b 1
)

if not exist "%CHAVE%" (
  echo  %R%[X] chave nao encontrada:%X% %CHAVE%
  echo.
  echo      A chave fica em  %L%%USERPROFILE%\.ssh\mimo-hostinger%X%
  echo      ou edite a linha CHAVE= neste arquivo.
  echo.
  pause
  exit /b 1
)

echo  %P%[ok]%X% ssh encontrado
echo  %P%[ok]%X% chave encontrada
ping -n 2 127.0.0.1 >nul

echo.
echo %D%  o que vamos fazer?%X%
echo.
echo    %B%%L%1%X%  abrir o terminal          %D%(cai em %PROJETO%/evolution)%X%
echo    %B%%L%2%X%  PUBLICAR O SITE           %D%(completo: git pull + banco + app + guia + caddy)%X%
echo    %B%%L%A%X%  publicar so o APP         %D%(rapido: sem regenerar o guia de saloes)%X%
echo    %B%%L%3%X%  status dos containers     %D%(docker compose ps)%X%
echo    %B%%L%4%X%  logs do site (caddy)      %D%(ao vivo, Ctrl+C sai)%X%
echo    %B%%L%5%X%  logs da Evolution         %D%(ao vivo, Ctrl+C sai)%X%
echo    %B%%L%6%X%  empurrar a fila do Whats  %D%(disparar.sh)%X%
echo    %B%%L%7%X%  diagnostico da Evolution  %D%(diagnostico.sh)%X%
echo    %B%%L%8%X%  reconectar o WhatsApp     %D%(conectar.sh - QR code)%X%
echo    %B%%L%W%X%  religar o WhatsApp        %D%(religar.sh - sem parear, quando da Connection Closed)%X%
echo    %B%%L%B%X%  atualizar o BANCO         %D%(aplicar.sh - so o que falta)%X%
echo    %B%%L%9%X%  publicar as FUNCOES       %D%(publicar.sh - Supabase)%X%
echo    %B%%L%P%X%  configurar push + e-mail  %D%(configurar-push.sh)%X%
echo    %B%%L%N%X%  trocar o NUMERO do Whats  %D%(trocar-numero.sh)%X%
echo    %B%%L%E%X%  EXPORTAR o guia           %D%(CSV para o Instagram: gera e baixa em Downloads)%X%
echo    %B%%L%V%X%  VER outra branch no ar    %D%(so o site; pra experimentar)%X%
echo    %B%%L%R%X%  voltar pra branch principal
echo    %B%%L%0%X%  sair
echo.
set /p "OP=%L% > %X%"

if "%OP%"=="1" goto shell
if "%OP%"=="2" goto publicar
if /i "%OP%"=="A" goto publicarapp
if "%OP%"=="3" goto status
if "%OP%"=="4" goto logsite
if "%OP%"=="5" goto logsevo
if "%OP%"=="6" goto fila
if "%OP%"=="7" goto diag
if "%OP%"=="8" goto reconectar
if "%OP%"=="9" goto funcoes
if /i "%OP%"=="P" goto push
if /i "%OP%"=="N" goto numero
if /i "%OP%"=="W" goto religar
if /i "%OP%"=="B" goto banco
if /i "%OP%"=="E" goto exportar
if /i "%OP%"=="V" goto verbranch
if /i "%OP%"=="R" goto voltarbranch
if "%OP%"=="0" exit /b 0
echo  %A%opcao invalida%X%
timeout /t 2 >nul
exit /b 1

:shell
echo.
echo %D%  conectando... (a sessao fica viva ate voce fechar)%X%
%SSH% "cd %PROJETO%/evolution && exec bash -l"
goto fim

:publicarapp
echo.
echo  %A%[!] Isto vai atualizar o APP no ar (agenda, painel, plataforma).%X%
echo      O guia de saloes NAO e regenerado agora: as paginas dele ficam como estao
echo      e a rodada da hora as refaz com o app novo. Mudou o guia ou o Caddyfile? Use a %L%2%X%.
echo      branch: %L%%BRANCH%%X%
echo.
set /p "OK=%A%  digite SIM para confirmar: %X%"
if /i not "%OK%"=="SIM" (
  echo  %D%cancelado%X%
  goto fim
)
echo.
%SSH% "cd %PROJETO% && git checkout -q %BRANCH% && git pull --ff-only origin %BRANCH% && ./supabase/aplicar.sh --se-configurado && cd evolution && ./publicar-site.sh --rapido"
if errorlevel 1 (
  echo.
  echo  %R%[X] a publicacao rapida falhou. Leia o erro acima.%X%
  echo      A versao anterior continua no ar. A opcao %L%2%X% faz a publicacao completa.
) else (
  echo.
  echo  %P%[ok]%X% app no ar em %L%%SITE%%X%
)
goto fim

:publicar
echo.
echo  %A%[!] Isto vai atualizar o SITE no ar.%X%
echo      branch: %L%%BRANCH%%X%
echo.
set /p "OK=%A%  digite SIM para confirmar: %X%"
if /i not "%OK%"=="SIM" (
  echo  %D%cancelado%X%
  goto fim
)
echo.
%SSH% "cd %PROJETO% && git checkout -q %BRANCH% && git pull --ff-only origin %BRANCH% && ./supabase/aplicar.sh --se-configurado && cd evolution && ./publicar-site.sh"
if errorlevel 1 (
  echo.
  echo  %R%[X] a publicacao falhou. Leia o erro acima.%X%
  echo      Opcao %L%4%X% mostra os logs do caddy.
) else (
  echo.
  echo  %P%[ok]%X% no ar em %L%%SITE%%X%
)
goto fim

:status
echo.
%SSH% "cd %PROJETO%/evolution && docker compose ps"
goto fim

:logsite
echo.
echo %D%  Ctrl+C para sair%X%
%SSH% "cd %PROJETO%/evolution && docker compose logs caddy --tail 60 -f"
goto fim

:logsevo
echo.
echo %D%  Ctrl+C para sair%X%
%SSH% "cd %PROJETO%/evolution && docker compose logs evolution --tail 60 -f"
goto fim

:fila
echo.
%SSH% "cd %PROJETO%/evolution && ./disparar.sh"
goto fim

:diag
echo.
%SSH% "cd %PROJETO%/evolution && ./diagnostico.sh"
goto fim

:banco
echo.
%SSH% "cd %PROJETO% && git checkout -q %BRANCH% && git pull --ff-only origin %BRANCH% && ./supabase/aplicar.sh"
goto fim

:funcoes
echo.
%SSH% "cd %PROJETO% && git checkout -q %BRANCH% && git pull --ff-only origin %BRANCH% && ./supabase/publicar.sh"
goto fim

:exportar
REM  A exportacao do guia para prospeccao pelo Instagram. So leitura: o script abre uma transacao
REM  "read only" no banco. Os CSV ficam em ~/exportacoes no servidor e sao copiados para Downloads.
echo.
echo  %D%gerando os arquivos no servidor... nada muda no banco, e so consulta%X%
echo.
%SSH% "cd %PROJETO% && git checkout -q %BRANCH% && git pull --ff-only origin %BRANCH% && ./supabase/exportar_guia_instagram.sh"
if errorlevel 1 goto exportarfalhou
set "DESTINO=%USERPROFILE%\Downloads\MIMO_exportacoes"
if not exist "%DESTINO%" mkdir "%DESTINO%"
echo.
echo  %D%baixando para%X% %L%%DESTINO%%X%
scp -i "%CHAVE%" -o ConnectTimeout=15 "%USUARIO%@%HOST%:exportacoes/guia_instagram_*.csv" "%DESTINO%"
if errorlevel 1 goto exportarfalhou
echo.
echo  %P%[ok]%X% arquivos baixados. A pasta vai abrir agora.
start "" explorer "%DESTINO%"
goto fim

:exportarfalhou
echo.
echo  %R%[X] a exportacao nao terminou.%X% A mensagem acima diz o motivo.
goto fim

:verbranch
echo.
echo  %A%[!] Isto troca o SITE no ar por outra branch, so pra ver.%X%
echo      O banco e as funcoes nao mudam. Pra voltar, use a opcao %L%R%X%.
echo.
set "OUTRA=chatgpt/lapida-visual-mimo"
set /p "OUTRA=%L%  branch (Enter = %OUTRA%): %X%"
if "%OUTRA%"=="" set "OUTRA=chatgpt/lapida-visual-mimo"
echo.
%SSH% "cd %PROJETO% && git fetch -q origin %OUTRA% && git checkout -q -B %OUTRA% origin/%OUTRA% && cd evolution && ./publicar-site.sh --so-build"
if errorlevel 1 (
  echo.
  echo  %R%[X] nao deu. Leia o erro acima; a opcao %L%R%X% volta pra branch principal.%X%
) else (
  echo.
  echo  %P%[ok]%X% %L%%OUTRA%%X% no ar em %L%%SITE%%X%  %D%(lembre de voltar com R)%X%
)
goto fim

:voltarbranch
echo.
%SSH% "cd %PROJETO% && git checkout -q %BRANCH% && git pull --ff-only origin %BRANCH% && cd evolution && ./publicar-site.sh --so-build"
if errorlevel 1 (
  echo.
  echo  %R%[X] nao deu. Leia o erro acima.%X%
) else (
  echo.
  echo  %P%[ok]%X% de volta em %L%%BRANCH%%X%
)
goto fim

:push
echo.
%SSH% "cd %PROJETO% && git checkout -q %BRANCH% && git pull --ff-only origin %BRANCH% && ./supabase/configurar-push.sh"
goto fim

:numero
echo.
set /p "NUM=%L%  numero novo, so digitos com 55 na frente (ex. 5513999990000): %X%"
%SSH% "cd %PROJETO% && git pull --ff-only origin %BRANCH% && cd evolution && ./trocar-numero.sh %NUM%"
goto fim

:religar
echo.
%SSH% "cd %PROJETO% && git pull --ff-only origin %BRANCH% && cd evolution && ./religar.sh"
goto fim

:reconectar
echo.
echo %D%  vai pedir para escanear o QR code no WhatsApp do salao%X%
%SSH% "cd %PROJETO%/evolution && ./conectar.sh"
goto fim

:fim
echo.
echo %D%  sessao encerrada.%X%
echo.
pause
