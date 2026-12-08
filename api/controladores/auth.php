<?php
// =========================================================
// Ingreso del personal, perfil y administración de usuarios
// =========================================================

// ---------- POST /auth/ingresar {email, password} ----------
function ctrlIngresar(): void
{
    $d = cuerpo();
    $email = mb_strtolower(trim((string)($d['email'] ?? '')));
    $clave = (string)($d['password'] ?? '');
    if ($email === '' || $clave === '') fallar('Completá el email y la contraseña');

    // Freno contra quien prueba contraseñas: 8 intentos fallidos por email o 30 por IP cada 15 minutos
    $ip = ipCliente();
    $porEmail = (int)valor('SELECT COUNT(*) FROM intentos_login WHERE email = ? AND fecha > UTC_TIMESTAMP(3) - INTERVAL 15 MINUTE', [$email]);
    $porIp = (int)valor('SELECT COUNT(*) FROM intentos_login WHERE ip = ? AND fecha > UTC_TIMESTAMP(3) - INTERVAL 15 MINUTE', [$ip]);
    if ($porEmail >= 8 || $porIp >= 30) fallar('Demasiados intentos. Esperá 15 minutos y probá de nuevo.', 429, 'muchos_intentos');

    // password_verify compara la clave escrita con el hash guardado (bcrypt, con "sal" incluida).
    // Si el email no existe se responde el MISMO error que con clave incorrecta: así no se revela qué emails existen.
    $u = fila('SELECT * FROM usuarios WHERE email = ?', [$email]);
    if (!$u || !password_verify($clave, $u['password_hash'])) {
        consulta('INSERT INTO intentos_login (ip, email) VALUES (?, ?)', [$ip, $email]);
        fallar('Email o contraseña incorrectos', 401, 'credenciales');
    }
    if (!$u['activo']) fallar('Este usuario está desactivado. Hablá con el administrador.', 403, 'desactivado');
    if (password_needs_rehash($u['password_hash'], PASSWORD_DEFAULT)) {
        consulta('UPDATE usuarios SET password_hash = ? WHERE id = ?', [password_hash($clave, PASSWORD_DEFAULT), $u['id']]);
    }
    consulta('DELETE FROM intentos_login WHERE email = ?', [$email]);
    responder(['token' => crearSesion($u['id']), 'usuario' => fmtUsuario($u)]);
}

// ---------- POST /auth/salir ----------
function ctrlSalir(): void
{
    cerrarSesion();
    responder(['ok' => true]);
}

// ---------- GET /auth/yo ----------
function ctrlYo(): void
{
    responder(fmtUsuario(requerirUsuario()));
}

// ---------- PUT /perfil {nombre, deposito, rol} ----------  (cada uno cambia su propio nombre y depósito)
function ctrlPerfil(): void
{
    $u = requerirUsuario();
    $d = cuerpo();
    $nombre = texto($d['nombre'] ?? '', 40);
    if (mb_strlen($nombre) < 1) fallar('Ingresá tu nombre');
    $rol = ($d['rol'] ?? $u['rol']) === 'repartidor' ? 'repartidor' : 'deposito';
    $deposito = array_key_exists('deposito', $d) ? ($d['deposito'] ?: null) : $u['deposito'];
    if ($rol === 'repartidor') $deposito = null;
    if ($deposito !== null && !valor('SELECT 1 FROM depositos WHERE id = ?', [$deposito])) fallar('El depósito elegido no existe');
    consulta('UPDATE usuarios SET nombre = ?, deposito = ?, rol = ? WHERE id = ?', [$nombre, $deposito, $rol, $u['id']]);
    responder(fmtUsuario(fila('SELECT * FROM usuarios WHERE id = ?', [$u['id']])));
}

// ---------- PUT /perfil/clave {actual, nueva} ----------
function ctrlCambiarClave(): void
{
    $u = requerirUsuario();
    $d = cuerpo();
    if (!password_verify((string)($d['actual'] ?? ''), $u['password_hash'])) fallar('La contraseña actual no es correcta', 400, 'credenciales');
    $nueva = (string)($d['nueva'] ?? '');
    validarClave($nueva);
    consulta('UPDATE usuarios SET password_hash = ? WHERE id = ?', [password_hash($nueva, PASSWORD_DEFAULT), $u['id']]);
    // Se cierran las otras sesiones de este usuario
    $token = tokenDelPedido();
    consulta('DELETE FROM sesiones WHERE usuario = ? AND token_hash <> ?', [$u['id'], hash('sha256', (string)$token)]);
    responder(['ok' => true]);
}

