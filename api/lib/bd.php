<?php
// Conexión a MySQL / MariaDB con PDO (consultas preparadas: protege contra inyección SQL)

/**
 * Devuelve la conexión a MySQL (PDO). Se crea una sola vez por pedido (patrón "singleton").
 * - ERRMODE_EXCEPTION: cualquier error de SQL se convierte en una excepción (no pasa desapercibido).
 * - EMULATE_PREPARES = false: las consultas preparadas las arma MySQL, no PHP (más seguro).
 * - utf8mb4: acepta cualquier carácter (acentos, ñ, emojis).
 */
function bd(): PDO
{
    static $pdo = null;
    if ($pdo) return $pdo;
    $c = config()['bd'];
    $dsn = "mysql:host={$c['host']};port={$c['puerto']};dbname={$c['nombre']};charset=utf8mb4";
    try {
        $pdo = new PDO($dsn, $c['usuario'], $c['clave'], [
            PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES   => false,
        ]);
    } catch (PDOException $e) {
        fallar('No se pudo conectar con la base de datos. ¿Está encendido MySQL?', 503, 'sin_base');
    }
    // Todas las fechas en UTC
    $pdo->exec("SET time_zone = '+00:00'");
    return $pdo;
}

/**
 * Ejecuta una consulta PREPARADA: el SQL y los datos viajan separados.
 * Ejemplo: consulta('SELECT * FROM paquetes WHERE codigo = ?', [$codigo])
 * Como el dato nunca se pega dentro del texto SQL, es imposible una inyección SQL
 * (por ejemplo, un código como  x' OR '1'='1  se busca tal cual y no encuentra nada).
 */
function consulta(string $sql, array $params = []): PDOStatement
{
    $st = bd()->prepare($sql);
    $st->execute($params);
    return $st;
}

/**
 * Devuelve la primera fila del resultado (array asociativo) o null si no hay ninguna.
 */
function fila(string $sql, array $params = []): ?array
{
    $r = consulta($sql, $params)->fetch();
    return $r === false ? null : $r;
}

/**
 * Devuelve todas las filas del resultado como un array de arrays asociativos.
 */
function filas(string $sql, array $params = []): array
{
    return consulta($sql, $params)->fetchAll();
}

/**
 * Devuelve el primer valor de la primera fila (ej: un COUNT(*)) o null.
 */
function valor(string $sql, array $params = [])
{
    $v = consulta($sql, $params)->fetchColumn();
    return $v === false ? null : $v;
}

/**
 * Corre $fn dentro de una TRANSACCIÓN: o se guarda todo, o no se guarda nada.
 * Ejemplo: una entrega actualiza el paquete, agrega el movimiento y el cobro. Si falla el último paso,
 * ROLLBACK deshace los anteriores y la base nunca queda a medias (propiedad "atomicidad" de ACID).
 */
function transaccion(callable $fn)
{
    $pdo = bd();
    $pdo->beginTransaction();
    try {
        $r = $fn();
        $pdo->commit();
        return $r;
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $e;
    }
}

/** "?, ?, ?" para usar con IN (...) */
function marcadores(array $lista): string
{
    return implode(', ', array_fill(0, count($lista), '?'));
}

/**
 * Fecha y hora actual en UTC con milisegundos, en el formato de MySQL (2026-10-14 13:45:36.381).
 */
function ahoraBd(): string
{
    return (new DateTime('now', new DateTimeZone('UTC')))->format('Y-m-d H:i:s.v');
}
