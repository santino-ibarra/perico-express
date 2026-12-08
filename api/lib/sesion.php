<?php
// Sesiones del personal: token al azar que viaja en "Authorization: Bearer <token>".
// En la base se guarda solo el hash SHA-256 del token (si alguien lee la base, no puede usarlo).

/**
 * Lee el token del encabezado HTTP "Authorization: Bearer <token>".
 * Solo acepta 64 caracteres hexadecimales (256 bits); cualquier otra cosa se ignora.
 */
function tokenDelPedido(): ?string
{
    $h = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if ($h === '' && function_exists('getallheaders')) {
        foreach (getallheaders() as $k => $v) if (strcasecmp($k, 'Authorization') === 0) $h = $v;
    }
    return preg_match('/^Bearer\s+([a-f0-9]{64})$/i', trim($h), $m) ? strtolower($m[1]) : null;
}

/** Usuario con la sesión iniciada, o null */
function usuarioActual(): ?array
{
    static $cache = false;
    if ($cache !== false) return $cache;
    $token = tokenDelPedido();
    if (!$token) return $cache = null;
    $hash = hash('sha256', $token);
    $u = fila(
        'SELECT u.*, s.ultimo_uso FROM sesiones s JOIN usuarios u ON u.id = s.usuario
          WHERE s.token_hash = ? AND s.expira > UTC_TIMESTAMP(3) AND u.activo = 1',
        [$hash]
    );
    if (!$u) return $cache = null;
    // Sesión "deslizante": mientras se use, se extiende (se actualiza como mucho una vez por hora)
    if (strtotime($u['ultimo_uso'] . ' UTC') < time() - 3600) {
        $dias = (int)(config()['dias_sesion'] ?? 30);
        consulta(
            "UPDATE sesiones SET ultimo_uso = UTC_TIMESTAMP(3), expira = UTC_TIMESTAMP(3) + INTERVAL $dias DAY WHERE token_hash = ?",
            [$hash]
        );
    }
    unset($u['ultimo_uso']);
    return $cache = $u;
}

/** Corta el pedido con 401 si no hay sesión */
function requerirUsuario(): array
{
    $u = usuarioActual();
    if (!$u) fallar('Tu sesión venció o no es válida. Volvé a iniciar sesión.', 401, 'no_autorizado');
    return $u;
}

/**
 * Como requerirUsuario(), pero además exige que sea administrador (si no: 403 Prohibido).
 */
function requerirAdmin(): array
{
    $u = requerirUsuario();
    if (!$u['admin']) fallar('Solo un administrador puede hacer esto.', 403, 'prohibido');
    return $u;
}

/**
 * Crea una sesión nueva al ingresar.
 * 1) Genera 32 bytes al azar con random_bytes (criptográficamente seguro) → 64 caracteres hexa.
 * 2) Guarda en la base SOLO el hash SHA-256 del token: si alguien roba la base, no puede usar las sesiones.
 * 3) Devuelve el token al cliente, que lo guarda y lo manda en cada pedido.
 */
function crearSesion(string $usuarioId): string
{
    $token = bin2hex(random_bytes(32));
    $dias = (int)(config()['dias_sesion'] ?? 30);
    consulta(
        "INSERT INTO sesiones (token_hash, usuario, expira, dispositivo) VALUES (?, ?, UTC_TIMESTAMP(3) + INTERVAL $dias DAY, ?)",
        [hash('sha256', $token), $usuarioId, mb_substr($_SERVER['HTTP_USER_AGENT'] ?? '', 0, 200)]
    );
    // Limpieza de sesiones vencidas
    consulta('DELETE FROM sesiones WHERE expira < UTC_TIMESTAMP(3)');
    return $token;
}

/**
 * Cierra la sesión actual: borra su registro, y el token deja de servir al instante.
 */
function cerrarSesion(): void
{
    $token = tokenDelPedido();
    if ($token) consulta('DELETE FROM sesiones WHERE token_hash = ?', [hash('sha256', $token)]);
}

/**
 * Dirección IP de quien hace el pedido (se usa para frenar ataques de fuerza bruta).
 */
function ipCliente(): string
{
    return substr($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0', 0, 45);
}
