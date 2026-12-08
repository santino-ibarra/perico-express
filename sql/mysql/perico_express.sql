-- =========================================================
-- Perico Express — Base de datos MySQL / MariaDB
-- Funciona en XAMPP (MariaDB 10.4+) y en MySQL 8.
-- Cómo usarlo: crear la base (en XAMPP la crea instalar-en-xampp.bat; en un hosting, desde su panel),
-- y después phpMyAdmin → elegir la base → pestaña "Importar" → este archivo → Continuar.
-- Se puede volver a ejecutar: no borra datos.
-- Todas las fechas se guardan en hora UTC (la API las convierte).
-- =========================================================

-- ---------- Depósitos ----------
CREATE TABLE IF NOT EXISTS depositos (
  id     VARCHAR(40)  NOT NULL PRIMARY KEY,
  nombre VARCHAR(80)  NOT NULL,
  orden  INT          NOT NULL DEFAULT 0,
  CONSTRAINT depositos_id_ok CHECK (id REGEXP '^[a-z0-9_]+$')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO depositos (id, nombre, orden) VALUES
  ('formosa',   'Formosa',   1),
  ('el_chorro', 'El Chorro', 2);

-- ---------- Usuarios del personal ----------
-- La contraseña se guarda cifrada (password_hash de PHP, bcrypt). Nunca en texto.
CREATE TABLE IF NOT EXISTS usuarios (
  id            CHAR(36)     NOT NULL PRIMARY KEY,               -- UUID
  email         VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  nombre        VARCHAR(40)  NULL,                               -- "Alejo" (se pide al primer ingreso)
  deposito      VARCHAR(40)  NULL,
  rol           ENUM('deposito','repartidor') NOT NULL DEFAULT 'deposito',
  admin         TINYINT(1)   NOT NULL DEFAULT 0,                 -- puede crear y desactivar usuarios
  activo        TINYINT(1)   NOT NULL DEFAULT 1,
  creado        DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  actualizado   DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CONSTRAINT usuarios_deposito_fk FOREIGN KEY (deposito) REFERENCES depositos(id) ON DELETE SET NULL,
  INDEX usuarios_actualizado_idx (actualizado)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Sesiones abiertas (el token viaja en "Authorization: Bearer ..."; acá se guarda solo su hash SHA-256)
CREATE TABLE IF NOT EXISTS sesiones (
  token_hash CHAR(64)    NOT NULL PRIMARY KEY,
  usuario    CHAR(36)    NOT NULL,
  creado     DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  expira     DATETIME(3) NOT NULL,
  ultimo_uso DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  dispositivo VARCHAR(200) NOT NULL DEFAULT '',
  CONSTRAINT sesiones_usuario_fk FOREIGN KEY (usuario) REFERENCES usuarios(id) ON DELETE CASCADE,
  INDEX sesiones_usuario_idx (usuario)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Intentos de ingreso (para frenar a quien prueba contraseñas)
CREATE TABLE IF NOT EXISTS intentos_login (
  id    BIGINT       NOT NULL AUTO_INCREMENT PRIMARY KEY,
  ip    VARCHAR(45)  NOT NULL,
  email VARCHAR(190) NOT NULL,
  fecha DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX intentos_ip_idx (ip, fecha),
  INDEX intentos_email_idx (email, fecha)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- Zonas de destino y ajustes (tarifa por peso) ----------
CREATE TABLE IF NOT EXISTS zonas (
  id     VARCHAR(40) NOT NULL PRIMARY KEY,
  nombre VARCHAR(80) NOT NULL,
  orden  INT         NOT NULL DEFAULT 0,
  CONSTRAINT zonas_id_ok CHECK (id REGEXP '^[a-z0-9_]+$')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO zonas (id, nombre, orden) VALUES
  ('formosa',   'Formosa capital',   1),
  ('el_chorro', 'El Chorro',         2),
  ('otras',     'Otras localidades', 9);

-- "tarifa": hasta kg_incluidos se cobra precio_base; cada kg (o fracción) de más suma precio_kg_extra
CREATE TABLE IF NOT EXISTS ajustes (
  clave       VARCHAR(60) NOT NULL PRIMARY KEY,
  valor       JSON        NOT NULL,
  actualizado DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO ajustes (clave, valor) VALUES
  ('tarifa', '{"precio_base": 25000, "kg_incluidos": 10, "precio_kg_extra": 1000}');

-- Numeración automática de códigos (PE0000001, PE0000002, ...)
CREATE TABLE IF NOT EXISTS secuencias (
  nombre VARCHAR(40) NOT NULL PRIMARY KEY,
  valor  BIGINT      NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
INSERT IGNORE INTO secuencias (nombre, valor) VALUES ('paquetes', 0);

-- ---------- Paquetes ----------
CREATE TABLE IF NOT EXISTS paquetes (
  codigo             VARCHAR(60)   NOT NULL PRIMARY KEY,
  remitente          VARCHAR(120)  NOT NULL DEFAULT '',
  remitente_telefono VARCHAR(30)   NOT NULL DEFAULT '',
  destinatario       VARCHAR(120)  NOT NULL DEFAULT '',
  telefono           VARCHAR(30)   NOT NULL DEFAULT '',
  direccion          VARCHAR(200)  NOT NULL DEFAULT '',
  descripcion        VARCHAR(500)  NOT NULL DEFAULT '',
  peso               DECIMAL(10,2) NULL,
  precio             DECIMAL(12,2) NULL,
  estado             ENUM('deposito','transito','reparto','entregado','devuelto','retenido') NOT NULL DEFAULT 'deposito',
  deposito           VARCHAR(40)   NULL,                 -- último depósito donde estuvo
  zona               VARCHAR(40)   NULL,                 -- zona de destino
  -- Cobro
  paga               ENUM('remitente','destinatario') NOT NULL DEFAULT 'remitente',
  pagado             TINYINT(1)    NOT NULL DEFAULT 0,
  medio_pago         ENUM('efectivo','transferencia','mercadopago') NULL,
  cobrado            DATETIME(3)   NULL,
  cobrado_por        CHAR(36)      NULL,
  cobrado_deposito   VARCHAR(40)   NULL,
  -- Entrega (foto y firma: rutas de archivos en api/archivos/comprobantes)
  entregado          DATETIME(3)   NULL,
  entregado_por      CHAR(36)      NULL,
  entrega_recibio    VARCHAR(120)  NOT NULL DEFAULT '',
  entrega_foto       VARCHAR(200)  NULL,
  entrega_firma      VARCHAR(200)  NULL,
  repartidor         CHAR(36)      NULL,                 -- quién lo lleva cuando está "en reparto"
  creado             DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  creado_por         CHAR(36)      NULL,
  actualizado        DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CONSTRAINT paquetes_deposito_fk FOREIGN KEY (deposito) REFERENCES depositos(id) ON DELETE SET NULL,
  CONSTRAINT paquetes_zona_fk     FOREIGN KEY (zona)     REFERENCES zonas(id)     ON DELETE SET NULL,
  CONSTRAINT paquetes_precio_ok CHECK (precio IS NULL OR precio >= 0),
  CONSTRAINT paquetes_peso_ok   CHECK (peso IS NULL OR peso >= 0),
  INDEX paquetes_estado_idx (estado),
  INDEX paquetes_creado_idx (creado),
  INDEX paquetes_cobrado_idx (cobrado),
  INDEX paquetes_actualizado_idx (actualizado)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- Historial de movimientos ----------
CREATE TABLE IF NOT EXISTS movimientos (
  id            BIGINT       NOT NULL AUTO_INCREMENT PRIMARY KEY,
  codigo        VARCHAR(60)  NOT NULL,
  fecha         DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  tipo          ENUM('alta','entrada','salida','cambio','cobro') NOT NULL,
  estado        ENUM('deposito','transito','reparto','entregado','devuelto','retenido') NOT NULL,
  nota          VARCHAR(500) NOT NULL DEFAULT '',
  usuario       CHAR(36)     NULL,
  usuario_email VARCHAR(190) NULL,
  deposito      VARCHAR(40)  NULL,
  CONSTRAINT movimientos_paquete_fk FOREIGN KEY (codigo) REFERENCES paquetes(codigo) ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT movimientos_deposito_fk FOREIGN KEY (deposito) REFERENCES depositos(id) ON DELETE SET NULL,
  INDEX movimientos_fecha_idx (fecha),
  INDEX movimientos_codigo_idx (codigo, fecha)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- Retiros a domicilio (pedidos de clientes sin cuenta) ----------
CREATE TABLE IF NOT EXISTS retiros (
  id                 BIGINT        NOT NULL AUTO_INCREMENT PRIMARY KEY,
  token              CHAR(36)      NOT NULL UNIQUE,      -- código secreto del cliente para seguir su pedido
  creado             DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  actualizado        DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  estado             ENUM('pendiente','asignado','retirado','cancelado') NOT NULL DEFAULT 'pendiente',
  cliente_nombre     VARCHAR(80)   NOT NULL,
  telefono           VARCHAR(30)   NOT NULL,
  telefono_norm      VARCHAR(20)   NOT NULL,             -- solo cifras, para limitar abusos
  direccion          VARCHAR(200)  NOT NULL,
  referencias        VARCHAR(200)  NOT NULL DEFAULT '',
  lat                DOUBLE        NULL,
  lng                DOUBLE        NULL,
  cantidad           INT           NOT NULL DEFAULT 1,
  peso_estimado      DECIMAL(10,2) NULL,                 -- peso aproximado de cada paquete que indicó el cliente (kg)
  precio_estimado    DECIMAL(12,2) NULL,                 -- precio estimado total (según la tarifa, al pedirlo)
  observaciones      VARCHAR(300)  NOT NULL DEFAULT '',
  dest_nombre        VARCHAR(80)   NOT NULL,
  dest_telefono      VARCHAR(30)   NOT NULL DEFAULT '',
  dest_direccion     VARCHAR(200)  NOT NULL,
  zona               VARCHAR(40)   NULL,
  paga               ENUM('remitente','destinatario') NOT NULL DEFAULT 'remitente',
  repartidor         CHAR(36)      NULL,
  asignado           DATETIME(3)   NULL,
  asignado_por       CHAR(36)      NULL,
  retirado           DATETIME(3)   NULL,
  retirado_por       CHAR(36)      NULL,
  codigos            JSON          NULL,                 -- paquetes creados al retirarlo
  avisado_nuevo      TINYINT(1)    NOT NULL DEFAULT 0,
  avisado_repartidor CHAR(36)      NULL,
  aviso_resultado    JSON          NULL,
  CONSTRAINT retiros_cantidad_ok CHECK (cantidad BETWEEN 1 AND 20),
  CONSTRAINT retiros_zona_fk FOREIGN KEY (zona) REFERENCES zonas(id) ON DELETE SET NULL,
  CONSTRAINT retiros_repartidor_fk FOREIGN KEY (repartidor) REFERENCES usuarios(id) ON DELETE SET NULL,
  INDEX retiros_estado_idx (estado, creado),
  INDEX retiros_telefono_idx (telefono_norm, estado),
  INDEX retiros_actualizado_idx (actualizado)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- Notificaciones push ----------
-- (por si la tabla ya existía de antes, sin el peso y el precio estimados)
ALTER TABLE retiros ADD COLUMN IF NOT EXISTS peso_estimado   DECIMAL(10,2) NULL AFTER cantidad;
ALTER TABLE retiros ADD COLUMN IF NOT EXISTS precio_estimado DECIMAL(12,2) NULL AFTER peso_estimado;

CREATE TABLE IF NOT EXISTS suscripciones_push (
  endpoint    VARCHAR(500) NOT NULL PRIMARY KEY,
  p256dh      VARCHAR(200) NOT NULL,
  auth        VARCHAR(100) NOT NULL,
  usuario     CHAR(36)     NOT NULL,
  dispositivo VARCHAR(200) NOT NULL DEFAULT '',
  creado      DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT push_usuario_fk FOREIGN KEY (usuario) REFERENCES usuarios(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- Registro de borrados (para que las otras computadoras se enteren) ----------
CREATE TABLE IF NOT EXISTS eliminados (
  id     BIGINT      NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tabla  VARCHAR(40) NOT NULL,
  clave  VARCHAR(60) NOT NULL,
  fecha  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX eliminados_fecha_idx (fecha)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- Gastos de la empresa (centralización de gastos) ----------
-- Combustible, sueldos, alquiler, servicios, insumos... Se restan de lo facturado (Ganancias)
-- y los pagados en efectivo se descuentan de lo que cada uno tiene que rendir (Caja del día).
CREATE TABLE IF NOT EXISTS gastos (
  id          BIGINT        NOT NULL AUTO_INCREMENT PRIMARY KEY,
  fecha       DATE          NOT NULL,                 -- día del gasto
  categoria   VARCHAR(20)   NOT NULL,                 -- combustible, vehiculo, sueldos, alquiler, servicios, insumos, impuestos, otros
  descripcion VARCHAR(200)  NOT NULL DEFAULT '',
  monto       DECIMAL(12,2) NOT NULL,
  medio_pago  ENUM('efectivo','transferencia','mercadopago') NOT NULL DEFAULT 'efectivo',
  deposito    VARCHAR(40)   NULL,                     -- depósito de quien lo cargó
  usuario     CHAR(36)      NULL,                     -- quién lo pagó / lo cargó
  creado      DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  actualizado DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CONSTRAINT gastos_monto_ok CHECK (monto > 0),
  CONSTRAINT gastos_deposito_fk FOREIGN KEY (deposito) REFERENCES depositos(id) ON DELETE SET NULL,
  CONSTRAINT gastos_usuario_fk FOREIGN KEY (usuario) REFERENCES usuarios(id) ON DELETE SET NULL,
  INDEX gastos_fecha_idx (fecha),
  INDEX gastos_usuario_idx (usuario, fecha)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
