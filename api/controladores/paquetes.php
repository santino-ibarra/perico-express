<?php
// =========================================================
// Paquetes: alta, movimientos (entrada / salida / cambio de estado), cobro y entrega
// Cada operación guarda el paquete y su movimiento en una sola transacción.
// =========================================================

const ESTADOS = ['deposito', 'transito', 'reparto', 'entregado', 'devuelto', 'retenido'];
const TIPOS = ['alta', 'entrada', 'salida', 'cambio', 'cobro'];
const MEDIOS = ['efectivo' => 'efectivo', 'transferencia' => 'transferencia', 'mercadopago' => 'Mercado Pago'];

/**
 * Código en mayúsculas y sin espacios en los extremos (" pe0001 " → "PE0001").
 */
function normalizarCodigo($c): string
{
    return mb_strtoupper(trim((string)($c ?? '')));
}

/**
 * Busca un paquete por código. Con $bloquear = true usa SELECT … FOR UPDATE:
 * bloquea esa fila hasta que termine la transacción, así dos computadoras no pueden
 * modificar el mismo paquete al mismo tiempo (evita "condiciones de carrera").
 */
function buscarPaquete(string $codigo, bool $bloquear = false): ?array
{
    return fila('SELECT * FROM paquetes WHERE codigo = ?' . ($bloquear ? ' FOR UPDATE' : ''), [normalizarCodigo($codigo)]);
}

/**
 * Como buscarPaquete, pero si no existe corta el pedido con 404.
 */
function paqueteOFallar(string $codigo, bool $bloquear = false): array
{
    $p = buscarPaquete($codigo, $bloquear);
    if (!$p) noEncontrado('Paquete no encontrado: ' . $codigo);
    return $p;
}

/** Guarda un movimiento del historial (quién, cuándo y desde qué depósito) */
function registrarMovimiento(array $u, string $codigo, string $tipo, string $estado, string $nota): array
{
    consulta(
        'INSERT INTO movimientos (codigo, tipo, estado, nota, usuario, usuario_email, deposito) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [$codigo, $tipo, $estado, mb_substr($nota, 0, 500), $u['id'], $u['email'], $u['deposito']]
    );
    return fila('SELECT * FROM movimientos WHERE id = ?', [bd()->lastInsertId()]);
}

/** Próximo código automático: PE0000001, PE0000002, ... (la base reparte los números: nunca se repiten) */
function proximoCodigo(): string
{
    do {
        consulta("UPDATE secuencias SET valor = LAST_INSERT_ID(valor + 1) WHERE nombre = 'paquetes'");
        $n = (int)valor('SELECT LAST_INSERT_ID()');
        $codigo = 'PE' . str_pad((string)$n, 7, '0', STR_PAD_LEFT);
    } while (valor('SELECT 1 FROM paquetes WHERE codigo = ?', [$codigo]));
    return $codigo;
}

/**
 * Devuelve el id de la zona si existe en la base, o null (no se confía en lo que manda el cliente).
 */
function zonaValida($zona): ?string
{
    $z = trim((string)($zona ?? ''));
    if ($z === '') return null;
    return valor('SELECT id FROM zonas WHERE id = ?', [$z]) ?: null;
}

/**
 * Crea un paquete y su primer movimiento. Si no trae código, se genera uno.
 * La usan el alta desde el sistema y "marcar retirado" (un paquete por bulto).
 */
