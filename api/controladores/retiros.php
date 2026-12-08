<?php
// =========================================================
// Retiros a domicilio
//   * Clientes (sin cuenta): pedir, consultar con su código secreto y cancelar.
//   * Personal: asignar repartidor, marcar retirado (crea los paquetes) y cancelar.
// =========================================================

/**
 * Busca un pedido de retiro por id (opcionalmente bloqueándolo con FOR UPDATE) o corta con 404.
 */
function retiroOFallar(int $id, bool $bloquear = false): array
{
    $r = fila('SELECT * FROM retiros WHERE id = ?' . ($bloquear ? ' FOR UPDATE' : ''), [$id]);
    if (!$r) noEncontrado('Pedido de retiro no encontrado');
    return $r;
}

// ---------- POST /publico/retiros ----------  (el cliente pide que pasen a buscar un paquete)
function ctrlSolicitarRetiro(): void
{
    $d = cuerpo();
    $nombre = texto($d['nombre'] ?? '', 80);
    $telefono = telefonoArgentino($d['telefono'] ?? '', 'teléfono', true);
    $telNorm = preg_replace('/\D/', '', $telefono);
    $direccion = texto($d['direccion'] ?? '', 200);
    $destNombre = texto($d['dest_nombre'] ?? '', 80);
    $destDireccion = texto($d['dest_direccion'] ?? '', 200);
    $cantidad = (int)($d['cantidad'] ?? 1);
    // Peso aproximado de cada paquete (lo elige el cliente con una barra): sirve para mostrarle un precio estimado
    $pesoEst = numeroONulo($d['peso_estimado'] ?? null);
    if ($pesoEst !== null && ($pesoEst <= 0 || $pesoEst > 100)) fallar('El peso aproximado tiene que ser entre 0,1 y 100 kg');
    $lat = isset($d['lat']) && $d['lat'] !== null && $d['lat'] !== '' ? (float)$d['lat'] : null;
    $lng = isset($d['lng']) && $d['lng'] !== null && $d['lng'] !== '' ? (float)$d['lng'] : null;

    if (mb_strlen($nombre) < 2) fallar('Ingresá tu nombre');
    if (mb_strlen($direccion) < 4) fallar('Ingresá la dirección donde retiramos el paquete');
    if (mb_strlen($destNombre) < 2) fallar('Ingresá a quién le enviamos el paquete');
    if (mb_strlen($destDireccion) < 4) fallar('Ingresá la dirección de entrega');
    if ($cantidad < 1 || $cantidad > 20) fallar('La cantidad de bultos tiene que ser entre 1 y 20');
    if (($lat === null) !== ($lng === null) || ($lat !== null && ($lat < -56 || $lat > -20 || $lng < -75 || $lng > -52))) {
        fallar('La ubicación marcada en el mapa no es válida');
    }
    // Límites para evitar pedidos falsos o repetidos
    if ((int)valor("SELECT COUNT(*) FROM retiros WHERE telefono_norm = ? AND estado IN ('pendiente', 'asignado')", [$telNorm]) >= 3) {
        fallar('Ya tenés 3 pedidos de retiro pendientes. Esperá a que los retiremos o cancelá alguno.', 429, 'muchos_pedidos');
    }
    if ((int)valor('SELECT COUNT(*) FROM retiros WHERE creado > UTC_TIMESTAMP(3) - INTERVAL 1 MINUTE') >= 20) {
        fallar('Estamos recibiendo muchos pedidos. Probá de nuevo en un par de minutos.', 429, 'muchos_pedidos');
    }
    $token = uuid4();
    // El precio estimado lo calcula el servidor con la tarifa vigente (no se confía en lo que manda el cliente)
    $precioEst = $pesoEst !== null ? precioPorPeso($pesoEst) * $cantidad : null;
    consulta(
        'INSERT INTO retiros (token, cliente_nombre, telefono, telefono_norm, direccion, referencias, lat, lng, cantidad,
                              peso_estimado, precio_estimado, observaciones, dest_nombre, dest_telefono, dest_direccion, zona, paga)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
            $token, $nombre, $telefono, $telNorm, $direccion, texto($d['referencias'] ?? '', 200), $lat, $lng, $cantidad,
            $pesoEst, $precioEst,
            texto($d['observaciones'] ?? '', 300), $destNombre, telefonoArgentino($d['dest_telefono'] ?? '', 'teléfono de quien lo recibe'),
            $destDireccion, zonaValida($d['zona'] ?? null), ($d['paga'] ?? '') === 'destinatario' ? 'destinatario' : 'remitente',
        ]
    );
    $id = (int)bd()->lastInsertId();
    // Aviso push al personal de depósito (si falla, el pedido igual queda guardado)
    avisarRetiro($id, 'nuevo');
    responder(['numero' => numeroRetiro($id), 'token' => $token, 'precio_estimado' => $precioEst], 201);
}

