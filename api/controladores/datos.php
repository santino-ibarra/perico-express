<?php
// =========================================================
// Datos para el sistema: carga inicial y cambios (sincronización entre computadoras)
// En lugar de "tiempo real", cada computadora pregunta cada pocos segundos
// "¿qué cambió desde la última vez?" (técnica de polling con un cursor).
// =========================================================

/**
 * Lee la tarifa por peso guardada en la tabla "ajustes" (con valores por defecto si no está).
 */
function tarifaActual(): array
{
    $v = valor("SELECT valor FROM ajustes WHERE clave = 'tarifa'");
    $t = $v ? json_decode($v, true) : [];
    return [
        'precio_base'     => (float)($t['precio_base'] ?? 25000),
        'kg_incluidos'    => (float)($t['kg_incluidos'] ?? 10),
        'precio_kg_extra' => (float)($t['precio_kg_extra'] ?? 1000),
    ];
}

/**
 * Precio de un paquete según su peso (misma regla que el sistema y la página):
 * hasta kg_incluidos → precio_base; cada kg (o fracción) de más suma precio_kg_extra.
 * Ej: con $25.000 hasta 10 kg y $1.000 por kg extra → 12,3 kg = $25.000 + 3 × $1.000 = $28.000.
 */
function precioPorPeso(float $kg, ?array $t = null): float
{
    $t = $t ?? tarifaActual();
    $extraKg = max(0, (int)ceil(round(($kg - $t['kg_incluidos']) * 1000) / 1000));
    return $t['precio_base'] + $extraKg * $t['precio_kg_extra'];
}

/** Cursor = fecha del servidor + último movimiento + último borrado (todo lo posterior es "nuevo") */
function cursorActual(string $ahora): string
{
    $mov = (int)valor('SELECT COALESCE(MAX(id), 0) FROM movimientos');
    $eli = (int)valor('SELECT COALESCE(MAX(id), 0) FROM eliminados');
    return $ahora . '|' . $mov . '|' . $eli;
}

// ---------- GET /datos ----------
function ctrlDatosIniciales(): void
{
    $u = requerirUsuario();
    $ahora = ahoraBd();
    $cursor = cursorActual($ahora);
    responder([
        'usuario'     => fmtUsuario($u),
        'paquetes'    => array_map('fmtPaquete', filas('SELECT * FROM paquetes ORDER BY codigo')),
        'movimientos' => array_map('fmtMovimiento', filas('SELECT * FROM movimientos ORDER BY fecha DESC, id DESC LIMIT 1000')),
        'perfiles'    => array_map('fmtPerfil', filas('SELECT * FROM usuarios WHERE activo = 1')),
        'depositos'   => filas('SELECT id, nombre FROM depositos ORDER BY orden'),
        'zonas'       => filas('SELECT * FROM zonas ORDER BY orden, nombre'),
        'tarifa'      => tarifaActual(),
        // Retiros: los que faltan retirar y los de las últimas 2 semanas
        'retiros'     => array_map('fmtRetiro', filas(
            "SELECT * FROM retiros WHERE estado IN ('pendiente', 'asignado') OR creado >= UTC_TIMESTAMP(3) - INTERVAL 14 DAY
              ORDER BY creado DESC LIMIT 500"
        )),
        'cursor'      => $cursor,
    ]);
}

// ---------- GET /cambios?cursor=... ----------
function ctrlCambios(): void
{
    requerirUsuario();
    $partes = explode('|', (string)($_GET['cursor'] ?? ''));
    if (count($partes) !== 3) fallar('Cursor no válido');
    [$desde, $mov, $eli] = $partes;
    if (!DateTime::createFromFormat('Y-m-d H:i:s.v', $desde)) fallar('Cursor no válido');
    // Margen de 2 segundos por si dos cosas se guardaron casi al mismo tiempo (los repetidos no molestan)
    $desdeMargen = (new DateTime($desde, new DateTimeZone('UTC')))->modify('-2 seconds')->format('Y-m-d H:i:s.v');
    $ahora = ahoraBd();
    $cursor = cursorActual($ahora);
    responder([
        'paquetes'    => array_map('fmtPaquete', filas('SELECT * FROM paquetes WHERE actualizado >= ?', [$desdeMargen])),
        'movimientos' => array_map('fmtMovimiento', filas('SELECT * FROM movimientos WHERE id > ? ORDER BY id LIMIT 2000', [(int)$mov])),
        'eliminados'  => filas('SELECT tabla, clave FROM eliminados WHERE id > ?', [(int)$eli]),
        'retiros'     => array_map('fmtRetiro', filas('SELECT * FROM retiros WHERE actualizado >= ?', [$desdeMargen])),
        'perfiles'    => array_map('fmtPerfil', filas('SELECT * FROM usuarios WHERE actualizado >= ?', [$desdeMargen])),
        'cursor'      => $cursor,
    ]);
}

