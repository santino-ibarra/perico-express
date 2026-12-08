<?php
// =========================================================
// Comprobantes de entrega (foto y firma)
// Se guardan en api/archivos/comprobantes (carpeta bloqueada para el público).
// Para verlas, el sistema pide enlaces firmados que vencen en 1 hora.
// =========================================================

/**
 * Carpeta donde se guardan las fotos y firmas (bloqueada al público con .htaccess).
 */
function carpetaArchivos(): string
{
    return __DIR__ . '/../archivos/comprobantes';
}

/** Guarda la imagen subida en el campo $campo ("foto" o "firma"). Devuelve la ruta relativa o null. */
function guardarComprobante(string $codigo, string $campo): ?string
{
    $f = $_FILES[$campo] ?? null;
    if (!$f || ($f['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE) return null;
    if ($f['error'] !== UPLOAD_ERR_OK) fallar('No se pudo recibir la ' . $campo . ' (error ' . $f['error'] . ')');
    if ($f['size'] > 8 * 1024 * 1024) fallar('La ' . $campo . ' es demasiado grande (máximo 8 MB)');
    // Se revisa el contenido real del archivo, no el nombre
    $tipo = (new finfo(FILEINFO_MIME_TYPE))->file($f['tmp_name']);
    $ext = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp'][$tipo] ?? null;
    if (!$ext) fallar('La ' . $campo . ' tiene que ser una imagen JPG, PNG o WEBP');
    $carpeta = preg_replace('/[^A-Z0-9_-]/', '_', $codigo);
    $dir = carpetaArchivos() . '/' . $carpeta;
    if (!is_dir($dir) && !mkdir($dir, 0775, true)) fallar('No se pudo guardar la imagen en el servidor', 500, 'servidor');
    $ruta = $carpeta . '/' . $campo . '-' . time() . '-' . bin2hex(random_bytes(4)) . '.' . $ext;
    if (!move_uploaded_file($f['tmp_name'], carpetaArchivos() . '/' . $ruta)) fallar('No se pudo guardar la imagen en el servidor', 500, 'servidor');
    return $ruta;
}

/**
 * Firma HMAC-SHA256 de "ruta|vencimiento" con la clave secreta del servidor.
 * Si alguien cambia la ruta o la fecha del enlace, la firma ya no coincide y se rechaza (403).
 */
function firmaEnlace(string $ruta, int $vence): string
{
    return hash_hmac('sha256', $ruta . '|' . $vence, config()['secreto']);
}

// ---------- POST /comprobantes/enlaces {rutas: [...]} ----------
function ctrlEnlacesComprobantes(): void
{
    requerirUsuario();
    $rutas = cuerpo()['rutas'] ?? [];
    if (!is_array($rutas) || count($rutas) > 20) fallar('Rutas no válidas');
    $vence = time() + 3600;
    $base = rtrim(dirname($_SERVER['SCRIPT_NAME']), '/\\');
    $out = [];
    foreach ($rutas as $ruta) {
        $ruta = (string)$ruta;
        if (!preg_match('#^[A-Za-z0-9_-]+/[a-z]+-\d+-[a-f0-9]+\.(jpg|png|webp)$#', $ruta)) continue;
        $out[] = [
            'ruta' => $ruta,
            'url'  => $base . '/comprobantes/ver?' . http_build_query(['ruta' => $ruta, 'vence' => $vence, 'firma' => firmaEnlace($ruta, $vence)]),
        ];
    }
    responder($out);
}

// ---------- GET /comprobantes/ver?ruta=&vence=&firma= ----------  (sin sesión: vale la firma)
function ctrlVerComprobante(): void
{
    $ruta = (string)($_GET['ruta'] ?? '');
    $vence = (int)($_GET['vence'] ?? 0);
    $firma = (string)($_GET['firma'] ?? '');
    if ($vence < time() || !hash_equals(firmaEnlace($ruta, $vence), $firma)) fallar('El enlace venció o no es válido', 403, 'prohibido');
    if (!preg_match('#^[A-Za-z0-9_-]+/[a-z]+-\d+-[a-f0-9]+\.(jpg|png|webp)$#', $ruta, $m)) noEncontrado('Imagen no encontrada');
    $archivo = carpetaArchivos() . '/' . $ruta;
    if (!is_file($archivo)) noEncontrado('Imagen no encontrada');
    header('Content-Type: ' . ['jpg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp'][$m[1]]);
    header('Content-Length: ' . filesize($archivo));
    header('Cache-Control: private, max-age=3600');
    readfile($archivo);
    exit;
}