/**
 * Reglas mínimas de contraseña: 8 caracteres o más, con letras y números.
 */
function validarClave(string $clave): void
{
    if (mb_strlen($clave) < 8) fallar('La contraseña tiene que tener al menos 8 caracteres');
    if (!preg_match('/[A-Za-z]/', $clave) || !preg_match('/\d/', $clave)) fallar('La contraseña tiene que tener letras y números');
}

// ---------- Administración de usuarios (solo admin) ----------
function ctrlListarUsuarios(): void
{
    requerirAdmin();
    responder(array_map('fmtUsuario', filas('SELECT * FROM usuarios ORDER BY activo DESC, nombre, email')));
}

/**
 * POST /usuarios — un administrador crea un usuario del personal.
 * La contraseña se guarda con password_hash (bcrypt): nunca en texto.
 */
function ctrlCrearUsuario(): void
{
    requerirAdmin();
    $d = cuerpo();
    $email = mb_strtolower(trim((string)($d['email'] ?? '')));
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) fallar('Email no válido');
    if (valor('SELECT 1 FROM usuarios WHERE email = ?', [$email])) fallar('Ya existe un usuario con ese email', 409, 'duplicado');
    $clave = (string)($d['password'] ?? '');
    validarClave($clave);
    $rol = ($d['rol'] ?? '') === 'repartidor' ? 'repartidor' : 'deposito';
    $deposito = $rol === 'repartidor' ? null : (($d['deposito'] ?? '') ?: null);
    if ($deposito !== null && !valor('SELECT 1 FROM depositos WHERE id = ?', [$deposito])) fallar('El depósito elegido no existe');
    $id = uuid4();
    consulta(
        'INSERT INTO usuarios (id, email, password_hash, nombre, deposito, rol, admin) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [$id, $email, password_hash($clave, PASSWORD_DEFAULT), texto($d['nombre'] ?? '', 40) ?: null, $deposito, $rol, !empty($d['admin']) ? 1 : 0]
    );
    responder(fmtUsuario(fila('SELECT * FROM usuarios WHERE id = ?', [$id])), 201);
}

/**
 * PUT /usuarios/{id} — un administrador cambia nombre, rol, depósito, permiso de admin,
 * contraseña o lo desactiva. Un admin no puede quitarse a sí mismo el permiso ni desactivarse
 * (evita quedarse sin ningún administrador).
 */
function ctrlEditarUsuario(string $id): void
{
    $yo = requerirAdmin();
    $d = cuerpo();
    $u = fila('SELECT * FROM usuarios WHERE id = ?', [$id]);
    if (!$u) noEncontrado('Usuario no encontrado');
    $cambios = [];
    if (array_key_exists('nombre', $d)) $cambios['nombre'] = texto($d['nombre'], 40) ?: null;
    if (array_key_exists('rol', $d)) $cambios['rol'] = $d['rol'] === 'repartidor' ? 'repartidor' : 'deposito';
    if (array_key_exists('deposito', $d)) {
        $dep = $d['deposito'] ?: null;
        if ($dep !== null && !valor('SELECT 1 FROM depositos WHERE id = ?', [$dep])) fallar('El depósito elegido no existe');
        $cambios['deposito'] = $dep;
    }
    if (($cambios['rol'] ?? $u['rol']) === 'repartidor') $cambios['deposito'] = null;
    if (array_key_exists('admin', $d)) {
        if ($id === $yo['id'] && empty($d['admin'])) fallar('No podés quitarte el permiso de administrador a vos mismo');
        $cambios['admin'] = !empty($d['admin']) ? 1 : 0;
    }
    if (array_key_exists('activo', $d)) {
        if ($id === $yo['id'] && empty($d['activo'])) fallar('No podés desactivar tu propio usuario');
        $cambios['activo'] = !empty($d['activo']) ? 1 : 0;
    }
    if (!empty($d['password'])) {
        validarClave((string)$d['password']);
        $cambios['password_hash'] = password_hash((string)$d['password'], PASSWORD_DEFAULT);
    }
    if ($cambios) {
        $set = implode(', ', array_map(fn($k) => "$k = ?", array_keys($cambios)));
        consulta("UPDATE usuarios SET $set WHERE id = ?", array_merge(array_values($cambios), [$id]));
    }
    // Si se lo desactivó o se le cambió la contraseña, se cierran sus sesiones
    if (isset($cambios['password_hash']) || (isset($cambios['activo']) && !$cambios['activo'])) {
        consulta('DELETE FROM sesiones WHERE usuario = ?', [$id]);
    }
    responder(fmtUsuario(fila('SELECT * FROM usuarios WHERE id = ?', [$id])));
}
