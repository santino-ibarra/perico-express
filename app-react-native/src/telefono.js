// Teléfono argentino: código de área (sin 0) + número (sin 15) = 10 cifras.
// Misma regla que la página web (js/telefono-ar.js) y que la API en PHP.
export const AREA_DEFECTO = '370';
const AREAS_4 = ['3711', '3715', '3716', '3718']; // interior de Formosa

export const soloNumeros = (t) => String(t || '').replace(/\D/g, '');

function largoArea(d) {
  if (d.startsWith('11')) return 2;
  if (d.startsWith(AREA_DEFECTO)) return AREA_DEFECTO.length;
  if (AREAS_4.some((a) => d.startsWith(a))) return 4;
  return 3;
}

// Quita +54, 9, 0 adelante y el 15 después del código de área
export function limpiar(texto) {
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
export function separar(texto) {
  const t = String(texto || '').trim();
  const m = /^(\d{2,4})\s+(\d{6,8})$/.exec(t);
  if (m) return { area: m[1], num: m[2] };
  const d = limpiar(t);
  if (!d) return { area: AREA_DEFECTO, num: '' };
  if (d.length === 10) { const a = largoArea(d); return { area: d.slice(0, a), num: d.slice(a) }; }
  if (d.length <= 8) return { area: AREA_DEFECTO, num: d };
  return { area: '', num: d };
}

export const largoNumero = (area) => 10 - (area.length || 3);

/** Mensaje de error, o '' si está bien */
export function errorTelefono(area, num, obligatorio) {
  if (!num) return obligatorio ? 'Ingresá el número de teléfono.' : '';
  if (area.length < 2) return 'Completá el código de área, sin el 0 (por ejemplo 370).';
  const largo = largoNumero(area);
  if (num.length !== largo) {
    return `Con el código ${area}, el número tiene que tener ${largo} cifras (sin el 15). ${num.length < largo ? 'Faltan' : 'Sobran'} ${Math.abs(largo - num.length)}.`;
  }
  return '';
}

export const unir = (area, num) => (num ? (area ? `${area} ${num}` : num) : '');
