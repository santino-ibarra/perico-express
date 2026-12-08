@echo off
rem =========================================================
rem  Perico Express - Prepara la carpeta "publicar" con todo el sistema:
rem  paginas (sistema, retiros, seguimiento) + API en PHP.
rem  NO copia api\config.php (tiene la contrasena de la base): cada servidor tiene el suyo.
rem  Hacer doble clic en este archivo cada vez que haya cambios.
rem =========================================================
setlocal
set "ORIGEN=%~dp0"
set "DESTINO=%~dp0publicar"

if exist "%DESTINO%" rmdir /s /q "%DESTINO%"
mkdir "%DESTINO%"

rem Pagina de presentacion de la empresa (raiz del sitio) y sistema del personal (/sistema/)
copy /y "%ORIGEN%index.html" "%DESTINO%\" >nul
copy /y "%ORIGEN%.htaccess" "%DESTINO%\" >nul
xcopy "%ORIGEN%img" "%DESTINO%\img\" /e /i /q /y >nul
xcopy "%ORIGEN%sistema" "%DESTINO%\sistema\" /e /i /q /y >nul
xcopy "%ORIGEN%css" "%DESTINO%\css\" /e /i /q /y >nul
xcopy "%ORIGEN%js" "%DESTINO%\js\" /e /i /q /y >nul
xcopy "%ORIGEN%retiro" "%DESTINO%\retiro\" /e /i /q /y >nul
xcopy "%ORIGEN%seguimiento" "%DESTINO%\seguimiento\" /e /i /q /y >nul
if exist "%ORIGEN%descargas" xcopy "%ORIGEN%descargas" "%DESTINO%\descargas\" /e /i /q /y >nul

rem API en PHP (sin config.php, sin pruebas y sin las fotos guardadas)
mkdir "%DESTINO%\api"
copy /y "%ORIGEN%api\index.php" "%DESTINO%\api\" >nul
copy /y "%ORIGEN%api\.htaccess" "%DESTINO%\api\" >nul
copy /y "%ORIGEN%api\config.ejemplo.php" "%DESTINO%\api\" >nul
xcopy "%ORIGEN%api\lib" "%DESTINO%\api\lib\" /e /i /q /y >nul
xcopy "%ORIGEN%api\controladores" "%DESTINO%\api\controladores\" /e /i /q /y >nul
xcopy "%ORIGEN%api\herramientas" "%DESTINO%\api\herramientas\" /e /i /q /y >nul
mkdir "%DESTINO%\api\archivos"
copy /y "%ORIGEN%api\archivos\.htaccess" "%DESTINO%\api\archivos\" >nul

rem (La base de datos NO va en la carpeta publica: se importa aparte en phpMyAdmin)

echo.
echo  Listo. La carpeta "publicar" tiene todo el sistema (paginas + API en PHP).
echo  - Para usarlo en esta computadora: doble clic en instalar-en-xampp.bat
echo  - Para Hostinger: doble clic en preparar-hosting.bat
echo.
if /i not "%~1"=="auto" pause
