// =========================================================
// Perico Express — Cliente de la API REST (PHP)
// Todas las páginas hablan con el servidor a través de este archivo.
//   api.get('/datos'), api.post('/paquetes', {...}), api.put(...), api.del(...)
// Los errores llegan como Error con .codigo (ej: 'duplicado', 'no_autorizado') y .status (HTTP).
// Si no hay internet, fetch falla con "Failed to fetch" (el sistema lo usa para trabajar sin conexión).
// =========================================================
(function () {
  const CFG = window.PERICO_CONFIG || {};
  // 'api' (relativa) = carpeta api/ en la raíz del sitio, aunque la página esté en retiro/ o seguimiento/
  const raiz = document.currentScript ? new URL('../', document.currentScript.src) : new URL('./', location.href);
  const BASE = new URL(String(CFG.API_URL || 'api').replace(/\/+$/, '') + '/', raiz).href.replace(/\/$/, '');
  const CLAVE_TOKEN = 'perico_token';

  const leerToken = () => { try { return localStorage.getItem(CLAVE_TOKEN); } catch (e) { return null; } };
  function guardarToken(t) {
    try { if (t) localStorage.setItem(CLAVE_TOKEN, t); else localStorage.removeItem(CLAVE_TOKEN); } catch (e) { /* sin almacenamiento */ }
  }

  async function pedir(metodo, ruta, cuerpo, opciones) {
    const o = opciones || {};
    const headers = {};
    const token = leerToken();
    if (token && !o.publico) headers.Authorization = 'Bearer ' + token;
    let body;
    if (cuerpo instanceof FormData) body = cuerpo;
    else if (cuerpo !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(cuerpo); }
    // Si el servidor no contesta a tiempo (señal mala), se corta
    const ctrl = new AbortController();
    const espera = setTimeout(() => ctrl.abort(), o.espera || (body instanceof FormData ? 60000 : 20000));
    let r;
    try {
      r = await fetch(BASE + ruta, { method: metodo, headers, body, signal: ctrl.signal, cache: 'no-store' });
    } catch (e) {
      const err = new Error(e.name === 'AbortError' ? 'Failed to fetch (el servidor no contestó a tiempo)' : 'Failed to fetch');
      err.name = 'TypeError';
      err.red = true;
      throw err;
    } finally {
      clearTimeout(espera);
    }
    let datos = null;
    const texto = await r.text();
    if (texto) {
      try { datos = JSON.parse(texto); } catch (e) {
        const err = new Error(r.ok ? 'Respuesta no válida del servidor' : `El servidor respondió con un error (${r.status})`);
        err.status = r.status;
        err.codigo = 'servidor';
        throw err;
      }
    }
    if (!r.ok) {
      const info = (datos && datos.error) || {};
      const err = new Error(info.mensaje || `Error ${r.status}`);
      err.status = r.status;
      err.codigo = info.codigo || 'servidor';
      // La sesión venció o la cerraron: se avisa a la página
      if (r.status === 401 && !o.publico && token) {
        guardarToken(null);
        window.dispatchEvent(new CustomEvent('perico:sesion-vencida'));
      }
      throw err;
    }
    return datos;
  }

  window.api = {
    base: BASE,
    token: leerToken,
    guardarToken,
    get: (ruta, o) => pedir('GET', ruta, undefined, o),
    post: (ruta, cuerpo, o) => pedir('POST', ruta, cuerpo, o),
    put: (ruta, cuerpo, o) => pedir('PUT', ruta, cuerpo, o),
    del: (ruta, cuerpo, o) => pedir('DELETE', ruta, cuerpo, o),
    // Ruta con un dato del usuario (ej: el código del paquete), escapado para la URL
    ruta: (plantilla, ...partes) => plantilla.replace(/\{\}/g, () => encodeURIComponent(String(partes.shift()))),
    // Dirección completa de algo que devuelve la API (ej: el enlace de una foto)
    url: (relativa) => (/^https?:/.test(relativa) ? relativa : BASE + relativa.replace(/^.*?\/comprobantes\//, '/comprobantes/'))
  };
})();
