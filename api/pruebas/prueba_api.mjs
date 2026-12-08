// Prueba de punta a punta de la API (Node 18+).
// Uso: node api/pruebas/prueba_api.mjs http://127.0.0.1:8090 email contraseña
const [base = 'http://127.0.0.1:8090', email = 'prueba.admin@perico.com', clave = 'Prueba1234'] = process.argv.slice(2);
let token = null, fallas = 0, total = 0;

async function pedir(metodo, ruta, cuerpo, opciones = {}) {
  const headers = {};
  if (token && !opciones.sinToken) headers.Authorization = 'Bearer ' + token;
  let body;
  if (cuerpo instanceof FormData) body = cuerpo;
  else if (cuerpo !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(cuerpo); }
  const r = await fetch(base + ruta, { method: metodo, headers, body });
  const tipo = r.headers.get('content-type') || '';
  const datos = tipo.includes('json') ? await r.json() : await r.arrayBuffer();
  return { status: r.status, datos };
}
function ver(nombre, cond, extra = '') {
  total++;
  if (!cond) fallas++;
  console.log((cond ? 'PASA ' : 'FALLA') + '  ' + nombre + (extra ? '  → ' + extra : ''));
}
const msg = (r) => JSON.stringify(r.datos).slice(0, 160);

// ---------- Sesión ----------
let r = await pedir('GET', '/datos');
ver('sin sesión → 401', r.status === 401, msg(r));
r = await pedir('POST', '/auth/ingresar', { email, password: 'mala' });
ver('contraseña mala → 401', r.status === 401 && r.datos.error.codigo === 'credenciales', msg(r));
r = await pedir('POST', '/auth/ingresar', { email, password: clave });
ver('ingresar → token', r.status === 200 && /^[a-f0-9]{64}$/.test(r.datos.token), msg(r));
token = r.datos.token;
r = await pedir('GET', '/auth/yo');
ver('yo', r.status === 200 && r.datos.email === email && r.datos.admin === true && !('password_hash' in r.datos), msg(r));

// ---------- Datos iniciales ----------
r = await pedir('GET', '/datos');
ver('datos iniciales', r.status === 200 && Array.isArray(r.datos.paquetes) && r.datos.tarifa.precio_base === 25000 && r.datos.depositos.length >= 2, 'cursor ' + r.datos.cursor);
let cursor = r.datos.cursor;

// ---------- Paquetes ----------
r = await pedir('POST', '/paquetes', { codigo: '', destinatario: 'Ana Pérez', telefono: '370 4123456', direccion: 'San Martín 450', peso: 12.3, precio: 28000, zona: 'formosa', paga: 'destinatario', estado: 'deposito', tipo: 'entrada', nota: 'Ingreso al depósito' });
ver('crear con código automático', r.status === 201 && /^PE\d{7}$/.test(r.datos.paquete.codigo) && r.datos.paquete.deposito === 'formosa' && r.datos.movimiento.tipo === 'entrada', msg(r));
const cod = r.datos.paquete.codigo;
ver('fechas ISO y números', /Z$/.test(r.datos.paquete.creado) && r.datos.paquete.peso === 12.3 && r.datos.paquete.pagado === false);
r = await pedir('POST', '/paquetes', { codigo: cod, estado: 'deposito', tipo: 'entrada' });
ver('código repetido → 409', r.status === 409 && r.datos.error.codigo === 'duplicado', msg(r));
r = await pedir('POST', '/paquetes', { codigo: 'ABC-1', telefono: '3704 15 123', estado: 'deposito', tipo: 'entrada' });
ver('teléfono mal → 400', r.status === 400 && /teléfono/.test(r.datos.error.mensaje), msg(r));
r = await pedir('POST', '/paquetes', { codigo: 'abc-1', remitente_telefono: '11 12345678', estado: 'deposito', tipo: 'entrada', pagado: true, medio_pago: 'efectivo' });
ver('crear con código propio (en mayúsculas) y pagado', r.status === 201 && r.datos.paquete.codigo === 'ABC-1' && r.datos.paquete.pagado === true && r.datos.paquete.medio_pago === 'efectivo', msg(r));
r = await pedir('GET', '/paquetes/' + cod);
ver('traer paquete', r.status === 200 && r.datos.codigo === cod);
r = await pedir('GET', '/paquetes/NOEXISTE');
ver('traer inexistente → null', r.status === 200 && r.datos === null);
r = await pedir('POST', '/paquetes/' + cod + '/mover', { estado: 'reparto', tipo: 'salida', nota: 'Salida: En reparto' });
ver('mover a reparto', r.status === 200 && r.datos.paquete.estado === 'reparto' && r.datos.movimiento.nota === 'Salida: En reparto', msg(r));
r = await pedir('POST', '/paquetes/' + cod + '/mover', { estado: 'volando', tipo: 'salida' });
ver('estado inválido → 400', r.status === 400, msg(r));
r = await pedir('POST', '/paquetes/NOEXISTE/mover', { estado: 'deposito', tipo: 'entrada' });
ver('mover inexistente → 404', r.status === 404 && r.datos.error.codigo === 'no_encontrado', msg(r));
r = await pedir('PUT', '/paquetes/' + cod, { destinatario: 'Ana María Pérez', telefono: '370 4999888' });
ver('editar', r.status === 200 && r.datos.destinatario === 'Ana María Pérez' && r.datos.telefono === '370 4999888', msg(r));

