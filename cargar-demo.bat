@echo off
rem =========================================================
rem  Perico Express - Carga DATOS DE DEMOSTRACION en el XAMPP de esta computadora.
rem  OJO: borra todos los datos de la base local y carga datos inventados.
rem  Para mostrar el sistema (por ejemplo en la facultad) sin datos reales de la empresa.
rem =========================================================
setlocal
echo.
echo  Esto BORRA todos los datos de la base de esta computadora y carga datos de prueba.
set /p SEGURO=  Escribi SI para continuar:
if /i not "%SEGURO%"=="SI" (
  echo  Cancelado.
  pause
  exit /b 0
)
"C:\xampp\php\php.exe" "C:\xampp\htdocs\perico\api\herramientas\cargar_demo.php" --si-borrar-todo
echo.
echo  Entra en http://localhost/perico/sistema/ con admin@perico.com y la contrasena Perico2026
echo.
pause
