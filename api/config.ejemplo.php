<?php
// =========================================================
// Perico Express — Configuración de la API
// Copiar este archivo como "config.php" y completar los datos.
// config.php NO se comparte (tiene la contraseña de la base).
// =========================================================
return [
    // Base de datos MySQL / MariaDB (en XAMPP: usuario root sin contraseña)
    'bd' => [
        'host'     => '127.0.0.1',
        'puerto'   => 3306,
        'nombre'   => 'perico_express',
        'usuario'  => 'root',
        'clave'    => '',
    ],

    // Clave secreta para firmar los enlaces de las fotos de entrega.
    // Poner un texto largo y al azar (por ejemplo, 64 letras y números).
    'secreto' => 'CAMBIAR-POR-UN-TEXTO-LARGO-Y-AL-AZAR',

    // Días que dura la sesión iniciada en un equipo sin volver a poner la contraseña
    'dias_sesion' => 30,

    // Páginas de otros dominios que pueden usar la API (CORS). La app de React Native no lo necesita.
    // Ejemplo: ['https://perico-express.netlify.app']
    'origenes_permitidos' => [],

    // Notificaciones push (claves VAPID). Se generan con: php api/herramientas/generar_claves_push.php
    'push' => [
        'publica' => '',
        'privada' => '',
        'email'   => 'mailto:santinoibarra123@gmail.com',
    ],

    // Mostrar el detalle de los errores internos (solo para desarrollo, nunca en el servidor real)
    'depurar' => false,
];
