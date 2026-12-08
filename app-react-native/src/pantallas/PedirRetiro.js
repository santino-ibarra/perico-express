// =========================================================
// Pedir un retiro: el cliente avisa que tiene un paquete para que lo pasen a buscar
// =========================================================
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, KeyboardAvoidingView, Platform, Alert, Pressable, StyleSheet } from 'react-native';
import * as Location from 'expo-location';
import * as Haptics from 'expo-haptics';
import { useTema } from '../tema';
import { api } from '../api';
import { almacen } from '../almacen';
import { Tarjeta, Campo, Boton, Opciones, Deslizador } from '../componentes/ui';
import Telefono from '../componentes/Telefono';
import { TARIFA_REFERENCIA } from '../config';
import Mapa from '../componentes/Mapa';

const pesos = (n) => '$ ' + Math.round(Number(n) || 0).toLocaleString('es-AR');
const VACIO = { nombre: '', telefono: '', direccion: '', referencias: '', dest_nombre: '', dest_telefono: '', dest_direccion: '', observaciones: '' };

const kgTxt = (n) => String(n).replace('.', ',') + ' kg';
export default function PedirRetiro({ alTerminar }) {
  const t = useTema();
  // Estado del formulario: cada useState es un dato que la pantalla recuerda mientras está abierta
  const [d, setD] = useState(VACIO);                    // textos del formulario
  const [errTel, setErrTel] = useState({ telefono: 'Ingresá el número de teléfono.', dest_telefono: '' });
  const [ubic, setUbic] = useState(null);
  const [buscandoGps, setBuscandoGps] = useState(false);
  const [cantidad, setCantidad] = useState(1);
  const [pesoEst, setPesoEst] = useState(5);            // peso aproximado de cada paquete (kg), con la barra
  const [listoEst, setListoEst] = useState(null);       // precio estimado del pedido enviado
  const [paga, setPaga] = useState('remitente');
  const [zonas, setZonas] = useState([]);
  const [zona, setZona] = useState(null);
  const [intento, setIntento] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [listo, setListo] = useState(null);

  const cambiar = (campo) => (v) => setD((x) => ({ ...x, [campo]: v }));

  // Al abrir la pantalla (el [] del final = "solo la primera vez"): datos guardados y tarifas
  useEffect(() => {
    // Nombre y teléfono del último pedido
    almacen.datosCliente().then((c) => { if (c && (c.nombre || c.telefono)) setD((x) => ({ ...x, nombre: c.nombre || '', telefono: c.telefono || '' })); });
    cargarTarifas();
  }, []);

  // Tarifas (y localidades) del servidor. Si falla (sin internet o el servidor todavía no estaba), se reintenta
  // al mover la barra del peso; mientras tanto el precio estimado usa la tarifa de referencia.
  const cargandoTarifas = useRef(false);
  function cargarTarifas() {
    if (cargandoTarifas.current) return;
    cargandoTarifas.current = true;
    api.tarifas()
      .then((z) => { if (Array.isArray(z) && z.length) setZonas(z); })
      .catch(() => {})
      .finally(() => { cargandoTarifas.current = false; });
  }
  const cambiarPeso = (v) => { setPesoEst(v); if (!zonas.length) cargarTarifas(); };

  async function usarGps() {
    setBuscandoGps(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') { Alert.alert('Ubicación', 'Sin permiso no podemos usar tu ubicación. Marcala tocando el mapa.'); return; }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const p = { lat: pos.coords.latitude, lng: pos.coords.longitude, desdeGps: true };
      setUbic(p);
      Haptics.selectionAsync().catch(() => {});
      // Si la dirección está vacía, se completa con la calle de la ubicación
      if (!d.direccion.trim()) {
        try {
          const [g] = await Location.reverseGeocodeAsync({ latitude: p.lat, longitude: p.lng });
          if (g) {
            const calle = [g.street, g.streetNumber].filter(Boolean).join(' ');
            const texto = [calle, g.city || g.subregion].filter(Boolean).join(', ');
            if (texto) setD((x) => (x.direccion.trim() ? x : { ...x, direccion: texto }));
          }
        } catch (e) { /* sin dirección automática */ }
      }
    } catch (e) {
      Alert.alert('Ubicación', 'No pudimos obtener tu ubicación. Revisá que el GPS esté prendido o marcala en el mapa.');
    } finally {
      setBuscandoGps(false);
    }
  }

  const errores = {
    nombre: d.nombre.trim().length < 2 ? 'Ingresá tu nombre' : '',
    telefono: errTel.telefono,
    direccion: d.direccion.trim().length < 4 ? 'Ingresá la dirección donde retiramos el paquete' : '',
    dest_nombre: d.dest_nombre.trim().length < 2 ? 'Ingresá a quién se lo enviamos' : '',
    dest_telefono: errTel.dest_telefono,
    dest_direccion: d.dest_direccion.trim().length < 4 ? 'Ingresá la dirección de entrega' : '',
  };
  const ver = (campo) => (intento ? errores[campo] : '');

  // Envía el pedido a la API: POST /publico/retiros (sin cuenta). La API vuelve a validar todo.
  async function enviar() {
    setIntento(true);
    if (Object.values(errores).some(Boolean)) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      Alert.alert('Faltan datos', 'Revisá los campos marcados en rojo.');
      return;
    }
    if (!ubic) {
      const seguir = await new Promise((ok) => Alert.alert(
        'Sin ubicación en el mapa',
        'No marcaste tu ubicación. Con la dirección escrita también podemos llegar. ¿Enviar el pedido igual?',
        [{ text: 'Marcar en el mapa', style: 'cancel', onPress: () => ok(false) }, { text: 'Enviar igual', onPress: () => ok(true) }]
      ));
      if (!seguir) return;
    }
    setEnviando(true);
    try {
      const r = await api.pedirRetiro({
        nombre: d.nombre.trim(), telefono: d.telefono,
        direccion: d.direccion.trim(), referencias: d.referencias.trim(),
        lat: ubic ? ubic.lat : null, lng: ubic ? ubic.lng : null,
        cantidad, peso_estimado: pesoEst, observaciones: d.observaciones.trim(),
        dest_nombre: d.dest_nombre.trim(), dest_telefono: d.dest_telefono, dest_direccion: d.dest_direccion.trim(),
        zona, paga,
      });
      await almacen.agregarPedido(r.token);
      await almacen.guardarDatosCliente({ nombre: d.nombre.trim(), telefono: d.telefono });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setListo(r.numero);
      setListoEst(r.precio_estimado || null);
      // Se limpian los datos del envío (nombre y teléfono quedan para el próximo pedido)
      setD((x) => ({ ...VACIO, nombre: x.nombre, telefono: x.telefono }));
      setErrTel((e) => ({ ...e, dest_telefono: '' }));
      setCantidad(1); setUbic(null); setZona(null); setPaga('remitente'); setIntento(false);
    } catch (e) {
      Alert.alert('No se pudo enviar', e.message);
    } finally {
      setEnviando(false);
    }
  }

  if (listo) {
    return (
      <ScrollView contentContainerStyle={st.pantalla}>
        <Tarjeta estilo={{ alignItems: 'center', paddingVertical: 28 }}>
          <View style={[st.tilde, { backgroundColor: t.primarioSuave }]}><Text style={{ fontSize: 34, color: t.primario }}>✓</Text></View>
          <Text style={[st.grande, { color: t.texto }]}>¡Pedido enviado!</Text>
          <Text style={{ color: t.textoSuave, fontSize: 15 }}>Número de pedido</Text>
          <Text style={[st.numero, { color: t.primario }]}>{listo}</Text>
          {listoEst ? <Text style={{ color: t.primario, fontWeight: '700', marginBottom: 6 }}>Precio estimado: {pesos(listoEst)} (se confirma al pesarlo)</Text> : null}
          <Text style={[st.centro, { color: t.textoSuave }]}>
            Este es el número de tu pedido. Seguí su estado en "Mis pedidos": cuando retiremos el paquete, ahí aparece su código de seguimiento (empieza con PE).
          </Text>
          <View style={{ alignSelf: 'stretch', gap: 10, marginTop: 18 }}>
            <Boton texto="Ver mis pedidos" onPress={() => { setListo(null); alTerminar && alTerminar(); }} />
            <Boton texto="Hacer otro pedido" tipo="secundario" onPress={() => setListo(null)} />
          </View>
        </Tarjeta>
      </ScrollView>
    );
  }

  const t0 = zonas[0];
  // Tarifa para el estimado: la del servidor o, si todavía no llegó, la de referencia
  const tar = t0 && t0.desde != null ? t0 : TARIFA_REFERENCIA;
  const tarRef = tar === TARIFA_REFERENCIA;
  // Precio de un paquete según el peso (misma regla que el sistema): hasta X kg fijo + cada kg de más
  const estUno = Number(tar.desde) + Math.max(0, Math.ceil(Math.round((pesoEst - Number(tar.kg_incluidos || 0)) * 1000) / 1000)) * Number(tar.precio_kg_extra || 0);
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={st.pantalla} keyboardShouldPersistTaps="handled">
        <Text style={[st.intro, { color: t.textoSuave }]}>
          ¿Tenés un paquete para enviar? Completá los datos y lo pasamos a buscar por tu casa.
        </Text>
        {t0 && t0.desde != null ? (
          <View style={[st.precio, { backgroundColor: t.primarioSuave }]}>
            <Text style={{ color: t.texto }}>
              Precio por paquete: <Text style={{ fontWeight: '800' }}>{pesos(t0.desde)}</Text> hasta {String(t0.kg_incluidos).replace('.', ',')} kg,
              y <Text style={{ fontWeight: '800' }}>{pesos(t0.precio_kg_extra)}</Text> por cada kg de más.
            </Text>
          </View>
        ) : null}

        <Tarjeta titulo="Tus datos" paso="1">
          <Campo etiqueta="Tu nombre" value={d.nombre} onChangeText={cambiar('nombre')} maxLength={80} placeholder="Ej: Ana Gómez" autoComplete="name" error={ver('nombre')} />
          <Telefono etiqueta="Tu teléfono" valor={d.telefono} mostrarError={intento}
            onCambio={(v, e) => { setD((x) => ({ ...x, telefono: v })); setErrTel((x) => ({ ...x, telefono: e })); }} />
        </Tarjeta>

        <Tarjeta titulo="¿Dónde lo pasamos a buscar?" paso="2">
          <Boton texto={buscandoGps ? 'Buscando tu ubicación…' : 'Usar mi ubicación actual'} icono="📍" onPress={usarGps} cargando={buscandoGps} estilo={{ marginBottom: 10 }} />
          <Mapa ubicacion={ubic} onCambio={(p) => setUbic(p)} />
          <Text style={[st.ayuda, { color: ubic ? t.primario : t.textoSuave }]}>
            {ubic ? '✓ Ubicación marcada. Podés arrastrar el pin para ajustarla.' : 'Tocá el mapa para marcar tu casa.'}
          </Text>
          <Campo etiqueta="Dirección" value={d.direccion} onChangeText={cambiar('direccion')} maxLength={200} placeholder="Calle, número y localidad" error={ver('direccion')} />
          <Campo etiqueta="Referencias" opcional value={d.referencias} onChangeText={cambiar('referencias')} maxLength={200} placeholder="Ej: casa con portón verde" />
        </Tarjeta>

        <Tarjeta titulo="¿A quién se lo enviamos?" paso="3">
          <Campo etiqueta="Nombre de quien lo recibe" value={d.dest_nombre} onChangeText={cambiar('dest_nombre')} maxLength={80} placeholder="Ej: Carlos Pérez" error={ver('dest_nombre')} />
          <Telefono etiqueta="Teléfono de quien lo recibe" opcional valor={d.dest_telefono} mostrarError={intento}
            onCambio={(v, e) => { setD((x) => ({ ...x, dest_telefono: v })); setErrTel((x) => ({ ...x, dest_telefono: e })); }} />
          <Campo etiqueta="Dirección de entrega" value={d.dest_direccion} onChangeText={cambiar('dest_direccion')} maxLength={200} placeholder="Calle, número y localidad" error={ver('dest_direccion')} />
          {zonas.length ? (
            <View style={{ marginBottom: 12 }}>
              <Text style={[st.etiqueta, { color: t.textoSuave }]}>Localidad de destino</Text>
              <Opciones valor={zona} onCambio={setZona} opciones={zonas.map((z) => ({ valor: z.id, texto: z.nombre }))} />
            </View>
          ) : null}
          <Text style={[st.etiqueta, { color: t.textoSuave }]}>¿Quién paga el envío?</Text>
          <Opciones valor={paga} onCambio={setPaga} opciones={[{ valor: 'remitente', texto: 'Yo (al retirarlo)' }, { valor: 'destinatario', texto: 'El que lo recibe' }]} />
        </Tarjeta>

        <Tarjeta titulo="Paquetes" paso="4">
          <Text style={[st.etiqueta, { color: t.textoSuave }]}>¿Cuántos paquetes (bultos)?</Text>
          <View style={st.contador}>
            <Pressable onPress={() => setCantidad((c) => Math.max(1, c - 1))} style={[st.mas, { borderColor: t.borde, backgroundColor: t.superficie2 }]} accessibilityLabel="Uno menos">
              <Text style={[st.masTxt, { color: t.texto }]}>−</Text>
            </Pressable>
            <Text style={[st.cant, { color: t.texto }]}>{cantidad}</Text>
            <Pressable onPress={() => setCantidad((c) => Math.min(20, c + 1))} style={[st.mas, { borderColor: t.borde, backgroundColor: t.superficie2 }]} accessibilityLabel="Uno más">
              <Text style={[st.masTxt, { color: t.texto }]}>+</Text>
            </Pressable>
          </View>
          {/* Peso aproximado: el cliente ve cuánto le va a salir; el precio final se confirma con la balanza */}
          <View style={[st.pesoCaja, { borderColor: t.borde, backgroundColor: t.superficie2 }]}>
            <View style={st.pesoTop}>
              <Text style={{ color: t.textoSuave, fontWeight: '600', flex: 1 }}>Peso aproximado de cada paquete</Text>
              <Text style={{ color: t.texto, fontWeight: '800', fontSize: 22 }}>{kgTxt(pesoEst)}</Text>
            </View>
            <Deslizador valor={pesoEst} min={0.5} max={40} paso={0.5} onCambio={cambiarPeso} />
            <View style={st.escala}>
              {['0,5', '10', '20', '30', '40'].map((e) => <Text key={e} style={{ color: t.textoSuave, fontSize: 11 }}>{e} kg</Text>)}
            </View>
            {Number.isFinite(estUno) ? (
              <View style={[st.estimado, { backgroundColor: t.primarioSuave }]}>
                <Text style={{ color: t.primario, fontSize: 15 }}>
                  Precio estimado: <Text style={{ fontWeight: '800', fontSize: 20 }}>{pesos(estUno * cantidad)}</Text>
                  {cantidad > 1 ? `  (${cantidad} × ${pesos(estUno)})` : ''}
                </Text>
                <Text style={{ color: t.textoSuave, fontSize: 12, marginTop: 3 }}>
                  Hasta {kgTxt(tar.kg_incluidos)}: {pesos(tar.desde)} por paquete; cada kg de más suma {pesos(tar.precio_kg_extra)}. El precio final se confirma al pesarlo.
                  {tarRef ? ' (Precio de referencia: revisá tu conexión para ver la tarifa actual).' : ''}
                </Text>
              </View>
            ) : null}
          </View>
          <Campo etiqueta="Observaciones" opcional value={d.observaciones} onChangeText={cambiar('observaciones')} maxLength={300} multiline
            placeholder="Ej: es frágil, pasar después de las 14" style={{ minHeight: 70, textAlignVertical: 'top' }} />
        </Tarjeta>

        <Boton texto="Pedir el retiro" onPress={enviar} cargando={enviando} estilo={{ marginBottom: 30 }} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const st = StyleSheet.create({
  pantalla: { padding: 16, paddingBottom: 40 },
  intro: { fontSize: 15, marginBottom: 12, lineHeight: 21 },
  precio: { borderRadius: 12, padding: 12, marginBottom: 14 },
  ayuda: { fontSize: 13, marginBottom: 12 },
  etiqueta: { fontWeight: '600', fontSize: 14, marginBottom: 8 },
  pesoCaja: { borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 14 },
  pesoTop: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  escala: { flexDirection: 'row', justifyContent: 'space-between', marginTop: -4 },
  estimado: { borderRadius: 10, padding: 10, marginTop: 10 },
  contador: { flexDirection: 'row', alignItems: 'center', gap: 18, marginBottom: 14 },
  mas: { width: 48, height: 48, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  masTxt: { fontSize: 24, fontWeight: '700' },
  cant: { fontSize: 24, fontWeight: '800', minWidth: 30, textAlign: 'center' },
  tilde: { width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  grande: { fontSize: 24, fontWeight: '800', marginBottom: 10 },
  numero: { fontSize: 30, fontWeight: '800', letterSpacing: 1, marginVertical: 4 },
  centro: { textAlign: 'center', fontSize: 15, lineHeight: 21, marginTop: 8 },
});