function crearPaquete(array $u, array $d): array
{
    // 1) Validar todo lo que llega: nunca se confía en los datos que manda el cliente
    $codigo = normalizarCodigo($d['codigo'] ?? '');
    if ($codigo !== '' && !preg_match('/^[A-Z0-9][A-Z0-9\-_.]{0,59}$/u', $codigo)) {
        fallar('El código solo puede tener letras, números y - _ .');
    }
    $estado = $d['estado'] ?? 'deposito';
    if (!in_array($estado, ESTADOS, true)) fallar('Estado no válido');
    $tipo = $d['tipo'] ?? 'entrada';
    if (!in_array($tipo, ['alta', 'entrada'], true)) fallar('Tipo de movimiento no válido');
    $medio = $d['medio_pago'] ?? null;
    $pagado = !empty($d['pagado']) && $medio !== null;
    if ($pagado && !isset(MEDIOS[$medio])) fallar('Medio de pago no válido');
    $paga = ($d['paga'] ?? '') === 'destinatario' ? 'destinatario' : 'remitente';
    $validarTel = $d['validar_telefonos'] ?? true;

    $fila = [
        'remitente'          => texto($d['remitente'] ?? '', 120),
        'remitente_telefono' => $validarTel ? telefonoArgentino($d['remitente_telefono'] ?? '', 'teléfono del remitente') : texto($d['remitente_telefono'] ?? '', 30),
        'destinatario'       => texto($d['destinatario'] ?? '', 120),
        'telefono'           => $validarTel ? telefonoArgentino($d['telefono'] ?? '', 'teléfono del destinatario') : texto($d['telefono'] ?? '', 30),
        'direccion'          => texto($d['direccion'] ?? '', 200),
        'descripcion'        => texto($d['descripcion'] ?? '', 500),
        'peso'               => numeroONulo($d['peso'] ?? null),
        'precio'             => numeroONulo($d['precio'] ?? null),
        'zona'               => zonaValida($d['zona'] ?? null),
    ];

    // 2) Código: el que trae el paquete, o el próximo PE automático si no tiene
    if ($codigo === '') $codigo = proximoCodigo();
    elseif (buscarPaquete($codigo)) fallar('Ya existe un paquete con ese código', 409, 'duplicado');

    // 3) Guardar el paquete. El depósito y "creado_por" salen de la sesión, no de lo que manda el cliente.
    consulta(
        'INSERT INTO paquetes (codigo, remitente, remitente_telefono, destinatario, telefono, direccion, descripcion,
                               peso, precio, estado, deposito, zona, paga, pagado, medio_pago,
                               cobrado, cobrado_por, cobrado_deposito, creado_por)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
            $codigo, $fila['remitente'], $fila['remitente_telefono'], $fila['destinatario'], $fila['telefono'],
            $fila['direccion'], $fila['descripcion'], $fila['peso'], $fila['precio'], $estado, $u['deposito'],
            $fila['zona'], $paga, $pagado ? 1 : 0, $pagado ? $medio : null,
            $pagado ? ahoraBd() : null, $pagado ? $u['id'] : null, $pagado ? $u['deposito'] : null, $u['id'],
        ]
    );
    // 4) Primer movimiento del historial (quién lo recibió, cuándo y en qué depósito)
    $mov = registrarMovimiento($u, $codigo, $tipo, $estado, texto($d['nota'] ?? '', 500));
    return ['paquete' => fmtPaquete(buscarPaquete($codigo)), 'movimiento' => fmtMovimiento($mov)];
}

// ---------- POST /paquetes ----------
function ctrlCrearPaquete(): void
{
    $u = requerirUsuario();
    responder(transaccion(fn() => crearPaquete($u, cuerpo())), 201);
}

// ---------- GET /paquetes/{codigo} ----------
function ctrlTraerPaquete(string $codigo): void
{
    requerirUsuario();
    responder(fmtPaquete(buscarPaquete($codigo)));
}

// ---------- GET /paquetes/{codigo}/movimientos ----------
function ctrlHistorial(string $codigo): void
{
    requerirUsuario();
    $movs = filas('SELECT * FROM movimientos WHERE codigo = ? ORDER BY fecha DESC, id DESC', [normalizarCodigo($codigo)]);
    responder(array_map('fmtMovimiento', $movs));
}

