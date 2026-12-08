# 🦜 Perico Express

**Sistema de gestión de paquetes y retiros a domicilio** para una empresa de logística de Formosa y El Chorro (Argentina).

Web para clientes y personal, app de Android y una API propia. Funciona también **sin internet**.

🌐 **Página de la empresa:** [perico-express.netlify.app](https://perico-express.netlify.app)
🎬 **Video explicativo (90 s):** [docs/Video_Perico_Express.mp4](docs/Video_Perico_Express.mp4)
📄 **Folleto:** [docs/Folleto_Perico_Express.pdf](docs/Folleto_Perico_Express.pdf)

![Página de la empresa](docs/capturas/pagina-empresa.png)

---

## 🧩 El problema

La empresa controlaba sus envíos con papel, planillas y WhatsApp. No había un registro único: no se sabía con certeza **dónde estaba cada paquete**, **si se había cobrado** o **si se había entregado**, y los clientes llamaban para preguntar.

## ✅ La solución

Un sistema conectado en el que cada paquete tiene un código con QR, cada movimiento queda registrado y el cliente puede pedir y seguir su envío solo.

| Para los clientes | Para el personal |
|---|---|
| 📦 Pedir que pasen a buscar un paquete, marcando la casa en el mapa | 📷 Escanear QR o código de barras (cámara o pistola lectora) |
| ⚖️ Elegir el peso aproximado con una barra y ver el **precio estimado** | 🛵 Repartidor: pesa con la balanza, **cobra** y entrega con **firma y foto** |
| 📍 Seguir el paquete en línea con su código, **sin crear cuenta** | 💰 Caja del día, **gastos** y **ganancia real** |
| 📱 App de Android y página web | 📶 Sigue funcionando **sin internet** y sube todo al volver la conexión |
| | 👥 Usuarios con roles: administrador, depósito y repartidor |

## 📸 Capturas

| Pedir un retiro (peso estimado) | Seguimiento del paquete |
|---|---|
| ![Pedir retiro](docs/capturas/pedir-retiro.png) | ![Seguimiento](docs/capturas/seguimiento.png) |

| Panel del personal | El repartidor pesa y cobra |
|---|---|
| ![Panel](docs/capturas/panel.png) | ![Retirar y cobrar](docs/capturas/retirar-y-cobrar.png) |

| Gastos centralizados | Escáner de QR y código de barras |
|---|---|
| ![Gastos](docs/capturas/gastos.png) | ![Escáner](docs/capturas/escaner.png) |

<p align="center"><img src="docs/capturas/app-inicio.png" alt="App Android" width="300"></p>

## 🛠️ Tecnologías

```
 Web (PWA) y app Android  ⇄  API REST en PHP  ⇄  Base de datos MySQL
```

| Parte | Tecnología | Carpeta |
|---|---|---|
| Sistema web del personal (PWA, funciona sin internet) | JavaScript, HTML, CSS, Service Worker, IndexedDB | [`sistema/`](sistema), [`js/`](js), [`css/`](css) |
| Web de clientes: pedir retiro y seguimiento | JavaScript, Leaflet (mapa) | [`retiro/`](retiro), [`seguimiento/`](seguimiento) |
| App de Android (cliente y personal) | React Native + Expo | [`app-react-native/`](app-react-native) |
| API REST (39 rutas: validación, permisos y reglas del negocio) | PHP 8 + PDO | [`api/`](api) |
| Base de datos (13 tablas relacionadas) | MySQL / MariaDB | [`sql/`](sql) |
| Página de la empresa | HTML + CSS, publicada en Netlify | [`pagina-empresa/`](pagina-empresa) |

**Seguridad:** contraseñas cifradas (bcrypt), sesiones seguras, roles y permisos controlados en el servidor, límite de intentos de ingreso y enlaces firmados para las fotos de entrega.

## 🧪 Calidad

- **61 pruebas automáticas** contra la API real ([`api/pruebas/prueba_api.mjs`](api/pruebas/prueba_api.mjs)): todas aprobadas.
- **32 pruebas manuales** en PC y celular.
- Las pruebas encontraron **errores reales** (montos mal leídos, un lector que no leía códigos de barras, un riesgo de seguridad al publicar) y se corrigieron antes de entregar.

## 🚀 Cómo probarlo en tu PC

1. Instalar [XAMPP](https://www.apachefriends.org/) y encender **Apache** y **MySQL**.
2. Descargar este repositorio y ejecutar `instalar-en-xampp.bat`: copia el sistema a `C:\xampp\htdocs\perico`, crea la base de datos y la configuración (`api/config.ejemplo.php` → `api/config.php`).
3. (Opcional) Ejecutar `cargar-demo.bat` para cargar datos de ejemplo.
4. Abrir `http://localhost/perico/` (página) y `http://localhost/perico/sistema/` (personal).

App de Android: `cd app-react-native`, `npm install` y `npx expo start`.

## 👤 Autor

**Santino Ibarra**: proyecto final de la **Tecnicatura Superior en Desarrollo de Software**, Instituto Superior Fermosa (materia Proyecto y Calidad de Software, 2026).

GitHub: [@santino-ibarra](https://github.com/santino-ibarra)
