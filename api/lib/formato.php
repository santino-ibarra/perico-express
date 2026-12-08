<?php
// Convierte las filas de la base al formato JSON que usa la app (fechas ISO, números y sí/no)

/**
 * Convierte una fila de "paquetes" al formato que espera JavaScript:
 * fechas en ISO 8601 con zona UTC ("…Z"), DECIMAL como número y TINYINT(1) como true/false.
 */
function fmtPaquete(?array $p): ?array
{
    if (!$p) return null;
    foreach (['creado', 'actualizado', 'cobrado', 'entregado'] as $k) $p[$k] = fechaIso($p[$k] ?? null);
    foreach (['peso', 'precio'] as $k) $p[$k] = $p[$k] === null ? null : (float)$p[$k];
    $p['pagado'] = (bool)$p['pagado'];
    return $p;
}

/**
 * Igual que fmtPaquete, para una fila del historial de movimientos.
 */
function fmtMovimiento(?array $m): ?array
{
    if (!$m) return null;
    $m['id'] = (int)$m['id'];
    $m['fecha'] = fechaIso($m['fecha']);
    return $m;
}

/**
 * Igual que fmtPaquete, para un pedido de retiro (además decodifica los campos JSON).
 */
function fmtRetiro(?array $r): ?array
{
    if (!$r) return null;
    $r['id'] = (int)$r['id'];
    $r['cantidad'] = (int)$r['cantidad'];
    foreach (['creado', 'actualizado', 'asignado', 'retirado'] as $k) $r[$k] = fechaIso($r[$k] ?? null);
    foreach (['lat', 'lng', 'peso_estimado', 'precio_estimado'] as $k) $r[$k] = ($r[$k] ?? null) === null ? null : (float)$r[$k];
    $r['codigos'] = $r['codigos'] ? json_decode($r['codigos'], true) : [];
    $r['avisado_nuevo'] = (bool)$r['avisado_nuevo'];
    $r['aviso_resultado'] = $r['aviso_resultado'] ? json_decode($r['aviso_resultado'], true) : null;
    return $r;
}

/** Perfil público de un usuario (lo que ven los demás: nombre, depósito y rol; nunca la contraseña) */
function fmtPerfil(array $u): array
{
    return [
        'id'       => $u['id'],
        'nombre'   => $u['nombre'],
        'deposito' => $u['deposito'],
        'rol'      => $u['rol'],
    ];
}

/** Datos del usuario con la sesión iniciada */
function fmtUsuario(array $u): array
{
    return fmtPerfil($u) + [
        'email'  => $u['email'],
        'admin'  => (bool)$u['admin'],
        'activo' => (bool)$u['activo'],
    ];
}

/**
 * Número visible de un pedido: el id 123 se muestra como R-000123.
 */
function numeroRetiro(int $id): string
{
    return 'R-' . str_pad((string)$id, 6, '0', STR_PAD_LEFT);
}
