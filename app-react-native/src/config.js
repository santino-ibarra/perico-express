// Dirección de la API en PHP.
//  - En el emulador de Android, la PC con XAMPP es 10.0.2.2
//  - En un celular real, poner la IP de la PC en la red wifi (ej: http://192.168.0.10/perico/api)
//    o la dirección del servidor publicado. También se puede cambiar desde la app: pestaña Ajustes.
export const API_POR_DEFECTO = 'http://10.0.2.2/perico/api';

// Centro del mapa (Formosa)
export const CENTRO_MAPA = { lat: -26.1849, lng: -58.1731 };

// Tarifa de referencia: se usa para el precio estimado solo si todavía no se pudo descargar la del servidor
export const TARIFA_REFERENCIA = { desde: 25000, kg_incluidos: 10, precio_kg_extra: 1000 };