// ---------- PUT /tarifa {precio_base, kg_incluidos, precio_kg_extra} ----------  (solo administradores)
function ctrlGuardarTarifa(): void
{
    requerirAdmin();   // solo un administrador cambia precios y zonas
    $d = cuerpo();
    $t = [];
    foreach (['precio_base', 'kg_incluidos', 'precio_kg_extra'] as $k) {
        $n = numeroONulo($d[$k] ?? null);
        if ($n === null) fallar('Completá todos los valores de la tarifa');
        $t[$k] = $n;
    }
    consulta(
        "INSERT INTO ajustes (clave, valor) VALUES ('tarifa', ?) ON DUPLICATE KEY UPDATE valor = VALUES(valor)",
        [json_encode($t)]
    );
    responder(tarifaActual());
}

// ---------- PUT /zonas {zonas: [{id, nombre, orden}], borrar: [ids]} ----------
function ctrlGuardarZonas(): void
{
    requerirAdmin();   // solo un administrador cambia precios y zonas
    $d = cuerpo();
    $zonas = $d['zonas'] ?? [];
    $borrar = $d['borrar'] ?? [];
    if (!is_array($zonas) || !is_array($borrar)) fallar('Datos no válidos');
    transaccion(function () use ($zonas, $borrar) {
        foreach ($borrar as $id) consulta('DELETE FROM zonas WHERE id = ?', [(string)$id]);
        foreach ($zonas as $z) {
            $id = (string)($z['id'] ?? '');
            $nombre = texto($z['nombre'] ?? '', 80);
            if (!preg_match('/^[a-z0-9_]{1,40}$/', $id) || $nombre === '') fallar('Zona no válida: ' . $nombre);
            consulta(
                'INSERT INTO zonas (id, nombre, orden) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE nombre = VALUES(nombre), orden = VALUES(orden)',
                [$id, $nombre, (int)($z['orden'] ?? 0)]
            );
        }
    });
    responder(filas('SELECT * FROM zonas ORDER BY orden, nombre'));
}

// ---------- Avisos push: dispositivos de cada usuario ----------
function ctrlGuardarSuscripcion(): void
{
    $u = requerirUsuario();
    $d = cuerpo();
    $endpoint = (string)($d['endpoint'] ?? '');
    if (!preg_match('#^https://#', $endpoint) || strlen($endpoint) > 500) fallar('Suscripción no válida');
    consulta(
        'INSERT INTO suscripciones_push (endpoint, p256dh, auth, usuario, dispositivo) VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE p256dh = VALUES(p256dh), auth = VALUES(auth), usuario = VALUES(usuario), dispositivo = VALUES(dispositivo)',
        [$endpoint, texto($d['p256dh'] ?? '', 200), texto($d['auth'] ?? '', 100), $u['id'], texto($d['dispositivo'] ?? '', 200)]
    );
    responder(['ok' => true]);
}

/**
 * DELETE /push/suscripciones — este dispositivo deja de recibir avisos (solo puede borrar los suyos).
 */
function ctrlBorrarSuscripcion(): void
{
    $u = requerirUsuario();
    consulta('DELETE FROM suscripciones_push WHERE endpoint = ? AND usuario = ?', [(string)(cuerpo()['endpoint'] ?? ''), $u['id']]);
    responder(['ok' => true]);
}

// ---------- GET /push/clave ----------  (clave pública para que el navegador se suscriba)
function ctrlClavePush(): void
{
    responder(['clave' => config()['push']['publica'] ?? '']);
}
