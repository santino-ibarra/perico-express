// =========================================================
// Perico Express — Teléfono con formato de Argentina
// Convierte un <input name="telefono"> en dos casillas: código de área (370) + número.
// Regla argentina: código de área (sin el 0) + número (sin el 15) = 10 cifras.
//   370 + 7 cifras · 11 + 8 cifras · 3718 + 6 cifras
// El campo original queda oculto con el valor "370 4123456" (así el resto del sistema no cambia).
// =========================================================
(function () {
  const AREA_DEFECTO = '370';
  // Códigos de área de 4 cifras de la provincia de Formosa (para separar bien números ya cargados)
  const AREAS_4 = ['3711', '3715', '3716', '3718'];
  const soloNumeros = (t) => String(t || '').replace(/\D/g, '');

  function largoArea(d) {
    if (d.startsWith('11')) return 2;
    if (d.startsWith(AREA_DEFECTO)) return AREA_DEFECTO.length;
    if (AREAS_4.some(a => d.startsWith(a))) return 4;
    return 3;
  }

  // Cifras sin +54, sin 9, sin 0 adelante y sin el 15 después del código de área
  function limpiar(texto) {
    let d = soloNumeros(texto);
    if (d.startsWith('00')) d = d.slice(2);
    if (d.startsWith('54') && d.length > 10) d = d.slice(2);
    if (d.startsWith('9') && d.length === 11) d = d.slice(1);
    if (d.startsWith('0')) d = d.slice(1);
    if (d.length === 12) {
      for (const a of [2, 3, 4]) if (d.substr(a, 2) === '15') { d = d.slice(0, a) + d.slice(a + 2); break; }
    }
    return d;
  }

  // "370 4123456" → { area: '370', num: '4123456' }
  function separar(texto) {
    const t = String(texto || '').trim();
    const m = /^(\d{2,4})\s+(\d{6,8})$/.exec(t);
    if (m) return { area: m[1], num: m[2] };
    const d = limpiar(t);
    if (!d) return { area: AREA_DEFECTO, num: '' };
    if (d.length === 10) { const a = largoArea(d); return { area: d.slice(0, a), num: d.slice(a) }; }
    if (d.length <= 8) return { area: AREA_DEFECTO, num: d };
    return { area: '', num: d };
  }

  const grupos = new WeakMap();

  function armar(oculto, opciones) {
    if (grupos.has(oculto)) return;
    const requerido = !!(opciones && opciones.requerido);
    const caja = document.createElement('span');
    caja.className = 'tel-ar';
    caja.innerHTML =
      '<span class="tel-ar-campos">' +
        '<input class="tel-area" type="text" inputmode="numeric" maxlength="4" placeholder="370" aria-label="Código de área (sin el 0)" title="Código de área, sin el 0" autocomplete="tel-area-code">' +
        '<input class="tel-num" type="text" inputmode="numeric" maxlength="10" placeholder="4123456" aria-label="Número (sin el 15)" title="Número, sin el 15" autocomplete="tel-local">' +
      '</span>' +
      '<small class="tel-ayuda"></small>';
    oculto.type = 'hidden';
    oculto.removeAttribute('maxlength');
    oculto.removeAttribute('placeholder');
    oculto.insertAdjacentElement('afterend', caja);
    const area = caja.querySelector('.tel-area');
    const num = caja.querySelector('.tel-num');
    const ayuda = caja.querySelector('.tel-ayuda');
    const g = { oculto, area, num, ayuda, caja, requerido };
    grupos.set(oculto, g);

    area.addEventListener('input', () => {
      let d = soloNumeros(area.value);
      // Si pegaron el número completo en el código de área, se reparte entre las dos casillas
      if (d.length > 4) { const s = separar(area.value); area.value = s.area; num.value = s.num; actualizar(g); num.focus(); return; }
      d = d.replace(/^0+/, '');
      if (area.value !== d) area.value = d;
      actualizar(g);
      if (d.length === 3 && d === AREA_DEFECTO && document.activeElement === area) num.focus();
    });
    num.addEventListener('input', () => {
      let d = soloNumeros(num.value);
      const largo = 10 - (area.value.length || 3);
      // Pegaron o autocompletaron el número entero (+54 9 370 412-3456): se separa solo
      if (d.length > largo + 2) {
        const s = separar(num.value);
        if (s.area) { area.value = s.area; d = s.num; } else d = d.slice(0, largo);
      }
      // "15" adelante: no va
      if (d.startsWith('15') && d.length > largo) d = d.slice(2);
      if (num.value !== d) num.value = d;
      actualizar(g);
    });
    num.addEventListener('blur', () => mostrarAyuda(g, true));
    area.addEventListener('blur', () => mostrarAyuda(g, !!num.value));
    refrescar(oculto);
  }

  function error(g) {
    const a = g.area.value, n = g.num.value;
    if (!n) return g.requerido ? 'Ingresá el número de teléfono.' : '';
    if (a.length < 2) return 'Completá el código de área, sin el 0 (por ejemplo 370).';
    const largo = 10 - a.length;
    if (n.length !== largo) return `Con el código ${a}, el número tiene que tener ${largo} cifras (sin el 15). ${n.length < largo ? 'Faltan' : 'Sobran'} ${Math.abs(largo - n.length)}.`;
    return '';
  }

  function mostrarAyuda(g, conError) {
    const e = error(g);
    const visible = conError && !!e;
    g.ayuda.textContent = visible ? e : '';
    g.caja.classList.toggle('mal', visible);
  }

  function actualizar(g) {
    const a = g.area.value, n = g.num.value;
    g.num.maxLength = 10 - (a.length || 3) + 2; // deja escribir el 15 para sacarlo solo
    g.oculto.value = n ? (a ? a + ' ' + n : n) : '';
    const e = error(g);
    g.num.setCustomValidity(e);
    // Mientras escribe solo se avisa cuando ya está bien o cuando sobran cifras
    if (!e) mostrarAyuda(g, false);
    else if (g.caja.classList.contains('mal') || (n.length > 10 - (a.length || 3))) mostrarAyuda(g, true);
  }

  // Después de cargar un valor en el campo oculto (por ejemplo, al editar un paquete)
  function refrescar(oculto) {
    const g = grupos.get(oculto);
    if (!g) return;
    const s = separar(oculto.value);
    g.area.value = s.area;
    g.num.value = s.num;
    actualizar(g);
    mostrarAyuda(g, false);
  }

  // Devuelve el mensaje de error (vacío si está bien) y lo muestra debajo del campo
  function validar(oculto) {
    const g = grupos.get(oculto);
    if (!g) return '';
    actualizar(g);
    mostrarAyuda(g, true);
    return error(g);
  }

  function enfocar(oculto) {
    const g = grupos.get(oculto);
    if (!g) return;
    (g.area.value.length < 2 ? g.area : g.num).focus();
  }

  window.TelefonoAR = { armar, refrescar, validar, enfocar, separar };
})();