// ---------- POST /publico/retiros/consultar {tokens: [...]} ----------  (el cliente ve solo sus pedidos)
function ctrlConsultarRetiros(): void
{
    responder(datosRetiros((array)(cuerpo()['tokens'] ?? [])));
}

/** Pedidos de retiro de un cliente, a partir de sus códigos secretos. */
function datosRetiros(array $tokens): array
{
    $tokens = array_values(array_slice(array_filter($tokens, 'is_string'), 0, 20));
    if (!$tokens) return [];
    $lista = filas('SELECT * FROM retiros WHERE token IN (' . marcadores($tokens) . ') ORDER BY creado DESC', $tokens);
    $out = [];
    foreach ($lista as $r) {
        $codigos = $r['codigos'] ? json_decode($r['codigos'], true) : [];
        $paquetes = $codigos
            ? array_map(fn($q) => [
                'codigo' => $q['codigo'], 'estado' => $q['estado'], 'pagado' => (bool)$q['pagado'],
                'peso' => $q['peso'] === null ? null : (float)$q['peso'], 'precio' => $q['precio'] === null ? null : (float)$q['precio'],
            ], filas('SELECT codigo, estado, peso, precio, pagado FROM paquetes WHERE codigo IN (' . marcadores($codigos) . ') ORDER BY codigo', $codigos))
            : [];
        $rep = $r['repartidor'] ? valor('SELECT nombre FROM usuarios WHERE id = ?', [$r['repartidor']]) : null;
        $out[] = [
            'numero'      => numeroRetiro((int)$r['id']),
            'token'       => $r['token'],
            'estado'      => $r['estado'],
            'creado'      => fechaIso($r['creado']),
            'asignado'    => fechaIso($r['asignado']),
            'retirado'    => fechaIso($r['retirado']),
            'direccion'   => $r['direccion'],
            'dest_nombre' => $r['dest_nombre'],
            'cantidad'    => (int)$r['cantidad'],
            'paga'        => $r['paga'],
            'peso_estimado'   => $r['peso_estimado'] === null ? null : (float)$r['peso_estimado'],
            'precio_estimado' => $r['precio_estimado'] === null ? null : (float)$r['precio_estimado'],
            'repartidor'  => $rep ? explode(' ', $rep)[0] : null,   // solo el primer nombre
            'paquetes'    => $paquetes,
        ];
    }
    return $out;
}

// ---------- POST /publico/retiros/cancelar {token} ----------
function ctrlCancelarRetiroCliente(): void
{
    $token = (string)(cuerpo()['token'] ?? '');
    $n = consulta("UPDATE retiros SET estado = 'cancelado' WHERE token = ? AND estado IN ('pendiente', 'asignado')", [$token])->rowCount();
    responder(['cancelado' => $n > 0]);
}

// ---------- PUT /retiros/{id}/repartidor {repartidor} ----------  (asignar o desasignar)
function ctrlAsignarRetiro(string $id): void
{
    $u = requerirUsuario();
    $rep = (cuerpo()['repartidor'] ?? null) ?: null;
    if ($rep !== null && !valor("SELECT 1 FROM usuarios WHERE id = ? AND activo = 1", [$rep])) fallar('El repartidor no existe');
    $n = $rep
        ? consulta(
            "UPDATE retiros SET repartidor = ?, estado = 'asignado', asignado = UTC_TIMESTAMP(3), asignado_por = ?
              WHERE id = ? AND estado IN ('pendiente', 'asignado')",
            [$rep, $u['id'], (int)$id]
        )->rowCount()
        : consulta(
            "UPDATE retiros SET repartidor = NULL, estado = 'pendiente', asignado = NULL, asignado_por = NULL
              WHERE id = ? AND estado IN ('pendiente', 'asignado')",
            [(int)$id]
        )->rowCount();
    $r = fila('SELECT * FROM retiros WHERE id = ?', [(int)$id]);
    if (!$r) noEncontrado('Pedido de retiro no encontrado');
    if ($n === 0 && !in_array($r['estado'], ['pendiente', 'asignado'], true)) responder(null);  // ya no está pendiente
    if ($rep) avisarRetiro((int)$id, 'asignado');
    responder(fmtRetiro(fila('SELECT * FROM retiros WHERE id = ?', [(int)$id])));
}

