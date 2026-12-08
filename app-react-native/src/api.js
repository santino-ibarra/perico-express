// =========================================================
// Cliente de la API REST en PHP (la misma que usa la página web).
// La app de clientes usa solo las rutas públicas (/publico/...): no hay usuario ni contraseña.
// =========================================================
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_POR_DEFECTO } from './config';

const CLAVE_SERVIDOR = 'perico_servidor';
let base = null;

/** Dirección de la API (se puede cambiar desde Ajustes, por ejemplo con la IP de la PC con XAMPP) */
export async function servidor() {
  if (base) return base;
  try { base = (await AsyncStorage.getItem(CLAVE_SERVIDOR)) || API_POR_DEFECTO; } catch (e) { base = API_POR_DEFECTO; }
  return base;
}

export async function cambiarServidor(url) {
  const limpia = String(url || '').trim().replace(/\/+$/, '');
  base = limpia || API_POR_DEFECTO;
  if (limpia) await AsyncStorage.setItem(CLAVE_SERVIDOR, limpia);
  else await AsyncStorage.removeItem(CLAVE_SERVIDOR);
  return base;
}

async function pedir(metodo, ruta, cuerpo, segundos = 20) {
  const url = (await servidor()) + ruta;
  const ctrl = new AbortController();
  const espera = setTimeout(() => ctrl.abort(), segundos * 1000);
  let r;
  try {
    r = await fetch(url, {
      method: metodo,
      headers: cuerpo ? { 'Content-Type': 'application/json' } : {},
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      signal: ctrl.signal,
    });
  } catch (e) {
    const err = new Error('No hay conexión con Perico Express. Revisá internet (o la dirección del servidor en Ajustes) y probá de nuevo.');
    err.red = true;
    throw err;
  } finally {
    clearTimeout(espera);
  }
  const texto = await r.text();
  let datos = null;
  try { datos = texto ? JSON.parse(texto) : null; } catch (e) {
    throw new Error('El servidor respondió algo inesperado. Revisá la dirección del servidor en Ajustes.');
  }
  if (!r.ok) {
    const err = new Error((datos && datos.error && datos.error.mensaje) || `Error del servidor (${r.status})`);
    err.status = r.status;
    err.codigo = datos && datos.error && datos.error.codigo;
    throw err;
  }
  return datos;
}

export const api = {
  tarifas: () => pedir('GET', '/publico/tarifas'),
  pedirRetiro: (datos) => pedir('POST', '/publico/retiros', datos),
  misPedidos: (tokens) => pedir('POST', '/publico/retiros/consultar', { tokens }),
  cancelar: (token) => pedir('POST', '/publico/retiros/cancelar', { token }),
  seguimiento: (codigo) => pedir('GET', '/publico/seguimiento/' + encodeURIComponent(codigo)),
  probar: async (url) => {
    const r = await fetch(String(url).replace(/\/+$/, '') + '/');
    const d = await r.json();
    if (!d || d.api !== 'Perico Express') throw new Error('Esa dirección no es la API de Perico Express');
    return d;
  },
};
