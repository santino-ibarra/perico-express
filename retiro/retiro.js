/* =========================================================
   Perico Express — Página para clientes: pedir un retiro a domicilio
   Sin cuenta: el cliente solo puede pedir, consultar sus pedidos
   (con el código secreto que queda guardado en su celular) y cancelarlos.
   ========================================================= */
(function () {
  'use strict';

  const CFG = window.PERICO_CONFIG || {};
  // ¿Está corriendo como app instalada (Android / iPhone, con Capacitor) o en el navegador?
  const esApp = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  const plugin = (nombre) => (esApp && window.Capacitor.Plugins && window.Capacitor.Plugins[nombre]) || null;
  if (esApp) document.documentElement.classList.add('app-nativa');
  const CLAVE_PEDIDOS = 'perico_mis_retiros';      // códigos secretos de los pedidos de este celular
  const CLAVE_DATOS = 'perico_retiro_datos';       // nombre y teléfono, para no volver a escribirlos
  const CENTRO_INICIAL = [-26.1849, -58.1731];     // Formosa capital
  const $ = (s, c) => (c || document).querySelector(s);
  const $$ = (s, c) => Array.from((c || document).querySelectorAll(s));

  // Cartel para descargar la app: no se muestra dentro de la app ni en iPhone/iPad (el .apk es solo para Android)
  const esIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!esApp && !esIOS) {
    $('#bannerApp').classList.remove('hidden');
    $('#bannerApp').addEventListener('click', () => $('#ayudaApp').classList.remove('hidden'));
  }

  const ESTADOS_RETIRO = {
    pendiente: { label: 'Recibido', texto: 'Recibimos tu pedido. En breve le asignamos un repartidor.' },
    asignado:  { label: 'En camino', texto: 'Ya tiene repartidor asignado: vamos a pasar a buscarlo.' },
    retirado:  { label: 'Retirado', texto: 'Ya retiramos tu paquete.' },
    cancelado: { label: 'Cancelado', texto: 'Este pedido fue cancelado.' }
  };
  const ESTADOS_PAQUETE = {
    deposito: 'En depósito', transito: 'En camino al depósito', reparto: 'Salió a entregar',
    entregado: 'Entregado', devuelto: 'Devuelto', retenido: 'Con una demora'
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  const fmtFecha = (iso) => new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

  function toast(msg, tipo) {
    const el = document.createElement('div');
    el.className = 'toast ' + (tipo || '');
    el.textContent = msg;
    $('#toasts').appendChild(el);
    setTimeout(() => el.remove(), tipo === 'err' ? 6000 : 3500);
  }

  function leer(clave, porDefecto) {
    try { const v = JSON.parse(localStorage.getItem(clave)); return v == null ? porDefecto : v; } catch (e) { return porDefecto; }
  }
  function guardar(clave, valor) {
    try { localStorage.setItem(clave, JSON.stringify(valor)); } catch (e) { /* sin almacenamiento */ }
  }

  // ---------- Tema ----------
  $('#btnTema').addEventListener('click', () => {
    const nuevo = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', nuevo);
    try { localStorage.setItem('perico_tema', nuevo); } catch (e) {}
  });

  // ---------- Conexión ----------
  // API REST en PHP (js/api.js). El cliente nunca inicia sesión: usa solo las rutas /publico/...
  const sb = window.api || null;
  const pub = { publico: true };

  function mensajeError(e) {
    const m = (e && (e.message || e.toString())) || 'Error desconocido';
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'No hay conexión a internet. Revisá tu conexión y probá de nuevo.';
    if (e && e.status === 404) return 'El servicio de retiros todavía no está habilitado. Probá más tarde.';
    return m;
  }

  // ---------- Mapa ----------
  let mapa = null, pin = null;
  const ubic = { lat: null, lng: null };

  function iniciarMapa() {
    if (typeof L === 'undefined') {
      $('#mapa').innerHTML = '<p class="r-ayuda">No se pudo cargar el mapa. Escribí bien la dirección y las referencias.</p>';
      return;
    }
    mapa = L.map('mapa', { zoomControl: true, attributionControl: true }).setView(CENTRO_INICIAL, 13);
    // OpenStreetMap exige saber desde qué sitio se pide el mapa (por eso se manda la dirección del sitio)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, referrerPolicy: 'strict-origin-when-cross-origin', attribution: '&copy; OpenStreetMap'
    }).addTo(mapa);
    mapa.on('click', (e) => ponerPin(e.latlng.lat, e.latlng.lng, true));
  }

  function ponerPin(lat, lng, buscarDireccion) {
    ubic.lat = +lat.toFixed(6);
    ubic.lng = +lng.toFixed(6);
    if (!mapa) return;
    if (!pin) {
      pin = L.marker([lat, lng], { draggable: true, autoPan: true }).addTo(mapa);
      pin.on('dragend', () => { const p = pin.getLatLng(); ponerPin(p.lat, p.lng, true); });
    } else {
      pin.setLatLng([lat, lng]);
    }
    $('#mapaAyuda').textContent = '✓ Ubicación marcada. Si no es exacta, arrastrá el pin.';
    $('#mapaAyuda').classList.add('ok');
    if (buscarDireccion) completarDireccion(lat, lng);
  }

  // Completa la dirección a partir del punto del mapa (solo si el cliente todavía no la escribió)
  let dirAutomatica = '';
  async function completarDireccion(lat, lng) {
    const campo = $('#formRetiro').elements.direccion;
    if (campo.value && campo.value !== dirAutomatica) return;
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&accept-language=es&zoom=18`);
      if (!r.ok) return;
      const d = await r.json();
      const a = d.address || {};
      const calle = [a.road || a.pedestrian || a.footway, a.house_number].filter(Boolean).join(' ');
      const lugar = a.city || a.town || a.village || a.suburb || '';
      const texto = [calle, lugar].filter(Boolean).join(', ');
      if (texto && (!campo.value || campo.value === dirAutomatica)) {
        campo.value = texto;
        dirAutomatica = texto;
      }
    } catch (e) { /* si falla, el cliente la escribe */ }
  }

  // Ubicación: en la app usa el GPS nativo del celular (plugin de Capacitor); en la web, el del navegador
  function obtenerUbicacion() {
    const Geo = plugin('Geolocation');
    if (Geo) {
      return Geo.checkPermissions()
        .then(p => (p.location === 'granted' ? p : Geo.requestPermissions({ permissions: ['location'] })))
        .then(p => {
          if (p.location !== 'granted') { const e = new Error('sin permiso'); e.code = 1; throw e; }
          return Geo.getCurrentPosition({ enableHighAccuracy: true, timeout: 30000, maximumAge: 30000 });
        });
    }
    if (!navigator.geolocation) return Promise.reject(Object.assign(new Error('no disponible'), { code: 2 }));
    return new Promise((ok, mal) => navigator.geolocation.getCurrentPosition(ok, mal,
      { enableHighAccuracy: true, timeout: 30000, maximumAge: 30000 }));
  }

  $('#btnUbicacion').addEventListener('click', () => {
    const btn = $('#btnUbicacion');
    btn.disabled = true;
    btn.lastChild.textContent = ' Buscando tu ubicación…';
    obtenerUbicacion().then((pos) => {
      const { latitude, longitude } = pos.coords;
      ponerPin(latitude, longitude, true);
      if (mapa) mapa.setView([latitude, longitude], 17);
    }).catch((err) => {
      // En la app el plugin devuelve un mensaje en vez de código cuando el usuario no da permiso
      const sinPermiso = err && (err.code === 1 || /denied|permission/i.test(err.message || ''));
      toast(sinPermiso
        ? 'No diste permiso para ver tu ubicación. Podés marcarla tocando el mapa.'
        : 'No pudimos obtener tu ubicación. Marcala tocando el mapa.', 'warn');
    }).finally(() => {
      btn.disabled = false;
      btn.lastChild.textContent = ' Usar mi ubicación actual';
    });
  });

  // ---------- Cantidad ----------
  $$('[data-paso]').forEach(b => b.addEventListener('click', () => {
    const inp = $('#formRetiro').elements.cantidad;
    inp.value = Math.min(20, Math.max(1, (parseInt(inp.value, 10) || 1) + Number(b.dataset.paso)));
    actualizarEstimado();
  }));

  // ---------- Peso aproximado → precio estimado ----------
  // Misma regla que el sistema: hasta X kg un precio fijo; cada kg (o fracción) de más suma un monto.
  let tarifaCli = null;   // { desde, kg_incluidos, precio_kg_extra } (de /publico/tarifas)
  const kgTexto = (n) => String(n).replace('.', ',') + ' kg';
  function precioEstimado(kg) {
    const t = tarifaCli;
    if (!t || t.desde == null) return null;
    const extra = Math.max(0, Math.ceil(Math.round((kg - (t.kg_incluidos || 0)) * 1000) / 1000));
    return t.desde + extra * (t.precio_kg_extra || 0);
  }
  function actualizarEstimado() {
    const f = $('#formRetiro');
    const kg = Number(f.peso_estimado.value) || 0;
    const cant = Math.min(20, Math.max(1, parseInt(f.cantidad.value, 10) || 1));
    $('#pesoVer').textContent = kgTexto(kg);
    const uno = precioEstimado(kg);
    const el = $('#estimado');
    if (uno == null) { el.textContent = 'El precio depende del peso: te lo confirmamos al retirarlo.'; return; }
    el.innerHTML = `Precio estimado: <b>${esc(fmtPesos(uno * cant))}</b>`
      + (cant > 1 ? ` <span>(${cant} paquetes × ${esc(fmtPesos(uno))})</span>` : '')
      + `<small>Hasta ${esc(kgTexto(tarifaCli.kg_incluidos))}: ${esc(fmtPesos(tarifaCli.desde))} por paquete; cada kg de más suma ${esc(fmtPesos(tarifaCli.precio_kg_extra))}. El precio final se confirma al pesarlo.</small>`;
  }
  $('#formRetiro').elements.peso_estimado.addEventListener('input', actualizarEstimado);
  $('#formRetiro').elements.cantidad.addEventListener('input', actualizarEstimado);
  actualizarEstimado();   // mientras llega la tarifa muestra un texto general

  // ---------- Enviar pedido ----------
  const form = $('#formRetiro');
  const datosPrevios = leer(CLAVE_DATOS, {});
  if (datosPrevios.nombre) form.elements.nombre.value = datosPrevios.nombre;
  if (datosPrevios.telefono) form.elements.telefono.value = datosPrevios.telefono;
  // Teléfonos con formato argentino: código de área + número
  if (window.TelefonoAR) {
    TelefonoAR.armar(form.elements.telefono, { requerido: true });
    TelefonoAR.armar(form.elements.dest_telefono);
  }
  const telMal = (n) => (window.TelefonoAR ? TelefonoAR.validar(form.elements[n]) : '');

  function mostrarError(msg) {
    const el = $('#formError');
    el.textContent = msg;
    el.classList.toggle('hidden', !msg);
    if (msg) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    mostrarError('');
    const f = form.elements;
    const v = (n) => (f[n].value || '').trim();
    const faltan = [];
    if (v('nombre').length < 2) faltan.push(f.nombre);
    if (window.TelefonoAR ? telMal('telefono') : v('telefono').replace(/\D/g, '').length < 8) faltan.push(f.telefono);
    if (v('direccion').length < 4) faltan.push(f.direccion);
    if (v('dest_nombre').length < 2) faltan.push(f.dest_nombre);
    if (v('dest_direccion').length < 4) faltan.push(f.dest_direccion);
    if (telMal('dest_telefono')) faltan.push(f.dest_telefono);
    $$('.invalido', form).forEach(x => x.classList.remove('invalido'));
    if (faltan.length) {
      faltan.forEach(x => x.classList.add('invalido'));
      mostrarError('Revisá los campos marcados en rojo.');
      if (faltan[0].type === 'hidden' && window.TelefonoAR) TelefonoAR.enfocar(faltan[0]); else faltan[0].focus();
      return;
    }
    if (ubic.lat == null && !confirm('No marcaste tu ubicación en el mapa. Con la dirección escrita también podemos llegar. ¿Enviar el pedido igual?')) return;
    if (!sb) { mostrarError('No se pudo conectar con Perico Express. Recargá la página.'); return; }

    const btn = $('#btnEnviar');
    btn.disabled = true;
    btn.textContent = 'Enviando…';
    try {
      const data = await sb.post('/publico/retiros', {
        nombre: v('nombre'), telefono: v('telefono'),
        direccion: v('direccion'), referencias: v('referencias'),
        lat: ubic.lat, lng: ubic.lng,
        cantidad: Math.min(20, Math.max(1, parseInt(f.cantidad.value, 10) || 1)),
        peso_estimado: Number(f.peso_estimado.value) || null,
        observaciones: v('observaciones'),
        dest_nombre: v('dest_nombre'), dest_telefono: v('dest_telefono'), dest_direccion: v('dest_direccion'),
        zona: zonasCli.length ? (f.zona.value || null) : null,
        paga: f.paga && f.paga.value === 'destinatario' ? 'destinatario' : 'remitente'
      }, pub);
      const pedidos = leer(CLAVE_PEDIDOS, []);
      pedidos.unshift(data.token);
      guardar(CLAVE_PEDIDOS, pedidos.slice(0, 20));
      guardar(CLAVE_DATOS, { nombre: v('nombre'), telefono: v('telefono') });
      ultimoToken = data.token;
      $('#listoNumero').textContent = data.numero;
      $('#listoEstimado').textContent = data.precio_estimado ? `Precio estimado: ${fmtPesos(data.precio_estimado)} (se confirma al pesarlo)` : '';
      $('#listoEstimado').classList.toggle('hidden', !data.precio_estimado);
      // Se limpian los datos del envío para un próximo pedido (nombre y teléfono quedan)
      ['dest_nombre', 'dest_telefono', 'dest_direccion', 'observaciones', 'referencias'].forEach(n => { f[n].value = ''; });
      if (window.TelefonoAR) TelefonoAR.refrescar(f.dest_telefono);
      f.cantidad.value = 1;
      actualizarEstimado();
      mostrarVista('listo');
      const Haptics = plugin('Haptics');
      if (Haptics) Haptics.notification({ type: 'SUCCESS' }).catch(() => {});
      else if (navigator.vibrate) navigator.vibrate(60);
    } catch (err) {
      mostrarError(mensajeError(err));
    } finally {
      btn.disabled = false;
      btn.textContent = 'Pedir retiro';
    }
  });

  // ---------- Vistas ----------
  let ultimoToken = null;
  function mostrarVista(cual) {
    $('#vistaForm').classList.toggle('hidden', cual !== 'form');
    $('#vistaListo').classList.toggle('hidden', cual !== 'listo');
    $('#btnNuevoPedido').classList.toggle('hidden', cual === 'form');
    if (cual === 'form' && mapa) setTimeout(() => mapa.invalidateSize(), 50);
    if (cual !== 'listo') cargarPedidos();
    window.scrollTo(0, 0);
  }
  $('#btnNuevoPedido').addEventListener('click', () => mostrarVista('form'));
  $('#btnVerPedidos').addEventListener('click', () => mostrarVista('pedidos'));
  $('#btnActualizar').addEventListener('click', () => cargarPedidos(true));

  // En la app la dirección interna no sirve para compartir: se usa la página publicada (config.js → SITIO_PUBLICO)
  const baseSeguimiento = esApp
    ? (CFG.SITIO_PUBLICO ? CFG.SITIO_PUBLICO.replace(/\/?$/, '/') + 'retiro/' : '')
    : `${location.origin}${location.pathname}`;
  if (!baseSeguimiento) $('#btnCompartir').classList.add('hidden');

  $('#btnCompartir').addEventListener('click', async () => {
    const link = `${baseSeguimiento}?t=${ultimoToken}`;
    try {
      if (navigator.share) await navigator.share({ title: 'Mi pedido de retiro — Perico Express', url: link });
      else { await navigator.clipboard.writeText(link); toast('Link copiado. Guardalo para ver tu pedido desde otro celular.'); }
    } catch (e) { /* el cliente cerró el menú de compartir */ }
  });

  // ---------- Mis pedidos ----------
  async function cargarPedidos(avisar) {
    const tokens = leer(CLAVE_PEDIDOS, []);
    if (!tokens.length || !sb) { $('#misPedidos').classList.add('hidden'); return; }
    try {
      const data = await sb.post('/publico/retiros/consultar', { tokens }, pub);
      // Se olvidan los pedidos que ya no existen
      guardar(CLAVE_PEDIDOS, tokens.filter(t => data.some(p => p.token === t)));
      renderPedidos(data);
      if (avisar) toast('Pedidos actualizados');
    } catch (e) {
      if (avisar) toast(mensajeError(e), 'err');
    }
  }

  function renderPedidos(pedidos) {
    const cont = $('#listaPedidos');
    $('#misPedidos').classList.toggle('hidden', !pedidos.length);
    // Si no hay pedidos activos se muestra el formulario directamente
    const activos = pedidos.filter(p => p.estado === 'pendiente' || p.estado === 'asignado');
    cont.innerHTML = pedidos.slice(0, 10).map(p => {
      const est = ESTADOS_RETIRO[p.estado] || { label: p.estado, texto: '' };
      const texto = p.estado === 'asignado' && p.repartidor ? `${p.repartidor} va a pasar a buscarlo.` : est.texto;
      const paquetes = (p.paquetes || []).map(q =>
        `<li><a class="mono" href="${esc(linkSeguir(q.codigo))}">${esc(q.codigo)}</a> <span class="r-est-paq">${esc(ESTADOS_PAQUETE[q.estado] || q.estado)}</span>`
        + (q.precio != null ? `<span class="r-precio-paq">${q.peso != null ? esc(kgTexto(q.peso)) + ' · ' : ''}${esc(fmtPesos(q.precio))}</span>` : '') + '</li>').join('');
      const conPrecio = (p.paquetes || []).filter(q => q.precio != null);
      const final = conPrecio.reduce((t, q) => t + q.precio, 0);
      const precios = conPrecio.length
        ? `<p class="r-precios">Precio final: <b>${esc(fmtPesos(final))}</b>${conPrecio.every(q => q.pagado) ? ' · pagado' : p.paga === 'destinatario' ? ' · lo paga quien lo recibe' : ''}</p>`
        : (p.precio_estimado != null && p.estado !== 'cancelado'
          ? `<p class="r-precios">Precio estimado: <b>${esc(fmtPesos(p.precio_estimado))}</b> (≈ ${esc(kgTexto(p.peso_estimado))} c/u). Se confirma al pesarlo.</p>` : '');
      const pasos = ['pendiente', 'asignado', 'retirado'];
      const idx = pasos.indexOf(p.estado);
      return `
        <article class="card r-pedido r-${esc(p.estado)}">
          <div class="r-ped-top">
            <b class="mono">${esc(p.numero)}</b>
            <span class="r-chip">${esc(est.label)}</span>
          </div>
          ${p.estado !== 'cancelado' ? `<ol class="r-pasos">${pasos.map((s, i) => `<li class="${i <= idx ? 'hecho' : ''}">${esc(ESTADOS_RETIRO[s].label)}</li>`).join('')}</ol>` : ''}
          <p class="r-ped-txt">${esc(texto)}</p>
          <p class="r-ped-meta">Pedido el ${esc(fmtFecha(p.creado))} · ${p.cantidad} paquete${p.cantidad === 1 ? '' : 's'} para ${esc(p.dest_nombre)}</p>
          ${precios}
          ${paquetes ? `<ul class="r-paqs">${paquetes}</ul>` : (p.estado === 'pendiente' || p.estado === 'asignado'
            ? '<p class="r-ped-meta">Cuando retiremos el paquete, acá vas a ver su código de seguimiento (empieza con PE).</p>' : '')}
          ${p.estado === 'pendiente' || p.estado === 'asignado' ? `<button class="btn sm ghost r-cancelar" data-cancelar="${esc(p.token)}">Cancelar pedido</button>` : ''}
        </article>`;
    }).join('');
    if (!$('#vistaListo').classList.contains('hidden')) return;
    // Al abrir la página con pedidos en curso se muestran primero los pedidos (el formulario queda a un toque)
    const enForm = !$('#vistaForm').classList.contains('hidden');
    if (activos.length && enForm && !formElegido) {
      $('#vistaForm').classList.add('hidden');
      $('#btnNuevoPedido').classList.remove('hidden');
    }
  }

  let formElegido = false; // el cliente eligió hacer un pedido nuevo o ya empezó a escribir
  form.addEventListener('input', () => { formElegido = true; }, { once: true });
  $('#btnNuevoPedido').addEventListener('click', () => { formElegido = true; });

  $('#listaPedidos').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-cancelar]');
    if (!b) return;
    if (!confirm('¿Cancelar este pedido de retiro?')) return;
    b.disabled = true;
    try {
      const data = (await sb.post('/publico/retiros/cancelar', { token: b.dataset.cancelar }, pub)).cancelado;
      toast(data ? 'Pedido cancelado' : 'Ya no se puede cancelar: el paquete fue retirado', data ? '' : 'warn');
      cargarPedidos();
    } catch (err) {
      b.disabled = false;
      toast(mensajeError(err), 'err');
    }
  });

  // ---------- Inicio ----------
  // Link de seguimiento: ?t=CÓDIGO agrega ese pedido a "Tus pedidos"
  const delLink = new URLSearchParams(location.search).get('t');
  if (delLink && /^[0-9a-f-]{36}$/i.test(delLink)) {
    const pedidos = leer(CLAVE_PEDIDOS, []);
    if (!pedidos.includes(delLink)) { pedidos.unshift(delLink); guardar(CLAVE_PEDIDOS, pedidos.slice(0, 20)); }
    history.replaceState(null, '', location.pathname);
  }

  // ---------- Localidad de destino y precio estimado ----------
  let zonasCli = [];
  const fmtPesos = (n) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(n);
  async function cargarZonas() {
    if (!sb) return;
    try {
      const data = await sb.get('/publico/tarifas', pub);
      if (!Array.isArray(data) || !data.length) return;
      zonasCli = data;
      $('#selZonaCli').insertAdjacentHTML('beforeend', data.map(z => `<option value="${esc(z.id)}">${esc(z.nombre)}</option>`).join(''));
      $('#lblZonaCli').classList.remove('hidden');
      // El precio depende solo del peso: se muestra la regla (ej: $25.000 hasta 10 kg y $1.000 por kg extra)
      const t = data[0];
      tarifaCli = t;
      actualizarEstimado();
      const el = $('#precioEst');
      if (t.desde != null && t.kg_incluidos != null && t.precio_kg_extra != null) {
        const kg = String(t.kg_incluidos).replace('.', ',');
        el.textContent = `Precio por paquete: ${fmtPesos(t.desde)} hasta ${kg} kg, y ${fmtPesos(t.precio_kg_extra)} por cada kg de más.`;
      } else if (t.desde != null) {
        el.textContent = `Precio estimado: desde ${fmtPesos(t.desde)} por paquete (según el peso).`;
      }
      el.classList.add('hidden');   // la regla ya se muestra junto a la barra de peso (precio estimado)
    } catch (e) { /* sin tarifas: se pide igual sin localidad */ }
  }

  // ---------- Seguir un paquete ----------
  const linkSeguir = (codigo) => (esApp && CFG.SITIO_PUBLICO
    ? CFG.SITIO_PUBLICO.replace(/\/?$/, '/') + 'seguimiento/?c=' + encodeURIComponent(codigo)
    : '../seguimiento/?c=' + encodeURIComponent(codigo));
  $('#formSeguir').addEventListener('submit', (e) => {
    e.preventDefault();
    const c = (e.target.elements.codigo.value || '').trim().toUpperCase();
    if (!c) return;
    location.href = linkSeguir(c);
  });
  // En la app sin dirección pública configurada no hay página de seguimiento a la que ir
  if (esApp && !CFG.SITIO_PUBLICO) $('.r-seguir').classList.add('hidden');

  iniciarMapa();
  cargarZonas();
  cargarPedidos();
  // Mientras la página está abierta, el estado se actualiza solo cada 30 segundos
  setInterval(() => { if (document.visibilityState === 'visible') cargarPedidos(); }, 30000);

  // Instalable como app (ícono en la pantalla de inicio)
  if (!esApp && 'serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