// ---------- POST /paquetes/{codigo}/mover ----------
// El paquete queda en el depósito de quien lo mueve. Si un repartidor lo pasa a "en reparto", queda a su nombre.
function ctrlMover(string $codigo): void
{
    $u = requerirUsuario();
    $d = cuerpo();
    $estado = $d['estado'] ?? '';
    $tipo = $d['tipo'] ?? '';
    if (!in_array($estado, ESTADOS, true)) fallar('Estado no válido');
    if (!in_array($tipo, ['entrada', 'salida', 'cambio'], true)) fallar('Tipo de movimiento no válido');
    responder(transaccion(function () use ($u, $codigo, $estado, $tipo, $d) {
        $p = paqueteOFallar($codigo, true);
        if ($estado === 'reparto') $repartidor = $u['rol'] === 'repartidor' ? $u['id'] : $p['repartidor'];
        else $repartidor = null;
        consulta(
            'UPDATE paquetes SET estado = ?, deposito = COALESCE(?, deposito), repartidor = ? WHERE codigo = ?',
            [$estado, $u['deposito'], $repartidor, $p['codigo']]
        );
        $mov = registrarMovimiento($u, $p['codigo'], $tipo, $estado, texto($d['nota'] ?? '', 500));
        return ['paquete' => fmtPaquete(buscarPaquete($p['codigo'])), 'movimiento' => fmtMovimiento($mov)];
    }));
}

/**
 * Arma la nota del historial para un cobro, ej: "Cobro de $25.000,00 (Mercado Pago)".
 */
function textoCobro(array $p, string $medio, string $prefijo): string
{
    $monto = $p['precio'] !== null ? ' de $' . number_format((float)$p['precio'], 2, ',', '.') : '';
    return $prefijo . $monto . ' (' . MEDIOS[$medio] . ')';
}

// ---------- POST /paquetes/{codigo}/cobro ----------
function ctrlCobrar(string $codigo): void
{
    $u = requerirUsuario();
    $medio = cuerpo()['medio'] ?? '';
    if (!isset(MEDIOS[$medio])) fallar('Medio de pago no válido');
    responder(transaccion(function () use ($u, $codigo, $medio) {
        $p = paqueteOFallar($codigo, true);
        if ($p['pagado']) fallar('Este envío ya figura como pagado', 409, 'ya_pagado');
        consulta(
            'UPDATE paquetes SET pagado = 1, medio_pago = ?, cobrado = UTC_TIMESTAMP(3), cobrado_por = ?, cobrado_deposito = ? WHERE codigo = ?',
            [$medio, $u['id'], $u['deposito'], $p['codigo']]
        );
        $mov = registrarMovimiento($u, $p['codigo'], 'cobro', $p['estado'], textoCobro($p, $medio, 'Cobro'));
        return ['paquete' => fmtPaquete(buscarPaquete($p['codigo'])), 'movimiento' => fmtMovimiento($mov)];
    }));
}

