<?php
// =========================================================
// Carga DATOS DE DEMOSTRACIÓN (inventados) para mostrar el sistema, por ejemplo en la facultad.
// ¡BORRA TODOS LOS DATOS de la base configurada en api/config.php! No usar con la base real de la empresa.
//
// Uso:  C:\xampp\php\php.exe api\herramientas\cargar_demo.php --si-borrar-todo
// (o doble clic en cargar-demo.bat)
//
// Usuarios que crea (contraseña de todos: Perico2026):
//   admin@perico.com     Administrador, Depósito Formosa
//   alejo@perico.com     Depósito Formosa
//   lara@perico.com      Depósito El Chorro
//   juan@perico.com      Repartidor
// =========================================================
if (PHP_SAPI !== 'cli') { http_response_code(403); exit('Solo desde la consola'); }
if (!in_array('--si-borrar-todo', $argv, true)) {
    fwrite(STDERR, "Esto BORRA todos los datos y carga datos inventados.\nPara confirmar: php cargar_demo.php --si-borrar-todo\n");
    exit(1);
}

require __DIR__ . '/../lib/respuesta.php';
require __DIR__ . '/../lib/bd.php';
function config(): array { static $c; return $c ??= require __DIR__ . '/../config.php'; }

mt_srand(2026);   // siempre los mismos datos
$clave = password_hash('Perico2026', PASSWORD_DEFAULT);
$utc = new DateTimeZone('UTC');
$f = fn(DateTime $d) => $d->format('Y-m-d H:i:s.v');
// Fecha "hace N días" en horario de trabajo (8 a 19 hs de Argentina = 11 a 22 UTC)
function haceDias(float $dias, ?int $hora = null): DateTime {
    $d = new DateTime('now', new DateTimeZone('UTC'));
    $d->modify('-' . (int)floor($dias) . ' days');
    $h = $hora ?? mt_rand(11, 21);
    $d->setTime($h, mt_rand(0, 59), mt_rand(0, 59));
    if ($d > new DateTime('now', new DateTimeZone('UTC'))) $d->modify('-1 day');
    return $d;
}
$elegir = fn(array $a) => $a[mt_rand(0, count($a) - 1)];

$pdo = bd();
$pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
foreach (['movimientos', 'paquetes', 'retiros', 'suscripciones_push', 'sesiones', 'intentos_login', 'eliminados', 'gastos', 'usuarios'] as $t) $pdo->exec("DELETE FROM $t");
$pdo->exec('ALTER TABLE gastos AUTO_INCREMENT = 1');
$pdo->exec('ALTER TABLE movimientos AUTO_INCREMENT = 1');
$pdo->exec('ALTER TABLE retiros AUTO_INCREMENT = 1');
$pdo->exec('ALTER TABLE eliminados AUTO_INCREMENT = 1');
$pdo->exec('SET FOREIGN_KEY_CHECKS = 1');
consulta("UPDATE secuencias SET valor = 0 WHERE nombre = 'paquetes'");
consulta("INSERT INTO ajustes (clave, valor) VALUES ('tarifa', ?) ON DUPLICATE KEY UPDATE valor = VALUES(valor)",
    [json_encode(['precio_base' => 25000, 'kg_incluidos' => 10, 'precio_kg_extra' => 1000])]);