// ---------- Entrega con foto y firma (multipart) ----------
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const fd = new FormData();
fd.append('recibio', 'Ana');
fd.append('medio', 'mercadopago');
fd.append('foto', new Blob([png], { type: 'image/png' }), 'foto.png');
fd.append('firma', new Blob([png], { type: 'image/png' }), 'firma.png');
r = await pedir('POST', '/paquetes/' + cod + '/entregar', fd);
ver('entregar con comprobante y cobro', r.status === 200 && r.datos.paquete.estado === 'entregado' && r.datos.paquete.pagado === true && r.datos.cobro && r.datos.paquete.entrega_foto, msg(r));
const foto = r.datos.paquete && r.datos.paquete.entrega_foto;
r = await pedir('POST', '/paquetes/' + cod + '/entregar', new FormData());
ver('entregar dos veces → 409', r.status === 409 && /ya figura como entregado/.test(r.datos.error.mensaje), msg(r));
const falso = new FormData();
falso.append('foto', new Blob(['<?php echo 1; ?>'], { type: 'image/png' }), 'x.png');
r = await pedir('POST', '/paquetes/ABC-1/entregar', falso);
ver('archivo que no es imagen → 400', r.status === 400 && /imagen/.test(r.datos.error.mensaje), msg(r));
r = await pedir('POST', '/comprobantes/enlaces', { rutas: [foto] });
ver('enlace firmado', r.status === 200 && r.datos.length === 1, msg(r));
const enlace = r.datos[0] && r.datos[0].url;
r = await pedir('GET', enlace.replace(/^.*\/comprobantes/, '/comprobantes'), undefined, { sinToken: true });
ver('ver foto con el enlace (sin sesión)', r.status === 200 && r.datos.byteLength === png.length);
r = await pedir('GET', enlace.replace(/^.*\/comprobantes/, '/comprobantes').replace(/firma=[a-f0-9]+/, 'firma=00'), undefined, { sinToken: true });
ver('enlace adulterado → 403', r.status === 403);

// ---------- Cobro ----------
r = await pedir('POST', '/paquetes/ABC-1/cobro', { medio: 'efectivo' });
ver('cobrar algo ya pagado → 409', r.status === 409, msg(r));

// ---------- Historial y cambios ----------
r = await pedir('GET', '/paquetes/' + cod + '/movimientos');
ver('historial', r.status === 200 && r.datos.length === 4, r.datos.map && r.datos.map(m => m.tipo).join(','));
r = await pedir('GET', '/cambios?cursor=' + encodeURIComponent(cursor));
ver('cambios desde el cursor', r.status === 200 && r.datos.paquetes.some(p => p.codigo === cod) && r.datos.movimientos.length >= 5, `paquetes ${r.datos.paquetes.length}, movs ${r.datos.movimientos.length}`);
cursor = r.datos.cursor;