// ---------- POST /paquetes/{codigo}/entregar ----------
// Entrega con comprobante: foto y firma (archivos), quién lo recibió y, si paga el que recibe, el cobro.
function ctrlEntregar(string $codigo): void
{
    $u = requerirUsuario();
    $d = cuerpo();
    $medio = ($d['medio'] ?? '') ?: null;
    if ($medio !== null && !isset(MEDIOS[$medio])) fallar('Medio de pago no válido');
    $recibio = texto($d['recibio'] ?? '', 120);
    $codigo = normalizarCodigo($codigo);
    paqueteOFallar($codigo);
    // Primero se guardan las imágenes; si la entrega falla después, se borran
    $foto = guardarComprobante($codigo, 'foto');
    $firma = guardarComprobante($codigo, 'firma');
    try {
        responder(transaccion(function () use ($u, $codigo, $medio, $recibio, $foto, $firma) {
            $p = paqueteOFallar($codigo, true);
            if ($p['estado'] === 'entregado') fallar('Este paquete ya figura como entregado', 409, 'ya_entregado');
            $cobrar = !$p['pagado'] && $medio !== null;
            $c = $cobrar ? 1 : 0;
            consulta(
                'UPDATE paquetes SET estado = \'entregado\', entregado = UTC_TIMESTAMP(3), entregado_por = ?, entrega_recibio = ?,
                        entrega_foto = ?, entrega_firma = ?, repartidor = NULL,
                        pagado = IF(?, 1, pagado), medio_pago = IF(?, ?, medio_pago), cobrado = IF(?, UTC_TIMESTAMP(3), cobrado),
                        cobrado_por = IF(?, ?, cobrado_por), cobrado_deposito = IF(?, ?, cobrado_deposito)
                  WHERE codigo = ?',
                [$u['id'], $recibio, $foto, $firma, $c, $c, $medio, $c, $c, $u['id'], $c, $u['deposito'], $codigo]
            );
            $nota = 'Entregado' . ($recibio !== '' ? ' — recibió: ' . $recibio : '') . ($foto || $firma ? ' (con comprobante)' : '');
            $mov = registrarMovimiento($u, $codigo, 'cambio', 'entregado', $nota);
            $cobro = $cobrar ? registrarMovimiento($u, $codigo, 'cobro', 'entregado', textoCobro($p, $medio, 'Cobro contra entrega')) : null;
            return ['paquete' => fmtPaquete(buscarPaquete($codigo)), 'movimiento' => fmtMovimiento($mov), 'cobro' => fmtMovimiento($cobro)];
        }));
    } catch (Throwable $e) {
        foreach ([$foto, $firma] as $r) if ($r) @unlink(carpetaArchivos() . '/' . $r);
        throw $e;
    }
}

// ---------- PUT /paquetes/{codigo} ----------  (editar datos; también permite cambiar el código)
function ctrlEditarPaquete(string $codigo): void
{
    requerirUsuario();
    $d = cuerpo();
    responder(transaccion(function () use ($codigo, $d) {
        $p = paqueteOFallar($codigo, true);
        $nuevo = isset($d['codigo']) ? normalizarCodigo($d['codigo']) : $p['codigo'];
        if ($nuevo === '' || !preg_match('/^[A-Z0-9][A-Z0-9\-_.]{0,59}$/u', $nuevo)) fallar('Código no válido');
        if ($nuevo !== $p['codigo'] && buscarPaquete($nuevo)) fallar('Ya existe un paquete con ese código', 409, 'duplicado');
        $campos = [
            'codigo'       => $nuevo,
            'remitente'    => texto($d['remitente'] ?? $p['remitente'], 120),
            'destinatario' => texto($d['destinatario'] ?? $p['destinatario'], 120),
            'telefono'     => array_key_exists('telefono', $d) ? telefonoArgentino($d['telefono'], 'teléfono del destinatario') : $p['telefono'],
            'direccion'    => texto($d['direccion'] ?? $p['direccion'], 200),
            'descripcion'  => texto($d['descripcion'] ?? $p['descripcion'], 500),
            'peso'         => array_key_exists('peso', $d) ? numeroONulo($d['peso']) : $p['peso'],
            'precio'       => array_key_exists('precio', $d) ? numeroONulo($d['precio']) : $p['precio'],
        ];
        if (array_key_exists('zona', $d)) $campos['zona'] = zonaValida($d['zona']);
        if (array_key_exists('remitente_telefono', $d)) $campos['remitente_telefono'] = telefonoArgentino($d['remitente_telefono'], 'teléfono del remitente');
        if (array_key_exists('paga', $d)) $campos['paga'] = $d['paga'] === 'destinatario' ? 'destinatario' : 'remitente';
        $set = implode(', ', array_map(fn($k) => "$k = ?", array_keys($campos)));
        consulta("UPDATE paquetes SET $set WHERE codigo = ?", array_merge(array_values($campos), [$p['codigo']]));
        // Si cambió el código, las otras computadoras tienen que borrar el viejo
        if ($nuevo !== $p['codigo']) consulta('INSERT INTO eliminados (tabla, clave) VALUES (\'paquetes\', ?)', [$p['codigo']]);
        return fmtPaquete(buscarPaquete($nuevo));
    }));
}

