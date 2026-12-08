// Configuración de las páginas de Perico Express.
window.PERICO_CONFIG = {
  // Dirección de la API en PHP.
  //  - 'api' = la API está en la misma carpeta que la página (XAMPP: http://localhost/perico/api)
  //  - Si la API está en otro servidor, poner la dirección completa: 'https://mi-servidor.com/api'
  API_URL: 'api',
  // Dirección de la página publicada (ej: 'https://perico-express.com.ar/').
  // La usa la app móvil para armar el link de seguimiento que el cliente puede compartir.
  // Si queda vacía, en la app no se muestra ese botón.
  SITIO_PUBLICO: '',
  // Datos de contacto que se muestran en la página de presentación (index.html).
  // Lo que quede vacío ('') no se muestra.
  EMPRESA: {
    whatsapp: '3704791641', // con código de área, sin 0 ni 15
    telefono: '',          // como se muestra. Ej: '370 4123456'
    email: 'santinoibarra123@gmail.com',
    instagram: 'santinoibarra07', // usuario sin @
    facebook: '',          // dirección completa de la página
    horario: '',           // Ej: 'Lunes a viernes de 8 a 18'
    depositos: [
      { nombre: 'Depósito Formosa', direccion: '' },   // Ej: 'Av. 25 de Mayo 1234, Formosa'
      { nombre: 'Depósito El Chorro', direccion: '' }
    ]
  },
  // Clave PÚBLICA de las notificaciones push (la privada está solo en el servidor: api/config.php)
  VAPID_PUBLIC: 'BL7UJCYe_ub72wBHUN_CEMEoGdqgxyqXcYC0FyLp9AFICdtlmP4sK_FaSqx6nvth_qD8NA1P0OO9sGwG2nm2xjk'
};