// ---------- Retiros (cliente sin cuenta) ----------
r = await pedir('GET', '/publico/tarifas', undefined, { sinToken: true });
ver('tarifas públicas', r.status === 200 && r.datos[0].desde === 25000, msg(r));
const pedido = { nombre: 'Marta Ruiz', telefono: '370 4555666', direccion: 'Av. 25 de Mayo 450', lat: -26.18, lng: -58.17, cantidad: 2, dest_nombre: 'Luis Díaz', dest_direccion: 'San Martín 50, El Chorro', zona: 'el_chorro', paga: 'remitente' };
r = await pedir('POST', '/publico/retiros', { ...pedido, telefono: '123' }, { sinToken: true });
ver('pedido con teléfono mal → 400', r.status === 400, msg(r));
r = await pedir('POST', '/publico/retiros', pedido, { sinToken: true });
ver('pedir retiro', r.status === 201 && /^R-\d{6}$/.test(r.datos.numero), msg(r));
const tokenRetiro = r.datos.token;
r = await pedir('POST', '/publico/retiros/consultar', { tokens: [tokenRetiro, 'otro'] }, { sinToken: true });
ver('consultar mis pedidos', r.status === 200 && r.datos.length === 1 && r.datos[0].estado === 'pendiente' && !('telefono' in r.datos[0]), msg(r));
r = await pedir('GET', '/cambios?cursor=' + encodeURIComponent(cursor));
const ret = r.datos.retiros.find(x => x.token === tokenRetiro);
ver('el personal ve el pedido nuevo', !!ret, ret && ret.cliente_nombre);
const yo = (await pedir('GET', '/auth/yo')).datos;
r = await pedir('PUT', `/retiros/${ret.id}/repartidor`, { repartidor: yo.id });
ver('asignar repartidor', r.status === 200 && r.datos.estado === 'asignado', msg(r));
r = await pedir('POST', `/retiros/${ret.id}/retirado`);
ver('marcar retirado → 2 paquetes', r.status === 200 && r.datos.codigos.length === 2, msg(r));
const codigos = r.datos.codigos;
r = await pedir('GET', '/paquetes/' + codigos[1]);
ver('paquete del retiro', r.datos.estado === 'transito' && /Bulto 2 de 2/.test(r.datos.descripcion) && r.datos.remitente === 'Marta Ruiz', r.datos.descripcion);
r = await pedir('POST', '/publico/retiros/cancelar', { token: tokenRetiro }, { sinToken: true });
ver('no se puede cancelar algo ya retirado', r.status === 200 && r.datos.cancelado === false, msg(r));
// Peso estimado (barra del cliente) y peso real con la balanza al retirarlo, con cobro del repartidor
r = await pedir('POST', '/publico/retiros', { ...pedido, telefono: '370 4555667', cantidad: 2, peso_estimado: 15 }, { sinToken: true });
ver('pedido con peso estimado → precio estimado', r.status === 201 && r.datos.precio_estimado === 60000, msg(r));
const tokPeso = r.datos && r.datos.token;
const idPeso = r.datos && Number(r.datos.numero.split('-')[1]);
r = await pedir('POST', '/publico/retiros', { ...pedido, telefono: '370 4555668', peso_estimado: 500 }, { sinToken: true });
ver('peso estimado imposible → 400', r.status === 400, msg(r));
r = await pedir('POST', `/retiros/${idPeso}/retirado`, { pesos: [8.4, '12,3'], medio: 'efectivo' });
ver('retirar con peso real → precio final y cobro', r.status === 200 && r.datos.total === 53000 && r.datos.cobrado === 53000, msg(r));
r = await pedir('POST', '/publico/retiros/consultar', { tokens: [tokPeso] }, { sinToken: true });
ver('el cliente ve el precio final de cada paquete', r.status === 200 && r.datos[0].paquetes.map(q => q.precio).join() === '25000,28000' && r.datos[0].paquetes.every(q => q.pagado), msg(r));

// ---------- Seguimiento público ----------
r = await pedir('GET', '/publico/seguimiento/' + cod, undefined, { sinToken: true });
ver('seguimiento sin datos personales', r.status === 200 && r.datos.estado === 'entregado' && !JSON.stringify(r.datos).includes('Ana') && !r.datos.eventos.some(e => e.tipo === 'cobro'), msg(r));

// ---------- Tarifa y zonas ----------
// ---------- Gastos (centralización de gastos) ----------
const hoyAr = new Date().toLocaleDateString('sv', { timeZone: 'America/Argentina/Buenos_Aires' });
r = await pedir('POST', '/gastos', { fecha: hoyAr, categoria: 'combustible', descripcion: 'Prueba automática', monto: '1.500,50', medio_pago: 'efectivo' });
ver('registrar gasto', r.status === 201 && r.datos.monto === 1500.5 && r.datos.categoria === 'combustible', msg(r));
const idGasto = r.datos && r.datos.id;
r = await pedir('POST', '/gastos', { fecha: hoyAr, categoria: 'combustible', monto: -10, medio_pago: 'efectivo' });
ver('gasto con monto negativo → 400', r.status === 400, msg(r));
r = await pedir('POST', '/gastos', { fecha: '2999-01-01', categoria: 'combustible', monto: 10, medio_pago: 'efectivo' });
ver('gasto con fecha futura → 400', r.status === 400, msg(r));
r = await pedir('POST', '/gastos', { fecha: hoyAr, categoria: 'cualquiera', monto: 10, medio_pago: 'efectivo' });
ver('gasto con categoría inválida → 400', r.status === 400, msg(r));
r = await pedir('GET', '/gastos?desde=' + hoyAr);
ver('listar gastos del día', r.status === 200 && r.datos.some(g => g.id === idGasto), r.datos && r.datos.length + ' gastos');
r = await pedir('PUT', '/gastos/' + idGasto, { fecha: hoyAr, categoria: 'insumos', descripcion: 'Editado', monto: 2000, medio_pago: 'transferencia' });
ver('editar gasto', r.status === 200 && r.datos.monto === 2000 && r.datos.categoria === 'insumos', msg(r));
r = await pedir('DELETE', '/gastos/' + idGasto);
ver('borrar gasto', r.status === 200, msg(r));

