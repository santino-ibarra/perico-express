/* =========================================================
   Perico Express — Página de presentación (index.html)
   - Tarifa en vivo desde la API (GET api/publico/tarifas) y calculadora por peso
   - Datos de contacto desde js/config.js (EMPRESA)
   - Menú del celular, tema claro/oscuro y aviso para iPhone
   ========================================================= */
(function () {
  'use strict';
  const CFG = window.PERICO_CONFIG || {};
  const EMP = CFG.EMPRESA || {};
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pesos = (n) => '$ ' + Math.round(Number(n) || 0).toLocaleString('es-AR');   // espacio que no se corta: el $ queda junto al número

  // ---------- Tema claro / oscuro (se recuerda igual que en el sistema) ----------
  // Al cambiar, el nuevo color "barre" la pantalla con un círculo que sale del botón.
  const sinMovimiento = matchMedia('(prefers-reduced-motion: reduce)').matches;
  $('#btnTema').addEventListener('click', (ev) => {
    const raiz = document.documentElement, boton = ev.currentTarget;
    const nuevo = raiz.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    const aplicar = () => {
      raiz.setAttribute('data-theme', nuevo);
      try { localStorage.setItem('perico_tema', nuevo); } catch (e) { /* sin almacenamiento */ }
    };
    // El ícono (sol / luna) entra girando
    boton.classList.remove('girando'); void boton.offsetWidth; boton.classList.add('girando');
    if (sinMovimiento) { aplicar(); return; }
    if (!document.startViewTransition) {
      // Navegadores más viejos: los colores cambian de a poco
      raiz.classList.add('tema-suave');
      aplicar();
      setTimeout(() => raiz.classList.remove('tema-suave'), 550);
      return;
    }
    const r = boton.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const radio = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    document.startViewTransition(aplicar).ready.then(() => {
      raiz.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radio}px at ${x}px ${y}px)`] },
        { duration: 700, easing: 'cubic-bezier(.65, 0, .35, 1)', pseudoElement: '::view-transition-new(root)' }
      );
    });
  });

  // ---------- Las secciones aparecen de a poco al bajar ----------
  if (!sinMovimiento && 'IntersectionObserver' in window) {
    document.documentElement.classList.add('anim');
    const grupos = ['.seccion .etiqueta', '.seccion .titulo', '.tres > li', '.grilla > *', '.tarifas-in > *', '.app-texto > *', '.telefonos', '.contacto-in > *'];
    const obs = new IntersectionObserver((entradas) => {
      entradas.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('visible'); obs.unobserve(e.target); } });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
    grupos.forEach((sel) => document.querySelectorAll(sel).forEach((el) => {
      // En las grillas, cada tarjeta entra un poquito después que la anterior
      const orden = Array.prototype.indexOf.call(el.parentNode.children, el);
      el.style.setProperty('--retraso', Math.min(orden, 5) * 0.09 + 's');
      el.classList.add('revelar');
      obs.observe(el);
    }));
    // Sombra en la barra de arriba al bajar
    const barra = $('.barra');
    const sombra = () => barra.classList.toggle('con-sombra', scrollY > 10);
    addEventListener('scroll', sombra, { passive: true });
    sombra();
  }

  // ---------- Menú en el celular ----------
  const btnMenu = $('#btnMenu');
  btnMenu.addEventListener('click', () => {
    const abierto = document.body.classList.toggle('menu-abierto');
    btnMenu.setAttribute('aria-expanded', abierto ? 'true' : 'false');
  });
  $('#menu').addEventListener('click', (e) => {
    if (e.target.closest('a')) { document.body.classList.remove('menu-abierto'); btnMenu.setAttribute('aria-expanded', 'false'); }
  });

  // ---------- iPhone: la app es solo para Android ----------
  const esIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (esIOS) {
    $('#btnApkPortada').classList.add('hidden');
    $('#notaApk').textContent = 'En iPhone, pedí el retiro desde la web y agregala a tu pantalla de inicio.';
  }

  // ---------- Seguimiento: el código en mayúsculas y sin espacios ----------
  $('#formSeguir').addEventListener('submit', () => {
    const inp = $('#codigoSeguir');
    inp.value = inp.value.trim().toUpperCase();
  });

  // ---------- Tarifa en vivo (la misma regla que usa el sistema) ----------
  let tarifa = null;
  function calcular() {
    const el = $('#precioCalc');
    const kg = parseFloat(String($('#pesoCalc').value).replace(',', '.'));
    if (!tarifa || !(kg > 0)) { el.textContent = '—'; return; }
    // Cada kg o fracción que pase de lo incluido suma el precio por kg (12,3 kg con 10 incluidos = 3 kg extra)
    const extra = Math.max(0, Math.ceil(Math.round((kg - tarifa.kg_incluidos) * 1000) / 1000));
    el.textContent = pesos(tarifa.desde + extra * tarifa.precio_kg_extra);
  }
  $('#pesoCalc').addEventListener('input', calcular);

  if (window.api) {
    window.api.get('/publico/tarifas', { publico: true }).then((zonas) => {
      if (!Array.isArray(zonas) || !zonas.length) throw new Error('sin tarifa');
      tarifa = zonas[0];
      const kg = String(tarifa.kg_incluidos).replace('.', ',');
      $('#reglaTarifa').innerHTML = `<b>${esc(pesos(tarifa.desde))}</b> por paquete hasta ${esc(kg)} kg, y <b>${esc(pesos(tarifa.precio_kg_extra))}</b> por cada kg de más.`;
      $('#zonasTarifa').textContent = 'Llegamos a: ' + zonas.map((z) => z.nombre).join(' · ');
      calcular();
    }).catch(() => {
      $('#reglaTarifa').textContent = 'Consultanos el precio de tu envío.';
    });
  }

  // ---------- Contacto (desde js/config.js) ----------
  const items = [];
  if (EMP.telefono) items.push(`<li><span>Teléfono</span><a href="tel:${esc(String(EMP.telefono).replace(/[^\d+]/g, ''))}">${esc(EMP.telefono)}</a></li>`);
  if (EMP.email) items.push(`<li><span>Email</span><a href="mailto:${esc(EMP.email)}">${esc(EMP.email)}</a></li>`);
  if (EMP.instagram) items.push(`<li><span>Instagram</span><a href="https://instagram.com/${esc(EMP.instagram)}" target="_blank" rel="noopener">@${esc(EMP.instagram)}</a></li>`);
  if (EMP.facebook) items.push(`<li><span>Facebook</span><a href="${esc(EMP.facebook)}" target="_blank" rel="noopener">Perico Express</a></li>`);
  if (!items.length && !EMP.whatsapp) items.push('<li class="chico-texto">Pedí tu retiro desde la app o la web y te contactamos.</li>');
  $('#listaContacto').innerHTML = items.join('');
  if (EMP.whatsapp) {
    const num = '549' + String(EMP.whatsapp).replace(/\D/g, '').replace(/^0/, '');
    const btn = $('#btnWhatsapp');
    btn.href = 'https://wa.me/' + num + '?text=' + encodeURIComponent('Hola Perico Express, quería consultar por un envío.');
    btn.classList.remove('hidden');
  }
  const deps = (EMP.depositos || []).filter((d) => d && d.nombre);
  $('#listaDepositos').innerHTML = deps.map((d) => `<li><span>${esc(d.nombre)}</span>${d.direccion ? esc(d.direccion) : ''}</li>`).join('');
  if (EMP.horario) $('#horario').textContent = 'Horario: ' + EMP.horario;

  $('#anio').textContent = new Date().getFullYear();

  // Esta página no usa el modo sin internet del sistema: si quedó un service worker viejo en la raíz, se quita
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => {
      if (new URL(r.scope).pathname === new URL('./', location.href).pathname) r.unregister();
    })).catch(() => {});
  }
})();
