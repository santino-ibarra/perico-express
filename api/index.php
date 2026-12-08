<?php
// =========================================================
// Perico Express — API REST (PHP + MySQL)
// Punto de entrada único: todos los pedidos a /api/... llegan acá (ver .htaccess)
// y el enrutador los manda al controlador que corresponde.
//
// Respuestas: JSON. Errores: {"error": {"codigo": "...", "mensaje": "..."}} con el código HTTP adecuado.
// Autenticación del personal: encabezado "Authorization: Bearer <token>" (POST /auth/ingresar).
// =========================================================
declare(strict_types=1);

require __DIR__ . '/lib/respuesta.php';
require __DIR__ . '/lib/bd.php';
require __DIR__ . '/lib/formato.php';
require __DIR__ . '/lib/sesion.php';
require __DIR__ . '/lib/push.php';
require __DIR__ . '/controladores/auth.php';
require __DIR__ . '/controladores/paquetes.php';
require __DIR__ . '/controladores/comprobantes.php';
require __DIR__ . '/controladores/datos.php';
require __DIR__ . '/controladores/retiros.php';
require __DIR__ . '/controladores/publico.php';
require __DIR__ . '/controladores/gastos.php';

/**
 * Lee la configuración (api/config.php) una sola vez y la guarda en memoria.
 * config.php tiene los datos de la base y las claves secretas, por eso no se sube a ningún repositorio.
 */
function config(): array
{
    static $c = null;
    if ($c === null) {
        $archivo = __DIR__ . '/config.php';
        if (!is_file($archivo)) fallar('Falta el archivo api/config.php (copiá config.ejemplo.php y completalo)', 500, 'sin_config');
        $c = require $archivo;
    }
    return $c;
}

// ---------- Rutas: [método, ruta, controlador] ----------
// {c} = código de paquete, {id} = número
const RUTAS = [
    // Personal: sesión y perfil
    ['POST',   '/auth/ingresar',                'ctrlIngresar'],
    ['POST',   '/auth/salir',                   'ctrlSalir'],
    ['GET',    '/auth/yo',                      'ctrlYo'],
    ['PUT',    '/perfil',                       'ctrlPerfil'],
    ['PUT',    '/perfil/clave',                 'ctrlCambiarClave'],
    // Administración de usuarios
    ['GET',    '/usuarios',                     'ctrlListarUsuarios'],
    ['POST',   '/usuarios',                     'ctrlCrearUsuario'],
    ['PUT',    '/usuarios/{id}',                'ctrlEditarUsuario'],
    // Datos y sincronización
    ['GET',    '/datos',                        'ctrlDatosIniciales'],
    ['GET',    '/cambios',                      'ctrlCambios'],
    ['GET',    '/movimientos',                  'ctrlMovimientos'],
    ['POST',   '/importar',                     'ctrlImportar'],
    // Paquetes
    ['POST',   '/paquetes',                     'ctrlCrearPaquete'],
    ['GET',    '/paquetes/{c}',                 'ctrlTraerPaquete'],
    ['PUT',    '/paquetes/{c}',                 'ctrlEditarPaquete'],
    ['DELETE', '/paquetes/{c}',                 'ctrlBorrarPaquete'],
    ['GET',    '/paquetes/{c}/movimientos',     'ctrlHistorial'],
    ['POST',   '/paquetes/{c}/mover',           'ctrlMover'],
    ['POST',   '/paquetes/{c}/cobro',           'ctrlCobrar'],
    ['POST',   '/paquetes/{c}/entregar',        'ctrlEntregar'],
    // Comprobantes de entrega
    ['POST',   '/comprobantes/enlaces',         'ctrlEnlacesComprobantes'],
    ['GET',    '/comprobantes/ver',             'ctrlVerComprobante'],
    // Retiros (personal)
    ['PUT',    '/retiros/{id}/repartidor',      'ctrlAsignarRetiro'],
    ['POST',   '/retiros/{id}/retirado',        'ctrlMarcarRetirado'],
    ['POST',   '/retiros/{id}/cancelar',        'ctrlCancelarRetiro'],
    // Gastos (centralización de gastos)
    ['GET',    '/gastos',                       'ctrlListarGastos'],
    ['POST',   '/gastos',                       'ctrlCrearGasto'],
    ['PUT',    '/gastos/{id}',                  'ctrlEditarGasto'],
    ['DELETE', '/gastos/{id}',                  'ctrlBorrarGasto'],
    // Tarifas
    ['PUT',    '/tarifa',                       'ctrlGuardarTarifa'],
    ['PUT',    '/zonas',                        'ctrlGuardarZonas'],
    // Avisos push
    ['GET',    '/push/clave',                   'ctrlClavePush'],
    ['POST',   '/push/suscripciones',           'ctrlGuardarSuscripcion'],
    ['DELETE', '/push/suscripciones',           'ctrlBorrarSuscripcion'],
    // Público (clientes, sin cuenta)
    ['GET',    '/publico/tarifas',              'ctrlTarifasPublicas'],
    ['POST',   '/publico/retiros',              'ctrlSolicitarRetiro'],
    ['POST',   '/publico/retiros/consultar',    'ctrlConsultarRetiros'],
    ['POST',   '/publico/retiros/cancelar',     'ctrlCancelarRetiroCliente'],
    ['GET',    '/publico/seguimiento/{c}',      'ctrlSeguimiento'],
];

