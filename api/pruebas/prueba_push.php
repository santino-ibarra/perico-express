<?php
// Prueba del cifrado push con el ejemplo oficial del estándar (RFC 8291, apéndice A)
// y de la firma VAPID. Uso: C:\xampp\php\php.exe api\pruebas\prueba_push.php
if (PHP_SAPI !== 'cli') exit;
require __DIR__ . '/../lib/push.php';

$ok = true;
$cuerpo = cifrarPush(
    'When I grow up, I want to be a watermelon',
    'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
    'BTBZMqHH6r4Tts7J_aSIgg',
    [desB64u('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'),
     desB64u('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8')],
    desB64u('DGv6ra1nlYgDCS1FRnbzlw')
);
$esperado = 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN';
$igual = b64u($cuerpo) === $esperado;
echo ($igual ? 'PASA ' : 'FALLA') . "  cifrado igual al ejemplo del RFC 8291\n";
$ok = $ok && $igual;

// Firma VAPID: se verifica con la clave pública
[$priv, $pub] = nuevoParEc();
$enc = encabezadoVapid('https://fcm.googleapis.com/fcm/send/abc', ['publica' => b64u($pub), 'privada' => b64u($priv), 'email' => 'mailto:prueba@perico.com']);
preg_match('/t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/', $enc, $m);
$raw = desB64u($m[3]);
$der = function (string $n): string { $n = ltrim($n, "\0"); if (ord($n[0]) & 0x80) $n = "\0" . $n; return "\x02" . chr(strlen($n)) . $n; };
$sig = $der(substr($raw, 0, 32)) . $der(substr($raw, 32));
$sig = "\x30" . chr(strlen($sig)) . $sig;
$valida = openssl_verify($m[1] . '.' . $m[2], $sig, openssl_pkey_get_public(pemPublicaEc($pub)), OPENSSL_ALGO_SHA256) === 1;
$claims = json_decode(desB64u($m[2]), true);
echo ($valida ? 'PASA ' : 'FALLA') . "  firma VAPID válida (aud: {$claims['aud']})\n";
$ok = $ok && $valida && $claims['aud'] === 'https://fcm.googleapis.com';
exit($ok ? 0 : 1);
