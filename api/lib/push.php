<?php
// =========================================================
// Notificaciones push (estándar Web Push) sin librerías externas.
//   * Cifrado del mensaje: RFC 8291 (ECDH P-256 + HKDF + AES-128-GCM, "aes128gcm")
//   * Identificación del servidor: RFC 8292 (VAPID, JWT firmado con ES256)
// Se usa la extensión openssl que ya trae PHP.
// =========================================================

/**
 * Base64 "url-safe" sin relleno (lo que usan JWT y Web Push): + → -, / → _, sin =.
 */
function b64u(string $bin): string
{
    return rtrim(strtr(base64_encode($bin), '+/', '-_'), '=');
}

/**
 * Lo inverso de b64u: de texto base64url a bytes.
 */
function desB64u(string $txt): string
{
    $r = base64_decode(strtr($txt, '-_', '+/') . str_repeat('=', (4 - strlen($txt) % 4) % 4), true);
    if ($r === false) throw new RuntimeException('Base64 no válido');
    return $r;
}

/** Clave privada EC P-256 (32 bytes) + pública (65 bytes) → PEM para openssl */
function pemPrivadaEc(string $privada, string $publica): string
{
    $der = "\x30\x77\x02\x01\x01\x04\x20" . $privada
         . "\xa0\x0a\x06\x08\x2a\x86\x48\xce\x3d\x03\x01\x07"
         . "\xa1\x44\x03\x42\x00" . $publica;
    return "-----BEGIN EC PRIVATE KEY-----\n" . chunk_split(base64_encode($der), 64, "\n") . "-----END EC PRIVATE KEY-----\n";
}

/** Clave pública EC P-256 sin comprimir (65 bytes) → PEM */
function pemPublicaEc(string $publica): string
{
    $der = "\x30\x59\x30\x13\x06\x07\x2a\x86\x48\xce\x3d\x02\x01\x06\x08\x2a\x86\x48\xce\x3d\x03\x01\x07\x03\x42\x00" . $publica;
    return "-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode($der), 64, "\n") . "-----END PUBLIC KEY-----\n";
}

/** Par de claves EC P-256 nuevo: [privada 32 bytes, pública 65 bytes] */
function nuevoParEc(): array
{
    $opciones = ['curve_name' => 'prime256v1', 'private_key_type' => OPENSSL_KEYTYPE_EC];
    $k = openssl_pkey_new($opciones);
    // En Windows (XAMPP) openssl necesita saber dónde está su archivo de configuración
    if (!$k) {
        $php = dirname(PHP_BINARY);
        foreach ([getenv('OPENSSL_CONF'), $php . '/extras/ssl/openssl.cnf', $php . '/../apache/conf/openssl.cnf', 'C:/xampp/php/extras/ssl/openssl.cnf'] as $cnf) {
            if ($cnf && is_file($cnf) && ($k = openssl_pkey_new($opciones + ['config' => $cnf]))) break;
        }
    }
    if (!$k) throw new RuntimeException('openssl no pudo crear claves EC');
    $d = openssl_pkey_get_details($k)['ec'];
    $pad = fn($v) => str_pad($v, 32, "\0", STR_PAD_LEFT);
    return [$pad($d['d']), "\x04" . $pad($d['x']) . $pad($d['y'])];
}

/** Firma ECDSA de openssl (DER) → formato JWT (r||s, 64 bytes) */
function derARaw(string $der): string
{
    $pos = 2 + (ord($der[1]) & 0x80 ? (ord($der[1]) & 0x7f) : 0);
    $partes = [];
    for ($i = 0; $i < 2; $i++) {
        $largo = ord($der[$pos + 1]);
        $n = ltrim(substr($der, $pos + 2, $largo), "\0");
        $partes[] = str_pad($n, 32, "\0", STR_PAD_LEFT);
        $pos += 2 + $largo;
    }
    return $partes[0] . $partes[1];
}

/** Encabezado Authorization VAPID para el servidor de push del navegador */
function encabezadoVapid(string $endpoint, array $c): string
{
    $u = parse_url($endpoint);
    $aud = $u['scheme'] . '://' . $u['host'] . (isset($u['port']) ? ':' . $u['port'] : '');
    $jwt = b64u(json_encode(['typ' => 'JWT', 'alg' => 'ES256'])) . '.'
         . b64u(json_encode(['aud' => $aud, 'exp' => time() + 12 * 3600, 'sub' => $c['email']]));
    $clave = openssl_pkey_get_private(pemPrivadaEc(desB64u($c['privada']), desB64u($c['publica'])));
    if (!$clave || !openssl_sign($jwt, $firma, $clave, OPENSSL_ALGO_SHA256)) throw new RuntimeException('No se pudo firmar con la clave VAPID');
    return 'vapid t=' . $jwt . '.' . b64u(derARaw($firma)) . ', k=' . $c['publica'];
}

/**
 * Cifra el mensaje para un navegador (RFC 8291). $efimera y $sal solo se pasan en las pruebas.
 * Devuelve el cuerpo listo para enviar (encabezado aes128gcm + texto cifrado).
 */
