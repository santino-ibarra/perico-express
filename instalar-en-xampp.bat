@echo off
rem =========================================================
rem  Perico Express - Instala (o actualiza) el sistema en XAMPP de esta computadora.
rem  Queda en: http://localhost/perico/ (pagina de la empresa) y http://localhost/perico/sistema/ (personal)
rem  Antes: abrir el "XAMPP Control Panel" y tocar "Start" en Apache y en MySQL.
rem =========================================================
setlocal
set "ORIGEN=%~dp0"
set "XAMPP=C:\xampp"
set "DESTINO=%XAMPP%\htdocs\perico"

if not exist "%XAMPP%\htdocs" (
  echo No se encontro XAMPP en %XAMPP%. Instalalo desde https://www.apachefriends.org
  pause
  exit /b 1
)

call "%ORIGEN%preparar-publicacion.bat" auto

rem Se copia todo (sin borrar las fotos de entregas que ya estaban guardadas)
xcopy "%ORIGEN%publicar" "%DESTINO%\" /e /i /q /y >nul

rem Configuracion de la API: si no existe en XAMPP, se usa la de este proyecto
if not exist "%DESTINO%\api\config.php" (
  if exist "%ORIGEN%api\config.php" (
    copy /y "%ORIGEN%api\config.php" "%DESTINO%\api\config.php" >nul
  ) else (
    copy /y "%ORIGEN%api\config.ejemplo.php" "%DESTINO%\api\config.php" >nul
  )
)

rem Base de datos: se crea si no existe (no borra datos)
"%XAMPP%\mysql\bin\mysql.exe" -u root -e "CREATE DATABASE IF NOT EXISTS perico_express CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
if not errorlevel 1 "%XAMPP%\mysql\bin\mysql.exe" -u root perico_express < "%ORIGEN%sql\mysql\perico_express.sql"
if errorlevel 1 (
  echo.
  echo  No se pudo crear la base de datos. Revisa que MySQL este encendido en el XAMPP Control Panel.
  pause
  exit /b 1
)

echo.
echo  Listo. Sistema del personal:  http://localhost/perico/sistema/
echo  Pagina de la empresa:         http://localhost/perico/
echo  Pagina de clientes:           http://localhost/perico/retiro/
echo  Seguimiento:                  http://localhost/perico/seguimiento/
echo.
if /i not "%~1"=="auto" pause