// ---------- DELETE /paquetes/{codigo} ----------
function ctrlBorrarPaquete(string $codigo): void
{
    requerirUsuario();
    $p = paqueteOFallar($codigo);
    transaccion(function () use ($p) {
        consulta('DELETE FROM paquetes WHERE codigo = ?', [$p['codigo']]);
        consulta('INSERT INTO eliminados (tabla, clave) VALUES (\'paquetes\', ?)', [$p['codigo']]);
    });
    foreach ([$p['entrega_foto'], $p['entrega_firma']] as $r) if ($r) @unlink(carpetaArchivos() . '/' . $r);
    responder(['ok' => true]);
}

// ---------- GET /movimientos?desde=ISO&hasta=ISO ----------
function ctrlMovimientos(): void
{
    requerirUsuario();
    $desde = fechaBd($_GET['desde'] ?? null);
    $hasta = fechaBd($_GET['hasta'] ?? null);
    if (!$desde || !$hasta) fallar('Faltan las fechas desde y hasta');
    $movs = filas('SELECT * FROM movimientos WHERE fecha >= ? AND fecha < ? ORDER BY fecha DESC, id DESC LIMIT 1000', [$desde, $hasta]);
    responder(array_map('fmtMovimiento', $movs));
}

// ---------- POST /importar ----------  (respaldo de la primera versión del sistema: solo agrega lo que no existe)
function ctrlImportar(): void
{
    $u = requerirUsuario();
    $lista = cuerpo()['paquetes'] ?? [];
    if (!is_array($lista) || count($lista) > 20000) fallar('Respaldo no válido');
    $depositos = array_column(filas('SELECT id FROM depositos'), 'id');
    $nuevos = transaccion(function () use ($lista, $depositos, $u) {
        $nuevos = 0;
        foreach ($lista as $p) {
            $codigo = normalizarCodigo($p['codigo'] ?? '');
            if ($codigo === '' || buscarPaquete($codigo)) continue;
            $dep = in_array($p['deposito'] ?? null, $depositos, true) ? $p['deposito'] : null;
            consulta(
                'INSERT INTO paquetes (codigo, remitente, destinatario, telefono, direccion, descripcion, peso, precio, estado, deposito, creado, actualizado, creado_por)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                [
                    $codigo, texto($p['remitente'] ?? '', 120), texto($p['destinatario'] ?? '', 120), texto($p['telefono'] ?? '', 30),
                    texto($p['direccion'] ?? '', 200), texto($p['descripcion'] ?? '', 500), numeroONulo($p['peso'] ?? null),
                    numeroONulo($p['precio'] ?? null), in_array($p['estado'] ?? '', ESTADOS, true) ? $p['estado'] : 'deposito', $dep,
                    fechaBd($p['creado'] ?? null) ?? ahoraBd(), fechaBd($p['actualizado'] ?? ($p['creado'] ?? null)) ?? ahoraBd(), $u['id'],
                ]
            );
            foreach ($p['historial'] ?? [] as $h) {
                consulta(
                    'INSERT INTO movimientos (codigo, fecha, tipo, estado, nota, deposito, usuario_email) VALUES (?, ?, ?, ?, ?, ?, ?)',
                    [
                        $codigo, fechaBd($h['fecha'] ?? null) ?? ahoraBd(), in_array($h['tipo'] ?? '', TIPOS, true) ? $h['tipo'] : 'cambio',
                        in_array($h['estado'] ?? '', ESTADOS, true) ? $h['estado'] : 'deposito', texto($h['nota'] ?? '', 500),
                        in_array($h['deposito'] ?? null, $depositos, true) ? $h['deposito'] : null, $h['usuario_email'] ?? null,
                    ]
                );
            }
            $nuevos++;
        }
        return $nuevos;
    });
    responder(['total' => count($lista), 'nuevos' => $nuevos]);
}
