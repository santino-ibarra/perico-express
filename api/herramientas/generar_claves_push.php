<?php
// Genera un par de claves VAPID para las notificaciones push.
// Uso: C:\xampp\php\php.exe api\herramientas\generar_claves_push.php
// Copiar las dos claves en api/config.php ('push') y la pública también en js/config.js (VAPID_PUBLIC).
if (PHP_SAPI !== 'cli') { http_response_code(403); exit('Solo desde la consola'); }
require __DIR__ . '/../lib/push.php';
[$privada, $publica] = nuevoParEc();
echo "publica: " . b64u($publica) . "\n";
echo "privada: " . b64u($privada) . "\n";