// ---------- Usuarios ----------
$U = [
    'admin' => ['email' => 'admin@perico.com', 'nombre' => 'Santino', 'deposito' => 'formosa', 'rol' => 'deposito', 'admin' => 1],
    'alejo' => ['email' => 'alejo@perico.com', 'nombre' => 'Alejo', 'deposito' => 'formosa', 'rol' => 'deposito', 'admin' => 0],
    'lara'  => ['email' => 'lara@perico.com', 'nombre' => 'Lara', 'deposito' => 'el_chorro', 'rol' => 'deposito', 'admin' => 0],
    'juan'  => ['email' => 'juan@perico.com', 'nombre' => 'Juan', 'deposito' => null, 'rol' => 'repartidor', 'admin' => 0],
];
foreach ($U as $k => &$u) {
    $u['id'] = uuid4();
    consulta('INSERT INTO usuarios (id, email, password_hash, nombre, deposito, rol, admin) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [$u['id'], $u['email'], $clave, $u['nombre'], $u['deposito'], $u['rol'], $u['admin']]);
}
unset($u);

/**
 * Agrega un movimiento al historial de la demo con una fecha dada (para simular semanas de uso).
 */
function mov(array $u, string $codigo, DateTime $fecha, string $tipo, string $estado, string $nota, ?string $dep = 'usar_usuario'): void {
    consulta('INSERT INTO movimientos (codigo, fecha, tipo, estado, nota, usuario, usuario_email, deposito) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [$codigo, $fecha->format('Y-m-d H:i:s.v'), $tipo, $estado, $nota, $u['id'], $u['email'], $dep === 'usar_usuario' ? $u['deposito'] : $dep]);
}

// ---------- Paquetes ----------
$remitentes = ['Tienda La Esquina', 'Ferretería Don Pedro', 'Bazar Norte', 'Farmacia Central', 'Librería El Saber', 'Agro Formosa', 'Moda Joven', 'Electro Hogar', 'Marta Ruiz', 'Carlos Benítez'];
$destinatarios = ['Ana Pérez', 'Luis Díaz', 'Carla Gómez', 'Pedro Sosa', 'Rosa Benítez', 'Jorge Acosta', 'Lucía Romero', 'Diego Fernández', 'Sofía Martínez', 'Hugo Ramírez', 'Elena Ruiz', 'Martín López', 'Paula Giménez', 'Raúl Ortiz', 'Valeria Núñez'];
$calles = ['San Martín', 'Belgrano', 'Rivadavia', 'Mitre', 'Av. 25 de Mayo', 'España', 'Moreno', 'Saavedra', 'Fontana', 'Av. Gutnisky', 'Brandsen', 'Padre Patiño'];
$descr = ['', '', 'Frágil', 'Caja chica', 'Documentación', 'Ropa', 'Repuestos', 'Electrodoméstico', 'Libros'];
$medios = ['efectivo', 'efectivo', 'transferencia', 'mercadopago'];
$tel = fn() => '370 4' . mt_rand(100000, 999999);
$precioPeso = fn(float $kg) => 25000 + max(0, (int)ceil(round($kg - 10, 3))) * 1000;

// Estado final según la antigüedad: los viejos ya se entregaron, los recientes están en camino
function estadoSegunDias(float $dias): string {
    $r = mt_rand(1, 100);
    if ($dias > 7) return $r <= 92 ? 'entregado' : ($r <= 96 ? 'devuelto' : 'retenido');
    if ($dias > 2) return $r <= 55 ? 'entregado' : ($r <= 70 ? 'deposito' : ($r <= 82 ? 'reparto' : ($r <= 94 ? 'transito' : 'retenido')));
    return $r <= 45 ? 'deposito' : ($r <= 65 ? 'transito' : ($r <= 85 ? 'reparto' : 'entregado'));
}
$n = 0;
for ($i = 0; $i < 120; $i++) {
    {
        $n++;
        consulta("UPDATE secuencias SET valor = valor + 1 WHERE nombre = 'paquetes'");
        $codigo = 'PE' . str_pad((string)$n, 7, '0', STR_PAD_LEFT);
        // Más paquetes en los días recientes (el negocio crece) y repartidos en 45 días
        $dias = round(45 * pow(mt_rand(0, 1000) / 1000, 1.25), 1);
        $final = estadoSegunDias($dias);
        $alta = haceDias($dias);
        $origen = mt_rand(0, 3) ? $U['alejo'] : $U['admin'];
        $destinoChorro = mt_rand(0, 2) === 0;
        $zona = $destinoChorro ? 'el_chorro' : (mt_rand(0, 4) ? 'formosa' : 'otras');
        $peso = round(mt_rand(5, 180) / 10, 1);
        $precio = $precioPeso($peso);
        $paga = mt_rand(0, 2) ? 'remitente' : 'destinatario';
        $pagado = $paga === 'remitente';
        $medio = $pagado ? $elegir($medios) : null;
        $p = [
            'codigo' => $codigo, 'remitente' => $elegir($remitentes), 'remitente_telefono' => $tel(), 'destinatario' => $elegir($destinatarios),
            'telefono' => $tel(), 'direccion' => $elegir($calles) . ' ' . mt_rand(100, 2500) . ($destinoChorro ? ', El Chorro' : ', Formosa'),
            'descripcion' => $elegir($descr), 'peso' => $peso, 'precio' => $precio, 'estado' => $final, 'deposito' => 'formosa', 'zona' => $zona,
            'paga' => $paga, 'pagado' => $pagado ? 1 : 0, 'medio_pago' => $medio, 'cobrado' => $pagado ? $f($alta) : null,
            'cobrado_por' => $pagado ? $origen['id'] : null, 'cobrado_deposito' => $pagado ? 'formosa' : null,
            'entregado' => null, 'entregado_por' => null, 'entrega_recibio' => '', 'repartidor' => null,
            'creado' => $f($alta), 'creado_por' => $origen['id'], 'actualizado' => $f($alta),
        ];
        $movs = [[$origen, $alta, 'entrada', 'deposito', 'Ingreso al depósito']];
        if ($pagado) $movs[] = [$origen, (clone $alta)->modify('+1 minute'), 'cobro', 'deposito', 'Cobro de $' . number_format($precio, 2, ',', '.') . ' (' . ($medio === 'mercadopago' ? 'Mercado Pago' : $medio) . ')'];
        $t = clone $alta;
        $ahora = new DateTime('now', $utc);
        $paso = function (int $horas) use (&$t, $ahora) {
            $x = (clone $t)->modify("+$horas hours");
            if ($x > $ahora) $x = (clone $ahora)->modify('-' . mt_rand(1, 20) . ' minutes');
            return $x < $t ? (clone $t)->modify('+1 minute') : $x;
        };
        // Si va a El Chorro: pasa por el otro depósito
        if ($destinoChorro) {
            $t = $paso(mt_rand(2, 6)); $movs[] = [$origen, $t, 'salida', 'transito', 'Salida: En tránsito'];
            if ($final !== 'transito') { $t = $paso(mt_rand(8, 20)); $movs[] = [$U['lara'], $t, 'entrada', 'deposito', 'Llegó desde Depósito Formosa (despachó ' . $origen['nombre'] . ')']; $p['deposito'] = 'el_chorro'; }
        } elseif ($final === 'transito') {
            $t = $paso(mt_rand(2, 6)); $movs[] = [$origen, $t, 'salida', 'transito', 'Salida: En tránsito'];
        }
        if (in_array($final, ['reparto', 'entregado', 'retenido', 'devuelto'], true)) {
            $t = $paso(mt_rand(1, 4)); $movs[] = [$U['juan'], $t, 'salida', 'reparto', 'Lo llevo para entregar'];
            $p['repartidor'] = $U['juan']['id'];
        }
        if ($final === 'entregado') {
            $t = $paso(mt_rand(1, 5));
            $recibio = explode(' ', $p['destinatario'])[0];
            $movs[] = [$U['juan'], $t, 'cambio', 'entregado', "Entregado — recibió: $recibio (con comprobante)"];
            $p['entregado'] = $f($t); $p['entregado_por'] = $U['juan']['id']; $p['entrega_recibio'] = $recibio; $p['repartidor'] = null;
            if (!$pagado) {
                $m = $elegir($medios);
                $movs[] = [$U['juan'], (clone $t)->modify('+1 minute'), 'cobro', 'entregado', 'Cobro contra entrega de $' . number_format($precio, 2, ',', '.') . ' (' . ($m === 'mercadopago' ? 'Mercado Pago' : $m) . ')'];
                $p['pagado'] = 1; $p['medio_pago'] = $m; $p['cobrado'] = $f($t); $p['cobrado_por'] = $U['juan']['id']; $p['cobrado_deposito'] = null;
            }
        } elseif ($final === 'retenido') {
            $t = $paso(mt_rand(1, 5)); $movs[] = [$U['juan'], $t, 'cambio', 'retenido', 'No entregado: No había nadie en el domicilio'];
            $p['repartidor'] = null;
        } elseif ($final === 'devuelto') {
            $t = $paso(mt_rand(1, 5)); $movs[] = [$U['juan'], $t, 'cambio', 'retenido', 'No entregado: Dirección incorrecta'];
            $t = $paso(mt_rand(20, 30)); $movs[] = [$U['alejo'], $t, 'cambio', 'devuelto', 'Devuelto al remitente'];
            $p['repartidor'] = null;
        }
        $p['actualizado'] = $f($t);
        $cols = array_keys($p);
        consulta('INSERT INTO paquetes (' . implode(', ', $cols) . ') VALUES (' . marcadores($cols) . ')', array_values($p));
        foreach ($movs as [$u, $fecha, $tipo, $estado, $nota]) mov($u, $codigo, $fecha, $tipo, $estado, $nota, $u['rol'] === 'repartidor' ? null : $u['deposito']);
    }
}

// ---------- Retiros a domicilio (pedidos de clientes, con ubicación en Formosa) ----------
$retiros = [
    ['Marta Ruiz', 'Av. 25 de Mayo 450, Formosa', -26.1845, -58.1752, 'pendiente', 2, 'Luis Díaz', 'San Martín 50, El Chorro', 'el_chorro', 'portón verde'],
    ['Carlos Benítez', 'Belgrano 1200, Formosa', -26.1791, -58.1690, 'pendiente', 1, 'Ana Pérez', 'Mitre 320, Formosa', 'formosa', ''],
    ['Graciela Sosa', 'Av. Gutnisky 2100, Formosa', -26.1950, -58.1880, 'asignado', 1, 'Pedro Sosa', 'Rivadavia 80, Formosa', 'formosa', 'timbre 2B'],
    ['Bazar Norte', 'Padre Patiño 900, Formosa', -26.1720, -58.1810, 'asignado', 3, 'Lucía Romero', 'España 1500, Formosa', 'formosa', 'local comercial'],
    ['Hugo Ramírez', 'Saavedra 640, Formosa', -26.1880, -58.1655, 'pendiente', 1, 'Sofía Martínez', 'Fontana 210, Formosa', 'formosa', ''],
];
foreach ($retiros as $i => [$cli, $dir, $lat, $lng, $estado, $cant, $dest, $destDir, $zona, $ref]) {
    $creado = (new DateTime('now', $utc))->modify('-' . (25 + $i * 35) . ' minutes');
    $t = $tel();
    consulta('INSERT INTO retiros (token, creado, estado, cliente_nombre, telefono, telefono_norm, direccion, referencias, lat, lng, cantidad, dest_nombre, dest_direccion, zona, paga, repartidor, asignado, asignado_por, avisado_nuevo)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)',
        [uuid4(), $f($creado), $estado, $cli, $t, str_replace(' ', '', $t), $dir, $ref, $lat, $lng, $cant, $dest, $destDir, $zona, 'remitente',
         $estado === 'asignado' ? $U['juan']['id'] : null, $estado === 'asignado' ? $f((clone $creado)->modify('+10 minutes')) : null,
         $estado === 'asignado' ? $U['admin']['id'] : null]);
}

// ---------- Gastos de los últimos 3 meses (centralización de gastos) ----------
$gastoDemo = function (int $dias, string $cat, string $desc, float $monto, string $medio, array $u) {
    $fecha = (new DateTime('now', new DateTimeZone('America/Argentina/Buenos_Aires')))->modify("-$dias days")->format('Y-m-d');
    consulta('INSERT INTO gastos (fecha, categoria, descripcion, monto, medio_pago, deposito, usuario) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [$fecha, $cat, $desc, $monto, $medio, $u['deposito'], $u['id']]);
};
$nGastos = 0;
for ($mes = 0; $mes < 3; $mes++) {
    $base = $mes * 30;
    $gastoDemo($base + 3, 'alquiler', 'Alquiler depósito El Chorro', 250000, 'transferencia', $U['admin']); $nGastos++;
    $gastoDemo($base + 9, 'servicios', 'Luz, agua e internet de los depósitos', 48000 + mt_rand(0, 9) * 1000, 'mercadopago', $U['admin']); $nGastos++;
    $gastoDemo($base + 15, 'sueldos', 'Viáticos del repartidor', 120000, 'efectivo', $U['admin']); $nGastos++;
    $gastoDemo($base + 12, 'insumos', 'Cajas, cinta de embalar y etiquetas', 15000 + mt_rand(0, 8) * 1000, 'efectivo', $U['alejo']); $nGastos++;
    $gastoDemo($base + 20, 'impuestos', 'Monotributo', 38000, 'transferencia', $U['admin']); $nGastos++;
    for ($sem = 0; $sem < 4; $sem++) { $gastoDemo($base + $sem * 7, 'combustible', 'Nafta de la moto de reparto', 6000 + mt_rand(0, 6) * 500, 'efectivo', $U['juan']); $nGastos++; }
}
$gastoDemo(18, 'vehiculo', 'Cambio de aceite y cubierta trasera', 65000, 'efectivo', $U['lara']); $nGastos++;

$tot = valor('SELECT COUNT(*) FROM paquetes');
$movs = valor('SELECT COUNT(*) FROM movimientos');
echo "Datos de demostración cargados: $tot paquetes, $movs movimientos, " . count($retiros) . " pedidos de retiro, $nGastos gastos.\n";
echo "Usuarios (contraseña Perico2026): admin@perico.com (admin), alejo@perico.com, lara@perico.com, juan@perico.com (repartidor)\n";