r = await pedir('PUT', '/tarifa', { precio_base: 26000, kg_incluidos: 10, precio_kg_extra: 1100 });
ver('guardar tarifa', r.status === 200 && r.datos.precio_base === 26000, msg(r));
await pedir('PUT', '/tarifa', { precio_base: 25000, kg_incluidos: 10, precio_kg_extra: 1000 });
r = await pedir('PUT', '/zonas', { zonas: [{ id: 'clorinda', nombre: 'Clorinda', orden: 5 }], borrar: [] });
ver('agregar zona', r.status === 200 && r.datos.some(z => z.id === 'clorinda'), msg(r));
await pedir('PUT', '/zonas', { zonas: [], borrar: ['clorinda'] });

// ---------- Usuarios (admin) ----------
const nuevoEmail = `rep${Date.now()}@perico.com`;
r = await pedir('POST', '/usuarios', { email: nuevoEmail, password: 'corta', nombre: 'Juan', rol: 'repartidor' });
ver('contraseña débil → 400', r.status === 400, msg(r));
r = await pedir('POST', '/usuarios', { email: nuevoEmail, password: 'Reparto2026', nombre: 'Juan', rol: 'repartidor' });
ver('crear repartidor', r.status === 201 && r.datos.rol === 'repartidor' && r.datos.deposito === null, msg(r));
const idRep = r.datos.id;
const tokenAdmin = token;
r = await pedir('POST', '/auth/ingresar', { email: nuevoEmail, password: 'Reparto2026' });
token = r.datos.token;
r = await pedir('GET', '/usuarios');
ver('un repartidor no puede ver usuarios → 403', r.status === 403, msg(r));
// Gastos: el repartidor solo ve los suyos y no puede borrar los ajenos
const tokenRepartidor = token;
token = tokenAdmin;
r = await pedir('POST', '/gastos', { fecha: hoyAr, categoria: 'otros', descripcion: 'Del administrador', monto: 100, medio_pago: 'efectivo' });
const gastoAdmin = r.datos && r.datos.id;
token = tokenRepartidor;
r = await pedir('POST', '/gastos', { fecha: hoyAr, categoria: 'combustible', descripcion: 'Nafta', monto: 5000, medio_pago: 'efectivo' });
ver('el repartidor registra su gasto', r.status === 201, msg(r));
const gastoRep = r.datos && r.datos.id;
r = await pedir('GET', '/gastos?desde=' + hoyAr);
ver('el repartidor ve solo sus gastos', r.status === 200 && r.datos.every(g => g.id !== gastoAdmin) && r.datos.some(g => g.id === gastoRep), r.datos && r.datos.length + ' gastos');
r = await pedir('DELETE', '/gastos/' + gastoAdmin);
ver('el repartidor no puede borrar gastos ajenos → 403', r.status === 403, msg(r));
token = tokenAdmin;
await pedir('DELETE', '/gastos/' + gastoAdmin);
await pedir('DELETE', '/gastos/' + gastoRep);
token = tokenRepartidor;
r = await pedir('POST', '/paquetes/' + codigos[0] + '/mover', { estado: 'reparto', tipo: 'salida', nota: 'Lo llevo' });
ver('repartidor: el paquete queda a su nombre (y conserva el último depósito)', r.datos.paquete.repartidor === idRep && r.datos.paquete.deposito === 'formosa', msg(r));
token = tokenAdmin;
r = await pedir('PUT', '/usuarios/' + idRep, { activo: false });
ver('desactivar usuario', r.status === 200 && r.datos.activo === false, msg(r));
token = null;
r = await pedir('POST', '/auth/ingresar', { email: nuevoEmail, password: 'Reparto2026' });
ver('usuario desactivado no puede entrar', r.status === 403, msg(r));
token = tokenAdmin;

// ---------- Borrar y que las otras computadoras se enteren ----------
r = await pedir('GET', '/cambios?cursor=' + encodeURIComponent(cursor));
cursor = r.datos.cursor;
r = await pedir('DELETE', '/paquetes/ABC-1');
ver('borrar paquete', r.status === 200);
r = await pedir('GET', '/cambios?cursor=' + encodeURIComponent(cursor));
ver('el borrado aparece en cambios', r.datos.eliminados.some(e => e.clave === 'ABC-1'), msg(r));

// ---------- Seguridad básica ----------
r = await pedir('GET', '/paquetes/x\' OR \'1\'=\'1');
ver('inyección SQL no hace nada', r.status === 200 && r.datos === null, msg(r));
r = await pedir('POST', '/auth/salir');
r = await pedir('GET', '/auth/yo');
ver('después de salir el token no sirve', r.status === 401);

console.log(`\n${total - fallas} de ${total} pruebas pasaron`);
process.exit(fallas ? 1 : 0);
