/* =========================================================
   Perico Express — Seguimiento público de un paquete por su código.
   No muestra nombres, direcciones ni teléfonos: solo el estado y por dónde pasó.
   ========================================================= */
(function () {
  'use strict';

  const CFG = window.PERICO_CONFIG || {};
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const fmtFecha = (iso) => new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

  const ESTADOS = {
    deposito:  { titulo: 'En nuestro depósito', texto: 'Tu paquete está en un depósito de Perico Express.' },
    transito:  { titulo: 'En viaje', texto: 'Tu paquete está viajando.' },
    reparto:   { titulo: 'Salió a reparto', texto: 'Un repartidor lo está llevando. ¡Hoy llega!' },
    entregado: { titulo: 'Entregado', texto: 'El paquete ya fue entregado.' },
    devuelto:  { titulo: 'Devuelto', texto: 'El paquete fue devuelto al remitente.' },
    retenido:  { titulo: 'Con una demora', texto: 'Tuvimos un inconveniente con la entrega. Escribinos y lo coordinamos.' }
  };
  const PASOS = [
    { clave: 'recibido', nombre: 'Recibido', estados: ['deposito', 'transito', 'reparto', 'entregado', 'retenido'] },
    { clave: 'viaje', nombre: 'En viaje', estados: ['transito', 'reparto', 'entregado'] },
    { clave: 'reparto', nombre: 'En reparto', estados: ['reparto', 'entregado'] },
    { clave: 'entregado', nombre: 'Entregado', estados: ['entregado'] }
  ];

  // API REST en PHP (js/api.js), ruta pública: no hace falta iniciar sesión
  const sb = window.api || null;

  function mostrar(html) {
    const r = $('#resultado');
    r.innerHTML = html;
    r.classList.remove('hidden');
  }

  async function buscar(codigo) {
    codigo = (codigo || '').trim().toUpperCase();
    if (!codigo) return;
    $('#inputCodigo').value = codigo;
    // La dirección queda con el código, para poder compartirla (si el navegador no lo permite, se sigue igual)
    try { history.replaceState(null, '', location.pathname + '?c=' + encodeURIComponent(codigo)); } catch (e) { /* sin cambios */ }
    // R-000012 es el número del PEDIDO de retiro, no de un paquete: se explica dónde ver el código PE…
    if (/^R-?\d+$/.test(codigo)) {
      mostrar(`<p class="s-error"><b>${esc(codigo)}</b> es el número de tu <b>pedido de retiro</b>, no el código de un paquete.</p>
        <p class="muted">Cuando el repartidor retire tu paquete, le asignamos un código que empieza con <b>PE</b> (por ejemplo PE0000123).
        Lo ves en <a href="../retiro/">Mis pedidos</a>, desde el mismo celular con el que hiciste el pedido.</p>`);
      return;
    }
    if (!sb) { mostrar('<p class="s-error">No se pudo conectar con Perico Express. Revisá tu conexión y recargá la página.</p>'); return; }
    mostrar('<p class="muted">Buscando…</p>');
    try {
      const data = await sb.get(sb.ruta('/publico/seguimiento/{}', codigo), { publico: true });
      if (!data) { mostrar(`<p class="s-error">No encontramos el paquete <b>${esc(codigo)}</b>. Revisá que el código esté bien escrito.</p>`); return; }
      dibujar(data);
    } catch (e) {
      const m = (e && e.message) || '';
      mostrar(`<p class="s-error">${/fetch|network/i.test(m) ? 'No hay conexión a internet. Probá de nuevo.' : 'No pudimos consultar el paquete en este momento. Probá en unos minutos.'}</p>`);
    }
  }

  function dibujar(p) {
    const est = ESTADOS[p.estado] || { titulo: p.estado, texto: '' };
    const eventos = (p.eventos || []).slice().reverse();
    const lugar = p.estado === 'deposito' && p.deposito ? ` (${p.deposito})` : '';
    mostrar(`
      <div class="s-top">
        <span class="mono s-codigo">${esc(p.codigo)}</span>
        <span class="s-chip s-${esc(p.estado)}">${esc(est.titulo)}</span>
      </div>
      <p class="s-texto">${esc(est.texto)}${esc(lugar)}</p>
      ${p.estado !== 'devuelto' ? `<ol class="r-pasos s-pasos">${PASOS.map(s => `<li class="${s.estados.includes(p.estado) ? 'hecho' : ''}">${esc(s.nombre)}</li>`).join('')}</ol>` : ''}
      <dl class="s-datos">
        ${p.destino ? `<dt>Destino</dt><dd>${esc(p.destino)}</dd>` : ''}
        <dt>Ingresó</dt><dd>${esc(fmtFecha(p.creado))}</dd>
        ${p.entregado ? `<dt>Entregado</dt><dd>${esc(fmtFecha(p.entregado))}</dd>` : `<dt>Última novedad</dt><dd>${esc(fmtFecha(p.actualizado))}</dd>`}
      </dl>
      ${eventos.length ? `<h2 class="s-sub">Recorrido</h2>
      <ul class="s-eventos">${eventos.map(ev => `<li>
        <span><b>${esc((ESTADOS[ev.estado] || { titulo: ev.estado }).titulo)}</b>${ev.deposito ? ` · Depósito ${esc(ev.deposito)}` : ''}</span>
        <span class="muted">${esc(fmtFecha(ev.fecha))}</span></li>`).join('')}</ul>` : ''}`);
  }

  $('#formBuscar').addEventListener('submit', (e) => {
    e.preventDefault();
    buscar($('#inputCodigo').value);
  });

  const delLink = new URLSearchParams(location.search).get('c');
  if (delLink) buscar(delLink);
  else $('#inputCodigo').focus();
})();
