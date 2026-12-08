<?php
// =========================================================
// Gastos de la empresa (centralización de gastos)
// Todos los gastos quedan en un solo lugar: combustible, sueldos, alquiler, servicios, etc.
// Se restan de lo facturado para ver la ganancia real (Ganancias) y, si se pagaron en efectivo,
// se descuentan del efectivo que cada uno tiene que rendir (Caja del día).
//
// Permisos: cualquier usuario puede cargar sus gastos (ej: el repartidor carga la nafta).
// El repartidor ve solo los suyos. Solo quien lo cargó o un administrador puede cambiarlo o borrarlo.
// =========================================================

const CATEGORIAS_GASTO = ['combustible', 'vehiculo', 'sueldos', 'alquiler', 'servicios', 'insumos', 'impuestos', 'otros'];

/** Datos de un gasto tal como los recibe el sistema */
function fmtGasto(?array $g): ?array
{
    if (!$g) return null;
    return [
        'id'          => (int)$g['id'],
        'fecha'       => $g['fecha'],                       // día del gasto (AAAA-MM-DD)
        'categoria'   => $g['categoria'],
        'descripcion' => $g['descripcion'],
        'monto'       => (float)$g['monto'],
        'medio_pago'  => $g['medio_pago'],
        'deposito'    => $g['deposito'],
        'usuario'     => $g['usuario'],
        'creado'      => fechaIso($g['creado']),
    ];
}

/** Valida y arma los datos de un gasto a partir de lo que mandó el usuario */
function datosGasto(array $d): array
{
    $fecha = (string)($d['fecha'] ?? '');
    $dt = DateTime::createFromFormat('!Y-m-d', $fecha);
    if (!$dt || $dt->format('Y-m-d') !== $fecha) fallar('Fecha no válida');
    if ($fecha > (new DateTime('+1 day'))->format('Y-m-d')) fallar('La fecha del gasto no puede ser futura');
    $categoria = (string)($d['categoria'] ?? '');
    if (!in_array($categoria, CATEGORIAS_GASTO, true)) fallar('Categoría no válida');
    $monto = numeroONulo($d['monto'] ?? null);
    if ($monto === null || $monto <= 0) fallar('El monto tiene que ser mayor a cero');
    if ($monto > 100000000) fallar('El monto es demasiado grande');
    $medio = (string)($d['medio_pago'] ?? '');
    if (!isset(MEDIOS[$medio])) fallar('Medio de pago no válido');
    return [$fecha, $categoria, texto($d['descripcion'] ?? '', 200), $monto, $medio];
}

/** Trae un gasto y verifica que el usuario lo pueda modificar (quien lo cargó o un administrador) */
function gastoPropio(array $u, string $id): array
{
    $g = fila('SELECT * FROM gastos WHERE id = ?', [(int)$id]);
    if (!$g) noEncontrado('Gasto no encontrado');
    if (!$u['admin'] && $g['usuario'] !== $u['id']) fallar('Solo quien cargó el gasto o un administrador puede cambiarlo.', 403, 'prohibido');
    return $g;
}

// ---------- GET /gastos?desde=AAAA-MM-DD&hasta=AAAA-MM-DD ----------
function ctrlListarGastos(): void
{
    $u = requerirUsuario();
    $desde = (string)($_GET['desde'] ?? '');
    $hasta = (string)($_GET['hasta'] ?? '');
    foreach ([$desde, $hasta] as $f) if ($f !== '' && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $f)) fallar('Fecha no válida');
    $sql = 'SELECT * FROM gastos WHERE 1 = 1';
    $p = [];
    if ($desde !== '') { $sql .= ' AND fecha >= ?'; $p[] = $desde; }
    if ($hasta !== '') { $sql .= ' AND fecha <= ?'; $p[] = $hasta; }
    if ($u['rol'] === 'repartidor' && !$u['admin']) { $sql .= ' AND usuario = ?'; $p[] = $u['id']; }
    responder(array_map('fmtGasto', filas($sql . ' ORDER BY fecha DESC, id DESC LIMIT 5000', $p)));
}

// ---------- POST /gastos {fecha, categoria, descripcion, monto, medio_pago} ----------
function ctrlCrearGasto(): void
{
    $u = requerirUsuario();
    [$fecha, $categoria, $descripcion, $monto, $medio] = datosGasto(cuerpo());
    consulta(
        'INSERT INTO gastos (fecha, categoria, descripcion, monto, medio_pago, deposito, usuario) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [$fecha, $categoria, $descripcion, $monto, $medio, $u['deposito'], $u['id']]
    );
    responder(fmtGasto(fila('SELECT * FROM gastos WHERE id = ?', [(int)bd()->lastInsertId()])), 201);
}

// ---------- PUT /gastos/{id} ----------
function ctrlEditarGasto(string $id): void
{
    $u = requerirUsuario();
    gastoPropio($u, $id);
    [$fecha, $categoria, $descripcion, $monto, $medio] = datosGasto(cuerpo());
    consulta(
        'UPDATE gastos SET fecha = ?, categoria = ?, descripcion = ?, monto = ?, medio_pago = ? WHERE id = ?',
        [$fecha, $categoria, $descripcion, $monto, $medio, (int)$id]
    );
    responder(fmtGasto(fila('SELECT * FROM gastos WHERE id = ?', [(int)$id])));
}

// ---------- DELETE /gastos/{id} ----------
function ctrlBorrarGasto(string $id): void
{
    $u = requerirUsuario();
    gastoPropio($u, $id);
    consulta('DELETE FROM gastos WHERE id = ?', [(int)$id]);
    responder(['ok' => true]);
}
