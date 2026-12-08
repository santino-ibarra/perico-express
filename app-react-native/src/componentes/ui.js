// Piezas de la interfaz que se repiten: tarjetas, campos, botones y opciones
import React, { useRef } from 'react';
import { View, Text, TextInput, Pressable, StyleSheet, ActivityIndicator, PanResponder } from 'react-native';
import { useTema } from '../tema';

export function Tarjeta({ titulo, paso, children, estilo }) {
  const t = useTema();
  return (
    <View style={[s.tarjeta, { backgroundColor: t.superficie, borderColor: t.borde }, estilo]}>
      {titulo ? (
        <View style={s.tarjetaTitulo}>
          {paso ? (
            <View style={[s.paso, { backgroundColor: t.primario }]}>
              <Text style={[s.pasoTxt, { color: t.sobrePrimario }]}>{paso}</Text>
            </View>
          ) : null}
          <Text style={[s.titulo, { color: t.texto }]}>{titulo}</Text>
        </View>
      ) : null}
      {children}
    </View>
  );
}

export function Campo({ etiqueta, opcional, error, style, ...props }) {
  const t = useTema();
  return (
    <View style={s.campo}>
      <Text style={[s.etiqueta, { color: t.textoSuave }]}>
        {etiqueta}
        {opcional ? <Text style={{ fontWeight: '400' }}> (opcional)</Text> : null}
      </Text>
      <TextInput
        placeholderTextColor={t.textoSuave}
        style={[s.input, { color: t.texto, backgroundColor: t.superficie2, borderColor: error ? t.peligro : t.borde }, style]}
        {...props}
      />
      {error ? <Text style={[s.error, { color: t.peligro }]}>{error}</Text> : null}
    </View>
  );
}

export function Boton({ texto, onPress, tipo = 'primario', cargando, deshabilitado, icono, estilo }) {
  const t = useTema();
  const colores = {
    primario: { fondo: t.primario, texto: t.sobrePrimario, borde: t.primario },
    secundario: { fondo: t.superficie, texto: t.texto, borde: t.borde },
    peligro: { fondo: 'transparent', texto: t.peligro, borde: t.peligro },
  }[tipo];
  const apagado = deshabilitado || cargando;
  return (
    <Pressable
      onPress={onPress}
      disabled={apagado}
      accessibilityRole="button"
      style={({ pressed }) => [
        s.boton,
        { backgroundColor: colores.fondo, borderColor: colores.borde, opacity: apagado ? 0.6 : pressed ? 0.85 : 1 },
        estilo,
      ]}
    >
      {cargando ? <ActivityIndicator color={colores.texto} /> : (
        <Text style={[s.botonTxt, { color: colores.texto }]}>{icono ? icono + '  ' : ''}{texto}</Text>
      )}
    </Pressable>
  );
}

/** Botones para elegir una opción (en lugar de un desplegable) */
export function Opciones({ opciones, valor, onCambio }) {
  const t = useTema();
  return (
    <View style={s.opciones}>
      {opciones.map((o) => {
        const activo = o.valor === valor;
        return (
          <Pressable
            key={o.valor}
            onPress={() => onCambio(o.valor)}
            accessibilityRole="radio"
            accessibilityState={{ checked: activo }}
            style={[s.opcion, { borderColor: activo ? t.primario : t.borde, backgroundColor: activo ? t.primarioSuave : t.superficie2 }]}
          >
            <Text style={{ color: activo ? t.texto : t.textoSuave, fontWeight: activo ? '700' : '500' }}>{o.texto}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Chip({ texto, color }) {
  const t = useTema();
  const fg = t[color] || t.textoSuave;
  const bg = t[color + 'Suave'] || t.superficie2;
  return (
    <View style={[s.chip, { backgroundColor: bg }]}>
      <Text style={{ color: fg, fontWeight: '700', fontSize: 12 }}>{texto}</Text>
    </View>
  );
}

/**
 * Barra deslizable (para elegir el peso). Se arrastra con el dedo o se toca en cualquier punto.
 * PanResponder sigue el dedo; measureInWindow da dónde empieza y cuánto mide la barra en la pantalla.
 */
export function Deslizador({ valor, min = 0, max = 100, paso = 1, onCambio }) {
  const t = useTema();
  const caja = useRef(null);
  const medida = useRef({ x: 0, w: 1 });
  const actual = useRef({ min, max, paso, onCambio });
  actual.current = { min, max, paso, onCambio };
  const medir = () => caja.current && caja.current.measureInWindow((x, y, w) => { medida.current = { x, w: w || 1 }; });
  const mover = (pageX) => {
    const { min: a, max: b, paso: p, onCambio: cb } = actual.current;
    const f = Math.min(1, Math.max(0, (pageX - medida.current.x) / medida.current.w));
    const v = Math.round((a + f * (b - a)) / p) * p;
    cb(Math.min(b, Math.max(a, Number(v.toFixed(2)))));
  };
  const gestos = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,   // que la pantalla no "robe" el gesto para hacer scroll
    onPanResponderGrant: (e) => { medir(); mover(e.nativeEvent.pageX); },
    onPanResponderMove: (e) => mover(e.nativeEvent.pageX),
  })).current;
  const f = Math.min(1, Math.max(0, (valor - min) / (max - min)));
  return (
    <View
      ref={caja}
      onLayout={medir}
      {...gestos.panHandlers}
      style={s.desl}
      accessibilityRole="adjustable"
      accessibilityValue={{ min, max, now: valor }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => onCambio(Math.min(max, Math.max(min, valor + (e.nativeEvent.actionName === 'increment' ? paso : -paso))))}
    >
      <View style={[s.deslPista, { backgroundColor: t.borde }]}>
        <View style={[s.deslLleno, { width: `${f * 100}%`, backgroundColor: t.primario }]} />
      </View>
      <View pointerEvents="none" style={[s.deslBola, { left: `${f * 100}%`, backgroundColor: t.primario, borderColor: t.superficie }]} />
    </View>
  );
}

export const s = StyleSheet.create({
  desl: { height: 44, justifyContent: 'center', marginHorizontal: 14 },
  deslPista: { height: 8, borderRadius: 4, overflow: 'hidden' },
  deslLleno: { height: 8 },
  deslBola: { position: 'absolute', top: 7, width: 30, height: 30, borderRadius: 15, marginLeft: -15, borderWidth: 4, elevation: 3 },
  tarjeta: { borderWidth: 1, borderRadius: 14, padding: 16, marginBottom: 14 },
  tarjetaTitulo: { flexDirection: 'row', alignItems: 'center', marginBottom: 12, gap: 10 },
  paso: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  pasoTxt: { fontWeight: '800' },
  titulo: { fontSize: 17, fontWeight: '800', flexShrink: 1 },
  campo: { marginBottom: 12 },
  etiqueta: { fontWeight: '600', fontSize: 14, marginBottom: 6 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11, fontSize: 16 },
  error: { fontSize: 13, marginTop: 5, fontWeight: '500' },
  boton: { borderWidth: 1, borderRadius: 12, paddingVertical: 14, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  botonTxt: { fontSize: 16, fontWeight: '700' },
  opciones: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  opcion: { borderWidth: 1.5, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 14 },
  chip: { borderRadius: 999, paddingVertical: 4, paddingHorizontal: 10, alignSelf: 'flex-start' },
});