// ---------- POST /retiros/{id}/cancelar ----------
function ctrlCancelarRetiro(string $id): void
{
    requerirUsuario();
    $n = consulta("UPDATE retiros SET estado = 'cancelado' WHERE id = ? AND estado IN ('pendiente', 'asignado')", [(int)$id])->rowCount();
    responder($n ? fmtRetiro(fila('SELECT * FROM retiros WHERE id = ?', [(int)$id])) : null);
}

// ---------- POST /retiros/{id}/retirado {pesos: [kg, kg, …], medio} ----------
// Crea un paquete por bulto (código automático), "en tránsito" hacia el depósito, con los datos del cliente.
// El repartidor pesa cada paquete con la balanza: con el PESO REAL se calcula el precio final de cada uno.
// Si paga el que manda, el repartidor cobra ahí mismo (medio: efectivo, transferencia o mercadopago) y el cobro
// queda a su nombre (su caja del día). Si paga el que recibe, se cobra al entregar.
// Sin "pesos" funciona como antes: crea los paquetes sin peso ni precio (para cargarlos después).
function ctrlMarcarRetirado(string $id): void
{
    $u = requerirUsuario();
    $d = cuerpo();
    $pesos = null;
    if (isset($d['pesos'])) {
        if (!is_array($d['pesos']) || count($d['pesos']) < 1 || count($d['pesos']) > 20) fallar('Cargá el peso de cada paquete (entre 1 y 20 paquetes)');
        $pesos = array_map(function ($p) {
            $kg = numeroONulo($p);
            if ($kg === null || $kg <= 0 || $kg > 200) fallar('Cada peso tiene que ser entre 0,1 y 200 kg');
            return $kg;
        }, array_values($d['pesos']));
    }
    $medio = ($d['medio'] ?? '') ?: null;
    if ($medio !== null && !isset(MEDIOS[$medio])) fallar('Medio de pago no válido');
    responder(transaccion(function () use ($u, $id, $pesos, $medio) {
        $r = retiroOFallar((int)$id, true);
        if ($r['estado'] === 'retirado') return ['codigos' => json_decode($r['codigos'] ?: '[]', true), 'ya_estaba' => true];
        if ($r['estado'] === 'cancelado') fallar('El cliente canceló este pedido', 409, 'cancelado');
        // La cantidad real es la que pesó el repartidor (puede no coincidir con la que pidió el cliente)
        $cant = $pesos !== null ? count($pesos) : (int)$r['cantidad'];
        $cobrar = $pesos !== null && $r['paga'] === 'remitente' && $medio !== null;
        $tarifa = tarifaActual();
        $codigos = [];
        $total = 0.0;
        for ($i = 1; $i <= $cant; $i++) {
            $obs = array_filter([$r['observaciones'], $cant > 1 ? "Bulto $i de $cant" : '']);
            $peso = $pesos !== null ? $pesos[$i - 1] : null;
            $precio = $peso !== null ? precioPorPeso($peso, $tarifa) : null;
            $res = crearPaquete($u, [
                'codigo' => '', 'remitente' => $r['cliente_nombre'], 'remitente_telefono' => $r['telefono'],
                'destinatario' => $r['dest_nombre'], 'telefono' => $r['dest_telefono'], 'direccion' => $r['dest_direccion'],
                'descripcion' => implode(' — ', $obs), 'estado' => 'transito', 'tipo' => 'alta',
                'nota' => 'Retirado a domicilio (pedido ' . numeroRetiro((int)$r['id']) . ')' . ($peso !== null ? ' — pesado en el domicilio' : ''),
                'zona' => $r['zona'], 'paga' => $r['paga'], 'validar_telefonos' => false,
                'peso' => $peso, 'precio' => $precio, 'pagado' => $cobrar, 'medio_pago' => $cobrar ? $medio : null,
            ]);
            $p = $res['paquete'];
            if ($cobrar) registrarMovimiento($u, $p['codigo'], 'cobro', 'transito', textoCobro(['precio' => $precio], $medio, 'Cobro al retirar'));
            $codigos[] = $p['codigo'];
            $total += (float)($precio ?? 0);
        }
        consulta(
            "UPDATE retiros SET estado = 'retirado', retirado = UTC_TIMESTAMP(3), retirado_por = ?, codigos = ?, cantidad = ? WHERE id = ?",
            [$u['id'], json_encode($codigos), $cant, (int)$r['id']]
        );
        return ['codigos' => $codigos, 'total' => $pesos !== null ? $total : null, 'cobrado' => $cobrar ? $total : 0, 'medio' => $cobrar ? $medio : null];
    }));
}
