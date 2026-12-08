<?php
// =========================================================
// Consultas públicas (sin cuenta): tarifas para la página de clientes y seguimiento de paquetes
// =========================================================

// ---------- GET /publico/tarifas ----------
function ctrlTarifasPublicas(): void
{
    $t = tarifaActual();
    $zonas = filas('SELECT id, nombre FROM zonas ORDER BY orden, nombre');
    responder(array_map(fn($z) => [
        'id'              => $z['id'],
        'nombre'          => $z['nombre'],
        'desde'           => $t['precio_base'],
        'kg_incluidos'    => $t['kg_incluidos'],
        'precio_kg_extra' => $t['precio_kg_extra'],
    ], $zonas));
}

// ---------- GET /publico/seguimiento/{codigo} ----------
// Los códigos son correlativos (se pueden adivinar), así que NO se muestran nombres, direcciones ni teléfonos.
function ctrlSeguimiento(string $codigo): void
{
    responder(datosSeguimiento($codigo));
}

/** Estado e historial público de un paquete (null si no existe). */
function datosSeguimiento(string $codigo): ?array
{
    $p = buscarPaquete($codigo);
    if (!$p) return null;
    $nombreDep = fn($id) => $id ? valor('SELECT nombre FROM depositos WHERE id = ?', [$id]) : null;
    $eventos = filas("SELECT fecha, estado, tipo, deposito FROM movimientos WHERE codigo = ? AND tipo <> 'cobro' ORDER BY fecha", [$p['codigo']]);
    return [
        'codigo'      => $p['codigo'],
        'estado'      => $p['estado'],
        'creado'      => fechaIso($p['creado']),
        'actualizado' => fechaIso($p['actualizado']),
        'destino'     => $p['zona'] ? valor('SELECT nombre FROM zonas WHERE id = ?', [$p['zona']]) : null,
        'deposito'    => $nombreDep($p['deposito']),
        'entregado'   => fechaIso($p['entregado']),
        'eventos'     => array_map(fn($m) => [
            'fecha'    => fechaIso($m['fecha']),
            'estado'   => $m['estado'],
            'tipo'     => $m['tipo'],
            'deposito' => $nombreDep($m['deposito']),
        ], $eventos),
    ];
}