function cifrarPush(string $mensaje, string $p256dh, string $auth, ?array $efimera = null, ?string $sal = null): string
{
    $uaPublica = desB64u($p256dh);
    $secreto = desB64u($auth);
    if (strlen($uaPublica) !== 65 || strlen($secreto) !== 16) throw new RuntimeException('Suscripción push no válida');
    [$asPrivada, $asPublica] = $efimera ?? nuevoParEc();
    $sal = $sal ?? random_bytes(16);

    // Paso 1 — ECDH: con nuestra clave efímera y la pública del navegador se calcula un secreto compartido
    // (el navegador puede calcular el mismo secreto con su privada y nuestra pública; nadie más).
    $compartido = openssl_pkey_derive(
        openssl_pkey_get_public(pemPublicaEc($uaPublica)),
        openssl_pkey_get_private(pemPrivadaEc($asPrivada, $asPublica)),
        32
    );
    if ($compartido === false) throw new RuntimeException('No se pudo calcular la clave compartida');
    // Paso 2 — HKDF: del secreto compartido se derivan la clave de cifrado (CEK, 16 bytes) y el nonce (12 bytes)
    $ikm = hash_hkdf('sha256', $compartido, 32, "WebPush: info\0" . $uaPublica . $asPublica, $secreto);
    $cek = hash_hkdf('sha256', $ikm, 16, "Content-Encoding: aes128gcm\0", $sal);
    $nonce = hash_hkdf('sha256', $ikm, 12, "Content-Encoding: nonce\0", $sal);
    // Paso 3 — AES-128-GCM: se cifra el mensaje (+ byte 0x02 = "último bloque"); la etiqueta GCM detecta alteraciones
    $cifrado = openssl_encrypt($mensaje . "\x02", 'aes-128-gcm', $cek, OPENSSL_RAW_DATA, $nonce, $etiqueta, '', 16);
    // Encabezado aes128gcm: sal (16) + tamaño de bloque (4) + largo de la clave (1) + nuestra clave pública (65)
    return $sal . pack('N', 4096) . chr(65) . $asPublica . $cifrado . $etiqueta;
}

/** Envía una notificación. Devuelve el código HTTP del servidor de push (201 = enviado). */
function enviarPush(array $sub, array $datos): int
{
    $c = config()['push'] ?? [];
    if (empty($c['publica']) || empty($c['privada'])) throw new RuntimeException('Faltan las claves de push en config.php');
    $cuerpo = cifrarPush(json_encode($datos, JSON_UNESCAPED_UNICODE), $sub['p256dh'], $sub['auth']);
    $ch = curl_init($sub['endpoint']);
    curl_setopt_array($ch, [
        CURLOPT_POST           => true,
        CURLOPT_POSTFIELDS     => $cuerpo,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 8,
        CURLOPT_HTTPHEADER     => [
            'Authorization: ' . encabezadoVapid($sub['endpoint'], $c),
            'Content-Encoding: aes128gcm',
            'Content-Type: application/octet-stream',
            'TTL: 3600',
            'Urgency: high',
        ],
    ]);
    curl_exec($ch);
    $codigo = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $error = curl_error($ch);
    curl_close($ch);
    if ($codigo === 0) throw new RuntimeException('Sin conexión con el servidor de push: ' . $error);
    return $codigo;
}

/**
 * Avisa al personal: "nuevo" (pedido de retiro → todo el personal de depósito)
 * o "asignado" (retiro asignado → el repartidor). Se ejecuta después de responder al cliente.
 */
function avisarRetiro(int $id, string $evento): void
{
    despues(function () use ($id, $evento) {
        try {
            // Se "reclama" el aviso una sola vez (evita avisos repetidos)
            if ($evento === 'nuevo') {
                $n = consulta('UPDATE retiros SET avisado_nuevo = 1 WHERE id = ? AND avisado_nuevo = 0', [$id])->rowCount();
            } else {
                $n = consulta(
                    "UPDATE retiros SET avisado_repartidor = repartidor
                      WHERE id = ? AND estado = 'asignado' AND repartidor IS NOT NULL
                        AND (avisado_repartidor IS NULL OR avisado_repartidor <> repartidor)",
                    [$id]
                )->rowCount();
            }
            if (!$n) return;
            $r = fila('SELECT * FROM retiros WHERE id = ?', [$id]);
            $usuarios = $evento === 'nuevo'
                ? array_column(filas("SELECT id FROM usuarios WHERE rol = 'deposito' AND activo = 1"), 'id')
                : [$r['repartidor']];
            $subs = $usuarios ? filas('SELECT * FROM suscripciones_push WHERE usuario IN (' . marcadores($usuarios) . ')', $usuarios) : [];
            $resultado = ['evento' => $evento, 'dispositivos' => count($subs), 'enviados' => 0, 'fallidos' => [], 'cuando' => gmdate('c')];
            if (!$subs) $resultado['motivo'] = 'nadie activó los avisos';
            $paquetes = $r['cantidad'] . ' paquete' . ($r['cantidad'] == 1 ? '' : 's');
            $datos = $evento === 'nuevo'
                ? ['title' => 'Nuevo pedido de retiro ' . numeroRetiro($id), 'body' => "{$r['cliente_nombre']} — {$r['direccion']} ($paquetes)"]
                : ['title' => 'Te asignaron un retiro', 'body' => numeroRetiro($id) . ": {$r['cliente_nombre']} — {$r['direccion']} ($paquetes)"];
            $datos += ['url' => './#retiros', 'tag' => "retiro-$id-$evento"];
            foreach ($subs as $s) {
                try {
                    $codigo = enviarPush($s, $datos);
                    if ($codigo >= 200 && $codigo < 300) $resultado['enviados']++;
                    else {
                        $resultado['fallidos'][] = $codigo;
                        // El navegador ya no existe o desactivó los avisos: se borra
                        if ($codigo === 404 || $codigo === 410) consulta('DELETE FROM suscripciones_push WHERE endpoint = ?', [$s['endpoint']]);
                    }
                } catch (Throwable $e) {
                    $resultado['fallidos'][] = $e->getMessage();
                }
            }
            consulta('UPDATE retiros SET aviso_resultado = ? WHERE id = ?', [json_encode($resultado, JSON_UNESCAPED_UNICODE), $id]);
        } catch (Throwable $e) {
            error_log('Perico Express — aviso push: ' . $e->getMessage());
        }
    });
}