/** Ruta pedida, sin la carpeta donde está la API (ej: /perico/api/paquetes/PE1 → /paquetes/PE1) */
function rutaPedida(): string
{
    if (isset($_GET['r'])) return '/' . trim((string)$_GET['r'], '/');   // por si el servidor no tiene mod_rewrite
    $ruta = rawurldecode(parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/');
    $base = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '')), '/');
    if ($base !== '' && strpos($ruta, $base) === 0) $ruta = substr($ruta, strlen($base));
    $ruta = preg_replace('#^/index\.php#', '', $ruta);
    return '/' . trim($ruta, '/');
}

/**
 * CORS: le dice al navegador qué OTROS sitios pueden usar esta API.
 * Por defecto ninguno: las páginas del sistema están en el mismo servidor y no lo necesitan.
 * (La app de React Native tampoco: CORS es una regla solo de los navegadores.)
 */
function cors(): void
{
    $origen = $_SERVER['HTTP_ORIGIN'] ?? '';
    if ($origen !== '' && in_array($origen, config()['origenes_permitidos'] ?? [], true)) {
        header('Access-Control-Allow-Origin: ' . $origen);
        header('Vary: Origin');
        header('Access-Control-Allow-Headers: Authorization, Content-Type');
        header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
        header('Access-Control-Max-Age: 86400');
    }
}

header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');

// ---------- Enrutador ----------
// Recorre la tabla RUTAS: el primer patrón que coincide con la ruta pedida decide el controlador.
// Los {c} y {id} de la ruta se convierten en grupos de una expresión regular y se pasan como parámetros.
// Si la ruta existe pero con otro método (ej: GET en lugar de POST) se responde 405.
try {
    cors();
    $metodo = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    if ($metodo === 'OPTIONS') { http_response_code(204); exit; }
    $ruta = rutaPedida();
    $metodoPermitido = false;
    foreach (RUTAS as [$m, $patron, $ctrl]) {
        $regex = '#^' . preg_replace(['#\{c\}#', '#\{id\}#'], ['([^/]+)', '([A-Za-z0-9-]+)'], $patron) . '$#u';
        if (!preg_match($regex, $ruta, $partes)) continue;
        if ($m !== $metodo) { $metodoPermitido = true; continue; }
        array_shift($partes);
        $ctrl(...$partes);
        exit;
    }
    if ($metodoPermitido) fallar('Método no permitido', 405, 'metodo');
    if ($ruta === '/') responder(['api' => 'Perico Express', 'version' => 1, 'estado' => 'ok']);
    noEncontrado('Ruta no encontrada: ' . $metodo . ' ' . $ruta);
// ---------- Manejo de errores ----------
// Cualquier error se convierte en una respuesta JSON con el código HTTP correcto.
// Los errores internos NO muestran el detalle al usuario (podría revelar información), solo se registran en el log.
} catch (ErrorApi $e) {
    $GLOBALS['tareas_despues'] = [];
    responder(['error' => ['codigo' => $e->codigo, 'mensaje' => $e->getMessage()]], $e->status);
} catch (PDOException $e) {
    $GLOBALS['tareas_despues'] = [];
    // Clave repetida (ej: dos computadoras cargan el mismo código al mismo tiempo)
    if (($e->errorInfo[1] ?? 0) === 1062) responder(['error' => ['codigo' => 'duplicado', 'mensaje' => 'Ya existe un registro con ese dato (código repetido)']], 409);
    error_log('Perico Express — error de base: ' . $e->getMessage());
    $detalle = !empty(config()['depurar']) ? ': ' . $e->getMessage() : '';
    responder(['error' => ['codigo' => 'servidor', 'mensaje' => 'Error en la base de datos' . $detalle]], 500);
} catch (Throwable $e) {
    $GLOBALS['tareas_despues'] = [];
    error_log('Perico Express — error: ' . $e->getMessage() . ' en ' . $e->getFile() . ':' . $e->getLine());
    $detalle = '';
    try { if (!empty(config()['depurar'])) $detalle = ': ' . $e->getMessage(); } catch (Throwable $x) { /* sin config */ }
    responder(['error' => ['codigo' => 'servidor', 'mensaje' => 'Error interno del servidor' . $detalle]], 500);
}
