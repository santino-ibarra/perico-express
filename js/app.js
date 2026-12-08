/* =========================================================
   Perico Express — Control de paquetes (sistema del personal)
   Datos en MySQL a través de la API REST en PHP (carpeta api/),
   compartidos entre computadoras y sincronizados cada pocos segundos.

   CÓMO ESTÁ ORGANIZADO ESTE ARCHIVO (buscar el título para ir a cada parte)
   ---------------------------------------------------------------------------
   Utilidades ............... formato de fechas, precios y textos ($ y $$ = querySelector)
   Feedback ................. avisos en pantalla (toasts) y sonido del lector
   Datos (API REST en PHP) .. "cache": copia en memoria de paquetes, movimientos, retiros, etc.
                              recargar() trae todo de GET /datos
   SIN INTERNET ............. copia en el equipo (IndexedDB), cola de movimientos pendientes
                              y dbCrear / dbMover / dbEntregar / dbTraer: guardan en la API
                              o, si no hay conexión, en la cola local
   Sincronización ........... cada 4 s pide GET /cambios?cursor=… y aplica lo nuevo
   Login / sesión ........... ingreso con email y contraseña (token en localStorage)
   Navegación / Render ...... cambio de sección y dibujado de panel, tablas y listas
   Escáner .................. lector de barras: entrada, salida y consulta
   Cámara / Acciones ........ QR con el celular y acciones del repartidor (entregar, no entregado)
   Formulario ............... alta y edición de paquetes (teléfono, peso → precio)
   Detalle .................. historial de un paquete, cobro, comprobante, WhatsApp
   Ganancias ................ facturación semanal y mensual con gráficos SVG
   Etiqueta imprimible ...... código de barras + QR
   Retiros a domicilio ...... mapa Leaflet, asignar repartidor, marcar retirado
   TARIFA / COBROS / CAJA ... precio por peso, medios de pago, caja del día
   USUARIOS ................. administración del personal (solo admin)
   AVISOS ................... notificaciones push (service worker avisos-sw.js)
   Exportar / respaldo ...... Excel (CSV) y respaldo JSON
   Inicio ................... arrancar(): ve si hay sesión y entra al sistema

   Todo el código está dentro de una función que se ejecuta sola (IIFE):
   así nada queda como variable global y no choca con las librerías.
   ========================================================= */
