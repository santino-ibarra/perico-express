<?php
// =========================================================
// Crea un usuario del personal desde la consola (para el primer administrador).
// Uso (en la carpeta del proyecto):
//   C:\xampp\php\php.exe api\herramientas\crear_usuario.php email contraseña "Nombre" [deposito|repartidor] [admin]
// Ejemplo:
//   C:\xampp\php\php.exe api\herramientas\crear_usuario.php alejo@perico.com Clave1234 "Alejo" formosa admin
// Los demás usuarios se pueden crear desde el sistema (Datos → Usuarios) con un administrador.
// =========================================================
if (PHP_SAPI !== 'cli') { http_response_code(403); exit('Solo desde la consola'); }

require __DIR__ . '/../lib/respuesta.php';
require __DIR__ . '/../lib/bd.php';
function config(): array { static $c; return $c ??= require __DIR__ . '/../config.php'; }

[$_, $email, $clave, $nombre, $lugar, $admin] = array_pad($argv, 6, null);
if (!$email || !$clave) {
    fwrite(STDERR, "Uso: php crear_usuario.php email contraseña \"Nombre\" [deposito|repartidor] [admin]\n");
    exit(1);
}
$email = mb_strtolower(trim($email));
if (!filter_var($email, FILTER_VALIDATE_EMAIL)) { fwrite(STDERR, "Email no válido\n"); exit(1); }
if (strlen($clave) < 8) { fwrite(STDERR, "La contraseña tiene que tener al menos 8 caracteres\n"); exit(1); }

try {
    $rol = $lugar === 'repartidor' ? 'repartidor' : 'deposito';
    $deposito = ($rol === 'deposito' && $lugar && valor('SELECT 1 FROM depositos WHERE id = ?', [$lugar])) ? $lugar : null;
    $existe = valor('SELECT id FROM usuarios WHERE email = ?', [$email]);
    if ($existe) {
        consulta('UPDATE usuarios SET password_hash = ?, activo = 1 WHERE id = ?', [password_hash($clave, PASSWORD_DEFAULT), $existe]);
        echo "El usuario $email ya existía: se le cambió la contraseña.\n";
        exit(0);
    }
    consulta(
        'INSERT INTO usuarios (id, email, password_hash, nombre, deposito, rol, admin) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [uuid4(), $email, password_hash($clave, PASSWORD_DEFAULT), $nombre ?: null, $deposito, $rol, $admin === 'admin' ? 1 : 0]
    );
    echo "Usuario creado: $email" . ($admin === 'admin' ? ' (administrador)' : '') . "\n";
} catch (Throwable $e) {
    fwrite(STDERR, 'Error: ' . $e->getMessage() . "\n");
    exit(1);
}
