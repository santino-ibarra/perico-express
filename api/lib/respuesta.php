<?php
// Respuestas JSON, errores y lectura de lo que manda el cliente

/** Error que se devuelve al cliente con un código HTTP y un código corto para la app */
class ErrorApi extends Exception
{
    public int $status;
    public string $codigo;

    public function __construct(string $mensaje, int $status = 400, string $codigo = 'invalido')
    {
        parent::__construct($mensaje);
        $this->status = $status;
        $this->codigo = $codigo;
    }
}

/** Tareas para hacer después de contestar (ej: mandar avisos push sin hacer esperar al cliente) */
function despues(callable $tarea): void
{
    $GLOBALS['tareas_despues'][] = $tarea;
}

/**
 * Envía la respuesta en JSON con su código HTTP y termina el pedido.
 * Si hay tareas pendientes (despues()), primero se cierra la conexión con el cliente
 * y recién después se ejecutan: así el cliente no espera, por ejemplo, el envío de notificaciones.
 */
function responder($datos, int $status = 200): void
{
    $json = json_encode($datos, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION);
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    $tareas = $GLOBALS['tareas_despues'] ?? [];
    $GLOBALS['tareas_despues'] = [];
    if (!$tareas || $status >= 400) {
        echo $json;
        exit;
    }
    // Se envía la respuesta completa y se cierra la conexión; las tareas siguen en el servidor
    ignore_user_abort(true);
    header('Content-Length: ' . strlen($json));
    header('Connection: close');
    echo $json;
    if (function_exists('fastcgi_finish_request')) {
        fastcgi_finish_request();
    } else {
        while (ob_get_level() > 0) ob_end_flush();
        flush();
    }
    set_time_limit(60);
    foreach ($tareas as $t) $t();
    exit;
}

/**
 * Corta el pedido con un error para el cliente (lanza ErrorApi; index.php lo convierte en JSON).
 * $status = código HTTP (400, 404, 409...); $codigo = código corto que la app puede comparar.
 */
function fallar(string $mensaje, int $status = 400, string $codigo = 'invalido'): void
{
    throw new ErrorApi($mensaje, $status, $codigo);
}

/**
 * Atajo para el error 404 (no existe lo que se pidió).
 */
function noEncontrado(string $mensaje): void
{
    fallar($mensaje, 404, 'no_encontrado');
}

/** Datos del pedido: JSON o formulario (multipart, para las fotos) */
function cuerpo(): array
{
    static $datos = null;
    if ($datos !== null) return $datos;
    $tipo = $_SERVER['CONTENT_TYPE'] ?? '';
    if (stripos($tipo, 'application/json') !== false) {
        $crudo = file_get_contents('php://input');
        if ($crudo === '' || $crudo === false) return $datos = [];
        $json = json_decode($crudo, true);
        if (!is_array($json)) fallar('El cuerpo del pedido no es un JSON válido');
        return $datos = $json;
    }
    return $datos = $_POST;
}

/** Texto recortado (sin espacios de más) con largo máximo */
function texto($valor, int $max): string
{
    $t = trim(preg_replace('/\s+/u', ' ', (string)($valor ?? '')));
    return mb_substr($t, 0, $max);
}

/**
 * Número positivo o null. Acepta el formato argentino: "12,5" · "1.500" · "1.500,50" · "$ 25.000".
 * Si hay coma, los puntos son separadores de miles; sin coma, "1.500" (grupos de 3) también es miles.
 */
function numeroONulo($valor): ?float
{
    if ($valor === null || $valor === '') return null;
    if (is_int($valor) || is_float($valor)) {
        $n = (float)$valor;
    } else {
        $t = str_replace(['$', ' ', "\u{00A0}"], '', trim((string)$valor));
        if (strpos($t, ',') !== false) $t = str_replace(['.', ','], ['', '.'], $t);
        elseif (preg_match('/^\d{1,3}(\.\d{3})+$/', $t)) $t = str_replace('.', '', $t);
        if (!is_numeric($t)) fallar('Número no válido: ' . $valor);
        $n = (float)$t;
    }
    if (!is_finite($n) || $n < 0) fallar('Número no válido: ' . $valor);
    return round($n, 2);
}

/**
 * Teléfono argentino: código de área (sin 0) + número (sin 15) = 10 cifras.
 * Devuelve "370 4123456". Vacío si no se cargó y no es obligatorio.
 */
function telefonoArgentino($valor, string $campo, bool $obligatorio = false): string
{
    $t = trim((string)($valor ?? ''));
    if ($t === '') {
        if ($obligatorio) fallar("Ingresá el $campo");
        return '';
    }
    if (preg_match('/^(\d{2,4}) (\d{6,8})$/', $t, $m) && strlen($m[1] . $m[2]) === 10) return $t;
    fallar("El $campo no es válido: tiene que ser código de área sin 0 y número sin 15 (10 cifras en total, ej: 370 4123456)");
    return '';
}

/** Fecha de la base (UTC) → texto ISO 8601 para JavaScript */
function fechaIso(?string $f): ?string
{
    if ($f === null || $f === '') return null;
    $d = DateTime::createFromFormat('Y-m-d H:i:s.v', $f, new DateTimeZone('UTC'))
        ?: DateTime::createFromFormat('Y-m-d H:i:s', $f, new DateTimeZone('UTC'));
    return $d ? $d->format('Y-m-d\TH:i:s.v\Z') : $f;
}

/** Texto ISO de JavaScript → fecha para la base (UTC) */
function fechaBd(?string $iso): ?string
{
    if ($iso === null || $iso === '') return null;
    try {
        $d = new DateTime($iso);
    } catch (Exception $e) {
        fallar('Fecha no válida: ' . $iso);
    }
    $d->setTimezone(new DateTimeZone('UTC'));
    return $d->format('Y-m-d H:i:s.v');
}

/**
 * Genera un UUID versión 4 (identificador al azar de 128 bits, ej: 7ac659cb-ef49-4ce1-a1c8-193ebafa2307).
 * Se usa para los usuarios y para el código secreto de cada pedido de retiro: no se puede adivinar.
 */
function uuid4(): string
{
    $b = random_bytes(16);
    $b[6] = chr((ord($b[6]) & 0x0f) | 0x40);
    $b[8] = chr((ord($b[8]) & 0x3f) | 0x80);
    return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($b), 4));
}