(function () {
  'use strict';

  const CFG = window.PERICO_CONFIG || {};
  const THEME_KEY = 'perico_tema';
  const LEGACY_KEY = 'perico_paquetes_v1'; // datos de la versión anterior (solo navegador)
  const MAX_RECIENTES = 1000;

  const ESTADOS = {
    deposito:  { label: 'En depósito' },
    transito:  { label: 'En tránsito' },
    reparto:   { label: 'En reparto' },
    entregado: { label: 'Entregado' },
    devuelto:  { label: 'Devuelto' },
    retenido:  { label: 'Retenido / Incidencia' }
  };

  const TIPOS = {
    alta:    'Alta',
    entrada: 'Entrada',
    salida:  'Salida',
    cambio:  'Cambio de estado',
    cobro:   'Cobro'
  };

  const ICONOS = {
    entrada: '<svg viewBox="0 0 24 24"><path d="M12 3v12M7 10l5 5 5-5M4 21h16"/></svg>',
    salida:  '<svg viewBox="0 0 24 24"><path d="M12 21V9M7 14l5-5 5 5M4 3h16"/></svg>',
    cambio:  '<svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 0 1 14-5.3L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.3L4 15M4 20v-5h5"/></svg>',
    alta:    '<svg viewBox="0 0 24 24"><path d="M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8"/></svg>',
    ok:      '<svg viewBox="0 0 24 24"><path d="M20 6L9 17l-5-5"/></svg>',
    error:   '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M15 9l-6 6M9 9l6 6"/></svg>',
    warn:    '<svg viewBox="0 0 24 24"><path d="M12 3l10 18H2L12 3zM12 10v4M12 18h.01"/></svg>',
    info:    '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 8h.01M11 12h1v5h1"/></svg>',
    cobro:   '<svg viewBox="0 0 24 24"><rect x="2" y="6" width="20" height="13" rx="2"/><circle cx="12" cy="12.5" r="2.5"/><path d="M6 12.5h.01M18 12.5h.01"/></svg>'
  };

  // ---------------------------------------------------------
  // Utilidades
  // ---------------------------------------------------------
  const $ = (sel, ctx) => (ctx || document).querySelector(sel);
  // En celulares/tablets no se enfoca solo el campo del lector: abriría el teclado en pantalla cada vez
  const esTactil = !!(window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches);
  const enfocarLector = () => { if (!esTactil) $('#scanInput').focus(); };
  const $$ = (sel, ctx) => Array.from((ctx || document).querySelectorAll(sel));

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  const clave = (codigo) => String(codigo == null ? '' : codigo).trim().toUpperCase();
  const ahora = () => new Date().toISOString();
  const diaLocal = (iso) => new Date(iso).toLocaleDateString('sv'); // YYYY-MM-DD
  const fmtFecha = (iso) => new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const fmtHora = (iso) => new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const badge = (estado) => `<span class="badge st-${esc(estado)}">${esc((ESTADOS[estado] || {}).label || estado)}</span>`;
  // Nombre de quien hizo un movimiento: el nombre de su perfil (ej: "Alejo") o, si no tiene, la parte inicial del email
  const quien = (m) => {
    if (!m) return '';
    const perfil = m.usuario && cache.perfiles.get(m.usuario);
    return (perfil && perfil.nombre) || (m.usuario_email ? m.usuario_email.split('@')[0] : '');
  };
  const nomDep = (id) => ((cache.depositos.find(d => d.id === id) || {}).nombre || '');
  const VERBOS = { entrada: 'recibió', alta: 'registró', salida: 'despachó', cambio: 'actualizó', cobro: 'cobró' };
  const MEDIOS = { efectivo: 'Efectivo', transferencia: 'Transferencia', mercadopago: 'Mercado Pago' };
  // Ej: "recibió Alejo en El Chorro", "despachó Lara desde Formosa"
  const quienTxt = (m) => {
    const q = quien(m);
    if (!q) return '';
    const dep = m.deposito && nomDep(m.deposito) ? (m.tipo === 'salida' ? ' desde ' : ' en ') + nomDep(m.deposito) : '';
    let verbo = VERBOS[m.tipo] || 'por';
    if (m.estado === 'entregado' && m.tipo !== 'entrada') verbo = 'entregó';
    else if (m.estado === 'retenido' && m.tipo === 'cambio') verbo = 'reportó';
    else if (m.tipo === 'salida' && !m.deposito) verbo = 'retiró'; // repartidor (sin depósito)
    return `${verbo} ${q}${dep}`;
  };
  const fmtPeso = (v) => (v == null || v === '' ? '' : Number(v).toLocaleString('es-AR', { maximumFractionDigits: 2 }) + ' kg');
  const pesoNum = (v) => (v === '' || v == null || isNaN(Number(v)) ? null : Number(v));
  const tienePrecio = (p) => p.precio != null && p.precio !== '';
  // Precio escrito como "15.000" o "1.500,50" → número (15000 / 1500.5). Vacío → null.
  const precioNum = (v) => {
    const t = String(v == null ? '' : v).replace(/\./g, '').replace(',', '.').trim();
    return t === '' || isNaN(Number(t)) ? null : Number(t);
  };
  // Número → texto para el campo de precio ("15.000", "1.500,5")
  const precioTexto = (n) => (n == null || n === '' ? '' : Number(n).toLocaleString('es-AR', { maximumFractionDigits: 2 }));
  const FMT_PESOS = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 0, maximumFractionDigits: 0 });
  const FMT_PESOS_DEC = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pesos = (n) => {
    n = Math.round((Number(n) || 0) * 100) / 100;
    return (Number.isInteger(n) ? FMT_PESOS : FMT_PESOS_DEC).format(n);
  };
  function pesosCorto(n) {
    n = Number(n) || 0;
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 }) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + (n / 1e3).toLocaleString('es-AR', { maximumFractionDigits: 1 }) + 'k';
    return '$' + n.toLocaleString('es-AR', { maximumFractionDigits: 0 });
  }

  function fmtDia(dia) {
    const hoy = diaLocal(ahora());
    const ayer = diaLocal(new Date(Date.now() - 864e5).toISOString());
    if (dia === hoy) return 'Hoy';
    if (dia === ayer) return 'Ayer';
    const [y, m, d] = dia.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  }

  function errMsg(e) {
    if (!e) return 'Error desconocido';
    const m = e.message || String(e);
    if (e.red || /Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Sin conexión con el servidor. No se guardó.';
    if (e.codigo === 'sin_base') return 'El servidor no puede conectarse con la base de datos MySQL. ¿Está encendido MySQL en XAMPP?';
    if (e.status === 404 && /Ruta no encontrada/.test(m)) return 'No se encontró la API. Revisá API_URL en js/config.js.';
    // La API ya devuelve los mensajes en castellano
    return m;
  }

  // ---------------------------------------------------------
  // Feedback: toasts y sonido
  // ---------------------------------------------------------
  function toast(msg, tipo) {
    const el = document.createElement('div');
    el.className = 'toast ' + (tipo || '');
    el.textContent = msg;
    $('#toasts').appendChild(el);
    setTimeout(() => el.remove(), tipo === 'err' ? 6000 : 3500);
  }

  let audioCtx = null;
  function beep(ok) {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = 'sine';
      o.frequency.value = ok ? 1150 : 260;
      g.gain.setValueAtTime(0.12, audioCtx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + (ok ? 0.12 : 0.35));
      o.connect(g).connect(audioCtx.destination);
      o.start();
      o.stop(audioCtx.currentTime + (ok ? 0.12 : 0.35));
    } catch (e) { /* sin audio */ }
  }

  // ---------------------------------------------------------
  // Tema claro / oscuro y reloj
  // ---------------------------------------------------------
  function cambiarTema() {
    const nuevo = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', nuevo);
    try { localStorage.setItem(THEME_KEY, nuevo); } catch (e) {}
  }
  $('#btnTema').addEventListener('click', cambiarTema);
  $('#btnTemaLogin').addEventListener('click', cambiarTema);

  function tic() {
    $('#reloj').textContent = new Date().toLocaleString('es-AR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  }
  tic(); setInterval(tic, 15000);

  // ---------------------------------------------------------
  // Datos (API REST en PHP)
  // ---------------------------------------------------------
  let usuario = null;
  let sondeo = null;          // temporizador de la sincronización
  let cursorCambios = null;   // "desde cuándo" pedirle cambios a la API
  let ultimaCarga = 0;
  let qrPendiente = null; // código que llegó por el link del QR, se abre al terminar de entrar
  // perfiles: id de usuario → { nombre, deposito }. depositos: [{ id, nombre }] en orden.
  const cache = { paquetes: new Map(), recientes: [], perfiles: new Map(), perfilesOk: false, depositos: [], retiros: new Map(), retirosOk: false,
    zonas: [], tramos: [], tarifas: new Map(), tarifasOk: false,
    tarifa: { precio_base: 25000, kg_incluidos: 10, precio_kg_extra: 1000 }, tarifaEditable: false };

  const listaPaquetes = () => Array.from(cache.paquetes.values());
  const buscarPaquete = (codigo) => cache.paquetes.get(clave(codigo)) || null;
  const setPaquete = (p) => cache.paquetes.set(p.codigo, p);

  function addMovimiento(m) {
    if (!m || cache.recientes.some(x => x.id === m.id)) return;
    cache.recientes.push(m);
    cache.recientes.sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : b.id - a.id));
    if (cache.recientes.length > MAX_RECIENTES) cache.recientes.length = MAX_RECIENTES;
  }

  function quitarPaquete(codigo) {
    cache.paquetes.delete(codigo);
    cache.recientes = cache.recientes.filter(m => m.codigo !== codigo);
  }

  function renombrarLocal(viejo, nuevo) {
    cache.paquetes.delete(viejo);
    cache.recientes.forEach(m => { if (m.codigo === viejo) m.codigo = nuevo; });
  }

  async function recargar() {
    let d;
    try {
      d = await api.get('/datos');
    } catch (e) {
      if (esErrorRed(e)) perdioConexion();
      throw e;
    }
    sinInternet = false;
    cache.desdeCopia = null;
    aplicarDatos(d);
    await reaplicarPendientes();
    render();
    if (pendientes) subirPendientes();
  }

  function aplicarDatos(d) {
    cache.paquetes = new Map(d.paquetes.map(p => [p.codigo, p]));
    cache.recientes = d.movimientos;
    cache.perfilesOk = true;
    cache.perfiles = new Map(d.perfiles.map(r => [r.id, { nombre: r.nombre, deposito: r.deposito || null, rol: r.rol || 'deposito' }]));
    cache.depositos = d.depositos;
    cargarTarifasEnCache(d);
    cache.retirosOk = true;
    cache.retiros = new Map(d.retiros.map(r => [r.id, r]));
    cursorCambios = d.cursor;
    if (d.usuario && usuario && d.usuario.id === usuario.id) usuario = Object.assign({}, usuario, d.usuario);
    document.body.classList.remove('sin-retiros');
    document.body.classList.toggle('es-admin', !!(usuario && usuario.admin));
    actualizarNombres();
    ultimaCarga = Date.now();
    render();
  }

  function aplicarResultado(r) {
    setPaquete(r.paquete);
    addMovimiento(r.movimiento);
    if (r.cobro) addMovimiento(r.cobro);
    render();
    return r.paquete;
  }

  // =========================================================
  // SIN INTERNET
  //   * Cada vez que se cargan los datos se guarda una copia en el equipo, así el sistema abre sin conexión.
  //   * Sin conexión, las entradas, salidas, entregas y "no se pudo entregar" se guardan en una cola
  //     y se suben solas, en el mismo orden, cuando vuelve internet.
  // =========================================================
  const local = (() => {
    let abierta = null;
    const abrir = () => abierta || (abierta = new Promise((ok, mal) => {
      const r = indexedDB.open('perico-sin-internet', 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('datos');
        r.result.createObjectStore('cola', { keyPath: 'id', autoIncrement: true });
      };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => { abierta = null; mal(r.error); };
    }));
    async function usar(tienda, modo, fn) {
      const db = await abrir();
      return new Promise((ok, mal) => {
        const t = db.transaction(tienda, modo);
        const pedido = fn(t.objectStore(tienda));
        t.oncomplete = () => ok(pedido ? pedido.result : undefined);
        t.onerror = t.onabort = () => mal(t.error);
      });
    }
    return {
      leer: (k) => usar('datos', 'readonly', s => s.get(k)),
      guardar: (k, v) => usar('datos', 'readwrite', s => s.put(v, k)),
      borrar: (k) => usar('datos', 'readwrite', s => s.delete(k)),
      cola: () => usar('cola', 'readonly', s => s.getAll()),
      encolar: (it) => usar('cola', 'readwrite', s => s.add(it)),
      cambiar: (it) => usar('cola', 'readwrite', s => s.put(it)),
      quitar: (id) => usar('cola', 'readwrite', s => s.delete(id))
    };
  })();

  // Error de conexión (no hay internet o el servidor no contestó a tiempo), no un error de datos
  const esErrorRed = (e) => !!e && (e.red === true || /Failed to fetch|NetworkError|Load failed|AbortError/i
    .test([e.name, e.message].filter(Boolean).join(' ')));

  let sinInternet = false;   // falló la conexión hace poco (se vuelve a probar sola)
  let pendientes = 0;        // movimientos guardados en el equipo esperando subir
  let pendientesError = 0;   // los que la base rechazó (se ven en "Guardado sin conexión")
  let ultimoGuardadoLocal = false;
  // Mientras haya pendientes, todo lo nuevo también va a la cola (así se suben en el orden en que se hicieron)
  const trabajarLocal = () => !navigator.onLine || sinInternet || pendientes > 0;
  const TXT_GUARDADO_LOCAL = 'Sin internet: quedó guardado en este equipo y se sube solo cuando vuelva la conexión.';

  function perdioConexion() {
    if (!sinInternet) { sinInternet = true; mostrarConexion(); }
  }

  // ---------- Copia de los datos en el equipo ----------
  const claveCopia = () => 'copia:' + usuario.id;
  let copiaPendiente = null;
  function guardarCopia() {
    if (!usuario || copiaPendiente) return;
    copiaPendiente = setTimeout(() => {
      copiaPendiente = null;
      if (!usuario) return;
      local.guardar(claveCopia(), {
        cuando: cache.desdeCopia || new Date(ultimaCarga || Date.now()).toISOString(),
        paquetes: listaPaquetes(), recientes: cache.recientes,
        perfiles: cache.perfiles, perfilesOk: cache.perfilesOk, depositos: cache.depositos,
        retiros: cache.retiros, retirosOk: cache.retirosOk,
        zonas: cache.zonas, tramos: cache.tramos, tarifas: cache.tarifas, tarifasOk: cache.tarifasOk,
        tarifa: cache.tarifa, tarifaEditable: cache.tarifaEditable
      }).catch(() => {});
    }, 3000);
  }

  async function usarCopia() {
    let c = null;
    try { c = await local.leer(claveCopia()); } catch (e) { /* el navegador no deja guardar */ }
    if (!c) return false;
    cache.paquetes = new Map(c.paquetes.map(p => [p.codigo, p]));
    cache.recientes = c.recientes || [];
    cache.perfiles = c.perfiles || new Map();
    cache.perfilesOk = !!c.perfilesOk;
    cache.depositos = c.depositos || [];
    cache.retiros = c.retiros || new Map();
    cache.retirosOk = !!c.retirosOk;
    cache.zonas = c.zonas || [];
    cache.tramos = c.tramos || [];
    cache.tarifas = c.tarifas || new Map();
    cache.tarifasOk = !!c.tarifasOk;
    if (c.tarifa) cache.tarifa = c.tarifa;
    cache.tarifaEditable = !!c.tarifaEditable;
    cache.desdeCopia = c.cuando;
    document.body.classList.toggle('sin-retiros', !cache.retirosOk);
    actualizarNombres();
    render();
    return true;
  }

  // ---------- Cola de movimientos guardados sin conexión ----------
  async function misPendientes() {
    if (!usuario) return [];
    try { return (await local.cola()).filter(it => it.usuario === usuario.id).sort((a, b) => a.id - b.id); }
    catch (e) { return []; }
  }

  async function contarPendientes() {
    const todos = await misPendientes();
    pendientes = todos.filter(it => !it.error).length;
    pendientesError = todos.length - pendientes;
    mostrarConexion();
    if ($('#modalPendientes').classList.contains('open')) renderPendientes(todos);
    return todos;
  }

  const horaCorta = (iso) => new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

  // Muestra en pantalla lo que va a pasar cuando se suba (el paquete cambia de estado al instante)
  function aplicarLocal(it) {
    const previo = buscarPaquete(it.codigo);
    const a = it.args;
    const movs = [];
    const mov = (tipo, estado, nota) => ({
      id: -(it.id * 10 + movs.length + 1), codigo: it.codigo, tipo, estado, nota, fecha: it.cuando,
      usuario: it.usuario, usuario_email: usuario ? usuario.email : '', deposito: miDeposito(), pendiente: true
    });
    let p;
    if (it.op === 'crear') {
      if (previo) return;
      p = {
        codigo: it.codigo, remitente: a.p_remitente, destinatario: a.p_destinatario, telefono: a.p_telefono,
        direccion: a.p_direccion, descripcion: a.p_descripcion, peso: a.p_peso, precio: a.p_precio, estado: a.p_estado,
        deposito: miDeposito(), zona: a.p_zona || null, remitente_telefono: a.p_remitente_telefono || '',
        paga: a.p_paga || 'remitente', pagado: !!(a.p_pagado && a.p_medio_pago), medio_pago: a.p_pagado ? a.p_medio_pago : null,
        cobrado: a.p_pagado ? it.cuando : null, cobrado_por: a.p_pagado ? it.usuario : null,
        creado: it.cuando, actualizado: it.cuando
      };
      movs.push(mov(a.p_tipo, p.estado, a.p_nota));
    } else if (it.op === 'mover') {
      if (!previo) return;
      p = Object.assign({}, previo, {
        estado: a.p_estado, deposito: miDeposito() || previo.deposito, actualizado: it.cuando,
        repartidor: a.p_estado !== 'reparto' ? null : esRepartidor() ? it.usuario : previo.repartidor
      });
      movs.push(mov(a.p_tipo, a.p_estado, a.p_nota));
    } else if (it.op === 'entregar') {
      if (!previo) return;
      const cobra = !previo.pagado && !!a.p_medio;
      p = Object.assign({}, previo, {
        estado: 'entregado', entregado: it.cuando, entregado_por: it.usuario, entrega_recibio: a.p_recibio || '',
        repartidor: null, actualizado: it.cuando
      }, cobra ? { pagado: true, medio_pago: a.p_medio, cobrado: it.cuando, cobrado_por: it.usuario, cobrado_deposito: miDeposito() } : {});
      movs.push(mov('cambio', 'entregado', 'Entregado' + (a.p_recibio ? ' — recibió: ' + a.p_recibio : '') + (it.foto || it.firma ? ' (con comprobante)' : '')));
      if (cobra) movs.push(mov('cobro', 'entregado', 'Cobro contra entrega' + (tienePrecio(previo) ? ' de ' + pesos(previo.precio) : '') + ` (${MEDIOS[a.p_medio] || a.p_medio})`));
    }
    if (!p) return;
    p.pendiente = true;
    setPaquete(p);
    movs.forEach(addMovimiento);
  }

  async function encolar(it, errorOriginal) {
    it.usuario = usuario.id;
    it.cuando = ahora();
    try {
      it.id = await local.encolar(it);
    } catch (e) {
      throw errorOriginal || new Error('Sin conexión y este navegador no deja guardar datos. No se guardó.');
    }
    aplicarLocal(it);
    ultimoGuardadoLocal = true;
    render();
    contarPendientes();
    return buscarPaquete(it.codigo);
  }

  // Datos de la cola (guardados con los nombres de antes: p_codigo, p_estado...) → formato de la API
  function cuerpoCrear(a) {
    return {
      codigo: a.p_codigo, remitente: a.p_remitente, destinatario: a.p_destinatario, telefono: a.p_telefono,
      direccion: a.p_direccion, descripcion: a.p_descripcion, peso: a.p_peso, precio: a.p_precio,
      estado: a.p_estado, tipo: a.p_tipo, nota: a.p_nota, zona: a.p_zona || null,
      remitente_telefono: a.p_remitente_telefono || '', paga: a.p_paga || 'remitente',
      pagado: !!a.p_pagado, medio_pago: a.p_medio_pago || null
    };
  }
  const moverEnApi = (a) => api.post(api.ruta('/paquetes/{}/mover', a.p_codigo), { estado: a.p_estado, tipo: a.p_tipo, nota: a.p_nota });

  // Ejecuta en la API un movimiento que estaba guardado en el equipo
  async function ejecutarPendiente(it) {
    if (it.op === 'mover') {
      await moverEnApi(it.args);
    } else if (it.op === 'crear') {
      try {
        await api.post('/paquetes', cuerpoCrear(it.args));
      } catch (e) {
        // Mientras no había internet otra computadora ya lo había cargado: se registra como entrada
        if (e.codigo !== 'duplicado' || it.args.p_estado !== 'deposito') throw e;
        await moverEnApi({ p_codigo: it.codigo, p_estado: 'deposito', p_tipo: 'entrada', p_nota: it.args.p_nota });
      }
    } else if (it.op === 'entregar') {
      try {
        await entregarEnLinea(it.codigo, it.args, it.foto, it.firma);
      } catch (e) {
        if (!/ya figura como entregado/i.test(e.message || '')) throw e;
      }
    }
  }

  let subiendo = false;
  async function subirPendientes() {
    if (subiendo || !usuario || !navigator.onLine) return;
    subiendo = true;
    let subidos = 0, rechazados = 0, cortado = false;
    try {
      // Se revisa que la sesión siga abierta (pudo vencer mientras no había internet)
      let sesionOk = true;
      try {
        await api.get('/auth/yo');
      } catch (e) {
        sesionOk = false;
        cortado = true;
        if (!esErrorRed(e)) toast('Para subir lo guardado sin conexión, volvé a iniciar sesión.', 'warn');
      }
      if (sesionOk) {
        for (const it of await misPendientes()) {
          if (it.error) continue;
          try {
            await ejecutarPendiente(it);
            await local.quitar(it.id);
            subidos++;
          } catch (e) {
            if (esErrorRed(e)) { cortado = true; break; }
            it.error = errMsg(e);
            await local.cambiar(it);
            rechazados++;
          }
        }
      }
    } catch (e) {
      cortado = true;
    } finally {
      subiendo = false;
    }
    await contarPendientes();
    if (subidos) toast(subidos === 1 ? 'Se subió 1 movimiento guardado sin conexión' : `Se subieron ${subidos} movimientos guardados sin conexión`);
    if (rechazados) toast(`${rechazados} movimiento${rechazados === 1 ? '' : 's'} no se pudo subir. Tocá el aviso de arriba para ver por qué.`, 'err');
    if (cortado) perdioConexion();
    else if (subidos || rechazados) recargar().catch(() => {});
  }

  // Después de recargar de la base, lo que todavía no se subió se vuelve a mostrar encima
  async function reaplicarPendientes() {
    const todos = await contarPendientes();
    todos.filter(it => !it.error).forEach(aplicarLocal);
  }

  // ---------- Indicador de conexión y aviso ----------
  let estadoCanal = 'wait';
  function setConexion(estado) {
    estadoCanal = estado;
    mostrarConexion();
  }

  function mostrarConexion() {
    const el = $('#sync');
    const offline = !navigator.onLine || sinInternet;
    const estado = offline ? 'err' : estadoCanal;
    el.classList.toggle('ok', estado === 'ok');
    el.classList.toggle('err', estado === 'err');
    $('.sync-txt', el).textContent = offline ? 'Sin internet' : estado === 'ok' ? 'En línea' : estado === 'err' ? 'Sin conexión' : 'Conectando…';
    const total = pendientes + pendientesError;
    const badge = $('#syncPend');
    badge.textContent = total;
    badge.classList.toggle('hidden', !total || !usuario);
    badge.classList.toggle('err', pendientesError > 0);

    const barra = $('#barraSinInternet');
    let texto = '', clase = '';
    if (usuario && offline) {
      texto = 'Sin internet. Podés seguir registrando entradas, salidas y entregas: se guardan en este equipo y se suben solas cuando vuelva la conexión.';
      if (cache.desdeCopia) texto += ` Datos guardados: ${horaCorta(cache.desdeCopia)}`;
      if (pendientes) texto += ` · ${pendientes} sin subir`;
    } else if (usuario && pendientes) {
      clase = 'subiendo';
      texto = `Subiendo ${pendientes} movimiento${pendientes === 1 ? '' : 's'} guardado${pendientes === 1 ? '' : 's'} sin conexión…`;
    } else if (usuario && pendientesError) {
      clase = 'error';
      texto = `${pendientesError} movimiento${pendientesError === 1 ? '' : 's'} guardado${pendientesError === 1 ? '' : 's'} sin conexión no se pudo subir.`;
    }
    barra.classList.toggle('hidden', !texto);
    barra.classList.toggle('subiendo', clase === 'subiendo');
    barra.classList.toggle('error', clase === 'error');
    $('#sinInternetTexto').textContent = texto;
    $('#btnVerPendientes').classList.toggle('hidden', !total);
  }

  // ---------- Ventana "Guardado sin conexión" ----------
  function describirPendiente(it) {
    const a = it.args;
    if (it.op === 'crear') return a.p_estado === 'deposito' ? 'Entrada (paquete nuevo)' : 'Alta del paquete';
    if (it.op === 'entregar') return 'Entregado' + (a.p_recibio ? ' a ' + a.p_recibio : '') + (a.p_medio ? ` · cobro ${MEDIOS[a.p_medio] || ''}` : '');
    if (a.p_estado === 'retenido' && /^No entregado/.test(a.p_nota || '')) return a.p_nota.split(' · ')[0];
    return (TIPOS[a.p_tipo] || a.p_tipo) + ' → ' + ((ESTADOS[a.p_estado] || {}).label || a.p_estado);
  }

  function renderPendientes(todos) {
    const conError = todos.filter(it => it.error).length;
    $('#pendTexto').textContent = !todos.length
      ? 'No hay nada guardado sin conexión. Todo está subido.'
      : (navigator.onLine && !sinInternet ? '' : 'Ahora no hay internet. ') +
        'Esto se registró en este equipo y se sube solo, en orden, cuando hay conexión.' +
        (conError ? ' Los que tienen error la base no los aceptó (por ejemplo, porque otra persona ya cambió ese paquete): revisalos y quitalos de la lista.' : '');
    $('#pendLista').innerHTML = todos.length ? todos.map(it => `
      <li>
        <div class="pend-info">
          <div><b>${esc(it.codigo)}</b> · ${esc(describirPendiente(it))}</div>
          <div class="muted small">${esc(horaCorta(it.cuando))}${it.error ? '' : ' · esperando para subir'}</div>
          ${it.error ? `<div class="pend-err">No se pudo subir: ${esc(it.error)}</div>` : ''}
        </div>
        ${it.error ? `<button type="button" class="btn sm ghost" data-quitar-pend="${it.id}">Quitar</button>` : ''}
      </li>`).join('') : '<li class="empty">Todo subido ✔</li>';
    $('#btnSubirAhora').classList.toggle('hidden', !todos.some(it => !it.error));
  }

  async function abrirPendientes() {
    renderPendientes(await misPendientes());
    abrirModal('modalPendientes');
  }
  $('#sync').addEventListener('click', () => { if (usuario && pendientes + pendientesError) abrirPendientes(); });
  $('#btnVerPendientes').addEventListener('click', abrirPendientes);
  $('#btnSubirAhora').addEventListener('click', async () => {
    sinInternet = false;
    await subirPendientes();
    if (!pendientes && !sinInternet) recargar().catch(() => {});
  });
  $('#pendLista').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-quitar-pend]');
    if (!b) return;
    if (!(await confirmar('Quitar de la lista', 'Este movimiento no se va a registrar. ¿Lo quitás?', 'Quitar'))) return;
    await local.quitar(Number(b.dataset.quitarPend)).catch(() => {});
    await contarPendientes();
    renderPendientes(await misPendientes());
    recargar().catch(() => {});
  });

  // Cada 30 segundos, si no hay conexión o quedan pendientes, se vuelve a probar
  setInterval(() => {
    if (!usuario || !navigator.onLine) return;
    if (pendientes) { sinInternet = false; subirPendientes(); }
    else if (sinInternet || cache.desdeCopia) recargar().catch(() => {});
  }, 30000);

  // ---------- Guardar en la base (o en el equipo si no hay internet) ----------
  async function dbCrear(d, tipo, nota) {
    const args = {
      p_codigo: clave(d.codigo),
      p_remitente: d.remitente || '',
      p_destinatario: d.destinatario || '',
      p_telefono: d.telefono || '',
      p_direccion: d.direccion || '',
      p_descripcion: d.descripcion || '',
      p_peso: pesoNum(d.peso),
      p_precio: precioNum(d.precio),
      p_estado: d.estado || 'deposito',
      p_tipo: tipo,
      p_nota: nota || '',
      // Datos nuevos (solo si la base ya está actualizada con tarifas y cobros)
      ...(cache.tarifasOk ? {
        p_zona: d.zona || null,
        p_remitente_telefono: d.remitente_telefono || '',
        p_paga: d.paga === 'destinatario' ? 'destinatario' : 'remitente',
        p_pagado: !!d.pagado,
        p_medio_pago: d.pagado ? (d.medio_pago || 'efectivo') : null
      } : {})
    };
    let errorRed = null;
    if (!trabajarLocal()) {
      try {
        return aplicarResultado(await api.post('/paquetes', cuerpoCrear(args)));
      } catch (error) {
        if (!esErrorRed(error)) throw error;
        perdioConexion();
        errorRed = error;
      }
    }
    if (!args.p_codigo) {
      throw new Error('Sin internet no se puede generar un código nuevo. Si el paquete ya tiene código, cargalo con ese código; si no, esperá a que vuelva la conexión.');
    }
    if (buscarPaquete(args.p_codigo)) throw Object.assign(new Error('Ya existe un paquete con ese código'), { codigo: 'duplicado' });
    args.p_nota += ` · registrado sin conexión ${horaCorta(ahora())}`;
    return encolar({ op: 'crear', codigo: args.p_codigo, args }, errorRed);
  }

  async function dbMover(codigo, estado, tipo, nota) {
    const args = { p_codigo: clave(codigo), p_estado: estado, p_tipo: tipo, p_nota: nota || '' };
    let errorRed = null;
    if (!trabajarLocal()) {
      try {
        return aplicarResultado(await moverEnApi(args));
      } catch (error) {
        if (!esErrorRed(error)) throw error;
        perdioConexion();
        errorRed = error;
      }
    }
    args.p_nota += ` · registrado sin conexión ${horaCorta(ahora())}`;
    return encolar({ op: 'mover', codigo: args.p_codigo, args }, errorRed);
  }

  // Entrega con comprobante: manda la foto, la firma y quién recibió en un solo pedido (multipart).
  // La API guarda las imágenes y registra la entrega (y el cobro, si corresponde).
  function entregarEnLinea(codigo, args, foto, firma) {
    const fd = new FormData();
    fd.append('recibio', args.p_recibio || '');
    if (args.p_medio) fd.append('medio', args.p_medio);
    if (foto) fd.append('foto', foto, 'foto.jpg');
    if (firma) fd.append('firma', firma, 'firma.png');
    return api.post(api.ruta('/paquetes/{}/entregar', codigo), fd);
  }

  async function dbEntregar(codigo, datos) {
    const args = { p_codigo: codigo, p_recibio: datos.recibio, p_medio: datos.medio || null };
    const firma = datos.firma instanceof HTMLCanvasElement ? await new Promise(ok => datos.firma.toBlob(ok, 'image/png')) : (datos.firma || null);
    const foto = datos.foto || null;
    let errorRed = null;
    if (!trabajarLocal()) {
      try {
        toast('Guardando el comprobante…');
        return aplicarResultado(await entregarEnLinea(codigo, args, foto, firma));
      } catch (e) {
        if (!esErrorRed(e)) throw e;
        perdioConexion();
        errorRed = e;
      }
    }
    return encolar({ op: 'entregar', codigo, args, foto, firma }, errorRed);
  }

  // Trae el estado actual de un paquete directo de la base (evita decidir con datos viejos).
  // Sin internet usa los datos guardados en el equipo.
  async function dbTraer(codigo) {
    const c = clave(codigo);
    if (trabajarLocal()) return buscarPaquete(c);
    let data;
    try {
      data = await api.get(api.ruta('/paquetes/{}', c));
    } catch (error) {
      if (!esErrorRed(error)) throw error;
      perdioConexion();
      return buscarPaquete(c);
    }
    if (data) setPaquete(data); else cache.paquetes.delete(c);
    return data;
  }

  // ---------- Sincronización entre computadoras ----------
  // Cada 4 segundos (15 si la pestaña no está a la vista) se le pregunta a la API "¿qué cambió?"
  let consultando = false;
  function suscribir() {
    if (sondeo) return;
    const ciclo = async () => {
      sondeo = setTimeout(ciclo, document.visibilityState === 'visible' ? 4000 : 15000);
      if (consultando || !usuario || !cursorCambios || cache.desdeCopia || !navigator.onLine) return;
      consultando = true;
      try {
        aplicarCambios(await api.get('/cambios?cursor=' + encodeURIComponent(cursorCambios)));
        setConexion('ok');
        if (sinInternet) {
          sinInternet = false;
          mostrarConexion();
          if (pendientes) subirPendientes();
        }
      } catch (e) {
        if (esErrorRed(e)) perdioConexion();
        else setConexion('err');
      } finally {
        consultando = false;
      }
    };
    setConexion(cache.desdeCopia ? 'err' : 'ok');
    sondeo = setTimeout(ciclo, 1500);
  }

  function aplicarCambios(c) {
    cursorCambios = c.cursor;
    let hubo = false;
    const abiertos = new Set();
    (c.eliminados || []).forEach(e => {
      if (e.tabla === 'paquetes' && cache.paquetes.has(e.clave)) { quitarPaquete(e.clave); hubo = true; }
    });
    (c.paquetes || []).forEach(p => {
      const antes = cache.paquetes.get(p.codigo);
      if (antes && antes.actualizado === p.actualizado && !antes.pendiente) return; // sin cambios
      setPaquete(p);
      abiertos.add(p.codigo);
      hubo = true;
    });
    (c.movimientos || []).forEach(m => {
      if (cache.recientes.some(x => x.id === m.id)) return;
      addMovimiento(m);
      if (usuario && m.usuario !== usuario.id) abiertos.add(m.codigo);
      hubo = true;
    });
    (c.retiros || []).forEach(r => {
      const antes = cache.retiros.get(r.id);
      if (antes && antes.actualizado === r.actualizado) return;
      cache.retiros.set(r.id, r);
      hubo = true;
      // Avisos: pedido nuevo (para el depósito) o retiro asignado a mí (para el repartidor)
      if (!antes && r.estado === 'pendiente' && !esRepartidor()) {
        beep(true);
        toast(`Nuevo pedido de retiro: ${r.cliente_nombre} — ${r.direccion}`);
      } else if (usuario && r.repartidor === usuario.id && (!antes || antes.repartidor !== usuario.id) && r.estado === 'asignado') {
        beep(true);
        if (navigator.vibrate) navigator.vibrate([80, 60, 80]);
        toast(`Te asignaron un retiro: ${r.cliente_nombre} — ${r.direccion}`);
      }
    });
    (c.perfiles || []).forEach(pf => {
      cache.perfiles.set(pf.id, { nombre: pf.nombre, deposito: pf.deposito || null, rol: pf.rol || 'deposito' });
      hubo = true;
    });
    if (!hubo) return;
    if ((c.perfiles || []).length) actualizarNombres();
    // Lo guardado sin conexión que todavía no se subió se sigue mostrando encima
    if (pendientes) reaplicarPendientes();
    render();
    abiertos.forEach(codigo => refrescarDetalleSiAbierto(codigo));
  }

  window.addEventListener('offline', () => mostrarConexion());
  window.addEventListener('online', () => { sinInternet = false; mostrarConexion(); if (usuario) recargar().catch(() => {}); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && usuario && Date.now() - ultimaCarga > 60000) {
      recargar().catch(() => {});
    }
  });

  // ---------------------------------------------------------
  // Login / sesión
  // ---------------------------------------------------------
  function pantalla(nombre, texto) {
    const login = $('#login');
    login.classList.toggle('hidden', !nombre);
    $$('.login-panel', login).forEach(p => p.classList.toggle('active', p.dataset.pantalla === nombre));
    if (nombre === 'config' && texto) $('#configTexto').textContent = texto;
    if (nombre === 'cargando') $('#cargandoTexto').textContent = texto || 'Conectando con la base de datos…';
    if (nombre === 'login') {
      $('#loginError').textContent = texto || '';
      setTimeout(() => $('#formLogin').elements.email.focus(), 30);
    }
  }

  async function arrancar() {
    if (!window.api) return pantalla('config', 'No se pudo cargar js/api.js. Recargá la página.');
    // Guarda la página en el equipo para que abra sin internet
    if (/^https?:$/.test(location.protocol) && 'serviceWorker' in navigator) navigator.serviceWorker.register('avisos-sw.js').catch(() => {});
    // Si la API dice que la sesión venció, se vuelve al ingreso
    window.addEventListener('perico:sesion-vencida', () => {
      if (!usuario) return;
      limpiarSesion();
      pantalla('login', 'Tu sesión venció. Volvé a iniciar sesión.');
    });
    if (!api.token()) return pantalla('login');
    pantalla('cargando');
    try {
      await entrar(await api.get('/auth/yo'));
    } catch (e) {
      if (!(esErrorRed(e) && await entrarSinInternet())) pantalla('login', e.codigo === 'no_autorizado' ? '' : errMsg(e));
    }
  }

  // Sin internet no se puede validar la sesión: se entra con el último usuario de este equipo
  // (solo si no cerró sesión) y con los datos guardados.
  async function entrarSinInternet() {
    let u = null;
    try { u = await local.leer('ultimoUsuario'); } catch (e) { /* sin datos guardados */ }
    if (!u || !api.token()) return false;
    await entrar(u);
    return !!usuario;
  }

  async function entrar(user) {
    usuario = user;
    $('#usuario').textContent = user.email || '';
    pantalla('cargando', 'Cargando paquetes…');
    try {
      try {
        await recargar();
        local.guardar('ultimoUsuario', { id: user.id, email: user.email || '', nombre: user.nombre || null, deposito: user.deposito || null, rol: user.rol, admin: !!user.admin }).catch(() => {});
      } catch (e) {
        if (!esErrorRed(e) || !(await usarCopia())) throw e;
        await reaplicarPendientes();
        toast('Sin internet: se muestran los datos guardados en este equipo', 'warn');
      }
      suscribir();
      pantalla(null);
      if (esRepartidor()) irA('escaner');
      // Si se entró escaneando el QR con la cámara del celular, el link trae ?p=CÓDIGO
      const delLink = new URLSearchParams(location.search).get('p');
      if (delLink) {
        history.replaceState(null, '', location.pathname);
        qrPendiente = clave(delLink);
      }
      if (perfilIncompleto()) pedirNombre(true);
      sincronizarAvisos();
      // Al abrir el sistema desde una notificación, va directo a Retiros
      if (location.hash === '#retiros') irA('retiros');
      else if (qrPendiente) { const c = qrPendiente; qrPendiente = null; abrirAcciones(c); }
      revisarDatosLocales();
      if (vistaActual === 'escaner') enfocarLector();
    } catch (e) {
      usuario = null;
      pantalla('login', errMsg(e));
    }
  }

  function limpiarSesion() {
    usuario = null;
    pendientes = 0;
    pendientesError = 0;
    cache.desdeCopia = null;
    if (sondeo) { clearTimeout(sondeo); sondeo = null; }
    cursorCambios = null;
    document.body.classList.remove('es-admin');
    cache.paquetes = new Map();
    cache.recientes = [];
    cache.perfiles = new Map();
    cache.depositos = [];
    cache.retiros = new Map();
    $('#modalNombre').dataset.obligatorio = '';
    sesion.length = 0;
    $('#feedSesion').innerHTML = '<li class="empty">Todavía no escaneaste nada.</li>';
    $('#sesionCount').textContent = '0';
    $('#scanResult').classList.add('hidden');
    $$('.modal.open').forEach(m => m.classList.remove('open'));
    detenerCamara();
    setConexion('wait');
    render();
  }

  $('#formLogin').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = $('#btnLogin');
    btn.disabled = true;
    $('#loginError').textContent = '';
    try {
      const r = await api.post('/auth/ingresar', { email: f.elements.email.value.trim(), password: f.elements.password.value }, { publico: true });
      api.guardarToken(r.token);
      f.elements.password.value = '';
      await entrar(r.usuario);
    } catch (err) {
      $('#loginError').textContent = errMsg(err);
    } finally {
      btn.disabled = false;
    }
  });

  $('#btnSalir').addEventListener('click', async () => {
    const aviso = pendientes
      ? ` Ojo: hay ${pendientes} movimiento${pendientes === 1 ? '' : 's'} guardado${pendientes === 1 ? '' : 's'} sin conexión que todavía no se subió. Se va a subir cuando vuelvas a entrar con tu usuario en este equipo.`
      : '';
    if (await confirmar('Cerrar sesión', '¿Querés cerrar la sesión en esta computadora?' + aviso, 'Cerrar sesión')) {
      const id = usuario && usuario.id;
      await quitarAvisosDeEsteDispositivo();
      await local.borrar('ultimoUsuario').catch(() => {});
      if (id) await local.borrar('copia:' + id).catch(() => {});
      try { await api.post('/auth/salir'); } catch (e) { /* sin internet: igual se cierra en este equipo */ }
      api.guardarToken(null);
      limpiarSesion();
      pantalla('login');
    }
  });

  // ---------------------------------------------------------
  // Nombre del usuario (ej: "Alejo") para el historial
  // ---------------------------------------------------------
  const miPerfil = () => (usuario && cache.perfiles.get(usuario.id)) || null;
  const miDeposito = () => (miPerfil() && miPerfil().deposito) || null;
  const miNombre = () => (miPerfil() && miPerfil().nombre) || (usuario && usuario.email) || '';
  const hayDepositos = () => cache.depositos.length > 0;
  const esRepartidor = () => !!(miPerfil() && miPerfil().rol === 'repartidor');
  const perfilIncompleto = () => cache.perfilesOk && (!miPerfil() || (!esRepartidor() && hayDepositos() && !miDeposito()));
  const OPCION_REPARTIDOR = '__repartidor';

  function llenarSelectDepositos(sel, primera) {
    const actual = sel.value;
    sel.innerHTML = (primera ? `<option value="">${esc(primera)}</option>` : '') +
      cache.depositos.map(d => `<option value="${esc(d.id)}">Depósito ${esc(d.nombre)}</option>`).join('');
    sel.value = cache.depositos.some(d => d.id === actual) ? actual : '';
    sel.classList.toggle('hidden', !hayDepositos());
  }

  // Refresca todo lo que muestra nombres y depósitos: barra superior, filtros y estado del lector
  function actualizarNombres() {
    // En el celular se oculta el depósito (.u-dep) para que entre en la barra
    const lugar = esRepartidor() ? 'Reparto' : (miDeposito() ? nomDep(miDeposito()) : '');
    if (usuario) $('#usuario').innerHTML = `<span class="u-nombre">${esc(miNombre())}</span>` + (lugar ? `<span class="u-dep"> · ${esc(lugar)}</span>` : '');
    // El repartidor ve una versión simplificada (sin Ganancias, Datos ni lector de PC)
    document.body.classList.toggle('rol-repartidor', esRepartidor());
    const sel = $('#filtroUsuario');
    const actual = sel.value;
    const personas = Array.from(cache.perfiles.entries()).sort((a, b) => a[1].nombre.localeCompare(b[1].nombre, 'es'));
    sel.innerHTML = '<option value="">Todas las personas</option>' + personas.map(([id, pf]) => `<option value="${esc(id)}">${esc(pf.nombre)}</option>`).join('');
    sel.value = cache.perfiles.has(actual) ? actual : '';
    sel.classList.toggle('hidden', !personas.length);
    llenarSelectDepositos($('#filtroDeposito'), 'Todos los depósitos');
    llenarSelectDepositos($('#filtroDepMov'), 'Todos los depósitos');
    actualizarEstadoLector();
  }

  function pedirNombre(obligatorio) {
    const modal = $('#modalNombre');
    const f = $('#formNombre');
    const pf = miPerfil();
    modal.dataset.obligatorio = obligatorio ? '1' : '';
    $('#nombreCancelar').classList.toggle('hidden', obligatorio);
    $('#nombreTitulo').textContent = !pf ? '¿Cómo te llamás?' : 'Tu perfil';
    f.elements.nombre.value = (pf && pf.nombre) || '';
    const sel = $('#perfilDeposito');
    llenarSelectDepositos(sel, 'Elegí dónde trabajás…');
    if (hayDepositos()) sel.insertAdjacentHTML('beforeend', `<option value="${OPCION_REPARTIDOR}">Soy repartidor (en la calle)</option>`);
    sel.required = hayDepositos();
    sel.closest('label').classList.toggle('hidden', !hayDepositos());
    sel.value = esRepartidor() ? OPCION_REPARTIDOR : ((pf && pf.deposito) || '');
    abrirModal('modalNombre');
    setTimeout(() => (pf && pf.nombre ? sel : f.elements.nombre).focus(), 50);
  }

  $('#formNombre').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const nombre = f.elements.nombre.value.trim().replace(/\s+/g, ' ');
    const eleccion = hayDepositos() ? f.elements.deposito.value : '';
    if (!nombre || (hayDepositos() && !eleccion)) return;
    const rol = eleccion === OPCION_REPARTIDOR ? 'repartidor' : 'deposito';
    const deposito = rol === 'repartidor' ? null : (eleccion || null);
    const btn = $('button[type="submit"]', f);
    btn.disabled = true;
    try {
      const fila = { nombre };
      if (hayDepositos()) { fila.deposito = deposito; fila.rol = rol; }
      await api.put('/perfil', fila);
      cache.perfiles.set(usuario.id, { nombre, deposito: deposito || null, rol });
      actualizarNombres();
      render();
      $('#modalNombre').dataset.obligatorio = '';
      cerrarModal('modalNombre');
      toast(rol === 'repartidor' ? `Listo, ${nombre}. Estás como repartidor: escaneá el QR de cada etiqueta.`
        : deposito ? `Listo, ${nombre}. Estás trabajando en Depósito ${nomDep(deposito)}.` : `Listo, ${nombre}.`);
      if (rol === 'repartidor') irA('escaner');
      if (qrPendiente) { const c = qrPendiente; qrPendiente = null; abrirAcciones(c); }
    } catch (err) {
      toast(errMsg(err), 'err');
    } finally {
      btn.disabled = false;
    }
  });

  $('#usuario').addEventListener('click', () => {
    pedirNombre(false);
  });

  // ---------------------------------------------------------
  // Navegación
  // ---------------------------------------------------------
  let vistaActual = 'panel';

  function irA(vista) {
    vistaActual = vista;
    $$('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.view === vista));
    $$('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + vista));
    $('#sidebar').classList.remove('open');
    if (vista === 'escaner') setTimeout(enfocarLector, 30);
    else detenerCamara();
    if (vista === 'movimientos') renderMovs();
    if (vista === 'ganancias') renderGanancias();
    if (vista === 'caja') renderCaja();
    if (vista === 'gastos') renderGastos();
    if (vista === 'gastos' || vista === 'ganancias' || vista === 'caja') cargarGastos();
    if (vista === 'ajustes') { renderTarifas(); cargarUsuarios(); }
    if (vista === 'retiros') { renderRetiros(); setTimeout(() => { if (retMapa) retMapa.invalidateSize(); }, 60); }
    window.scrollTo(0, 0);
  }

  $$('.nav-item').forEach(b => b.addEventListener('click', () => irA(b.dataset.view)));
  document.addEventListener('click', (e) => {
    const g = e.target.closest('[data-goto]');
    if (g) irA(g.dataset.goto);
  });
  $('#btnMenu').addEventListener('click', () => $('#sidebar').classList.toggle('open'));

  // ---------------------------------------------------------
  // Render
  // ---------------------------------------------------------
  let renderPendiente = null;
  function render() {
    if (renderPendiente) return;
    renderPendiente = setTimeout(() => {
      renderPendiente = null;
      renderPanel();
      renderTabla();
      if (vistaActual === 'movimientos') renderMovs();
      if (vistaActual === 'ganancias') renderGanancias();
      if (vistaActual === 'retiros') renderRetiros();
      if (vistaActual === 'caja') renderCaja();
      actualizarBadgeRetiros();
      guardarCopia();
    }, 40);
  }

  function renderPanel() {
    const lista = listaPaquetes();
    const conteo = {};
    Object.keys(ESTADOS).forEach(k => (conteo[k] = 0));
    lista.forEach(p => (conteo[p.estado] = (conteo[p.estado] || 0) + 1));

    let html = `<button class="stat total" data-filtro=""><div class="n">${lista.length}</div><div class="l">Paquetes totales</div></button>`;
    Object.keys(ESTADOS).forEach(k => {
      let sub = '';
      if (k === 'deposito' && hayDepositos()) {
        sub = '<div class="s">' + cache.depositos.map(d => `<div>${esc(d.nombre)}: <b>${lista.filter(p => p.estado === 'deposito' && p.deposito === d.id).length}</b></div>`).join('') + '</div>';
      }
      html += `<button class="stat st-${k}" data-filtro="${k}"><div class="n">${conteo[k]}</div><div class="l">${ESTADOS[k].label}</div>${sub}</button>`;
    });
    $('#stats').innerHTML = html;

    const hoy = diaLocal(ahora());
    let entradas = 0, salidas = 0, entregados = 0;
    const facturadoHoy = lista.reduce((t, p) => t + (p.estado !== 'devuelto' && tienePrecio(p) && diaLocal(p.creado) === hoy ? Number(p.precio) : 0), 0);
    cache.recientes.forEach(m => {
      if (diaLocal(m.fecha) !== hoy) return;
      if (m.tipo === 'entrada') entradas++;
      if (m.tipo === 'salida') salidas++;
      if (m.estado === 'entregado') entregados++;
    });
    $('#hoy').innerHTML = `
      <div><div class="n">${entradas}</div><div class="l">Entradas</div></div>
      <div><div class="n">${salidas}</div><div class="l">Salidas</div></div>
      <div><div class="n">${entregados}</div><div class="l">Entregados</div></div>
      <div><div class="n money">${esc(pesos(facturadoHoy))}</div><div class="l">Facturado hoy</div></div>`;

    $('#feedPanel').innerHTML = renderFeed(cache.recientes.slice(0, 8), false);
  }

  $('#stats').addEventListener('click', (e) => {
    const s = e.target.closest('[data-filtro]');
    if (!s) return;
    $('#filtroEstado').value = s.dataset.filtro;
    $('#filtroDeposito').value = '';
    renderTabla();
    irA('paquetes');
  });

  function renderFeed(movs, agrupar) {
    if (!movs.length) return '<li class="empty">Sin movimientos.</li>';
    let html = '', diaPrevio = null;
    movs.forEach(m => {
      if (agrupar) {
        const d = diaLocal(m.fecha);
        if (d !== diaPrevio) { html += `<li class="day">${esc(fmtDia(d))}</li>`; diaPrevio = d; }
      }
      const p = buscarPaquete(m.codigo);
      const tipoIc = m.tipo === 'alta' ? 'entrada' : m.tipo;
      const sub = [p && p.destinatario ? p.destinatario : 'Sin destinatario', m.nota, quienTxt(m)].filter(Boolean).join(' — ');
      html += `<li>
        <span class="ic ${tipoIc}">${ICONOS[m.tipo] || ICONOS.cambio}</span>
        <div class="txt">
          <div><b data-ver="${esc(m.codigo)}">${esc(m.codigo)}</b> · ${esc(TIPOS[m.tipo] || m.tipo)} ${badge(m.estado)}</div>
          <div class="sub">${esc(sub)}</div>
        </div>
        <time>${agrupar ? esc(fmtHora(m.fecha)) : esc(fmtFecha(m.fecha))}</time>
      </li>`;
    });
    return html;
  }

  document.addEventListener('click', (e) => {
    const v = e.target.closest('[data-ver]');
    if (v) abrirDetalle(v.dataset.ver);
  });

  // ---------- Tabla de paquetes ----------
  const selFiltro = $('#filtroEstado');
  Object.keys(ESTADOS).forEach(k => selFiltro.insertAdjacentHTML('beforeend', `<option value="${k}">${ESTADOS[k].label}</option>`));

  function renderTabla() {
    const q = $('#buscar').value.trim().toLowerCase();
    const est = selFiltro.value;
    const dep = $('#filtroDeposito').value;
    const todos = listaPaquetes();
    const lista = todos
      .filter(p => !est || p.estado === est)
      .filter(p => !dep || p.deposito === dep)
      .filter(p => !q || [p.codigo, p.remitente, p.destinatario, p.direccion, p.telefono, p.descripcion].join(' ').toLowerCase().includes(q))
      .sort((a, b) => (a.actualizado < b.actualizado ? 1 : -1));

    const MAX_FILAS = 500;
    const tb = $('#tablaPaquetes');
    if (!lista.length) {
      tb.innerHTML = `<tr class="empty"><td colspan="7">${todos.length ? 'No hay paquetes que coincidan con la búsqueda.' : 'Todavía no hay paquetes. Escaneá uno o creá uno nuevo.'}</td></tr>`;
    } else {
      tb.innerHTML = lista.slice(0, MAX_FILAS).map(p => `
        <tr data-ver="${esc(p.codigo)}">
          <td class="code c-code">${esc(p.codigo)}</td>
          <td class="clip c-dest">${esc(p.destinatario) || '<span class="muted">—</span>'}</td>
          <td class="clip hide-sm c-dir">${esc(p.direccion) || '<span class="muted">—</span>'}</td>
          <td class="c-estado">${badge(p.estado)}${ubicacion(p)}</td>
          <td class="num hide-sm c-precio">${tienePrecio(p) ? esc(pesos(p.precio)) : '<span class="muted">—</span>'}${etiquetaPago(p)}</td>
          <td class="hide-sm muted c-fecha">${esc(fmtFecha(p.actualizado))}</td>
          <td class="actions c-acc"><button class="btn sm ghost" data-ver="${esc(p.codigo)}">Ver</button></td>
        </tr>`).join('');
    }
    $('#pieTabla').textContent = lista.length > MAX_FILAS
      ? `Mostrando los ${MAX_FILAS} más recientes de ${lista.length} resultados (${todos.length} paquetes en total). Usá la búsqueda para encontrar otros.`
      : `Mostrando ${lista.length} de ${todos.length} paquetes`;
  }

  // "Depósito Formosa" si está ahí, o "Salió de Formosa" si ya se fue
  function ubicacion(p) {
    if (!p.deposito || !nomDep(p.deposito)) return '';
    return `<div class="ubic">${p.estado === 'deposito' ? 'Depósito ' : 'Salió de '}${esc(nomDep(p.deposito))}</div>`;
  }

  $('#buscar').addEventListener('input', renderTabla);
  $('#filtroDeposito').addEventListener('change', renderTabla);
  selFiltro.addEventListener('change', renderTabla);
  $('#btnNuevo').addEventListener('click', () => abrirForm(null, ''));

  // ---------- Movimientos ----------
  let movsToken = 0;
  async function renderMovs() {
    const tipo = $('#filtroTipo').value;
    const fecha = $('#filtroFecha').value;
    const tok = ++movsToken;
    const persona = $('#filtroUsuario').value;
    const depMov = $('#filtroDepMov').value;
    const pasaTipo = (m) => (!tipo || m.tipo === tipo || (tipo === 'entrada' && m.tipo === 'alta')) && (!persona || m.usuario === persona) && (!depMov || m.deposito === depMov);
    const rec = cache.recientes;
    // Si el día pedido está dentro de los movimientos ya cargados, se filtra localmente
    const cubre = rec.length < MAX_RECIENTES || (rec.length && diaLocal(rec[rec.length - 1].fecha) < fecha);
    let movs;
    if (!fecha || cubre) {
      movs = rec.filter(m => pasaTipo(m) && (!fecha || diaLocal(m.fecha) === fecha));
    } else {
      $('#feedMovs').innerHTML = '<li class="empty">Cargando…</li>';
      const [y, mm, d] = fecha.split('-').map(Number);
      let data = null, error = null;
      try {
        data = await api.get('/movimientos?desde=' + encodeURIComponent(new Date(y, mm - 1, d).toISOString()) +
          '&hasta=' + encodeURIComponent(new Date(y, mm - 1, d + 1).toISOString()));
      } catch (e) { error = e; }
      if (tok !== movsToken) return;
      if (error) { $('#feedMovs').innerHTML = `<li class="empty">${esc(errMsg(error))}</li>`; return; }
      movs = data.filter(pasaTipo);
    }
    $('#feedMovs').innerHTML = renderFeed(movs, true);
  }
  $('#filtroTipo').addEventListener('change', renderMovs);
  $('#filtroFecha').addEventListener('change', renderMovs);
  $('#filtroUsuario').addEventListener('change', renderMovs);
  $('#filtroDepMov').addEventListener('change', renderMovs);

  // ---------------------------------------------------------
  // Escáner
  // ---------------------------------------------------------
  let modo = 'entrada';
  const sesion = [];
  const scanInput = $('#scanInput');
  const scanBox = $('#scanBox');
  let cola = Promise.resolve();

  const NOMBRE_MODO = { entrada: 'Entrada', salida: 'Salida', consulta: 'Consulta' };

  function actualizarEstadoLector() {
    const dep = miDeposito();
    if (esRepartidor()) { $('#scanStatus').innerHTML = 'Modo <b>repartidor</b>: escaneá el QR de la etiqueta con la cámara'; return; }
    $('#scanStatus').innerHTML = `Lector listo — modo <b>${NOMBRE_MODO[modo]}</b>` + (dep ? ` en <b>Depósito ${esc(nomDep(dep))}</b>` : '');
  }

  function setModo(m) {
    modo = m;
    $$('.mode').forEach(b => b.classList.toggle('active', b.dataset.mode === m));
    $('#optRapida').classList.toggle('hidden', m !== 'entrada');
    $('#btnSinCodigo').classList.toggle('hidden', m !== 'entrada');
    $('#optSalida').classList.toggle('hidden', m !== 'salida');
    actualizarEstadoLector();
    enfocarLector();
  }
  $$('.mode').forEach(b => b.addEventListener('click', () => setModo(b.dataset.mode)));

  // Atajos: F1 entrada, F2 salida, F3 consulta (en la vista Escanear)
  document.addEventListener('keydown', (e) => {
    if (vistaActual !== 'escaner' || hayModalAbierto() || !usuario) return;
    const atajos = { F1: 'entrada', F2: 'salida', F3: 'consulta' };
    if (atajos[e.key]) { e.preventDefault(); setModo(atajos[e.key]); return; }
    if (e.key === 'F4') { e.preventDefault(); setModo('entrada'); nuevoSinCodigo(); return; }
    // Si el foco quedó fuera de un campo, se devuelve al lector para no perder lecturas
    const a = document.activeElement;
    const enCampo = a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT');
    if (!enCampo && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) scanInput.focus();
  });

  scanInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === 'Tab') {
      if (!scanInput.value.trim()) return;
      e.preventDefault();
      procesar(scanInput.value);
    }
  });
  $('#btnScan').addEventListener('click', () => procesar(scanInput.value));

  // Paquete que llega sin ningún código: la base le asigna uno y se imprime la etiqueta
  function nuevoSinCodigo() {
    abrirForm(null, '', (np) => {
      resultado('ok', 'Entrada registrada', np, `Código asignado: ${np.codigo}. Pegale la etiqueta al paquete.`);
      registrarSesion('entrada', np.codigo, 'Entrada (código generado)');
    });
  }
  $('#btnSinCodigo').addEventListener('click', nuevoSinCodigo);

  function flash(ok) {
    scanBox.classList.remove('ok', 'err');
    void scanBox.offsetWidth;
    scanBox.classList.add(ok ? 'ok' : 'err');
    setTimeout(() => scanBox.classList.remove('ok', 'err'), 900);
  }

  // Los escaneos se procesan en orden, uno por vez, aunque se lean muy rápido
  function procesar(raw) {
    const codigo = extraerCodigo(raw);   // un lector 2D que lee el QR trae el link …/?p=CÓDIGO
    scanInput.value = '';
    if (!codigo) return;
    const m = modo;
    const opciones = { rapida: $('#entradaRapida').checked, destino: $('#estadoSalida').value };
    cola = cola.then(() => procesarUno(codigo, m, opciones)).catch(() => {});
  }

  async function procesarUno(codigo, m, opciones) {
    ultimoGuardadoLocal = false;
    try {
      const p = await dbTraer(codigo);
      if (m === 'entrada') await procesarEntrada(codigo, p, opciones.rapida);
      else if (m === 'salida') await procesarSalida(codigo, p, opciones.destino);
      else procesarConsulta(codigo, p);
    } catch (e) {
      mostrarResultadoSimple('err', 'No se pudo procesar', codigo, errMsg(e));
      registrarSesion('error', codigo, errMsg(e));
      beep(false); flash(false);
    }
  }

  async function procesarEntrada(codigo, p, rapida) {
    if (!p) {
      if (rapida) {
        const np = await dbCrear({ codigo }, 'entrada', 'Entrada rápida — datos pendientes');
        resultado('ok', 'Entrada registrada', np, 'Paquete nuevo. Completá los datos cuando puedas.');
        registrarSesion('entrada', np.codigo, 'Entrada (rápida)');
        return;
      }
      beep(true); flash(true);
      mostrarResultadoSimple('info', 'Paquete nuevo', codigo, 'Completá los datos para registrarlo.');
      abrirForm(null, codigo, (np) => {
        resultado('ok', 'Entrada registrada', np);
        registrarSesion('entrada', np.codigo, 'Entrada (nuevo)');
      });
      return;
    }
    const mio = miDeposito();
    const origen = p.deposito && nomDep(p.deposito) ? `Depósito ${nomDep(p.deposito)}` : 'otro depósito';
    const otroDeposito = !!(mio && p.deposito && p.deposito !== mio);

    if (p.estado === 'deposito' && !otroDeposito) {
      resultado('warn', mio ? `Ya está en Depósito ${nomDep(mio)}` : 'Ya está en depósito', p, 'No se registró un nuevo movimiento.');
      registrarSesion('error', p.codigo, 'Ya estaba en este depósito');
      return;
    }

    // Nota que explica de dónde viene el paquete
    const ult = ultimoMov(p.codigo);
    const despacho = ult && ult.tipo === 'salida' && quien(ult) ? ` (despachó ${quien(ult)})` : '';
    const estabaComo = ESTADOS[p.estado].label.toLowerCase();
    let nota, aviso = '';
    if (p.estado === 'deposito') {
      nota = `Llegó desde ${origen} (no se había registrado la salida)`;
      aviso = `Figuraba en ${origen} sin salida registrada. Igual se registró la llegada acá.`;
    } else if (otroDeposito) {
      nota = p.estado === 'transito' ? `Llegó desde ${origen}${despacho}` : `Llegó desde ${origen} (figuraba ${estabaComo})`;
    } else if (!p.deposito) {
      // Paquete retirado a domicilio por un repartidor: es su primera entrada a un depósito
      nota = `Ingresó al depósito${ult && quien(ult) ? ` (lo trajo ${quien(ult)})` : ''}`;
    } else {
      nota = `Volvió al depósito (figuraba ${estabaComo})`;
    }
    const np = await dbMover(p.codigo, 'deposito', 'entrada', nota);
    resultado(aviso ? 'warn' : 'ok', 'Entrada registrada', np, aviso || nota);
    registrarSesion('entrada', np.codigo, aviso ? 'Entrada (faltaba la salida del otro depósito)' : 'Entrada');
  }

  async function procesarSalida(codigo, p, destino) {
    if (!p) {
      mostrarResultadoSimple('err', 'Paquete no registrado', codigo, 'No se puede dar salida a un paquete que no ingresó. Registralo primero en modo Entrada.');
      registrarSesion('error', codigo, 'No registrado');
      beep(false); flash(false);
      return;
    }
    if (p.estado === 'entregado') {
      resultado('err', 'El paquete ya fue entregado', p, 'No se registró la salida.');
      registrarSesion('error', p.codigo, 'Ya entregado');
      return;
    }
    if (p.estado === destino) {
      resultado('warn', `Ya figura como "${ESTADOS[destino].label}"`, p, 'No se registró un nuevo movimiento.');
      registrarSesion('error', p.codigo, 'Sin cambios');
      return;
    }
    const mio = miDeposito();
    let aviso = '';
    if (mio && p.deposito && p.deposito !== mio && nomDep(p.deposito)) {
      aviso = p.estado === 'deposito'
        ? `Ojo: el paquete figuraba en Depósito ${nomDep(p.deposito)}, no en ${nomDep(mio)}. Se registró la salida igual.`
        : `Ojo: no se había registrado la llegada a Depósito ${nomDep(mio)}. Se registró la salida igual.`;
    }
    const np = await dbMover(p.codigo, destino, 'salida', `Salida: ${ESTADOS[destino].label}`);
    resultado(aviso ? 'warn' : 'ok', 'Salida registrada', np, aviso);
    registrarSesion('salida', np.codigo, 'Salida → ' + ESTADOS[destino].label);
  }

  function procesarConsulta(codigo, p) {
    if (!p) {
      mostrarResultadoSimple('err', 'Paquete no encontrado', codigo, 'Este código no está registrado en el sistema.');
      registrarSesion('error', codigo, 'Consulta: no encontrado');
      beep(false); flash(false);
      return;
    }
    resultado('ok', 'Paquete encontrado', p);
    registrarSesion('cambio', p.codigo, 'Consulta');
  }

  let ultimoResultado = null;
  function resultado(tipo, titulo, p, extra) {
    if (ultimoGuardadoLocal) {
      ultimoGuardadoLocal = false;
      extra = (extra ? extra + ' · ' : '') + TXT_GUARDADO_LOCAL;
    }
    ultimoResultado = { tipo, titulo, extra: extra || '' };
    beep(tipo === 'ok' || tipo === 'warn'); flash(tipo !== 'err');
    const ic = { ok: ICONOS.ok, warn: ICONOS.warn, err: ICONOS.error, info: ICONOS.info }[tipo];
    const r = $('#scanResult');
    r.className = 'card result ' + (tipo === 'ok' ? '' : tipo);
    r.innerHTML = `
      <div class="big-ic">${ic}</div>
      <div class="body">
        <div class="title">${esc(titulo)}</div>
        <div class="code">${esc(p.codigo)} ${badge(p.estado)}</div>
        ${extra ? `<div class="muted">${esc(extra)}</div>` : ''}
        <dl>
          <dt>Destinatario</dt><dd>${esc(p.destinatario) || '<span class="muted">Sin completar</span>'}</dd>
          <dt>Dirección</dt><dd>${esc(p.direccion) || '<span class="muted">—</span>'}</dd>
          <dt>Remitente</dt><dd>${esc(p.remitente) || '<span class="muted">—</span>'}</dd>
          <dt>Precio</dt><dd>${tienePrecio(p) ? esc(pesos(p.precio)) : '<span class="sin-precio">Sin precio</span>'}</dd>
          ${ultimoMovTxt(p)}
        </dl>
        <div class="btn-row">
          <button class="btn sm" data-ver="${esc(p.codigo)}">Ver detalle</button>
          <button class="btn sm ghost" data-etiqueta="${esc(p.codigo)}">Imprimir etiqueta</button>
        </div>
      </div>`;
  }

  const ultimoMov = (codigo) => cache.recientes.find(x => x.codigo === codigo) || null;

  function ultimoMovTxt(p) {
    const m = ultimoMov(p.codigo);
    if (!m) return `<dt>Última act.</dt><dd>${esc(fmtFecha(p.actualizado))}</dd>`;
    const q = quienTxt(m);
    return `<dt>Último mov.</dt><dd>${esc(TIPOS[m.tipo] || m.tipo)}${q ? ' — <span class="quien">' + esc(q) + '</span>' : ''} <span class="muted">(${esc(fmtFecha(m.fecha))})</span></dd>`;
  }

  function mostrarResultadoSimple(tipo, titulo, codigo, texto) {
    const ic = { err: ICONOS.error, info: ICONOS.info, warn: ICONOS.warn }[tipo];
    const r = $('#scanResult');
    r.className = 'card result ' + (tipo === 'err' ? 'err' : tipo === 'warn' ? 'warn' : '');
    r.innerHTML = `
      <div class="big-ic">${ic}</div>
      <div class="body">
        <div class="title">${esc(titulo)}</div>
        <div class="code">${esc(codigo)}</div>
        <div class="muted">${esc(texto)}</div>
      </div>`;
  }

  function registrarSesion(tipo, codigo, texto) {
    sesion.unshift({ tipo, codigo, texto, fecha: ahora() });
    $('#sesionCount').textContent = sesion.length + (sesion.length === 1 ? ' escaneo' : ' escaneos');
    $('#feedSesion').innerHTML = sesion.slice(0, 100).map(s => `
      <li>
        <span class="ic ${s.tipo}">${ICONOS[s.tipo] || ICONOS.info}</span>
        <div class="txt"><div>${buscarPaquete(s.codigo) ? `<b data-ver="${esc(s.codigo)}">${esc(s.codigo)}</b>` : `<b>${esc(s.codigo)}</b>`}</div><div class="sub">${esc(s.texto)}</div></div>
        <time>${esc(fmtHora(s.fecha))}</time>
      </li>`).join('');
  }

  // ---------------------------------------------------------
  // Cámara: ventana para leer el QR (o el código de barras) de la etiqueta.
  // Al leerlo se cierra sola y abre la ventana de acciones del paquete.
  // ---------------------------------------------------------
  let camara = null;
  let leido = false;

  // El QR de la etiqueta trae un link (…/?p=PE0000042); también se aceptan códigos sueltos
  function extraerCodigo(texto) {
    const t = String(texto || '').trim();
    try {
      const c = new URL(t).searchParams.get('p');
      if (c) return clave(c);
    } catch (e) { /* no era un link */ }
    return clave(t);
  }

  function abrirCamara() {
    if (typeof Html5Qrcode === 'undefined') {
      toast('No se pudo cargar el lector por cámara (¿sin conexión a internet?)', 'err');
      return;
    }
    if (camara) return;
    leido = false;
    $('#camEstado').textContent = 'Abriendo la cámara…';
    abrirModal('modalCamara');
    const F = window.Html5QrcodeSupportedFormats;
    const c = new Html5Qrcode('camVista', {
      formatsToSupport: F ? [F.QR_CODE, F.CODE_128] : undefined,
      experimentalFeatures: { useBarCodeDetectorIfSupported: true },
      verbose: false
    });
    camara = c;
    const alLeer = (texto) => {
      if (leido || camara !== c) return;
      leido = true;
      beep(true);
      if (navigator.vibrate) navigator.vibrate(80);
      cerrarModal('modalCamara'); // también apaga la cámara
      abrirAcciones(extraerCodigo(texto));
    };
    c.inicio = c.start(
      { facingMode: 'environment' },
      {
        fps: 12,
        // Recuadro ancho: entra el código de barras entero (y el QR también)
        qrbox: (w, h) => ({ width: Math.floor(w * 0.94), height: Math.floor(Math.min(h * 0.7, w * 0.6)) }),
        // Más resolución = barras más nítidas
        videoConstraints: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }
      },
      alLeer,
      () => {}
    ).then(() => {
      if (camara !== c) return;
      $('#camEstado').textContent = 'Apuntá al código QR o al código de barras. Si no lo lee, acercá un poco el celular.';
      iniciarLectorAux(c, alLeer);
    }).catch((err) => {
      if (camara !== c) return;
      cerrarModal('modalCamara');
      toast('No se pudo usar la cámara. Revisá que el navegador tenga permiso para usarla. (' + err + ')', 'err');
    });
  }

  // ---------------------------------------------------------
  // Lector de respaldo en resolución completa.
  // html5-qrcode analiza la imagen achicada al tamaño de la pantalla: al QR le alcanza, pero las barras
  // finas del código de barras se pierden. Este lector usa el cuadro completo de la cámara:
  //  - si el navegador trae lector propio (BarcodeDetector, ej: Chrome en Android), usa ese;
  //  - si no, recorta la franja del medio en alta resolución y la analiza con ZXing en modo
  //    "esfuerzo máximo" (en las pruebas leyó códigos de barras borrosos que html5-qrcode no leía).
  // ---------------------------------------------------------
  let auxLector = null, auxTimer = null, auxOcupado = false;
  function lectorZxing() {
    const Z = window.ZXing;
    if (!Z) return null;
    const pistas = new Map();
    pistas.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.QR_CODE, Z.BarcodeFormat.CODE_128]);
    pistas.set(Z.DecodeHintType.TRY_HARDER, true);
    const r = new Z.MultiFormatReader();
    r.setHints(pistas);
    return (lienzo) => {
      try { return r.decode(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(lienzo)))).getText(); }
      catch (e) { return null; }
      finally { r.reset(); }
    };
  }
  async function iniciarLectorAux(c, alLeer) {
    const video = $('#camVista video');
    if (!video) return;
    let detector = null;
    if ('BarcodeDetector' in window) {
      try {
        const disponibles = await window.BarcodeDetector.getSupportedFormats();
        const formatos = ['qr_code', 'code_128'].filter(f => disponibles.includes(f));
        if (formatos.length) detector = new window.BarcodeDetector({ formats: formatos });
      } catch (e) { /* sin lector propio */ }
    }
    if (!detector && !auxLector) auxLector = lectorZxing();
    if (!detector && !auxLector) return;   // sin ZXing (no cargó): queda solo html5-qrcode
    const lienzo = document.createElement('canvas');
    clearInterval(auxTimer);
    auxTimer = setInterval(async () => {
      if (auxOcupado || camara !== c || leido || !video.videoWidth) return;
      auxOcupado = true;
      try {
        if (detector) {
          const r = await detector.detect(video);
          if (r.length) alLeer(r[0].rawValue);
        } else {
          // Franja del medio (donde está el recuadro), como mucho 1280 px de ancho para no trabar el celular
          const vw = video.videoWidth, vh = video.videoHeight;
          const sw = Math.round(vw * 0.94), sh = Math.round(vh * 0.6);
          const k = Math.min(1, 1280 / sw);
          lienzo.width = Math.round(sw * k); lienzo.height = Math.round(sh * k);
          lienzo.getContext('2d', { willReadFrequently: true }).drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, lienzo.width, lienzo.height);
          const texto = auxLector(lienzo);
          if (texto) alLeer(texto);
        }
      } catch (e) { /* en este cuadro no había código */ }
      auxOcupado = false;
    }, 300);
  }

  function detenerCamara() {
    clearInterval(auxTimer); auxTimer = null; auxOcupado = false;
    if (!camara) return;
    const c = camara;
    camara = null;
    // Si todavía estaba arrancando, se espera a que arranque para poder apagarla
    Promise.resolve(c.inicio).catch(() => {})
      .then(() => c.stop()).catch(() => {})
      .finally(() => { try { c.clear(); } catch (e) {} });
  }

  $('#btnCamara').addEventListener('click', abrirCamara);
  $('#fabQR').addEventListener('click', abrirCamara);

  // ---------------------------------------------------------
  // Acciones rápidas después de escanear (pensado para el celular)
  // ---------------------------------------------------------
  const MOTIVOS = ['Destinatario ausente', 'Dirección incorrecta o incompleta', 'Rechazado por el destinatario', 'No se pudo acceder a la zona', 'Otro motivo'];
  let accCodigo = null;
  const accBody = $('#accBody');

  async function abrirAcciones(codigo) {
    if (!codigo) return;
    accCodigo = codigo;
    accBody.innerHTML = '<div class="acc-cargando"><div class="spinner"></div><p class="muted">Buscando el paquete…</p></div>';
    abrirModal('modalAcciones');
    let p;
    try {
      p = await dbTraer(codigo);
    } catch (e) {
      if (accCodigo === codigo) accBody.innerHTML = `<div class="acc-aviso err">${esc(errMsg(e))}</div>`;
      return;
    }
    if (accCodigo === codigo) renderAcciones(codigo, p);
  }

  function renderAcciones(codigo, p) {
    if (!p) {
      accBody.innerHTML = `
        <div class="acc-head"><div class="det-code">${esc(codigo)}</div><span class="badge st-retenido">No registrado</span></div>
        <p class="muted">Este código no está cargado en el sistema.</p>
        <div class="acc-botones"><button class="btn primary acc-btn" data-acc="cargar">Cargar los datos del paquete</button></div>`;
      return;
    }
    const mio = miDeposito();
    const rep = esRepartidor();
    const tel = (p.telefono || '').replace(/[^\d+]/g, '');
    const mapa = p.direccion ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(p.direccion) : '';
    const botones = [];
    if (p.estado !== 'entregado') {
      if (rep) {
        if (p.estado !== 'reparto') botones.push('<button class="btn acc-btn" data-acc="reparto">Lo llevo para entregar</button>');
      } else {
        const yaAca = p.estado === 'deposito' && (!mio || p.deposito === mio);
        if (!yaAca) botones.push(`<button class="btn primary acc-btn" data-acc="entrada">Registrar entrada${mio ? ' en Depósito ' + esc(nomDep(mio)) : ''}</button>`);
        if (p.estado !== 'reparto') botones.push('<button class="btn acc-btn" data-acc="reparto">Salida a reparto</button>');
        if (p.estado !== 'transito') botones.push('<button class="btn acc-btn" data-acc="transito">Enviar a otro depósito (en tránsito)</button>');
      }
      botones.push(`<button class="btn ${rep ? 'primary' : ''} acc-btn" data-acc="entregar">Entregado</button>`);
      if (p.estado === 'reparto' || rep) botones.push('<button class="btn acc-btn acc-fallo" data-acc="fallo">No se pudo entregar</button>');
    }
    accBody.innerHTML = `
      <div class="acc-head"><div class="det-code">${esc(p.codigo)}</div>${badge(p.estado)}</div>
      ${ubicacion(p)}
      <div class="acc-dest">${esc(p.destinatario) || '<span class="muted">Sin destinatario</span>'}</div>
      <ul class="acc-info">
        ${p.direccion ? `<li>📍 <a href="${esc(mapa)}" target="_blank" rel="noopener">${esc(p.direccion)}</a></li>` : ''}
        ${tel ? `<li>📞 <a href="tel:${esc(tel)}">${esc(p.telefono)}</a></li>` : ''}
        ${p.remitente ? `<li><span class="muted">De:</span> ${esc(p.remitente)}</li>` : ''}
        ${tienePrecio(p) ? `<li><span class="muted">Precio:</span> <b>${esc(pesos(p.precio))}</b> ${etiquetaPago(p)}</li>` : (cache.tarifasOk && !p.pagado && p.paga === 'destinatario' ? `<li>${etiquetaPago(p)}</li>` : '')}
        ${p.descripcion ? `<li><span class="muted">Obs.:</span> ${esc(p.descripcion)}</li>` : ''}
      </ul>
      <dl class="acc-ult">${ultimoMovTxt(p)}</dl>
      ${p.estado === 'entregado' ? '<div class="acc-aviso">Este paquete ya figura como <b>entregado</b>.</div>' : ''}
      <div class="acc-botones">${botones.join('')}</div>
      <div class="acc-extra hidden" id="accExtra"></div>
      <div class="acc-links">
        <button class="btn sm ghost" data-ver="${esc(p.codigo)}">Ver historial</button>
        <button class="btn sm ghost" data-acc="editar">Cargar / editar datos</button>
      </div>
      ${botonesWhatsApp(p)}`;
  }

  function mostrarHecho(tipo, titulo, texto, p) {
    const ic = { ok: ICONOS.ok, warn: ICONOS.warn, err: ICONOS.error }[tipo] || ICONOS.ok;
    accBody.innerHTML = `
      <div class="acc-hecho ${tipo}">
        <div class="big-ic">${ic}</div>
        <div class="title">${esc(titulo)}</div>
        ${texto ? `<p class="muted">${esc(texto)}</p>` : ''}
        ${p ? `<div class="acc-head centrado"><span class="det-code">${esc(p.codigo)}</span>${badge(p.estado)}</div>` : ''}
      </div>`;
  }

  function bloquearAcciones(si) {
    $$('#modalAcciones [data-acc]').forEach(b => { b.disabled = si; });
  }

  // Corre una acción y muestra cómo salió (usa los mismos controles que el lector de la PC)
  async function ejecutarAccion(fn) {
    bloquearAcciones(true);
    ultimoResultado = null;
    ultimoGuardadoLocal = false;
    try {
      const p = await fn();
      const r = ultimoResultado || { tipo: 'ok', titulo: 'Listo', extra: '' };
      if (ultimoGuardadoLocal) {
        ultimoGuardadoLocal = false;
        r.extra = (r.extra ? r.extra + ' · ' : '') + TXT_GUARDADO_LOCAL;
      }
      mostrarHecho(r.tipo, r.titulo, r.extra, p || buscarPaquete(accCodigo));
    } catch (e) {
      beep(false);
      toast(errMsg(e), 'err');
    } finally {
      bloquearAcciones(false);
    }
  }

  $('#modalAcciones').addEventListener('click', async (e) => {
    if (e.target.closest('[data-ver]')) { cerrarModal('modalAcciones'); return; } // el detalle lo abre el manejador general
    const b = e.target.closest('[data-acc]');
    if (!b || b.disabled) return;
    const codigo = accCodigo;
    const accion = b.dataset.acc;
    const extra = $('#accExtra');

    if (accion === 'otro') { cerrarModal('modalAcciones'); abrirCamara(); return; }
    if (accion === 'cargar' || accion === 'editar') {
      const p = buscarPaquete(codigo);
      cerrarModal('modalAcciones');
      abrirForm(p, codigo, (np) => abrirAcciones(np.codigo));
      return;
    }
    if (accion === 'entrada') {
      return ejecutarAccion(async () => { await procesarEntrada(codigo, await dbTraer(codigo), false); return buscarPaquete(codigo); });
    }
    if (accion === 'reparto' || accion === 'transito') {
      return ejecutarAccion(async () => { await procesarSalida(codigo, await dbTraer(codigo), accion); return buscarPaquete(codigo); });
    }
    if (accion === 'entregar') {
      armarPanelEntrega(extra, buscarPaquete(codigo));
      extra.classList.remove('hidden');
      extra.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }
    if (accion === 'borrar-firma') { if (firmaPad) firmaPad.borrar(); return; }
    if (accion === 'fallo') {
      extra.innerHTML = `
        <label>Motivo
          <select id="accMotivo">${MOTIVOS.map(m => `<option>${esc(m)}</option>`).join('')}</select>
        </label>
        <label><span>Comentario <span class="muted">(opcional)</span></span>
          <input id="accComentario" placeholder="Ej: tocar timbre 2B, volver a la tarde" autocomplete="off">
        </label>
        <button class="btn acc-btn acc-fallo" data-acc="confirmar-fallo">Confirmar: no se pudo entregar</button>`;
      extra.classList.remove('hidden');
      extra.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }
    if (accion === 'confirmar-entrega' && cache.tarifasOk) {
      // Entrega con comprobante (foto + firma) y cobro contra entrega
      const datos = datosPanelEntrega();
      if (!datos) return;
      return ejecutarAccion(async () => {
        const p = await dbTraer(codigo);
        if (!p) throw new Error('El paquete ya no existe');
        if (p.estado === 'entregado') { ultimoResultado = { tipo: 'warn', titulo: 'Ya figuraba como entregado', extra: '' }; return p; }
        const np = await dbEntregar(codigo, datos);
        const cobrado = np.pagado && !p.pagado;
        beep(true);
        registrarSesion('salida', codigo, 'Entregado' + (datos.recibio ? ' a ' + datos.recibio : ''));
        const extraTxt = [datos.recibio ? 'Recibió: ' + datos.recibio : '',
          cobrado ? `Cobrado ${tienePrecio(np) ? pesos(np.precio) + ' ' : ''}(${MEDIOS[datos.medio]})` : ''].filter(Boolean).join(' · ');
        ultimoResultado = { tipo: 'ok', titulo: '¡Entregado!', extra: extraTxt };
        return np;
      });
    }
    if (accion === 'confirmar-entrega') {
      const recibio = ($('#accRecibio').value || '').trim();
      return ejecutarAccion(async () => {
        const p = await dbTraer(codigo);
        if (!p) throw new Error('El paquete ya no existe');
        if (p.estado === 'entregado') { ultimoResultado = { tipo: 'warn', titulo: 'Ya figuraba como entregado', extra: '' }; return p; }
        const np = await dbMover(codigo, 'entregado', p.estado === 'deposito' ? 'salida' : 'cambio', 'Entregado' + (recibio ? ' — recibió: ' + recibio : ''));
        beep(true);
        registrarSesion('salida', codigo, 'Entregado' + (recibio ? ' a ' + recibio : ''));
        ultimoResultado = { tipo: 'ok', titulo: '¡Entregado!', extra: recibio ? 'Recibió: ' + recibio : '' };
        return np;
      });
    }
    if (accion === 'confirmar-fallo') {
      const motivo = $('#accMotivo').value;
      const comentario = ($('#accComentario').value || '').trim();
      return ejecutarAccion(async () => {
        const nota = 'No entregado: ' + motivo + (comentario ? ' — ' + comentario : '');
        const np = await dbMover(codigo, 'retenido', 'cambio', nota);
        beep(true);
        registrarSesion('error', codigo, nota);
        ultimoResultado = { tipo: 'warn', titulo: 'Registrado: no se pudo entregar', extra: motivo + (comentario ? ' — ' + comentario : '') };
        return np;
      });
    }
  });

  // ---------------------------------------------------------
  // Modales
  // ---------------------------------------------------------
  function abrirModal(id) {
    const m = $('#' + id);
    m.classList.add('open');
    m.setAttribute('aria-hidden', 'false');
  }
  function cerrarModal(id) {
    const m = $('#' + id);
    m.classList.remove('open');
    m.setAttribute('aria-hidden', 'true');
    if (id === 'modalDetalle') detalleAbierto = null;
    if (id === 'modalCamara') detenerCamara();
    if (!hayModalAbierto() && vistaActual === 'escaner') setTimeout(enfocarLector, 30);
  }
  const hayModalAbierto = () => !!$('.modal.open');

  $$('.modal').forEach(m => {
    m.addEventListener('click', (e) => {
      if (m.dataset.obligatorio === '1') return;
      if (e.target === m || e.target.closest('[data-close]')) cerrarModal(m.id);
    });
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const abiertos = $$('.modal.open');
      if (!abiertos.length) return;
      const top = abiertos[abiertos.length - 1];
      if (top.dataset.obligatorio === '1') return;
      const btnCerrar = top.querySelector('[data-close]');
      // Se pasa por el botón de cerrar para que el diálogo de confirmación resuelva como "cancelar"
      if (btnCerrar) btnCerrar.click(); else cerrarModal(top.id);
    }
  });

  function confirmar(titulo, texto, okLabel) {
    return new Promise((resolve) => {
      $('#confirmTitulo').textContent = titulo;
      $('#confirmTexto').textContent = texto;
      const ok = $('#confirmOk');
      ok.textContent = okLabel || 'Aceptar';
      const modal = $('#modalConfirm');
      const limpiar = (val) => {
        ok.removeEventListener('click', onOk);
        modal.removeEventListener('click', onCancel);
        cerrarModal('modalConfirm');
        resolve(val);
      };
      const onOk = () => limpiar(true);
      const onCancel = (e) => { if (e.target === modal || e.target.closest('[data-close]')) limpiar(false); };
      ok.addEventListener('click', onOk);
      modal.addEventListener('click', onCancel);
      abrirModal('modalConfirm');
      ok.focus();
    });
  }

  // ---------------------------------------------------------
  // Formulario alta / edición
  // ---------------------------------------------------------
  const form = $('#formPaquete');
  // Teléfonos con formato argentino: código de área + número
  if (window.TelefonoAR) ['telefono', 'remitente_telefono'].forEach(n => TelefonoAR.armar(form.elements[n]));
  const selEstadoForm = form.elements.estado;
  Object.keys(ESTADOS).forEach(k => selEstadoForm.insertAdjacentHTML('beforeend', `<option value="${k}">${ESTADOS[k].label}</option>`));
  let formCtx = null;
  const CAMPOS = ['remitente', 'remitente_telefono', 'destinatario', 'telefono', 'precio', 'peso', 'direccion', 'descripcion'];

  const PREF_IMPRIMIR = 'perico_imprimir_etiqueta';
  const inputCodigo = $('#inputCodigo');
  const chkAuto = $('#codigoAuto');
  const chkImprimir = $('#imprimirAlGuardar');

  function prefImprimir() {
    try { return localStorage.getItem(PREF_IMPRIMIR) !== '0'; } catch (e) { return true; }
  }

  function aplicarAuto() {
    const auto = chkAuto.checked;
    inputCodigo.disabled = auto;
    inputCodigo.required = !auto;
    if (auto) inputCodigo.value = '';
    inputCodigo.placeholder = auto ? 'Se asigna automáticamente al guardar (PE0000001, PE0000002…)' : 'Escaneá o escribí el código del paquete';
  }

  chkAuto.addEventListener('change', () => {
    aplicarAuto();
    chkImprimir.checked = chkAuto.checked ? prefImprimir() : false;
    if (!chkAuto.checked) inputCodigo.focus();
  });
  chkImprimir.addEventListener('change', () => {
    if (!chkAuto.checked) return; // la preferencia se recuerda solo para los códigos generados
    try { localStorage.setItem(PREF_IMPRIMIR, chkImprimir.checked ? '1' : '0'); } catch (e) {}
  });

  // ---------- Precio: puntos de miles y coma decimal automáticos ----------
  const inputPrecio = $('#inputPrecio');

  function formatearPrecio(texto) {
    const limpio = String(texto).replace(/[^\d,]/g, '');
    const i = limpio.indexOf(',');
    let entero = (i === -1 ? limpio : limpio.slice(0, i)).replace(/^0+(?=\d)/, '');
    const decimales = i === -1 ? null : limpio.slice(i + 1).replace(/,/g, '').slice(0, 2);
    if (decimales !== null && entero === '') entero = '0';
    return entero.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (decimales !== null ? ',' + decimales : '');
  }

  inputPrecio.addEventListener('input', () => {
    const antes = inputPrecio.value;
    // Cuántos dígitos (y coma) hay antes del cursor, para dejarlo en el mismo lugar después de formatear
    const cursor = inputPrecio.selectionStart == null ? antes.length : inputPrecio.selectionStart;
    // (se formatea también lo que está antes del cursor, por si se agregó un "0" adelante o se quitaron ceros)
    const significativos = formatearPrecio(antes.slice(0, cursor)).replace(/[^\d,]/g, '').length;
    const despues = formatearPrecio(antes);
    if (despues === antes) return;
    inputPrecio.value = despues;
    let pos = 0, vistos = 0;
    while (pos < despues.length && vistos < significativos) {
      if (/[\d,]/.test(despues[pos])) vistos++;
      pos++;
    }
    inputPrecio.setSelectionRange(pos, pos);
  });

  // El punto (también el del teclado numérico) se toma como coma decimal: los puntos de miles los pone el sistema
  inputPrecio.addEventListener('keydown', (e) => {
    if ((e.key === '.' || e.key === 'Decimal') && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      if (inputPrecio.value.includes(',')) return;
      inputPrecio.setRangeText(',', inputPrecio.selectionStart, inputPrecio.selectionEnd, 'end');
      inputPrecio.dispatchEvent(new Event('input'));
    }
  });

  // p: paquete a editar (o null para uno nuevo). codigo: código ya escaneado (vacío = el paquete no tiene código)
  function abrirForm(p, codigo, onGuardado) {
    formCtx = { original: p, onGuardado };
    form.reset();
    $('#formTitulo').textContent = p ? 'Editar paquete' : 'Registrar paquete nuevo';
    $('#lblEstadoForm').classList.toggle('hidden', !!p); // el estado de un paquete existente se cambia desde el detalle
    $('#lblAuto').classList.toggle('hidden', !!p);
    $('#lblImprimir').classList.toggle('hidden', !!p);
    const datos = p || { codigo: codigo || '', estado: 'deposito' };
    ['codigo', 'estado'].concat(CAMPOS).forEach(k => {
      if (form.elements[k]) form.elements[k].value = datos[k] == null ? '' : datos[k];
    });
    inputPrecio.value = precioTexto(datos.precio);
    if (window.TelefonoAR) ['telefono', 'remitente_telefono'].forEach(n => TelefonoAR.refrescar(form.elements[n]));
    prepararCamposNuevos(p, datos);
    if (!p) selEstadoForm.value = 'deposito';
    chkAuto.checked = !p && !codigo;
    chkImprimir.checked = chkAuto.checked && prefImprimir();
    aplicarAuto();
    abrirModal('modalForm');
    setTimeout(() => (p || codigo || chkAuto.checked ? form.elements.remitente : inputCodigo).focus(), 50);
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const original = formCtx && formCtx.original;
    const auto = !original && chkAuto.checked;
    const imprimir = !original && chkImprimir.checked;
    const d = Object.fromEntries(new FormData(form).entries());
    d.codigo = auto ? '' : clave(d.codigo);
    if (!auto && !d.codigo) { toast('Ingresá un código o marcá "generarlo automáticamente"', 'err'); inputCodigo.focus(); return; }
    CAMPOS.forEach(k => (d[k] = (d[k] || '').trim()));
    const btn = $('button[type="submit"]', form);
    btn.disabled = true;

    try {
      let p;
      if (original) {
        const cambios = { codigo: d.codigo, remitente: d.remitente, destinatario: d.destinatario, telefono: d.telefono, direccion: d.direccion, descripcion: d.descripcion, peso: pesoNum(d.peso), precio: precioNum(d.precio) };
        if (cache.tarifasOk) Object.assign(cambios, { zona: d.zona || null, remitente_telefono: d.remitente_telefono, paga: d.paga === 'destinatario' ? 'destinatario' : 'remitente' });
        const data = await api.put(api.ruta('/paquetes/{}', original.codigo), cambios);
        if (data.codigo !== original.codigo) {
          renombrarLocal(original.codigo, data.codigo);
          if (detalleAbierto === original.codigo) detalleAbierto = data.codigo;
        }
        setPaquete(data);
        render();
        p = data;
        toast('Datos actualizados');
      } else {
        const nota = d.estado === 'deposito' ? 'Ingreso al depósito' : 'Alta con estado ' + ESTADOS[d.estado].label;
        p = await dbCrear(d, d.estado === 'deposito' ? 'entrada' : 'alta', nota);
        toast(auto ? `Paquete registrado con el código ${p.codigo}` : 'Paquete registrado');
      }
      const cb = formCtx && formCtx.onGuardado;
      formCtx = null;
      cerrarModal('modalForm');
      if (cb) cb(p);
      if ($('#modalDetalle').classList.contains('open')) abrirDetalle(p.codigo);
      if (imprimir) imprimirEtiqueta(p.codigo);
    } catch (err) {
      toast(errMsg(err), 'err');
      if (err.codigo === 'duplicado' && !inputCodigo.disabled) inputCodigo.focus();
    } finally {
      btn.disabled = false;
    }
  });

  // ---------------------------------------------------------
  // Detalle
  // ---------------------------------------------------------
  let detalleAbierto = null;

  // El QR lleva un link a la página con el código (…/?p=PE0000042): si el repartidor lo escanea con la
  // cámara común del celular, se abre el sistema directo en ese paquete. Abierta como archivo local, solo el código.
  const qrTexto = (codigo) => (/^https?:$/.test(location.protocol)
    ? `${location.origin}${location.pathname}?p=${encodeURIComponent(codigo)}`
    : codigo);

  function dibujarQR(cont, codigo) {
    if (!cont) return;
    if (typeof qrcode === 'undefined') { cont.innerHTML = ''; cont.classList.add('hidden'); return; }
    try {
      const q = qrcode(0, 'M');
      q.addData(qrTexto(codigo));
      q.make();
      cont.innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    } catch (e) {
      cont.innerHTML = '';
    }
  }

  function dibujarBarcode(svg, codigo, opts) {
    if (typeof JsBarcode === 'undefined') { svg.outerHTML = `<div class="muted small">${esc(codigo)}</div>`; return; }
    try {
      JsBarcode(svg, codigo, Object.assign({ format: 'CODE128', height: 60, displayValue: true, fontSize: 14, margin: 4, background: '#ffffff', lineColor: '#000000' }, opts || {}));
    } catch (e) {
      svg.outerHTML = `<div class="muted small">No se pudo dibujar el código</div>`;
    }
  }

  function refrescarDetalleSiAbierto(codigo) {
    if (detalleAbierto !== codigo || !$('#modalDetalle').classList.contains('open')) return;
    if (!buscarPaquete(codigo)) {
      cerrarModal('modalDetalle');
      toast(`El paquete ${codigo} fue eliminado desde otra computadora`, 'warn');
      return;
    }
    const nota = $('#detNota');
    if (nota && nota.value) return; // no pisar lo que el usuario está escribiendo
    abrirDetalle(codigo);
  }

  async function abrirDetalle(codigo) {
    const p = buscarPaquete(codigo);
    if (!p) { toast('Paquete no encontrado', 'err'); return; }
    detalleAbierto = p.codigo;
    const opciones = Object.keys(ESTADOS).map(k => `<option value="${k}" ${k === p.estado ? 'selected' : ''}>${ESTADOS[k].label}</option>`).join('');
    const campo = (l, v) => `<div><span>${l}</span><p>${v ? esc(v) : '<span class="muted">—</span>'}</p></div>`;

    $('#detalleBody').innerHTML = `
      <div class="det-top">
        <div class="info">
          <div class="det-code">${esc(p.codigo)}</div>
          ${badge(p.estado)}
          <div class="muted small" style="margin-top:8px" id="detIngreso">Ingresó el ${esc(fmtFecha(p.creado))}</div>
        </div>
        <div class="det-codigos">
          <div class="det-barcode"><svg id="detBarcode"></svg></div>
          <div class="det-qr" id="detQR" title="Escaneá este QR con el celular"></div>
        </div>
      </div>
      <div class="det-grid">
        ${campo('Destinatario', p.destinatario)}
        ${campo('Teléfono', p.telefono)}
        ${campo('Dirección de entrega', p.direccion)}
        ${campo('Remitente', p.remitente)}
        ${p.remitente_telefono ? campo('Teléfono remitente', p.remitente_telefono) : ''}
        ${nomZona(p.zona) ? campo('Zona de destino', nomZona(p.zona)) : ''}
        ${campo('Precio del envío', tienePrecio(p) ? pesos(p.precio) : '')}
        ${campo('Peso', fmtPeso(p.peso))}
        ${nomDep(p.deposito) ? campo(p.estado === 'deposito' ? 'Ubicación' : 'Último depósito', 'Depósito ' + nomDep(p.deposito)) : ''}
        ${campo('Descripción', p.descripcion)}
      </div>
      ${cache.tarifasOk ? bloquePago(p) : ''}
      ${p.entregado || p.entrega_foto || p.entrega_firma ? bloqueComprobante(p) : ''}
      ${botonesWhatsApp(p)}
      <div class="det-actions">
        <select id="detEstado">${opciones}</select>
        <input id="detNota" placeholder="Nota (opcional)" style="flex:2;min-width:160px;padding:10px 12px;border:1px solid var(--border);border-radius:10px;background:var(--surface);color:var(--text);font:inherit">
        <button class="btn primary" id="detCambiar">Actualizar estado</button>
      </div>
      <div class="btn-row">
        <button class="btn" id="detEditar">Editar datos</button>
        <button class="btn" data-etiqueta="${esc(p.codigo)}">Imprimir etiqueta</button>
        <span class="spacer"></span>
        <button class="btn danger" id="detEliminar">Eliminar</button>
      </div>
      <div class="sep"><h3>Historial</h3><span class="muted small" id="detHistCount"></span></div>
      <ul class="timeline" id="detHist"><li class="muted">Cargando historial…</li></ul>`;

    dibujarBarcode($('#detBarcode'), p.codigo);
    dibujarQR($('#detQR'), p.codigo);
    activarBloquePago(p);
    cargarComprobante(p);

    $('#detCambiar').addEventListener('click', async (ev) => {
      const nuevo = $('#detEstado').value;
      const nota = $('#detNota').value.trim();
      if (nuevo === p.estado && !nota) { toast('El paquete ya tiene ese estado', 'warn'); return; }
      const tipo = nuevo === 'deposito' ? 'entrada' : (p.estado === 'deposito' ? 'salida' : 'cambio');
      const btn = ev.currentTarget;
      btn.disabled = true;
      try {
        await dbMover(p.codigo, nuevo, tipo, nota || 'Actualización manual');
        toast('Estado actualizado: ' + ESTADOS[nuevo].label);
        $('#detNota').value = '';
        abrirDetalle(p.codigo);
      } catch (e) {
        toast(errMsg(e), 'err');
        btn.disabled = false;
      }
    });
    $('#detEditar').addEventListener('click', () => abrirForm(p, p.codigo));
    $('#detEliminar').addEventListener('click', async () => {
      if (!(await confirmar('Eliminar paquete', `¿Eliminar el paquete ${p.codigo} y todo su historial? Se borra para todas las computadoras y no se puede deshacer.`, 'Eliminar'))) return;
      try {
        await api.del(api.ruta('/paquetes/{}', p.codigo));
      } catch (error) { toast(errMsg(error), 'err'); return; }
      quitarPaquete(p.codigo);
      render();
      cerrarModal('modalDetalle');
      toast('Paquete eliminado');
    });

    abrirModal('modalDetalle');

    let data = null, error = null;
    try { data = await api.get(api.ruta('/paquetes/{}/movimientos', p.codigo)); } catch (e) { error = e; }
    if (detalleAbierto !== p.codigo || !$('#detHist')) return;
    if (error) { $('#detHist').innerHTML = `<li class="muted">${esc(errMsg(error))}</li>`; return; }
    $('#detHistCount').textContent = `${data.length} movimiento${data.length === 1 ? '' : 's'}`;
    const primero = data[data.length - 1];
    if (primero && quienTxt(primero)) $('#detIngreso').innerHTML = `Ingresó el ${esc(fmtFecha(p.creado))} — <span class="quien">${esc(quienTxt(primero))}</span>`;
    $('#detHist').innerHTML = data.map(h => `
      <li class="st-${esc(h.estado)}">
        <div class="t">${esc(TIPOS[h.tipo] || h.tipo)} · ${esc((ESTADOS[h.estado] || {}).label || h.estado)}</div>
        <div class="s">${esc(fmtFecha(h.fecha))}${h.nota ? ' — ' + esc(h.nota) : ''}${quienTxt(h) ? ' — <span class="quien">' + esc(quienTxt(h)) + '</span>' : ''}</div>
      </li>`).join('') || '<li class="muted">Sin movimientos.</li>';
  }

  // ---------------------------------------------------------
  // Ganancias (semanal / mensual)
  // Se factura por fecha de ingreso del paquete; los devueltos no suman.
  // ---------------------------------------------------------
  const gan = { periodo: 'semana', offset: 0 };
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const DIAS_CORTOS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const ddmm = (d) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
  const sumaDias = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

  function rango(periodo, offset) {
    const hoy = new Date();
    if (periodo === 'semana') {
      const lunes = sumaDias(hoy, -((hoy.getDay() + 6) % 7)); // la semana arranca el lunes
      const desde = sumaDias(lunes, offset * 7);
      return { desde, hasta: sumaDias(desde, 7) };
    }
    return { desde: new Date(hoy.getFullYear(), hoy.getMonth() + offset, 1), hasta: new Date(hoy.getFullYear(), hoy.getMonth() + offset + 1, 1) };
  }

  function enRango(r) {
    const a = r.desde.getTime(), b = r.hasta.getTime();
    return listaPaquetes().filter(p => { const t = new Date(p.creado).getTime(); return t >= a && t < b; });
  }

  function resumen(paqs) {
    const validos = paqs.filter(p => p.estado !== 'devuelto');
    const conPrecio = validos.filter(tienePrecio);
    const total = conPrecio.reduce((t, p) => t + Number(p.precio), 0);
    return {
      total,
      envios: validos.length,
      conPrecio: conPrecio.length,
      sinPrecio: validos.length - conPrecio.length,
      devueltos: paqs.length - validos.length,
      promedio: conPrecio.length ? total / conPrecio.length : 0
    };
  }

  function tituloPeriodo(periodo, r, corto) {
    if (periodo === 'mes') {
      const m = MESES[r.desde.getMonth()];
      return corto ? m.slice(0, 3) + (r.desde.getMonth() === 0 ? ' ' + String(r.desde.getFullYear()).slice(2) : '') : m[0].toUpperCase() + m.slice(1) + ' ' + r.desde.getFullYear();
    }
    const fin = sumaDias(r.hasta, -1);
    return corto ? `${r.desde.getDate()}/${r.desde.getMonth() + 1}` : `Semana del ${ddmm(r.desde)} al ${ddmm(fin)}/${fin.getFullYear()}`;
  }

  // ---------- Tooltip compartido de los gráficos ----------
  const tooltip = $('#tooltip');
  function mostrarTooltip(html, x, y) {
    tooltip.innerHTML = html;
    tooltip.classList.add('show');
    const w = tooltip.offsetWidth, h = tooltip.offsetHeight;
    let left = x + 14, top = y - h - 12;
    if (left + w > window.innerWidth - 8) left = x - w - 14;
    if (top < 8) top = y + 16;
    tooltip.style.left = Math.max(8, left) + 'px';
    tooltip.style.top = top + 'px';
  }
  const ocultarTooltip = () => tooltip.classList.remove('show');

  // ---------- Gráfico de barras (SVG) ----------
  // items: [{ label, value, tip, muted, onClick }]
  function graficoBarras(cont, items, opts) {
    opts = opts || {};
    const W = Math.max(280, cont.clientWidth - 32);
    const H = opts.alto || 220;
    const m = { t: 22, r: 8, b: 26, l: 52 };
    const iw = W - m.l - m.r, ih = H - m.t - m.b;
    const max = Math.max(0, ...items.map(i => i.value));
    if (!items.length) { cont.innerHTML = '<div class="vacio">Sin datos</div>'; return; }

    // Escala "redonda" para el eje
    const paso = (() => {
      if (max <= 0) return 1;
      const bruto = max / 4, pot = Math.pow(10, Math.floor(Math.log10(bruto)));
      return [1, 2, 2.5, 5, 10].map(f => f * pot).find(s => s >= bruto);
    })();
    const tope = max <= 0 ? 4 : Math.ceil(max / paso) * paso;
    const y = (v) => m.t + ih - (v / tope) * ih;

    const banda = iw / items.length;
    const bw = Math.max(4, Math.min(36, banda * 0.62));
    const cadaN = Math.ceil(items.length / Math.max(1, Math.floor(iw / 34))); // evita etiquetas encimadas
    const iMax = items.reduce((b, it, i) => (it.value > items[b].value ? i : b), 0);

    let svg = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(opts.aria || 'Gráfico de barras')}">`;
    svg += '<g class="grid axis">';
    for (let v = 0; v <= tope + 1e-9; v += paso) {
      const yy = y(v).toFixed(1);
      svg += `<line x1="${m.l}" x2="${W - m.r}" y1="${yy}" y2="${yy}"/><text x="${m.l - 8}" y="${yy}" dy="0.32em" text-anchor="end">${esc(pesosCorto(v))}</text>`;
    }
    svg += '</g>';

    items.forEach((it, i) => {
      const cx = m.l + banda * i + banda / 2;
      const x = cx - bw / 2;
      const h = Math.max(0, m.t + ih - y(it.value));
      const top = m.t + ih - h;
      const r = Math.min(4, h, bw / 2);
      const path = h > 0
        ? `M${x},${m.t + ih} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${m.t + ih} Z`
        : '';
      svg += `<g class="col" data-i="${i}" tabindex="0" ${it.onClick ? 'style="cursor:pointer"' : ''}>
        <rect class="hover-bg" x="${m.l + banda * i + 1}" y="${m.t}" width="${Math.max(0, banda - 2)}" height="${ih}" rx="4" fill="transparent"/>
        ${path ? `<path class="bar ${it.muted ? 'muted' : ''}" d="${path}"/>` : ''}
        ${i === iMax && it.value > 0 && opts.etiquetarMax !== false ? `<text class="lbl" x="${cx}" y="${top - 6}">${esc(pesosCorto(it.value))}</text>` : ''}
        ${i % cadaN === 0 ? `<g class="axis"><text x="${cx}" y="${H - 8}" text-anchor="middle">${esc(it.label)}</text></g>` : ''}
      </g>`;
    });
    svg += `<line x1="${m.l}" x2="${W - m.r}" y1="${m.t + ih}" y2="${m.t + ih}" stroke="var(--border)" stroke-width="1"/>`;
    svg += '</svg>';
    cont.innerHTML = svg;

    $$('.col', cont).forEach(g => {
      const it = items[+g.dataset.i];
      const html = `<div class="tt-t">${esc(it.tip.t)}</div><div class="tt-v">${esc(pesos(it.value))}</div>${it.tip.s ? `<div class="tt-s">${esc(it.tip.s)}</div>` : ''}`;
      g.addEventListener('mousemove', (e) => mostrarTooltip(html, e.clientX, e.clientY));
      g.addEventListener('mouseleave', ocultarTooltip);
      g.addEventListener('focus', () => { const b = g.getBoundingClientRect(); mostrarTooltip(html, b.left + b.width / 2, b.top + 30); });
      g.addEventListener('blur', ocultarTooltip);
      if (it.onClick) {
        g.addEventListener('click', () => { ocultarTooltip(); it.onClick(); });
        g.addEventListener('keydown', (e) => { if (e.key === 'Enter') it.onClick(); });
      }
    });
  }

  const textoEnvios = (n) => `${n} envío${n === 1 ? '' : 's'}`;

  function renderGanancias() {
    if (!$('#view-ganancias').classList.contains('active')) return;
    const { periodo, offset } = gan;
    const r = rango(periodo, offset);
    const paqs = enRango(r);
    const res = resumen(paqs);
    const nombre = periodo === 'semana' ? 'semana' : 'mes';
    // Si el período está en curso se compara contra el mismo tramo del período anterior
    // (ej: lunes a hoy vs lunes al mismo día de la semana pasada), no contra el período completo.
    const enCurso = offset === 0;
    let rAnt = rango(periodo, offset - 1);
    if (enCurso) rAnt = { desde: rAnt.desde, hasta: new Date(rAnt.desde.getTime() + (Date.now() - r.desde.getTime())) };
    const ant = resumen(enRango(rAnt));
    const elAnterior = periodo === 'semana' ? 'la semana anterior' : 'el mes anterior';
    const refDelta = enCurso ? `vs. ${elAnterior} a esta altura` : `vs. ${elAnterior}`;
    const refCorta = (enCurso ? `${elAnterior} a esta altura` : elAnterior).replace(/^(la|el) ./, (s) => s.slice(-1).toUpperCase());

    $$('#view-ganancias .seg-btn[data-periodo]').forEach(b => b.classList.toggle('active', b.dataset.periodo === periodo));
    $('#perTitulo').textContent = tituloPeriodo(periodo, r);
    $('#perSub').textContent = offset === 0 ? `${nombre === 'semana' ? 'Semana' : 'Mes'} actual (en curso)` : '';
    $('#perSiguiente').disabled = offset >= 0;
    $('#perHoy').classList.toggle('hidden', offset === 0);

    // Comparación con el período anterior
    let delta;
    if (ant.total > 0) {
      const pct = ((res.total - ant.total) / ant.total) * 100;
      delta = `<b>${pct >= 0 ? '▲' : '▼'} ${Math.abs(pct).toLocaleString('es-AR', { maximumFractionDigits: 0 })}%</b> ${refDelta} (${esc(pesos(ant.total))})`;
    } else {
      delta = `${refCorta}: ${esc(pesos(0))}`;
    }
    const devTxt = res.devueltos ? ` · ${res.devueltos} devuelto${res.devueltos === 1 ? '' : 's'} (no suman)` : '';
    // Gastos del período (centralización de gastos) y ganancia real
    const gasPer = sumaGastos(gastosEntre(r.desde.toLocaleDateString('sv'), r.hasta.toLocaleDateString('sv')));
    const neto = res.total - gasPer;

    $('#kpis').innerHTML = `
      <div class="kpi hero"><div class="l">Facturado</div><div class="v">${esc(pesos(res.total))}</div><div class="d">${delta}</div></div>
      <div class="kpi" data-goto="gastos" style="cursor:pointer"><div class="l">Gastos</div><div class="v">${esc(pesos(gasPer))}</div><div class="d">${gastosCargados ? 'Ver el detalle en Gastos →' : 'Cargando…'}</div></div>
      <div class="kpi ${neto < 0 ? 'negativo' : 'positivo'}"><div class="l">Ganancia real</div><div class="v">${esc(pesos(neto))}</div><div class="d">Facturado − gastos${res.total ? ` · ${Math.round((neto / res.total) * 100)}%` : ''}</div></div>
      <div class="kpi"><div class="l">Envíos</div><div class="v">${res.envios}</div><div class="d">${refCorta}: <b>${ant.envios}</b>${devTxt}</div></div>
      <div class="kpi"><div class="l">Promedio por envío</div><div class="v">${esc(pesos(res.promedio))}</div><div class="d">${refCorta}: <b>${esc(pesos(ant.promedio))}</b></div></div>
      <div class="kpi ${res.sinPrecio ? 'alerta' : ''}" id="kpiSinPrecio"><div class="l">Envíos sin precio</div><div class="v">${res.sinPrecio}</div><div class="d">${res.sinPrecio ? 'Cargales el precio para que sumen' : 'Todos tienen precio'}</div></div>`;
    if (res.sinPrecio) $('#kpiSinPrecio').addEventListener('click', () => $('#tablaEnvios').closest('.card').scrollIntoView({ behavior: 'smooth' }));

    // Facturación por día
    const hoy = diaLocal(ahora());
    const porDia = new Map();
    paqs.forEach(p => {
      if (p.estado === 'devuelto') return;
      const d = diaLocal(p.creado);
      const a = porDia.get(d) || { total: 0, n: 0 };
      a.n++;
      if (tienePrecio(p)) a.total += Number(p.precio);
      porDia.set(d, a);
    });
    const dias = [];
    for (let d = r.desde; d < r.hasta; d = sumaDias(d, 1)) {
      const k = diaLocal(d.toISOString());
      const a = porDia.get(k) || { total: 0, n: 0 };
      const futuro = k > hoy;
      dias.push({
        label: periodo === 'semana' ? `${DIAS_CORTOS[d.getDay()]} ${d.getDate()}` : String(d.getDate()),
        value: a.total,
        tip: { t: d.toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' }), s: futuro ? 'Todavía no llegó' : textoEnvios(a.n) }
      });
    }
    $('#chartDiaTitulo').textContent = 'Facturación por día';
    graficoBarras($('#chartDias'), dias, { aria: 'Facturación por día del período' });

    // Historial: últimos 12 períodos hasta el seleccionado
    const hist = [];
    for (let i = 11; i >= 0; i--) {
      const off = offset - i;
      const rr = rango(periodo, off);
      const rs = resumen(enRango(rr));
      hist.push({
        label: tituloPeriodo(periodo, rr, true),
        value: rs.total,
        muted: off !== offset,
        tip: { t: tituloPeriodo(periodo, rr), s: textoEnvios(rs.envios) + (off === offset ? ' · seleccionado' : ' · clic para ver') },
        onClick: off === offset ? null : () => { gan.offset = off; renderGanancias(); }
      });
    }
    $('#chartHistTitulo').textContent = periodo === 'semana' ? 'Últimas 12 semanas' : 'Últimos 12 meses';
    graficoBarras($('#chartHist'), hist, { alto: 200, aria: 'Facturación de los últimos 12 períodos', etiquetarMax: false });

    // Por cliente
    const clientes = new Map();
    paqs.forEach(p => {
      if (p.estado === 'devuelto') return;
      const k = (p.remitente || '').trim() || 'Sin remitente';
      const c = clientes.get(k) || { n: 0, total: 0 };
      c.n++;
      if (tienePrecio(p)) c.total += Number(p.precio);
      clientes.set(k, c);
    });
    const filasCli = Array.from(clientes.entries()).sort((a, b) => b[1].total - a[1].total || b[1].n - a[1].n);
    const top = filasCli.slice(0, 10);
    const resto = filasCli.slice(10);
    if (resto.length) top.push([`Otros (${resto.length})`, resto.reduce((acc, [, c]) => ({ n: acc.n + c.n, total: acc.total + c.total }), { n: 0, total: 0 })]);
    $('#tablaClientes').innerHTML = top.length
      ? top.map(([nom, c]) => `<tr style="cursor:default"><td class="clip">${esc(nom)}</td><td class="num">${c.n}</td><td class="num">${esc(pesos(c.total))}</td><td class="num muted">${res.total ? Math.round((c.total / res.total) * 100) + '%' : '—'}</td></tr>`).join('')
      : '<tr class="empty"><td colspan="4">Sin envíos en este período.</td></tr>';

    // Detalle de envíos
    const orden = paqs.slice().sort((a, b) => (a.creado < b.creado ? 1 : -1));
    $('#enviosCount').textContent = textoEnvios(paqs.length);
    $('#tablaEnvios').innerHTML = orden.length
      ? orden.map(p => `
        <tr data-ver="${esc(p.codigo)}" class="${p.estado === 'devuelto' ? 'devuelto' : ''}">
          <td class="muted c-fecha" style="white-space:nowrap">${esc(fmtFecha(p.creado))}</td>
          <td class="code c-code">${esc(p.codigo)}</td>
          <td class="clip hide-sm c-rem">${esc(p.remitente) || '<span class="muted">—</span>'}</td>
          <td class="clip c-dest">${esc(p.destinatario) || '<span class="muted">—</span>'}</td>
          <td class="hide-sm c-estado">${badge(p.estado)}</td>
          <td class="num c-precio">${tienePrecio(p) ? esc(pesos(p.precio)) : `<button class="btn sm ghost" data-precio="${esc(p.codigo)}">Cargar precio</button>`}</td>
        </tr>`).join('')
      : '<tr class="empty"><td colspan="6">No hay envíos en este período.</td></tr>';
    $('#pieEnvios').innerHTML = orden.length
      ? `<tr><td colspan="5">Total facturado${res.devueltos ? ' (sin devueltos)' : ''}</td><td class="num">${esc(pesos(res.total))}</td></tr>`
      : '';
  }

  // "Cargar precio" abre el formulario de edición sin abrir el detalle
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-precio]');
    if (!b) return;
    e.stopPropagation();
    const p = buscarPaquete(b.dataset.precio);
    if (p) { abrirForm(p, p.codigo); setTimeout(() => form.elements.precio.focus(), 80); }
  }, true);

  $$('#view-ganancias .seg-btn[data-periodo]').forEach(b => b.addEventListener('click', () => { gan.periodo = b.dataset.periodo; gan.offset = 0; renderGanancias(); }));
  $('#perAnterior').addEventListener('click', () => { gan.offset--; renderGanancias(); });
  $('#perSiguiente').addEventListener('click', () => { if (gan.offset < 0) { gan.offset++; renderGanancias(); } });
  $('#perHoy').addEventListener('click', () => { gan.offset = 0; renderGanancias(); });

  let resizeT = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeT);
    resizeT = setTimeout(() => { if (vistaActual === 'ganancias') renderGanancias(); }, 150);
  });

  $('#perCsv').addEventListener('click', () => {
    const r = rango(gan.periodo, gan.offset);
    const paqs = enRango(r).sort((a, b) => (a.creado < b.creado ? -1 : 1));
    const res = resumen(paqs);
    const celda = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const num = (v) => (v == null || v === '' ? '' : String(v).replace('.', ','));
    const filas = [['Fecha', 'Código', 'Remitente', 'Destinatario', 'Estado', 'Precio', 'Suma al total']]
      .concat(paqs.map(p => [fmtFecha(p.creado), p.codigo, p.remitente, p.destinatario, (ESTADOS[p.estado] || {}).label || p.estado, num(p.precio), p.estado === 'devuelto' ? 'No (devuelto)' : (tienePrecio(p) ? 'Sí' : 'No (sin precio)')]))
      .concat([[], ['Total facturado', '', '', '', '', num(res.total.toFixed(2)), '']]);
    const nombre = `perico-express-ganancias-${gan.periodo}-${diaLocal(r.desde.toISOString())}.csv`;
    descargar(nombre, '﻿' + filas.map(f => f.map(celda).join(';')).join('\r\n'), 'text/csv;charset=utf-8');
  });

  // ---------------------------------------------------------
  // Etiqueta imprimible
  // ---------------------------------------------------------
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-etiqueta]');
    if (b) imprimirEtiqueta(b.dataset.etiqueta);
  });

  // Recibe un código o una lista de códigos (ej: todos los bultos de un retiro)
  function imprimirEtiqueta(codigos) {
    const lista = (Array.isArray(codigos) ? codigos : [codigos]).map(buscarPaquete).filter(Boolean);
    if (!lista.length) { toast('No se encontraron los paquetes para imprimir', 'err'); return; }
    const area = $('#printArea');
    area.innerHTML = lista.map((p, i) => `
      <div class="label">
        <div class="lh">PERICO EXPRESS <small>${esc(new Date().toLocaleDateString('es-AR'))}</small></div>
        <p><b>Para:</b> ${esc(p.destinatario || '-')}</p>
        <p><b>Dirección:</b> ${esc(p.direccion || '-')}</p>
        <p><b>Tel:</b> ${esc(p.telefono || '-')}</p>
        <p><b>De:</b> ${esc(p.remitente || '-')}${p.peso != null && p.peso !== '' ? ' &nbsp; <b>Peso:</b> ' + esc(fmtPeso(p.peso)) : ''}</p>
        <div class="l-codigos">
          <svg id="printBarcode${i}"></svg>
          <div class="l-qr" id="printQR${i}"></div>
        </div>
      </div>`).join('');
    lista.forEach((p, i) => {
      dibujarBarcode($('#printBarcode' + i), p.codigo, { height: 70, width: 2 });
      dibujarQR($('#printQR' + i), p.codigo);
    });
    setTimeout(() => window.print(), 50);
  }

  // ---------------------------------------------------------
  // Retirar: el repartidor pesa cada paquete con la balanza → precio final; si paga el que manda, cobra ahí
  // ---------------------------------------------------------
  let rtRetiro = null, rtPesos = [];
  const kgNum = (v) => pesoNum(String(v == null ? '' : v).trim().replace(',', '.'));   // acepta "12,3"
  const kgTxt = (n) => String(Math.round(n * 100) / 100).replace('.', ',') + ' kg';
  const estimadoTxt = (r) => (r.peso_estimado != null
    ? `≈ ${kgTxt(r.peso_estimado)} c/u · estimado ${pesos(r.precio_estimado || 0)}` : '');

  function abrirRetirar(r) {
    rtRetiro = r;
    rtPesos = Array.from({ length: Math.max(1, r.cantidad || 1) }, () => (r.peso_estimado != null ? String(r.peso_estimado).replace('.', ',') : ''));
    $('#rtTitulo').textContent = `Retirar ${numRetiro(r.id)}`;
    $('#rtInfo').innerHTML = `<b>${esc(r.cliente_nombre)}</b> · ${esc(r.direccion)}<br>`
      + (r.peso_estimado != null ? `El cliente estimó <b>${esc(kgTxt(r.peso_estimado))}</b> por paquete (≈ ${esc(pesos(r.precio_estimado || 0))}). ` : '')
      + 'El precio final sale del peso real.';
    dibujarRetirar();
    abrirModal('modalRetirar');
    setTimeout(() => { const i = $('#rtBultos input'); if (i) { i.focus(); i.select(); } }, 80);
  }

  function totalRetirar() {
    const lista = rtPesos.map(v => precioPorPeso(kgNum(v)));
    const ok = lista.every(Boolean);
    return { ok, total: lista.reduce((t, x) => t + (x ? x.precio : 0), 0), lista };
  }

  function dibujarRetirar() {
    const r = rtRetiro;
    $('#rtBultos').innerHTML = rtPesos.map((v, i) => `
      <div class="rt-bulto">
        <span class="n">Paquete ${i + 1}</span>
        <span class="peso"><input inputmode="decimal" data-rt="${i}" value="${esc(v)}" placeholder="kg" aria-label="Peso del paquete ${i + 1} en kg"><span class="muted">kg</span></span>
        <span class="precio" data-rt-precio="${i}"></span>
      </div>`).join('');
    $('#rtMenos').disabled = rtPesos.length <= 1;
    $('#rtMas').disabled = rtPesos.length >= 20;
    const cobra = r.paga === 'remitente';
    $('#rtCobro').innerHTML = cobra
      ? `<div class="rt-cobro"><b>2. Cobrale al cliente <span id="rtCobrar"></span></b>
          <div class="rt-medios" role="radiogroup" aria-label="Medio de pago">
            ${Object.entries(MEDIOS).map(([k, t], i) => `<label><input type="radio" name="rtMedio" value="${k}" ${i === 0 ? 'checked' : ''}> ${esc(t)}</label>`).join('')}
          </div>
          <span class="muted small">Queda en tu caja del día. Si es efectivo, lo rendís en el depósito.</span></div>`
      : `<div class="rt-cobro info"><b>Paga el que lo recibe</b><span class="muted small">No se cobra ahora: se cobra al entregarlo.</span></div>`;
    actualizarRetirar();
  }

  function actualizarRetirar() {
    const r = rtRetiro;
    const { ok, total, lista } = totalRetirar();
    lista.forEach((x, i) => { const el = $(`[data-rt-precio="${i}"]`); if (el) el.textContent = x ? pesos(x.precio) : '—'; });
    const dif = r.precio_estimado != null && ok ? total - r.precio_estimado : null;
    $('#rtTotal').innerHTML = `<span class="muted small">Precio final (${rtPesos.length} paquete${rtPesos.length === 1 ? '' : 's'})</span>
      <span class="grande">${ok ? esc(pesos(total)) : 'Cargá todos los pesos'}</span>
      ${r.precio_estimado != null ? `<span class="muted small">Estimado por el cliente: ${esc(pesos(r.precio_estimado))}${dif ? ` (${dif > 0 ? '+' : '−'}${esc(pesos(Math.abs(dif)))})` : ''}</span>` : ''}`;
    const c = $('#rtCobrar');
    if (c) c.textContent = ok ? pesos(total) : '';
    $('#rtConfirmar').textContent = r.paga === 'remitente' && ok ? `Confirmar y cobrar ${pesos(total)}` : 'Confirmar retiro';
  }

  $('#rtBultos').addEventListener('input', (e) => {
    const i = e.target.dataset.rt;
    if (i == null) return;
    rtPesos[Number(i)] = e.target.value;
    actualizarRetirar();
  });
  $('#rtMas').addEventListener('click', () => { if (rtPesos.length < 20) { rtPesos.push(''); dibujarRetirar(); $(`[data-rt="${rtPesos.length - 1}"]`).focus(); } });
  $('#rtMenos').addEventListener('click', () => { if (rtPesos.length > 1) { rtPesos.pop(); dibujarRetirar(); } });

  $('#formRetirar').addEventListener('submit', async (e) => {
    e.preventDefault();
    const r = rtRetiro;
    if (!r) return;
    const kgs = rtPesos.map(kgNum);
    const mal = kgs.findIndex(k => !(k > 0));
    if (mal >= 0) { toast(`Cargá el peso del paquete ${mal + 1}`, 'err'); const i = $(`[data-rt="${mal}"]`); if (i) i.focus(); return; }
    const medioEl = $('input[name="rtMedio"]:checked');
    const medio = r.paga === 'remitente' && medioEl ? medioEl.value : null;
    const btn = $('#rtConfirmar');
    btn.disabled = true;
    let data = null, error = null;
    try { data = await api.post(`/retiros/${r.id}/retirado`, { pesos: kgs, medio }); } catch (err) { error = err; }
    btn.disabled = false;
    if (error) { toast(errMsg(error), 'err'); return; }
    cerrarModal('modalRetirar');
    const codigos = data.codigos || [];
    await Promise.all(codigos.map(c => dbTraer(c).catch(() => null)));
    cache.retiros.set(r.id, Object.assign({}, r, { estado: 'retirado', retirado: ahora(), retirado_por: usuario.id, codigos, cantidad: codigos.length }));
    beep(true);
    toast(`Retirado: ${codigos.join(', ')}` + (data.cobrado ? ` · Cobraste ${pesos(data.cobrado)} (${MEDIOS[data.medio] || ''})` : data.total ? ` · Total ${pesos(data.total)}` : ''));
    render();
    // En la PC se ofrece imprimir las etiquetas; el repartidor las imprime al llegar al depósito
    if (!esRepartidor() && !esTactil && codigos.length &&
        await confirmar('Imprimir etiquetas', `¿Imprimir ${codigos.length === 1 ? 'la etiqueta' : 'las ' + codigos.length + ' etiquetas'} ahora?`, 'Imprimir')) {
      imprimirEtiqueta(codigos);
    }
  });

  // ---------------------------------------------------------
  // Retiros a domicilio (pedidos de clientes desde /retiro)
  // ---------------------------------------------------------
  const ESTADOS_RETIRO = { pendiente: 'Sin asignar', asignado: 'Asignado', retirado: 'Retirado', cancelado: 'Cancelado' };
  const numRetiro = (id) => 'R-' + String(id).padStart(6, '0');
  let retFiltro = 'activos';
  let retMapa = null, retCapa = null, retEncuadre = '';

  function haceCuanto(iso) {
    const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (min < 1) return 'recién';
    if (min < 60) return `hace ${min} min`;
    const h = Math.round(min / 60);
    if (h < 24) return `hace ${h} h`;
    return fmtFecha(iso);
  }

  const linkClientes = () => (/^https?:$/.test(location.protocol)
    ? new URL('../retiro/', location.href).href
    : 'retiro/index.html (publicá la página para tener el link)');

  const repartidores = () => Array.from(cache.perfiles.entries())
    .filter(([, pf]) => pf.rol === 'repartidor')
    .sort((a, b) => a[1].nombre.localeCompare(b[1].nombre, 'es'));

  // Qué retiros ve cada uno: el repartidor solo los suyos
  function retirosVisibles() {
    const yo = usuario && usuario.id;
    let lista = Array.from(cache.retiros.values());
    if (esRepartidor()) lista = lista.filter(r => r.repartidor === yo || (r.estado === 'retirado' && r.retirado_por === yo));
    if (retFiltro === 'activos') {
      return lista.filter(r => r.estado === 'pendiente' || r.estado === 'asignado')
        .sort((a, b) => (a.estado === b.estado ? (a.creado < b.creado ? -1 : 1) : a.estado === 'pendiente' ? -1 : 1));
    }
    const estado = retFiltro === 'retirados' ? 'retirado' : 'cancelado';
    return lista.filter(r => r.estado === estado)
      .sort((a, b) => ((a.retirado || a.creado) < (b.retirado || b.creado) ? 1 : -1));
  }

  function actualizarBadgeRetiros() {
    const b = $('#badgeRetiros');
    if (!b) return;
    const yo = usuario && usuario.id;
    const n = Array.from(cache.retiros.values()).filter(r => esRepartidor()
      ? r.estado === 'asignado' && r.repartidor === yo
      : r.estado === 'pendiente').length;
    b.textContent = n > 99 ? '99+' : String(n);
    b.classList.toggle('hidden', !n);
  }

  // OpenStreetMap exige saber desde qué sitio se pide el mapa: publicado en internet (o en
  // localhost) funciona, pero abierto como archivo (doble clic en index.html) lo bloquea.
  const mapaDisponible = () => /^https?:$/.test(location.protocol);
  function capaDeMapa() {
    return L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, referrerPolicy: 'strict-origin-when-cross-origin', attribution: '&copy; OpenStreetMap'
    });
  }

  function iniciarMapaRetiros() {
    if (retMapa || typeof L === 'undefined') return;
    if (!mapaDisponible()) {
      $('#retMapa').innerHTML = `<div class="ret-sin-mapa">
        <b>El mapa se ve en la página publicada</b>
        <p>Abriste el sistema como archivo desde la computadora y el servicio de mapas no lo permite.
        Entrá desde tu dirección de Netlify para ver los pedidos en el mapa.</p></div>`;
      return;
    }
    retMapa = L.map('retMapa').setView([-26.1849, -58.1731], 12);
    capaDeMapa().addTo(retMapa);
    retCapa = L.layerGroup().addTo(retMapa);
  }

  function renderRetiros() {
    if (!$('#view-retiros').classList.contains('active')) return;
    actualizarTarjetaAvisos();
    $$('#view-retiros .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.rf === retFiltro));
    $('#view-retiros [data-rf="activos"]').textContent = esRepartidor() ? 'Mi ruta' : 'Por retirar';
    $('#view-retiros h1').textContent = esRepartidor() ? 'Mi ruta del día' : 'Retiros a domicilio';
    const link = linkClientes();
    $('#retLinkCliente').textContent = link;
    $('#btnAbrirLink').href = /^https?:/.test(link) ? link : 'retiro/index.html';
    $('#retLinkCard').classList.toggle('hidden', esRepartidor());

    const lista = retirosVisibles();
    const reps = repartidores();
    const yo = usuario && usuario.id;
    const conRuta = esRepartidor() && retFiltro === 'activos';
    $('#rutaBox').classList.toggle('hidden', !conRuta);
    $('#retLista').classList.toggle('hidden', conRuta);
    const numeroEnRuta = conRuta ? renderRuta() : null;

    // ----- Lista -----
    $('#retLista').innerHTML = lista.length ? lista.map((r, i) => {
      const activo = r.estado === 'pendiente' || r.estado === 'asignado';
      const nombreRep = r.repartidor && cache.perfiles.get(r.repartidor) ? cache.perfiles.get(r.repartidor).nombre : '';
      const tel = (r.telefono || '').replace(/[^\d+]/g, '');
      const ruta = r.lat != null
        ? `https://www.google.com/maps/dir/?api=1&destination=${r.lat},${r.lng}`
        : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(r.direccion)}`;
      const opcionesRep = reps.map(([id, pf]) => `<option value="${esc(id)}" ${id === r.repartidor ? 'selected' : ''}>${esc(pf.nombre)}</option>`).join('');
      return `
        <article class="card ret-card ret-${esc(r.estado)}" data-ret="${r.id}">
          <div class="ret-top">
            ${activo && r.lat != null ? `<span class="ret-num-pin">${i + 1}</span>` : ''}
            <b class="mono">${esc(numRetiro(r.id))}</b>
            <span class="ret-chip">${esc(ESTADOS_RETIRO[r.estado] || r.estado)}</span>
            <span class="spacer"></span>
            <time class="muted small" title="${esc(fmtFecha(r.creado))}">${esc(haceCuanto(r.creado))}</time>
          </div>
          <div class="ret-cli"><b>${esc(r.cliente_nombre)}</b>${tel ? ` · <a href="tel:${esc(tel)}">${esc(r.telefono)}</a>` : ''}</div>
          <div class="ret-dir">📍 ${esc(r.direccion)}${r.referencias ? ` <span class="muted">— ${esc(r.referencias)}</span>` : ''}${r.lat == null ? ' <span class="ret-sinpin">sin ubicación en el mapa</span>' : ''}</div>
          <div class="ret-dest">➜ Para <b>${esc(r.dest_nombre)}</b> — ${esc(r.dest_direccion)}${r.dest_telefono ? ` (${esc(r.dest_telefono)})` : ''}</div>
          <div class="ret-meta">${r.cantidad} paquete${r.cantidad === 1 ? '' : 's'}${nomZona(r.zona) ? ' · ' + esc(nomZona(r.zona)) : ''}${r.paga === 'destinatario' ? ' · paga el que recibe' : ' · cobrar al retirar'}${r.observaciones ? ' · ' + esc(r.observaciones) : ''}</div>
          ${activo && r.peso_estimado != null ? `<div class="ret-meta ret-est">⚖️ ${esc(estimadoTxt(r))}</div>` : ''}
          ${nombreRep && activo ? `<div class="ret-asig">Asignado a <b>${esc(nombreRep)}</b>${r.asignado ? ` · ${esc(haceCuanto(r.asignado))}` : ''}</div>` : ''}
          ${r.estado === 'retirado' ? `<div class="ret-asig">Retirado ${esc(fmtFecha(r.retirado))}${r.retirado_por && cache.perfiles.get(r.retirado_por) ? ' por <b>' + esc(cache.perfiles.get(r.retirado_por).nombre) + '</b>' : ''}</div>
            <div class="ret-codigos">${(r.codigos || []).map(c => `<button class="ret-cod mono" data-ver="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}
          <div class="ret-acciones">
            ${activo ? `<a class="btn sm" href="${esc(ruta)}" target="_blank" rel="noopener">Cómo llegar</a>` : ''}
            <a class="btn sm wa" href="${esc(linkWhatsApp(r.telefono, mensajeRetiro(r)))}" target="_blank" rel="noopener">WhatsApp</a>
            ${activo && r.lat != null && mapaDisponible() ? `<button class="btn sm ghost" data-ret-mapa="${r.id}">Ver en el mapa</button>` : ''}
            ${activo && !esRepartidor() ? (reps.length
              ? `<select class="ret-sel" data-ret-rep="${r.id}" aria-label="Repartidor"><option value="">Sin asignar</option>${opcionesRep}</select>`
              : '<span class="muted small">No hay repartidores: creá un usuario y que elija "Soy repartidor".</span>') : ''}
            ${activo && (!esRepartidor() || r.repartidor === yo) ? `<button class="btn sm primary" data-ret-retirado="${r.id}">Marcar retirado</button>` : ''}
            ${activo && !esRepartidor() ? `<button class="btn sm ghost ret-cancelar" data-ret-cancelar="${r.id}">Cancelar</button>` : ''}
            ${r.estado === 'retirado' && r.codigos && r.codigos.length && !esRepartidor() ? `<button class="btn sm" data-ret-etiquetas="${r.id}">Imprimir ${r.codigos.length === 1 ? 'etiqueta' : r.codigos.length + ' etiquetas'}</button>` : ''}
          </div>
        </article>`;
    }).join('') : `<div class="card ret-vacio">${retFiltro === 'activos'
      ? (esRepartidor() ? 'No tenés retiros asignados por ahora.' : 'No hay retiros pendientes. Cuando un cliente pida uno, aparece acá y suena un aviso.')
      : 'No hay retiros en esta lista (se muestran las últimas 2 semanas).'}</div>`;

    // ----- Mapa (solo los que faltan retirar y tienen ubicación) -----
    iniciarMapaRetiros();
    if (!retMapa) return;
    retCapa.clearLayers();
    const puntos = [];
    lista.forEach((r, i) => {
      if (r.lat == null || (r.estado !== 'pendiente' && r.estado !== 'asignado')) return;
      const numero = numeroEnRuta ? (numeroEnRuta.get('r:' + r.id) || '') : i + 1;
      const icono = L.divIcon({ className: '', html: `<div class="ret-pin ret-pin-${r.estado}"><span>${numero}</span></div>`, iconSize: [30, 40], iconAnchor: [15, 40], popupAnchor: [0, -36] });
      L.marker([r.lat, r.lng], { icon: icono })
        .bindPopup(`<b>${esc(numRetiro(r.id))}</b> · ${esc(r.cliente_nombre)}<br>${esc(r.direccion)}<br><a href="#" data-ret-ir="${r.id}">Ver pedido</a>`)
        .addTo(retCapa);
      puntos.push([r.lat, r.lng]);
    });
    // Se encuadra el mapa solo cuando cambia el conjunto de puntos (no molesta si el usuario movió el mapa)
    const firma = puntos.map(p => p.join(',')).join('|');
    if (firma !== retEncuadre) {
      retEncuadre = firma;
      if (puntos.length === 1) retMapa.setView(puntos[0], 15);
      else if (puntos.length > 1) retMapa.fitBounds(puntos, { padding: [30, 30], maxZoom: 15 });
    }
  }

  $$('#view-retiros .seg-btn').forEach(b => b.addEventListener('click', () => { retFiltro = b.dataset.rf; renderRetiros(); }));

  $('#btnCopiarLink').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(linkClientes()); toast('Link copiado. Pegalo en WhatsApp o en tus redes.'); }
    catch (e) { toast('No se pudo copiar. Seleccioná el link y copialo a mano.', 'warn'); }
  });

  // Link directo para descargar la app de Android (se publica en tu-sitio/descargas/)
  $('#btnCopiarApk').addEventListener('click', async () => {
    if (!/^https?:$/.test(location.protocol)) { toast('El link de la app se obtiene desde la página publicada en Netlify', 'warn'); return; }
    const link = new URL('../descargas/Perico-Retiros.apk', location.href).href;
    try { await navigator.clipboard.writeText(link); toast('Link de la app copiado. Mandalo por WhatsApp: se abre y se instala.'); }
    catch (e) { toast('No se pudo copiar: ' + link, 'warn'); }
  });

  // Clic en "Ver pedido" dentro del globito del mapa
  $('#retMapa').addEventListener('click', (e) => {
    const a = e.target.closest('[data-ret-ir]');
    if (!a) return;
    e.preventDefault();
    const card = $(`[data-ret="${a.dataset.retIr}"]`);
    if (card) { card.scrollIntoView({ behavior: 'smooth', block: 'center' }); card.classList.add('resaltar'); setTimeout(() => card.classList.remove('resaltar'), 1500); }
  });

  $('#retLista').addEventListener('change', async (e) => {
    const sel = e.target.closest('[data-ret-rep]');
    if (!sel) return;
    const id = Number(sel.dataset.retRep);
    const rep = sel.value || null;
    sel.disabled = true;
    let data = null, error = null;
    try { data = await api.put(`/retiros/${id}/repartidor`, { repartidor: rep }); } catch (e) { error = e; }
    sel.disabled = false;
    if (error) { toast(errMsg(error), 'err'); renderRetiros(); return; }
    if (!data) { toast('Este pedido ya no está pendiente (lo cancelaron o ya lo retiraron)', 'warn'); return; }
    cache.retiros.set(data.id, data);
    toast(rep ? `Asignado a ${cache.perfiles.get(rep).nombre}` : 'Quedó sin asignar');
    render();
  });

  const clicRetiros = async (e) => {
    const verMapa = e.target.closest('[data-ret-mapa]');
    if (verMapa && retMapa) {
      const r = cache.retiros.get(Number(verMapa.dataset.retMapa));
      if (r && r.lat != null) {
        $('#retMapa').scrollIntoView({ behavior: 'smooth', block: 'center' });
        retMapa.setView([r.lat, r.lng], 17);
      }
      return;
    }

    const btnRet = e.target.closest('[data-ret-retirado]');
    if (btnRet) {
      const r = cache.retiros.get(Number(btnRet.dataset.retRetirado));
      if (!r) return;
      if (!navigator.onLine) { toast('Para marcar un retiro hace falta internet', 'err'); return; }
      abrirRetirar(r);   // pesar cada paquete, ver el precio final y cobrar
      return;
    }

    const btnCan = e.target.closest('[data-ret-cancelar]');
    if (btnCan) {
      const r = cache.retiros.get(Number(btnCan.dataset.retCancelar));
      if (!r || !(await confirmar('Cancelar retiro', `¿Cancelar el pedido ${numRetiro(r.id)} de ${r.cliente_nombre}? Avisale al cliente por teléfono.`, 'Cancelar pedido'))) return;
      let data = null, error = null;
      try { data = await api.post(`/retiros/${r.id}/cancelar`); } catch (e) { error = e; }
      if (error) { toast(errMsg(error), 'err'); return; }
      if (data) cache.retiros.set(data.id, data);
      toast('Pedido cancelado');
      render();
      return;
    }

    const btnEt = e.target.closest('[data-ret-etiquetas]');
    if (btnEt) {
      const r = cache.retiros.get(Number(btnEt.dataset.retEtiquetas));
      if (!r) return;
      await Promise.all((r.codigos || []).filter(c => !buscarPaquete(c)).map(c => dbTraer(c).catch(() => null)));
      imprimirEtiqueta(r.codigos);
    }
  };
  $('#retLista').addEventListener('click', clicRetiros);
  $('#rutaBox').addEventListener('click', clicRetiros);

  // =========================================================
  // TARIFA: precio según el peso
  //   hasta kg_incluidos → precio_base
  //   cada kg (o fracción) de más → + precio_kg_extra
  // Los valores se cambian en Datos → Tarifa (tabla "ajustes").
  // =========================================================
  const nomZona = (id) => ((cache.zonas || []).find(z => z.id === id) || {}).nombre || '';

  // d = { zonas: [...], tarifa: { precio_base, kg_incluidos, precio_kg_extra } } (de la API)
  function cargarTarifasEnCache(d) {
    cache.tarifasOk = true;
    cache.tarifaEditable = true;
    cache.zonas = (d && d.zonas) || [];
    const v = d && d.tarifa;
    if (v) {
      cache.tarifa = {
        precio_base: Number(v.precio_base) || 0,
        kg_incluidos: Number(v.kg_incluidos) || 0,
        precio_kg_extra: Number(v.precio_kg_extra) || 0
      };
    }
  }

  // Devuelve { precio, extraKg } para un peso, o null si no hay peso
  function precioPorPeso(peso) {
    const kg = pesoNum(peso);
    if (kg == null || kg <= 0) return null;
    const t = cache.tarifa;
    // Se cobra cada kg o fracción que pase de lo incluido (12,3 kg con 10 incluidos = 3 kg extra)
    const extraKg = Math.max(0, Math.ceil(Math.round((kg - t.kg_incluidos) * 1000) / 1000));
    return { precio: t.precio_base + extraKg * t.precio_kg_extra, extraKg };
  }

  // Texto de la regla, ej: "$ 25.000 hasta 10 kg + $ 1.000 por kg extra"
  const reglaTarifa = () => `${pesos(cache.tarifa.precio_base)} hasta ${fmtPeso(cache.tarifa.kg_incluidos)} + ${pesos(cache.tarifa.precio_kg_extra)} por kg extra`;

  // ---------- Formulario: zona, peso, precio automático y cobro ----------
  const selZona = $('#selZona');
  const inputPeso = $('#inputPeso');
  const hintTarifa = $('#precioTarifa');
  let precioManual = false;

  function prepararCamposNuevos(p, datos) {
    const ok = cache.tarifasOk;
    selZona.closest('label').classList.toggle('hidden', !ok);
    form.elements.remitente_telefono.closest('label').classList.toggle('hidden', !ok);
    $('#cobroBox').classList.toggle('hidden', !ok);
    if (!ok) { precioManual = !!(p && tienePrecio(p)); actualizarPrecioTarifa(); return; }
    selZona.innerHTML = '<option value="">Elegí la zona…</option>' +
      cache.zonas.map(z => `<option value="${esc(z.id)}">${esc(z.nombre)}</option>`).join('');
    selZona.value = datos.zona || '';
    form.elements.paga.value = datos.paga === 'destinatario' ? 'destinatario' : 'remitente';
    // El pago de un paquete ya cargado se registra desde el detalle ("Registrar cobro")
    $('#cobroYa').classList.toggle('hidden', !!p || form.elements.paga.value === 'destinatario');
    $('#chkPagado').checked = false;
    $('#selMedio').classList.add('hidden');
    precioManual = !!(p && tienePrecio(p));
    actualizarPrecioTarifa();
  }

  function actualizarPrecioTarifa() {
    const t = precioPorPeso(inputPeso.value);
    let html;
    if (t) {
      if (!precioManual) inputPrecio.value = precioTexto(t.precio);
      const distinto = precioNum(inputPrecio.value) !== t.precio;
      const detalle = t.extraKg
        ? `${pesos(cache.tarifa.precio_base)} + ${t.extraKg} kg extra × ${pesos(cache.tarifa.precio_kg_extra)}`
        : `hasta ${fmtPeso(cache.tarifa.kg_incluidos)}`;
      html = `Según tarifa: <b>${esc(pesos(t.precio))}</b> (${esc(detalle)})` +
        (distinto ? ` · <button type="button" class="link" id="usarTarifa">Usar este precio</button>` : '');
    } else {
      html = `Cargá el peso para calcular el precio (${esc(reglaTarifa())})`;
    }
    hintTarifa.innerHTML = html;
    hintTarifa.classList.remove('hidden');
  }

  inputPeso.addEventListener('input', actualizarPrecioTarifa);
  inputPrecio.addEventListener('input', (e) => { if (e.isTrusted) { precioManual = !!inputPrecio.value; actualizarPrecioTarifa(); } });
  hintTarifa.addEventListener('click', (e) => {
    if (!e.target.closest('#usarTarifa')) return;
    precioManual = false;
    actualizarPrecioTarifa();
  });
  $$('#cobroBox input[name="paga"]').forEach(r => r.addEventListener('change', () => {
    const contraEntrega = form.elements.paga.value === 'destinatario';
    const editando = !!(formCtx && formCtx.original);
    $('#cobroYa').classList.toggle('hidden', editando || contraEntrega);
    if (contraEntrega) { $('#chkPagado').checked = false; $('#selMedio').classList.add('hidden'); }
  }));
  $('#chkPagado').addEventListener('change', (e) => $('#selMedio').classList.toggle('hidden', !e.target.checked));

  // =========================================================
  // COBROS
  // =========================================================
  const nombrePersona = (id) => (id && cache.perfiles.get(id) ? cache.perfiles.get(id).nombre : '');
  const montoDe = (p) => (tienePrecio(p) ? Number(p.precio) : 0);

  // Etiqueta corta del estado del pago (tabla, ventana de acciones, ruta)
  function etiquetaPago(p) {
    if (!cache.tarifasOk || !p) return '';
    if (p.pagado) return '<span class="pago-tag ok">Pagado</span>';
    if (p.estado === 'devuelto') return '';
    if (p.paga === 'destinatario') return '<span class="pago-tag pend">Cobrar al entregar</span>';
    return tienePrecio(p) ? '<span class="pago-tag pend">A cobrar</span>' : '';
  }

  function bloquePago(p) {
    const quien = p.paga === 'destinatario' ? 'el que recibe (contra entrega)' : 'el que manda';
    if (p.pagado) {
      return `<div class="det-pago ok">
        <div><b>✓ Pagado</b> · ${esc(MEDIOS[p.medio_pago] || '')}${p.cobrado ? ' · ' + esc(fmtFecha(p.cobrado)) : ''}${nombrePersona(p.cobrado_por) ? ' · cobró ' + esc(nombrePersona(p.cobrado_por)) : ''}
        <div class="muted small">Pagó ${quien}${tienePrecio(p) ? ' · ' + esc(pesos(p.precio)) : ''}</div></div>
      </div>`;
    }
    return `<div class="det-pago pend">
      <div><b>A cobrar${tienePrecio(p) ? ': ' + esc(pesos(p.precio)) : ''}</b><div class="muted small">Paga ${quien}</div></div>
      <div class="det-pago-ctrl">
        <select id="detMedio" aria-label="Medio de pago">${Object.entries(MEDIOS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
        <button class="btn sm primary" id="detCobrar">Registrar cobro</button>
      </div>
    </div>`;
  }

  function activarBloquePago(p) {
    const btn = $('#detCobrar');
    if (!btn) return;
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      let data = null, error = null;
      try { data = await api.post(api.ruta('/paquetes/{}/cobro', p.codigo), { medio: $('#detMedio').value }); } catch (e) { error = e; }
      if (error) { btn.disabled = false; toast(errMsg(error), 'err'); return; }
      aplicarResultado(data);
      beep(true);
      toast(`Cobro registrado${tienePrecio(p) ? ': ' + pesos(p.precio) : ''} (${MEDIOS[$('#detMedio').value]})`);
      abrirDetalle(p.codigo);
    });
  }

  // =========================================================
  // COMPROBANTE DE ENTREGA: foto + firma
  // =========================================================
  function bloqueComprobante(p) {
    const tiene = p.entrega_foto || p.entrega_firma;
    return `<div class="det-comp">
      <div class="det-comp-head"><b>Comprobante de entrega</b>
        <span class="muted small">${p.entregado ? esc(fmtFecha(p.entregado)) : ''}${nombrePersona(p.entregado_por) ? ' · entregó ' + esc(nombrePersona(p.entregado_por)) : ''}${p.entrega_recibio ? ' · recibió ' + esc(p.entrega_recibio) : ''}</span></div>
      <div class="det-comp-imgs" id="detCompImgs">${tiene ? '<span class="muted small">Cargando foto y firma…</span>' : '<span class="muted small">Sin foto ni firma (entregado antes de usar comprobantes)</span>'}</div>
    </div>`;
  }

  async function cargarComprobante(p) {
    const rutas = [p.entrega_foto, p.entrega_firma].filter(Boolean);
    const cont = $('#detCompImgs');
    if (!rutas.length || !cont) return;
    let data = null;
    try {
      data = await api.post('/comprobantes/enlaces', { rutas });
    } catch (error) {
      if ($('#detCompImgs')) cont.innerHTML = `<span class="muted small">${esc(errMsg(error))}</span>`;
      return;
    }
    if (!$('#detCompImgs')) return;
    const url = (ruta) => { const e = (data || []).find(d => d.ruta === ruta); return e ? api.url(e.url) : ''; };
    cont.innerHTML = [
      p.entrega_foto && url(p.entrega_foto) ? `<a href="${esc(url(p.entrega_foto))}" target="_blank" rel="noopener" class="comp-img"><img src="${esc(url(p.entrega_foto))}" alt="Foto de la entrega"><span>Foto</span></a>` : '',
      p.entrega_firma && url(p.entrega_firma) ? `<a href="${esc(url(p.entrega_firma))}" target="_blank" rel="noopener" class="comp-img firma"><img src="${esc(url(p.entrega_firma))}" alt="Firma de quien recibió"><span>Firma</span></a>` : ''
    ].join('') || '<span class="muted small">No se encontraron las imágenes</span>';
  }

  // Reduce la foto (las del celular pesan varios MB) a 1280 px en JPEG
  async function reducirFoto(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = url; });
      const k = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k);
      c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.72));
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // Panel para firmar con el dedo (o el mouse)
  function crearFirmaPad(canvas) {
    const ctx = canvas.getContext('2d');
    let dibujando = false, vacia = true, ultimo = null;
    function limpiar() {
      const r = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(r.width * dpr));
      canvas.height = Math.max(1, Math.round(r.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, r.width, r.height);
      ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#111111';
      vacia = true;
    }
    const pos = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    canvas.addEventListener('pointerdown', (e) => {
      dibujando = true; ultimo = pos(e); e.preventDefault();
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* algunos navegadores no lo permiten */ }
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!dibujando) return;
      const q = pos(e);
      ctx.beginPath(); ctx.moveTo(ultimo.x, ultimo.y); ctx.lineTo(q.x, q.y); ctx.stroke();
      ultimo = q; vacia = false; e.preventDefault();
    });
    const fin = () => { dibujando = false; };
    canvas.addEventListener('pointerup', fin);
    canvas.addEventListener('pointercancel', fin);
    requestAnimationFrame(limpiar);
    return { canvas, borrar: limpiar, vacia: () => vacia };
  }

  let firmaPad = null;
  let fotoEntrega = null;

  function armarPanelEntrega(extra, p) {
    if (!cache.tarifasOk) {
      // Base sin actualizar: entrega simple, como antes
      extra.innerHTML = `
        <label><span>¿Quién lo recibió? <span class="muted">(opcional)</span></span>
          <input id="accRecibio" placeholder="Nombre o DNI de quien lo recibe" autocomplete="off">
        </label>
        <button class="btn primary acc-btn" data-acc="confirmar-entrega">Confirmar entrega</button>`;
      return;
    }
    const cobrar = p && !p.pagado && p.paga === 'destinatario';
    fotoEntrega = null;
    extra.innerHTML = `
      <label><span>¿Quién lo recibió? <span class="muted">(nombre o DNI)</span></span>
        <input id="accRecibio" placeholder="Ej: María Gómez, DNI 30.123.456" autocomplete="off">
      </label>
      <div class="ent-bloque">
        <span class="ent-tit">1. Foto del paquete entregado</span>
        <label class="btn acc-btn ent-foto-btn" for="accFoto">📷 <span id="accFotoTxt">Sacar foto</span></label>
        <input type="file" id="accFoto" accept="image/*" capture="environment" hidden>
        <img id="accFotoPrev" class="ent-prev hidden" alt="Foto del paquete entregado">
      </div>
      <div class="ent-bloque">
        <span class="ent-tit">2. Firma de quien recibe</span>
        <canvas id="accFirma" class="ent-firma" aria-label="Firmá con el dedo"></canvas>
        <div class="ent-firma-ctrl">
          <button type="button" class="link" data-acc="borrar-firma">Borrar firma</button>
          <label class="opt check"><input type="checkbox" id="accSinFirma"> <span>No hay quién firme (se dejó en el domicilio)</span></label>
        </div>
      </div>
      ${cobrar ? `<div class="ent-bloque ent-cobro">
        <span class="ent-tit">3. Cobrar el envío${tienePrecio(p) ? ': <b>' + esc(pesos(p.precio)) + '</b>' : ''}</span>
        <select id="accMedio"><option value="">¿Cómo pagó?</option>${Object.entries(MEDIOS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
      </div>` : ''}
      <button class="btn primary acc-btn" data-acc="confirmar-entrega">Confirmar entrega</button>`;
    $('#accFoto').addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      try {
        fotoEntrega = await reducirFoto(f);
        const prev = $('#accFotoPrev');
        prev.src = URL.createObjectURL(fotoEntrega);
        prev.classList.remove('hidden');
        $('#accFotoTxt').textContent = 'Sacar otra foto';
      } catch (err) {
        toast('No se pudo leer la foto. Probá de nuevo.', 'err');
      }
    });
    firmaPad = crearFirmaPad($('#accFirma'));
  }

  function datosPanelEntrega() {
    const recibio = ($('#accRecibio').value || '').trim();
    const sinFirma = $('#accSinFirma').checked;
    if (!fotoEntrega) { toast('Sacá la foto del paquete entregado', 'warn'); $('label[for="accFoto"]').focus(); return null; }
    if (!sinFirma && firmaPad.vacia()) { toast('Falta la firma de quien recibe (o marcá que no hay quién firme)', 'warn'); return null; }
    const medio = $('#accMedio');
    if (medio && !medio.value) { toast('Elegí cómo pagó el envío', 'warn'); medio.focus(); return null; }
    return { recibio, foto: fotoEntrega, firma: sinFirma ? null : firmaPad.canvas, medio: medio ? medio.value : null };
  }

  // =========================================================
  // WHATSAPP: mensajes armados para avisar a los clientes
  // =========================================================
  // Número argentino → formato internacional de WhatsApp (549 + área + número)
  function telWhatsApp(tel) {
    let d = String(tel || '').replace(/\D/g, '');
    if (d.startsWith('00')) d = d.slice(2);
    if (d.startsWith('54')) d = d.slice(2);
    if (d.startsWith('9') && d.length === 11) d = d.slice(1);
    if (d.startsWith('0')) d = d.slice(1);
    // "3704 15 123456": se quita el 15 que va después del código de área
    if (d.length === 12) {
      for (const a of [2, 3, 4]) if (d.substr(a, 2) === '15') { d = d.slice(0, a) + d.slice(a + 2); break; }
    }
    return d.length === 10 ? '549' + d : '';
  }
  // Sin número válido, WhatsApp abre el mensaje para elegir el contacto
  const linkWhatsApp = (tel, msg) => `https://wa.me/${telWhatsApp(tel)}?text=${encodeURIComponent(msg)}`;

  function baseSitio() {
    if (/^https?:$/.test(location.protocol)) return new URL('../', location.href).href; // raíz del sitio (el sistema está en /sistema/)
    return CFG.SITIO_PUBLICO ? CFG.SITIO_PUBLICO.replace(/\/?$/, '/') : '';
  }
  const linkSeguimiento = (codigo) => (baseSitio() ? `${baseSitio()}seguimiento/?c=${encodeURIComponent(codigo)}` : '');

  const FRASE_ESTADO = {
    deposito: (p) => `ya está en nuestro depósito${nomDep(p.deposito) ? ' de ' + nomDep(p.deposito) : ''}`,
    transito: () => 'está en viaje',
    reparto: () => 'salió a reparto: hoy te lo llevamos',
    entregado: () => 'ya fue entregado. ¡Gracias por elegirnos!',
    devuelto: () => 'fue devuelto al remitente',
    retenido: () => 'tuvo una demora y no pudimos entregarlo. Escribinos para coordinar la entrega'
  };

  function mensajePaquete(p, para) {
    const frase = (FRASE_ESTADO[p.estado] || (() => 'cambió de estado'))(p);
    const nombre = para === 'remitente' ? p.remitente : p.destinatario;
    let msg = `¡Hola${nombre ? ' ' + nombre.split(' ')[0] : ''}! Te escribimos de Perico Express. `;
    msg += para === 'remitente'
      ? `Tu envío ${p.codigo}${p.destinatario ? ' para ' + p.destinatario : ''} ${frase}.`
      : `Tu paquete ${p.codigo}${p.remitente ? ' (enviado por ' + p.remitente + ')' : ''} ${frase}.`;
    if (para !== 'remitente' && !p.pagado && p.paga === 'destinatario' && p.estado !== 'entregado' && p.estado !== 'devuelto') {
      msg += ` El envío se paga al recibirlo${tienePrecio(p) ? ': ' + pesos(p.precio) : ''} (efectivo, transferencia o Mercado Pago).`;
    }
    const link = linkSeguimiento(p.codigo);
    if (link && p.estado !== 'entregado') msg += ` Podés seguirlo acá: ${link}`;
    return msg;
  }

  function mensajeRetiro(r) {
    const nombre = (r.cliente_nombre || '').split(' ')[0];
    const num = numRetiro(r.id);
    const hola = `¡Hola${nombre ? ' ' + nombre : ''}! Te escribimos de Perico Express. `;
    if (r.estado === 'asignado') {
      const quien = nombrePersona(r.repartidor);
      return hola + `${quien ? quien + ', nuestro repartidor,' : 'Nuestro repartidor'} va a pasar a retirar tu paquete (pedido ${num}) por ${r.direccion}.`;
    }
    if (r.estado === 'retirado') {
      const links = (r.codigos || []).map(c => linkSeguimiento(c) ? `${c}: ${linkSeguimiento(c)}` : c).join(' · ');
      return hola + `Ya retiramos tu paquete (pedido ${num}). ${links ? 'Podés seguirlo acá: ' + links : ''}`;
    }
    if (r.estado === 'cancelado') return hola + `Tu pedido de retiro ${num} quedó cancelado. Si lo necesitás, podés pedir uno nuevo cuando quieras.`;
    return hola + `Recibimos tu pedido de retiro ${num}. En breve te confirmamos cuándo pasamos a buscarlo.`;
  }

  function botonesWhatsApp(p) {
    const ico = '<svg viewBox="0 0 24 24"><path d="M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 20.5l1.6-5.4A8.4 8.4 0 1 1 21 11.5z"/></svg>';
    return `<div class="wa-row">
      <a class="btn sm wa" href="${esc(linkWhatsApp(p.telefono, mensajePaquete(p, 'destinatario')))}" target="_blank" rel="noopener">${ico} Avisar al destinatario</a>
      ${p.remitente_telefono ? `<a class="btn sm wa" href="${esc(linkWhatsApp(p.remitente_telefono, mensajePaquete(p, 'remitente')))}" target="_blank" rel="noopener">${ico} Avisar al remitente</a>` : ''}
    </div>`;
  }

  // =========================================================
  // RUTA DEL DÍA del repartidor: retiros asignados + paquetes que lleva para entregar
  // =========================================================
  const CLAVE_RUTA = 'perico_ruta_orden';

  function paradasRuta() {
    const yo = usuario && usuario.id;
    const retiros = Array.from(cache.retiros.values())
      .filter(r => r.estado === 'asignado' && r.repartidor === yo)
      .map(r => ({ clave: 'r:' + r.id, tipo: 'retiro', r }));
    const entregas = listaPaquetes()
      .filter(p => p.estado === 'reparto' && p.repartidor && p.repartidor === yo)
      .map(p => ({ clave: 'p:' + p.codigo, tipo: 'entrega', p }));
    let orden = [];
    try { orden = JSON.parse(localStorage.getItem(CLAVE_RUTA)) || []; } catch (e) { /* sin orden guardado */ }
    const pos = (c) => { const i = orden.indexOf(c); return i < 0 ? 1e9 : i; };
    return retiros.concat(entregas).sort((a, b) => pos(a.clave) - pos(b.clave));
  }

  const destinoParada = (s) => (s.tipo === 'retiro'
    ? (s.r.lat != null ? `${s.r.lat},${s.r.lng}` : s.r.direccion)
    : s.p.direccion);

  function linkRutaGoogle(paradas) {
    const destinos = paradas.map(destinoParada).filter(Boolean).slice(0, 10);
    if (!destinos.length) return '';
    const destino = destinos[destinos.length - 1];
    const intermedias = destinos.slice(0, -1);
    return 'https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + encodeURIComponent(destino) +
      (intermedias.length ? '&waypoints=' + encodeURIComponent(intermedias.join('|')) : '');
  }

  function itemParada(s, i, total) {
    const esRet = s.tipo === 'retiro';
    const x = esRet ? s.r : s.p;
    const nombre = esRet ? x.cliente_nombre : (x.destinatario || 'Sin destinatario');
    const dir = esRet ? x.direccion + (x.referencias ? ' — ' + x.referencias : '') : (x.direccion || 'Sin dirección');
    const tel = (x.telefono || '').replace(/[^\d+]/g, '');
    const comoLlegar = 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(destinoParada(s) || '');
    const wa = esRet ? linkWhatsApp(x.telefono, mensajeRetiro(x)) : linkWhatsApp(x.telefono, mensajePaquete(x, 'destinatario'));
    return `<li class="parada ${esRet ? 'retiro' : 'entrega'}">
      <div class="parada-num">${i + 1}</div>
      <div class="parada-info">
        <div class="parada-top"><span class="parada-tipo">${esRet ? 'Retirar' : 'Entregar'}</span> <b>${esc(nombre)}</b>
          ${esRet ? `<span class="muted small mono">${esc(numRetiro(x.id))}</span>` : `<span class="muted small mono">${esc(x.codigo)}</span>`}</div>
        <div class="parada-dir">📍 ${esc(dir)}</div>
        <div class="parada-extra">${esRet ? `${x.cantidad} paquete${x.cantidad === 1 ? '' : 's'}${x.peso_estimado != null ? ' · ' + esc(estimadoTxt(x)) : ''}${x.paga === 'destinatario' ? ' · paga el que recibe' : ' · <b>cobrar al retirar</b>'}` : etiquetaPago(x) + (tienePrecio(x) && !x.pagado && x.paga === 'destinatario' ? ' <b>' + esc(pesos(x.precio)) + '</b>' : '')}</div>
        <div class="parada-btns">
          <a class="btn sm" href="${esc(comoLlegar)}" target="_blank" rel="noopener">Cómo llegar</a>
          ${tel ? `<a class="btn sm" href="tel:${esc(tel)}">Llamar</a>` : ''}
          <a class="btn sm wa" href="${esc(wa)}" target="_blank" rel="noopener">WhatsApp</a>
          ${esRet ? `<button class="btn sm primary" data-ret-retirado="${x.id}">Marcar retirado</button>`
                  : `<button class="btn sm primary" data-ruta-entregar="${esc(x.codigo)}">Entregar</button>`}
        </div>
      </div>
      <div class="parada-orden">
        <button class="icon-btn" data-ruta-mover="${esc(s.clave)}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="Subir"><svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></svg></button>
        <button class="icon-btn" data-ruta-mover="${esc(s.clave)}" data-dir="1" ${i === total - 1 ? 'disabled' : ''} aria-label="Bajar"><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></button>
      </div>
    </li>`;
  }

  // Dibuja la ruta y devuelve el número de parada de cada retiro (para los pines del mapa)
  function renderRuta() {
    const paradas = paradasRuta();
    const hoy = diaLocal(ahora());
    const yo = usuario && usuario.id;
    const cobradoHoy = listaPaquetes().filter(p => p.pagado && p.cobrado && p.cobrado_por === yo && diaLocal(p.cobrado) === hoy)
      .reduce((t, p) => t + montoDe(p), 0);
    const nRet = paradas.filter(s => s.tipo === 'retiro').length;
    const link = linkRutaGoogle(paradas);
    $('#rutaBox').innerHTML = `
      <div class="ruta-head">
        <div><b>${paradas.length} parada${paradas.length === 1 ? '' : 's'}</b>
          <span class="muted small">${nRet} para retirar · ${paradas.length - nRet} para entregar</span></div>
        ${link ? `<a class="btn primary" href="${esc(link)}" target="_blank" rel="noopener">🗺️ Abrir la ruta en Google Maps</a>` : ''}
      </div>
      ${paradas.length > 10 ? '<p class="muted small ruta-nota">Google Maps abre hasta 10 paradas: se abren las primeras 10 (ordenalas con las flechas).</p>' : ''}
      ${paradas.length ? `<ol class="ruta-lista">${paradas.map((s, i) => itemParada(s, i, paradas.length)).join('')}</ol>`
        : '<p class="ruta-vacia">No tenés paradas por ahora. Cuando te asignen un retiro o escanees un paquete con "Lo llevo para entregar", aparece acá.</p>'}
      ${cache.tarifasOk ? `<button class="ruta-caja" data-goto="caja"><span>Cobraste hoy</span><b>${esc(pesos(cobradoHoy))}</b><span class="muted small">Ver mi caja →</span></button>` : ''}`;
    return new Map(paradas.map((s, i) => [s.clave, i + 1]));
  }

  $('#rutaBox').addEventListener('click', (e) => {
    const mover = e.target.closest('[data-ruta-mover]');
    if (mover) {
      const claves = paradasRuta().map(s => s.clave);
      const i = claves.indexOf(mover.dataset.rutaMover);
      const j = i + Number(mover.dataset.dir);
      if (i < 0 || j < 0 || j >= claves.length) return;
      [claves[i], claves[j]] = [claves[j], claves[i]];
      try { localStorage.setItem(CLAVE_RUTA, JSON.stringify(claves)); } catch (err) { /* sin almacenamiento */ }
      renderRetiros();
      return;
    }
    const entregar = e.target.closest('[data-ruta-entregar]');
    if (entregar) abrirAcciones(entregar.dataset.rutaEntregar);
  });

  // =========================================================
  // CAJA DEL DÍA: cobros por persona y por medio de pago
  // =========================================================
  function renderCaja() {
    if (!$('#view-caja').classList.contains('active')) return;
    const inp = $('#cajaFecha');
    if (!inp.value) inp.value = diaLocal(ahora());
    const dia = inp.value;
    const rep = esRepartidor();
    const yo = usuario && usuario.id;
    $('#cajaTitulo').textContent = rep ? 'Mi caja del día' : 'Caja del día';
    $('#cajaPersonasCard').classList.toggle('hidden', rep);
    if (!cache.tarifasOk) {
      $('#cajaKpis').innerHTML = '<div class="kpi"><div class="l">Falta actualizar la base de datos</div><div class="d">Importá de nuevo sql/mysql/perico_express.sql para usar cobros y caja.</div></div>';
      ['#cajaPersonas', '#cajaLista', '#cajaPendientes'].forEach(id => { $(id).innerHTML = ''; });
      return;
    }
    const cobros = listaPaquetes()
      .filter(p => p.pagado && p.cobrado && diaLocal(p.cobrado) === dia && (!rep || p.cobrado_por === yo))
      .sort((a, b) => (a.cobrado < b.cobrado ? 1 : -1));
    const porMedio = { efectivo: 0, transferencia: 0, mercadopago: 0 };
    cobros.forEach(p => { porMedio[p.medio_pago] = (porMedio[p.medio_pago] || 0) + montoDe(p); });
    const total = Object.values(porMedio).reduce((a, b) => a + b, 0);
    const n = (k) => cobros.filter(p => p.medio_pago === k).length;
    // Gastos pagados en efectivo ese día: se descuentan del efectivo a rendir
    const dSig = new Date(dia + 'T12:00:00'); dSig.setDate(dSig.getDate() + 1);
    const gasDia = gastosEntre(dia, dSig.toLocaleDateString('sv')).filter(g => g.medio_pago === 'efectivo' && (!rep || g.usuario === yo));
    const gasEf = sumaGastos(gasDia);

    $('#cajaKpis').innerHTML = `
      <div class="kpi hero"><div class="l">Total cobrado</div><div class="v">${esc(pesos(total))}</div><div class="d">${cobros.length} cobro${cobros.length === 1 ? '' : 's'}</div></div>
      <div class="kpi"><div class="l">Efectivo a rendir</div><div class="v">${esc(pesos(porMedio.efectivo - gasEf))}</div><div class="d">Cobrado ${esc(pesos(porMedio.efectivo))}${gasEf ? ` − gastos ${esc(pesos(gasEf))}` : ''}</div></div>
      <div class="kpi"><div class="l">Transferencia</div><div class="v">${esc(pesos(porMedio.transferencia))}</div><div class="d">${n('transferencia')} cobro${n('transferencia') === 1 ? '' : 's'}</div></div>
      <div class="kpi"><div class="l">Mercado Pago</div><div class="v">${esc(pesos(porMedio.mercadopago))}</div><div class="d">${n('mercadopago')} cobro${n('mercadopago') === 1 ? '' : 's'}</div></div>`;

    // Por persona: lo cobrado y lo que tiene que rendir (efectivo cobrado − gastos pagados en efectivo)
    const personas = new Map();
    const persona = (k) => personas.get(k) || { efectivo: 0, transferencia: 0, mercadopago: 0, gastos: 0 };
    cobros.forEach(p => {
      const k = p.cobrado_por || '?';
      const x = persona(k);
      x[p.medio_pago] = (x[p.medio_pago] || 0) + montoDe(p);
      personas.set(k, x);
    });
    gasDia.forEach(g => { const k = g.usuario || '?'; const x = persona(k); x.gastos += Number(g.monto); personas.set(k, x); });
    $('#cajaPersonas').innerHTML = personas.size ? Array.from(personas.entries()).map(([id, x]) => `
      <tr style="cursor:default"><td><b>${esc(nombrePersona(id) || 'Sin nombre')}</b></td>
        <td class="num">${esc(pesos(x.efectivo))}</td><td class="num">${x.gastos ? '− ' + esc(pesos(x.gastos)) : '—'}</td>
        <td class="num"><b>${esc(pesos(x.efectivo - x.gastos))}</b></td>
        <td class="num">${esc(pesos(x.transferencia + x.mercadopago))}</td></tr>`).join('')
      : '<tr class="empty"><td colspan="5">Nadie cobró nada este día.</td></tr>';

    // Lista de cobros
    $('#cajaCount').textContent = `${cobros.length} cobro${cobros.length === 1 ? '' : 's'}`;
    $('#cajaLista').innerHTML = cobros.length ? cobros.map(p => `
      <tr data-ver="${esc(p.codigo)}">
        <td class="muted c-fecha">${esc(fmtHora(p.cobrado).slice(0, 5))}</td>
        <td class="code c-code">${esc(p.codigo)}</td>
        <td class="c-dest">${esc(nombrePersona(p.cobrado_por) || '—')}</td>
        <td class="c-estado">${esc(MEDIOS[p.medio_pago] || '')}</td>
        <td class="num c-precio">${tienePrecio(p) ? esc(pesos(p.precio)) : '<span class="muted">sin precio</span>'}</td>
      </tr>`).join('') : '<tr class="empty"><td colspan="5">No hay cobros registrados este día.</td></tr>';

    // Pendientes de cobro
    const pendientes = listaPaquetes()
      .filter(p => !p.pagado && p.estado !== 'devuelto' && (tienePrecio(p) || p.paga === 'destinatario') && (!rep || p.repartidor === yo))
      .sort((a, b) => (a.actualizado < b.actualizado ? 1 : -1));
    const totalPend = pendientes.reduce((t, p) => t + montoDe(p), 0);
    $('#cajaPendCount').textContent = `${pendientes.length} · ${pesos(totalPend)}`;
    $('#cajaPendientes').innerHTML = pendientes.length ? pendientes.slice(0, 200).map(p => `
      <tr data-ver="${esc(p.codigo)}">
        <td class="code c-code">${esc(p.codigo)}</td>
        <td class="c-dest">${esc(p.destinatario || '—')}</td>
        <td class="c-fecha">${p.paga === 'destinatario' ? 'Al entregar' : 'El que manda'}</td>
        <td class="c-estado">${badge(p.estado)}</td>
        <td class="num c-precio">${tienePrecio(p) ? esc(pesos(p.precio)) : '<span class="muted">sin precio</span>'}</td>
      </tr>`).join('') : '<tr class="empty"><td colspan="5">No hay envíos pendientes de cobro.</td></tr>';
  }
  $('#cajaFecha').addEventListener('change', renderCaja);
  $('#cajaHoy').addEventListener('click', () => { $('#cajaFecha').value = diaLocal(ahora()); renderCaja(); });

  // =========================================================
  // GASTOS: centralización de gastos de la empresa
  // Todos los gastos en un solo lugar. Se restan de lo facturado (Ganancias) y, los pagados en
  // efectivo, de lo que cada persona tiene que rendir (Caja del día). Necesita internet.
  // =========================================================
  const CATEGORIAS_GASTO = {
    combustible: 'Combustible', vehiculo: 'Mantenimiento del vehículo', sueldos: 'Sueldos y viáticos',
    alquiler: 'Alquiler', servicios: 'Servicios (luz, agua, internet)', insumos: 'Insumos (cajas, cinta, etiquetas)',
    impuestos: 'Impuestos y comisiones', otros: 'Otros'
  };
  cache.gastos = [];
  let gastosCargados = false, gastoEditando = null;

  // Se traen los gastos de los últimos 13 meses (alcanza para Ganancias, Caja y Gastos)
  async function cargarGastos() {
    if (!usuario || !navigator.onLine) return;
    const d = new Date();
    const desde = new Date(d.getFullYear() - 1, d.getMonth() - 1, 1).toLocaleDateString('sv');
    try {
      cache.gastos = await api.get('/gastos?desde=' + desde);
      gastosCargados = true;
    } catch (e) { return; }
    if (vistaActual === 'gastos') renderGastos();
    if (vistaActual === 'ganancias') renderGanancias();
    if (vistaActual === 'caja') renderCaja();
  }
  // Gastos entre dos fechas (AAAA-MM-DD; "hasta" no incluido)
  const gastosEntre = (desde, hasta) => cache.gastos.filter(g => g.fecha >= desde && g.fecha < hasta);
  const sumaGastos = (lista) => lista.reduce((t, g) => t + Number(g.monto), 0);

  function mesSeleccionado() {
    const inp = $('#gasMes');
    if (!inp.value) inp.value = diaLocal(ahora()).slice(0, 7);
    const [a, m] = inp.value.split('-').map(Number);
    return { desde: new Date(a, m - 1, 1), hasta: new Date(a, m, 1) };
  }

  function renderGastos() {
    if (!$('#view-gastos').classList.contains('active')) return;
    const rep = esRepartidor();
    const r = mesSeleccionado();
    const desde = r.desde.toLocaleDateString('sv'), hasta = r.hasta.toLocaleDateString('sv');
    const lista = gastosEntre(desde, hasta).sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : b.id - a.id));
    const total = sumaGastos(lista);
    const efectivo = sumaGastos(lista.filter(g => g.medio_pago === 'efectivo'));
    const nombreMes = MESES[r.desde.getMonth()] + ' ' + r.desde.getFullYear();
    $('#gasEsteMes').classList.toggle('hidden', $('#gasMes').value === diaLocal(ahora()).slice(0, 7));

    // Indicadores: el personal del depósito ve además lo facturado y la ganancia real del mes
    let kpis = `<div class="kpi hero"><div class="l">${rep ? 'Mis gastos' : 'Gastos'} de ${esc(nombreMes)}</div><div class="v">${esc(pesos(total))}</div><div class="d">${lista.length} gasto${lista.length === 1 ? '' : 's'}</div></div>
      <div class="kpi"><div class="l">Pagado en efectivo</div><div class="v">${esc(pesos(efectivo))}</div><div class="d">Transferencia / MP: ${esc(pesos(total - efectivo))}</div></div>`;
    if (!rep) {
      const fact = resumen(enRango(r)).total;
      const neto = fact - total;
      kpis += `<div class="kpi"><div class="l">Facturado en ${esc(MESES[r.desde.getMonth()])}</div><div class="v">${esc(pesos(fact))}</div><div class="d">Envíos del mes</div></div>
        <div class="kpi ${neto < 0 ? 'negativo' : 'positivo'}"><div class="l">Ganancia real</div><div class="v">${esc(pesos(neto))}</div><div class="d">Facturado − gastos${fact ? ` · ${Math.round((neto / fact) * 100)}%` : ''}</div></div>`;
    }
    $('#gasKpis').innerHTML = kpis;
    if (!gastosCargados) {
      $('#gasLista').innerHTML = `<tr class="empty"><td colspan="7">${navigator.onLine ? 'Cargando gastos…' : 'Los gastos necesitan internet.'}</td></tr>`;
      $('#gasCategorias').innerHTML = ''; $('#gasPersonas').innerHTML = '';
      return;
    }

    // Por categoría, de mayor a menor
    const cats = new Map();
    lista.forEach(g => cats.set(g.categoria, (cats.get(g.categoria) || 0) + Number(g.monto)));
    const filasCat = Array.from(cats.entries()).sort((a, b) => b[1] - a[1]);
    $('#gasCategorias').innerHTML = filasCat.length ? filasCat.map(([c, m]) => `
      <div class="gas-cat"><span class="n">${esc(CATEGORIAS_GASTO[c] || c)}</span><span class="m">${esc(pesos(m))} <span class="muted small">${Math.round((m / total) * 100)}%</span></span>
        <span class="barra"><i style="width:${Math.max(2, Math.round((m / filasCat[0][1]) * 100))}%"></i></span></div>`).join('')
      : '<p class="gas-vacio">No hay gastos este mes.</p>';

    // Por persona (el repartidor ve solo sus gastos: no hace falta)
    $('#gasPersonas').closest('.card').classList.toggle('hidden', rep);
    const personas = new Map();
    lista.forEach(g => {
      const x = personas.get(g.usuario || '?') || { ef: 0, otros: 0 };
      if (g.medio_pago === 'efectivo') x.ef += Number(g.monto); else x.otros += Number(g.monto);
      personas.set(g.usuario || '?', x);
    });
    $('#gasPersonas').innerHTML = personas.size ? Array.from(personas.entries()).sort((a, b) => (b[1].ef + b[1].otros) - (a[1].ef + a[1].otros)).map(([id, x]) => `
      <tr style="cursor:default"><td><b>${esc(nombrePersona(id) || 'Sin nombre')}</b></td><td class="num">${esc(pesos(x.ef))}</td>
        <td class="num">${esc(pesos(x.otros))}</td><td class="num"><b>${esc(pesos(x.ef + x.otros))}</b></td></tr>`).join('')
      : '<tr class="empty"><td colspan="4">Sin gastos.</td></tr>';

    // Lista del mes
    const yo = usuario && usuario.id;
    $('#gasCount').textContent = `${lista.length} gasto${lista.length === 1 ? '' : 's'} · ${pesos(total)}`;
    $('#gasLista').innerHTML = lista.length ? lista.map(g => {
      const puede = (usuario && usuario.admin) || g.usuario === yo;
      return `<tr style="cursor:default">
        <td class="muted c-fecha" style="white-space:nowrap">${esc(g.fecha.split('-').reverse().join('/'))}</td>
        <td class="c-estado"><span class="badge">${esc(CATEGORIAS_GASTO[g.categoria] || g.categoria)}</span></td>
        <td class="clip c-dest">${esc(g.descripcion) || '<span class="muted">—</span>'}</td>
        <td class="c-rem">${esc(nombrePersona(g.usuario) || '—')}</td>
        <td class="c-fecha">${esc(MEDIOS[g.medio_pago] || g.medio_pago)}</td>
        <td class="num c-precio"><b>${esc(pesos(g.monto))}</b></td>
        <td class="actions">${puede ? `<button class="btn sm" data-gas-editar="${g.id}">Editar</button>` : ''}</td>
      </tr>`;
    }).join('') : '<tr class="empty"><td colspan="7">No hay gastos registrados este mes. Tocá "Registrar gasto" para cargar el primero.</td></tr>';
  }

  function abrirGasto(g) {
    gastoEditando = g || null;
    const f = $('#formGasto');
    f.reset();
    $('#gasCategoria').innerHTML = Object.entries(CATEGORIAS_GASTO).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
    $('#gasTitulo').textContent = g ? 'Editar gasto' : 'Registrar gasto';
    $('#gasBorrar').classList.toggle('hidden', !g);
    f.elements.fecha.value = g ? g.fecha : diaLocal(ahora());
    f.elements.fecha.max = diaLocal(ahora());
    f.elements.monto.value = g ? String(g.monto).replace('.', ',') : '';
    f.elements.categoria.value = g ? g.categoria : (esRepartidor() ? 'combustible' : 'combustible');
    f.elements.descripcion.value = g ? g.descripcion : '';
    f.elements.medio_pago.value = g ? g.medio_pago : 'efectivo';
    abrirModal('modalGasto');
    setTimeout(() => f.elements.monto.focus(), 60);
  }

  $('#btnNuevoGasto').addEventListener('click', () => {
    if (!navigator.onLine) { toast('Para cargar gastos hace falta internet', 'err'); return; }
    abrirGasto(null);
  });
  $('#gasMes').addEventListener('change', renderGastos);
  $('#gasEsteMes').addEventListener('click', () => { $('#gasMes').value = diaLocal(ahora()).slice(0, 7); renderGastos(); });
  $('#gasLista').addEventListener('click', (e) => {
    const b = e.target.closest('[data-gas-editar]');
    if (b) abrirGasto(cache.gastos.find(g => g.id === Number(b.dataset.gasEditar)));
  });

  $('#formGasto').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const monto = Number(String(f.elements.monto.value).replace(/\./g, '').replace(',', '.'));
    if (!(monto > 0)) { toast('Escribí un monto válido (ej: 15000)', 'err'); f.elements.monto.focus(); return; }
    const datos = { fecha: f.elements.fecha.value, categoria: f.elements.categoria.value, descripcion: f.elements.descripcion.value.trim(), monto, medio_pago: f.elements.medio_pago.value };
    const btn = $('button[type="submit"]', f);
    btn.disabled = true;
    try {
      if (gastoEditando) await api.put(api.ruta('/gastos/{}', gastoEditando.id), datos);
      else await api.post('/gastos', datos);
      cerrarModal('modalGasto');
      toast(gastoEditando ? 'Gasto actualizado' : `Gasto registrado: ${pesos(monto)}`);
      await cargarGastos();
    } catch (err) {
      toast(errMsg(err), 'err');
    } finally {
      btn.disabled = false;
    }
  });

  $('#gasBorrar').addEventListener('click', async () => {
    const g = gastoEditando;
    if (!g || !(await confirmar('Borrar gasto', `¿Borrar el gasto de ${pesos(g.monto)} (${CATEGORIAS_GASTO[g.categoria] || g.categoria})?`, 'Borrar'))) return;
    try {
      await api.del(api.ruta('/gastos/{}', g.id));
      cerrarModal('modalGasto');
      toast('Gasto borrado');
      await cargarGastos();
    } catch (err) {
      toast(errMsg(err), 'err');
    }
  });

  // =========================================================
  // EDITOR DE TARIFA (Datos → Tarifa): precio por peso + zonas de destino
  // =========================================================
  let zonasEd = null; // copia editable de las zonas: [{ id, nombre, nueva }] + borradas

  function renderTarifas() {
    const cont = $('#tarifasEditor');
    const pie = $('#cardTarifas .tarifas-pie');
    if (!cache.tarifaEditable) {
      cont.innerHTML = `<p class="muted pad-s">Tarifa actual: <b>${esc(reglaTarifa())}</b>.<br>
        Para poder cambiarla desde acá, importá de nuevo <b>sql/mysql/perico_express.sql</b>.</p>`;
      pie.classList.add('hidden');
      return;
    }
    if (!usuario || !usuario.admin) {
      // Solo un administrador cambia la tarifa y las zonas (la API también lo controla)
      cont.innerHTML = `<p class="muted pad-s">Tarifa actual: <b>${esc(reglaTarifa())}</b>.<br>
        Destinos: ${esc((cache.zonas || []).map(z => z.nombre).join(' · ') || '—')}.<br>Solo un administrador puede cambiarlos.</p>`;
      pie.classList.add('hidden');
      return;
    }
    pie.classList.remove('hidden');
    if (!zonasEd || !zonasEd.sucio) {
      zonasEd = { lista: cache.zonas.map(z => ({ id: z.id, nombre: z.nombre })), borradas: [], sucio: false };
    }
    const t = cache.tarifa;
    cont.innerHTML = `
      <div class="tarifa-form">
        <label>Precio hasta
          <span class="tarifa-par"><input id="tarKg" inputmode="decimal" value="${esc(String(t.kg_incluidos).replace('.', ','))}"> kg</span>
        </label>
        <label>Cuesta
          <input id="tarBase" inputmode="decimal" value="${esc(precioTexto(t.precio_base))}">
        </label>
        <label>Cada kg extra
          <input id="tarExtra" inputmode="decimal" value="${esc(precioTexto(t.precio_kg_extra))}">
        </label>
      </div>
      <p class="muted small pad-s tarifa-ej" id="tarEjemplos"></p>
      <div class="zonas-ed">
        <b>Zonas de destino</b> <span class="muted small">(es un dato del envío; no cambia el precio)</span>
        <ul id="zonasLista">${zonasEd.lista.map((z, i) => `<li>
          <input class="tar-zona" data-zi="${i}" value="${esc(z.nombre)}" aria-label="Nombre de la zona">
          <button class="tar-x" data-borrar-zona="${i}" title="Quitar esta zona" aria-label="Quitar zona">×</button></li>`).join('')}</ul>
      </div>`;
    actualizarEjemplos();
  }

  // Ejemplos en vivo con los valores que se están escribiendo
  function leerTarifaForm() {
    return {
      kg_incluidos: pesoNum(($('#tarKg').value || '').replace(',', '.')),
      precio_base: precioNum($('#tarBase').value),
      precio_kg_extra: precioNum($('#tarExtra').value)
    };
  }
  function actualizarEjemplos() {
    const v = leerTarifaForm();
    const el = $('#tarEjemplos');
    if (!el) return;
    if (v.kg_incluidos == null || v.precio_base == null || v.precio_kg_extra == null) { el.textContent = 'Completá los tres valores.'; return; }
    const calc = (kg) => v.precio_base + Math.max(0, Math.ceil(Math.round((kg - v.kg_incluidos) * 1000) / 1000)) * v.precio_kg_extra;
    const kgs = [v.kg_incluidos / 2, v.kg_incluidos, v.kg_incluidos + 2.3, v.kg_incluidos + 10].map(k => Math.round(k * 10) / 10);
    el.innerHTML = 'Ejemplos: ' + kgs.map(k => `${esc(fmtPeso(k))} → <b>${esc(pesos(calc(k)))}</b>`).join(' · ') +
      '<br>Los kilos de más se cuentan por kg o fracción.';
  }

  $('#tarifasEditor').addEventListener('input', (e) => {
    const el = e.target;
    if (el.id === 'tarKg' || el.id === 'tarBase' || el.id === 'tarExtra') { actualizarEjemplos(); return; }
    if (el.classList.contains('tar-zona') && zonasEd) { zonasEd.lista[el.dataset.zi].nombre = el.value; zonasEd.sucio = true; }
  });
  $('#tarifasEditor').addEventListener('focusout', (e) => {
    if (e.target.id === 'tarBase' || e.target.id === 'tarExtra') e.target.value = precioTexto(precioNum(e.target.value));
  });
  $('#tarifasEditor').addEventListener('click', (e) => {
    const bz = e.target.closest('[data-borrar-zona]');
    if (!bz || !zonasEd) return;
    const [z] = zonasEd.lista.splice(Number(bz.dataset.borrarZona), 1);
    if (!z.nueva) zonasEd.borradas.push(z.id);
    zonasEd.sucio = true;
    renderTarifas();
  });
  $('#tarAgregarZona').addEventListener('click', () => {
    if (!zonasEd) return;
    zonasEd.lista.push({ id: 'nueva_' + Date.now(), nombre: '', nueva: true });
    zonasEd.sucio = true;
    renderTarifas();
    const inputs = $$('#zonasLista .tar-zona');
    if (inputs.length) inputs[inputs.length - 1].focus();
  });

  const slug = (txt) => (txt || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'zona';

  $('#tarGuardar').addEventListener('click', async (ev) => {
    const v = leerTarifaForm();
    if (v.kg_incluidos == null || !(v.kg_incluidos > 0)) { toast('Los kg incluidos tienen que ser mayores a 0', 'warn'); return; }
    if (v.precio_base == null || v.precio_kg_extra == null) { toast('Completá el precio base y el precio por kg extra', 'warn'); return; }
    if (zonasEd && zonasEd.lista.some(z => !z.nombre.trim())) { toast('Hay una zona sin nombre', 'warn'); return; }
    const btn = ev.currentTarget;
    btn.disabled = true;
    try {
      // Tarifa por peso
      const tarifa = await api.put('/tarifa', v);
      let zonas = cache.zonas;
      // Zonas de destino
      if (zonasEd && zonasEd.sucio) {
        const usados = new Set(zonasEd.lista.filter(z => !z.nueva).map(z => z.id));
        const filas = zonasEd.lista.map((z, i) => {
          let id = z.id;
          if (z.nueva) { let k = 2; id = slug(z.nombre); const base = id; while (usados.has(id)) id = base + '_' + k++; usados.add(id); }
          return { id, nombre: z.nombre.trim(), orden: i + 1 };
        });
        zonas = await api.put('/zonas', { zonas: filas, borrar: zonasEd.borradas });
      }
      cargarTarifasEnCache({ zonas, tarifa });
      zonasEd = null;
      renderTarifas();
      toast('Tarifa guardada: ' + reglaTarifa());
    } catch (err) {
      toast(errMsg(err), 'err');
    } finally {
      btn.disabled = false;
    }
  });

  // =========================================================
  // USUARIOS DEL PERSONAL (solo administradores)
  // Alta, cambio de contraseña, depósito o rol, y desactivar (el historial se conserva).
  // =========================================================
  let usuariosLista = [];
  let usuarioEditando = null;
  const lugarUsuario = (u) => (u.rol === 'repartidor' ? 'Repartidor' : (nomDep(u.deposito) ? 'Depósito ' + nomDep(u.deposito) : 'Sin depósito'));

  async function cargarUsuarios() {
    if (!usuario || !usuario.admin) return;
    const tb = $('#tablaUsuarios tbody');
    try {
      usuariosLista = await api.get('/usuarios');
    } catch (e) {
      tb.innerHTML = `<tr class="empty"><td colspan="5">${esc(errMsg(e))}</td></tr>`;
      return;
    }
    tb.innerHTML = usuariosLista.map(u => `
      <tr class="${u.activo ? '' : 'inactivo'}">
        <td class="c-nom"><b>${esc(u.nombre || '—')}</b>${u.admin ? ' <span class="muted small">· admin</span>' : ''}${u.id === usuario.id ? ' <span class="muted small">(vos)</span>' : ''}</td>
        <td class="c-mail">${esc(u.email)}</td>
        <td class="c-lugar">${esc(lugarUsuario(u))}</td>
        <td class="c-est">${u.activo ? 'Activo' : 'Desactivado'}</td>
        <td class="actions c-btns">
          <button class="btn sm" data-usr-editar="${esc(u.id)}">Editar</button>
          ${u.id === usuario.id ? '' : `<button class="btn sm ${u.activo ? 'ghost' : ''}" data-usr-activo="${esc(u.id)}">${u.activo ? 'Desactivar' : 'Activar'}</button>`}
        </td>
      </tr>`).join('') || '<tr class="empty"><td colspan="5">No hay usuarios.</td></tr>';
  }

  function abrirUsuario(u) {
    usuarioEditando = u || null;
    const f = $('#formUsuario');
    f.reset();
    $('#usrTitulo').textContent = u ? 'Editar usuario' : 'Nuevo usuario';
    $('#usrClaveLbl').textContent = u ? 'Nueva contraseña (vacío = no se cambia)' : 'Contraseña';
    f.elements.password.required = !u;
    f.elements.email.disabled = !!u;
    f.elements.admin.disabled = !!(u && u.id === usuario.id);
    $('#usrLugar').innerHTML = cache.depositos.map(d => `<option value="${esc(d.id)}">Depósito ${esc(d.nombre)}</option>`).join('') +
      `<option value="${OPCION_REPARTIDOR}">Repartidor (en la calle)</option>`;
    if (u) {
      f.elements.nombre.value = u.nombre || '';
      f.elements.email.value = u.email;
      $('#usrLugar').value = u.rol === 'repartidor' ? OPCION_REPARTIDOR : (u.deposito || '');
      f.elements.admin.checked = !!u.admin;
    }
    abrirModal('modalUsuario');
    setTimeout(() => f.elements.nombre.focus(), 50);
  }

  $('#btnNuevoUsuario').addEventListener('click', () => abrirUsuario(null));

  $('#formUsuario').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const lugar = f.elements.lugar.value;
    const repartidor = lugar === OPCION_REPARTIDOR;
    const datos = {
      nombre: f.elements.nombre.value.trim(),
      rol: repartidor ? 'repartidor' : 'deposito',
      deposito: repartidor ? null : lugar,
      admin: f.elements.admin.checked
    };
    if (f.elements.password.value) datos.password = f.elements.password.value;
    const btn = $('button[type="submit"]', f);
    btn.disabled = true;
    try {
      if (usuarioEditando) await api.put(api.ruta('/usuarios/{}', usuarioEditando.id), datos);
      else await api.post('/usuarios', Object.assign(datos, { email: f.elements.email.value.trim() }));
      cerrarModal('modalUsuario');
      toast(usuarioEditando ? 'Usuario actualizado' : `Usuario creado. Pasale el email y la contraseña a ${datos.nombre}.`);
      cargarUsuarios();
    } catch (err) {
      toast(errMsg(err), 'err');
    } finally {
      btn.disabled = false;
    }
  });

  $('#tablaUsuarios').addEventListener('click', async (e) => {
    const ed = e.target.closest('[data-usr-editar]');
    if (ed) { abrirUsuario(usuariosLista.find(u => u.id === ed.dataset.usrEditar)); return; }
    const ac = e.target.closest('[data-usr-activo]');
    if (!ac) return;
    const u = usuariosLista.find(x => x.id === ac.dataset.usrActivo);
    if (!u) return;
    if (u.activo && !(await confirmar('Desactivar usuario', `¿Desactivar a ${u.nombre || u.email}? No va a poder entrar al sistema. Su historial se conserva.`, 'Desactivar'))) return;
    try {
      await api.put(api.ruta('/usuarios/{}', u.id), { activo: !u.activo });
      toast(u.activo ? 'Usuario desactivado' : 'Usuario activado');
      cargarUsuarios();
    } catch (err) {
      toast(errMsg(err), 'err');
    }
  });

  // =========================================================
  // AVISOS: notificaciones push (llegan aunque el sistema esté cerrado)
  //   depósito → pedido de retiro nuevo · repartidor → retiro asignado
  // =========================================================
  const hayWeb = () => /^https?:$/.test(location.protocol);
  const pushPosible = () => hayWeb() && !!CFG.VAPID_PUBLIC && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const esIOSNav = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const instaladaComoApp = () => (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;

  // La clave pública viene en base64 "url-safe"; el navegador la necesita en bytes
  function claveAplicacion(b64) {
    const relleno = '='.repeat((4 - (b64.length % 4)) % 4);
    const crudo = atob((b64 + relleno).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(crudo, c => c.charCodeAt(0));
  }
  const registrarSW = () => navigator.serviceWorker.register('avisos-sw.js');
  async function suscripcionActual() {
    if (!pushPosible()) return null;
    const reg = await navigator.serviceWorker.getRegistration();
    return reg ? reg.pushManager.getSubscription() : null;
  }
  async function guardarSuscripcion(sub) {
    const j = sub.toJSON();
    await api.post('/push/suscripciones', {
      endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, dispositivo: navigator.userAgent.slice(0, 200)
    });
  }

  async function actualizarTarjetaAvisos() {
    const card = $('#avisosCard');
    if (!card || !usuario) return;
    const btn = $('#btnAvisos');
    const txt = $('#avisosTexto');
    const titulo = $('#avisosTitulo');
    const cuando = esRepartidor() ? 'cuando te asignen un retiro' : 'cuando un cliente pida un retiro';
    card.classList.remove('activo');
    titulo.textContent = 'Avisos en este dispositivo';
    if (!pushPosible()) {
      btn.classList.add('hidden');
      txt.textContent = !hayWeb()
        ? 'Los avisos funcionan en la página publicada (no abriendo el archivo desde la computadora).'
        : esIOSNav && !instaladaComoApp()
          ? 'En iPhone: tocá Compartir → "Agregar a pantalla de inicio", abrí el sistema desde ese ícono y activá los avisos.'
          : 'Este navegador no permite notificaciones. Probá con Chrome o Edge.';
      return;
    }
    if (Notification.permission === 'denied') {
      btn.classList.add('hidden');
      txt.textContent = 'Las notificaciones están bloqueadas. Habilitalas desde el candado que está al lado de la dirección de la página.';
      return;
    }
    const sub = await suscripcionActual().catch(() => null);
    btn.classList.remove('hidden');
    if (sub) {
      card.classList.add('activo');
      titulo.textContent = 'Avisos activados en este dispositivo';
      txt.textContent = `Te llega una notificación ${cuando}, aunque el sistema esté cerrado.`;
      btn.textContent = 'Desactivar';
      btn.classList.remove('primary');
    } else {
      txt.textContent = `Activalos para que te llegue una notificación ${cuando}, aunque el sistema esté cerrado.`;
      btn.textContent = 'Activar avisos';
      btn.classList.add('primary');
    }
  }

  $('#btnAvisos').addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    try {
      // En iPhone el permiso hay que pedirlo apenas se toca el botón (antes de cualquier otra espera)
      if (Notification.permission !== 'granted') {
        const permiso = await Notification.requestPermission();
        if (permiso !== 'granted') { toast('Sin permiso, el navegador no puede mostrar las notificaciones', 'warn'); return; }
      } else {
        const actual = await suscripcionActual();
        if (actual) {
          await api.del('/push/suscripciones', { endpoint: actual.endpoint }).catch(() => {});
          await actual.unsubscribe();
          toast('Avisos desactivados en este dispositivo');
          return;
        }
      }
      const reg = await registrarSW();
      await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: claveAplicacion(CFG.VAPID_PUBLIC) });
      try {
        await guardarSuscripcion(sub);
      } catch (err) {
        await sub.unsubscribe().catch(() => {});
        throw err;
      }
      toast('¡Listo! Los avisos van a llegar a este dispositivo');
    } catch (err) {
      toast(errMsg(err) || 'No se pudieron activar los avisos', 'err');
    } finally {
      btn.disabled = false;
      actualizarTarjetaAvisos();
    }
  });

  // Al entrar: si este dispositivo ya tenía avisos, queda a nombre de quien entró
  async function sincronizarAvisos() {
    try {
      if (pushPosible() && Notification.permission === 'granted') {
        await registrarSW();
        const sub = await suscripcionActual();
        if (sub) await guardarSuscripcion(sub);
      }
    } catch (e) { /* si falla, el botón permite activarlos de nuevo */ }
    actualizarTarjetaAvisos();
  }

  // Al cerrar sesión, el dispositivo deja de recibir los avisos de esa persona
  async function quitarAvisosDeEsteDispositivo() {
    try {
      const sub = await suscripcionActual();
      if (sub) await api.del('/push/suscripciones', { endpoint: sub.endpoint });
    } catch (e) { /* sin avisos */ }
  }

  // Si se toca una notificación con el sistema abierto, se va a Retiros
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (e) => {
      if (e.data && e.data.tipo === 'ir' && usuario) irA(e.data.vista);
    });
  }

  // ---------------------------------------------------------
  // Exportar / respaldo / importar
  // ---------------------------------------------------------
  function descargar(nombre, contenido, tipo) {
    const blob = new Blob([contenido], { type: tipo });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  const sello = () => new Date().toLocaleDateString('sv');

  $('#btnCsv').addEventListener('click', () => {
    const cols = ['Código', 'Estado', 'Depósito', 'Destinatario', 'Teléfono', 'Dirección', 'Zona', 'Remitente', 'Tel. remitente', 'Precio', 'Paga', 'Pagado', 'Medio de pago', 'Peso (kg)', 'Descripción', 'Ingreso', 'Última actualización'];
    const coma = (v) => (v == null || v === '' ? '' : String(v).replace('.', ','));
    const celda = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const filas = listaPaquetes().map(p => [
      p.codigo, (ESTADOS[p.estado] || {}).label || p.estado, nomDep(p.deposito), p.destinatario, p.telefono, p.direccion, nomZona(p.zona), p.remitente, p.remitente_telefono || '', coma(p.precio),
      p.paga === 'destinatario' ? 'El que recibe' : 'El que manda', p.pagado ? 'Sí' : 'No', MEDIOS[p.medio_pago] || '', coma(p.peso), p.descripcion, fmtFecha(p.creado), fmtFecha(p.actualizado)
    ].map(celda).join(';'));
    descargar(`perico-express-paquetes-${sello()}.csv`, '﻿' + [cols.map(celda).join(';')].concat(filas).join('\r\n'), 'text/csv;charset=utf-8');
  });

  $('#btnBackup').addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    try {
      const [paqs, movs] = await Promise.all([traerTodos('paquetes', 'codigo'), traerTodos('movimientos', 'id')]);
      const salida = { version: 2, generado: ahora(), paquetes: {} };
      paqs.forEach(p => (salida.paquetes[p.codigo] = Object.assign({}, p, { historial: [] })));
      movs.forEach(m => {
        const p = salida.paquetes[m.codigo];
        if (p) p.historial.push({ fecha: m.fecha, tipo: m.tipo, estado: m.estado, nota: m.nota, deposito: m.deposito || null, usuario_email: m.usuario_email, usuario_nombre: quien(m) });
      });
      descargar(`perico-express-respaldo-${sello()}.json`, JSON.stringify(salida, null, 2), 'application/json');
    } catch (e) {
      toast(errMsg(e), 'err');
    } finally {
      btn.disabled = false;
    }
  });

  // Agrega a la base los paquetes que no existan (no modifica los existentes)
  async function importar(paquetesObj) {
    const lista = Object.values(paquetesObj || {})
      .filter(p => p && clave(p.codigo))
      .map(p => Object.assign({}, p, { codigo: clave(p.codigo) }));
    const r = await api.post('/importar', { paquetes: lista });
    await recargar();
    return { total: r.total, nuevos: r.nuevos };
  }

  $('#fileRestore').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    let d;
    try {
      d = JSON.parse(await f.text());
      if (!d || typeof d.paquetes !== 'object') throw new Error('formato');
    } catch (err) {
      toast('El archivo no es un respaldo válido', 'err');
      return;
    }
    const n = Object.keys(d.paquetes).length;
    if (!(await confirmar('Importar respaldo', `El respaldo tiene ${n} paquetes. Se agregarán a la base los que no existan todavía. ¿Continuar?`, 'Importar'))) return;
    try {
      const r = await importar(d.paquetes);
      toast(`Importación lista: ${r.nuevos} paquetes nuevos (${r.total - r.nuevos} ya existían)`);
    } catch (err) {
      toast(errMsg(err), 'err');
    }
  });

  // ---------- Datos de la versión anterior (guardados solo en el navegador) ----------
  function datosLocales() {
    try {
      const d = JSON.parse(localStorage.getItem(LEGACY_KEY) || 'null');
      return d && d.paquetes && Object.keys(d.paquetes).length ? d : null;
    } catch (e) { return null; }
  }

  function revisarDatosLocales() {
    const d = datosLocales();
    $('#cardMigrar').classList.toggle('hidden', !d);
    if (d) {
      const n = Object.keys(d.paquetes).length;
      $('#migrarTexto').textContent = `Hay ${n} paquete${n === 1 ? '' : 's'} guardado${n === 1 ? '' : 's'} solo en esta computadora (versión anterior del sistema). Subilos para que se compartan con la otra computadora.`;
      toast(`Hay ${n} paquetes de la versión anterior para subir. Mirá la sección Datos.`, 'warn');
    }
  }

  $('#btnMigrar').addEventListener('click', async (ev) => {
    const d = datosLocales();
    if (!d) return;
    const btn = ev.currentTarget;
    btn.disabled = true;
    try {
      const r = await importar(d.paquetes);
      try {
        localStorage.setItem(LEGACY_KEY + '_subido_' + sello(), JSON.stringify(d));
        localStorage.removeItem(LEGACY_KEY);
      } catch (e) {}
      revisarDatosLocales();
      toast(`Se subieron ${r.nuevos} paquetes a la base de datos`);
    } catch (err) {
      toast(errMsg(err), 'err');
    } finally {
      btn.disabled = false;
    }
  });

  // ---------------------------------------------------------
  // Inicio
  // ---------------------------------------------------------
  render();
  arrancar();
})();
