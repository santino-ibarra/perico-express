// Teléfono con formato de Argentina: [ 370 ] [ número sin 15 ]
import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, StyleSheet } from 'react-native';
import { useTema } from '../tema';
import { AREA_DEFECTO, separar, soloNumeros, largoNumero, errorTelefono, unir } from '../telefono';

/**
 * valor: "370 4123456" (o vacío). onCambio(valorNuevo, error).
 * mostrarError: true cuando el usuario intentó enviar el formulario.
 */
export default function Telefono({ etiqueta, opcional, valor, onCambio, mostrarError }) {
  const t = useTema();
  const inicial = separar(valor);
  const [area, setArea] = useState(inicial.area);
  const [num, setNum] = useState(inicial.num);
  const [tocado, setTocado] = useState(false);

  // Si desde afuera se borra el valor (ej: después de enviar), se vacía el número
  useEffect(() => {
    if (!valor && num) { setNum(''); setArea(AREA_DEFECTO); }
  }, [valor]);

  function avisar(a, n) {
    onCambio(unir(a, n), errorTelefono(a, n, !opcional));
  }

  function cambiarArea(txt) {
    const d = soloNumeros(txt);
    if (d.length > 4) { const sep = separar(txt); setArea(sep.area); setNum(sep.num); avisar(sep.area, sep.num); return; }
    const a = d.replace(/^0+/, '');
    setArea(a);
    avisar(a, num);
  }

  function cambiarNum(txt) {
    let d = soloNumeros(txt);
    const largo = largoNumero(area);
    let a = area;
    // Pegaron el número completo (+54 9 370 412-3456): se separa solo
    if (d.length > largo + 2) { const sep = separar(txt); if (sep.area) { a = sep.area; d = sep.num; setArea(a); } else d = d.slice(0, largo); }
    // El 15 adelante no va
    if (d.startsWith('15') && d.length > largo) d = d.slice(2);
    setNum(d);
    avisar(a, d);
  }

  const error = errorTelefono(area, num, !opcional);
  const verError = error && (mostrarError || (tocado && num.length > 0));
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={[st.etiqueta, { color: t.textoSuave }]}>
        {etiqueta}
        {opcional ? <Text style={{ fontWeight: '400' }}> (opcional)</Text> : null}
      </Text>
      <View style={st.fila}>
        <TextInput
          value={area}
          onChangeText={cambiarArea}
          keyboardType="number-pad"
          maxLength={6}
          placeholder="370"
          placeholderTextColor={t.textoSuave}
          accessibilityLabel="Código de área, sin el 0"
          style={[st.input, st.area, { color: t.texto, backgroundColor: t.superficie2, borderColor: verError ? t.peligro : t.borde }]}
        />
        <TextInput
          value={num}
          onChangeText={cambiarNum}
          onBlur={() => setTocado(true)}
          keyboardType="number-pad"
          maxLength={largoNumero(area) + 2}
          placeholder={'4123456'.slice(0, largoNumero(area))}
          placeholderTextColor={t.textoSuave}
          accessibilityLabel="Número, sin el 15"
          style={[st.input, st.num, { color: t.texto, backgroundColor: t.superficie2, borderColor: verError ? t.peligro : t.borde }]}
        />
      </View>
      <Text style={[st.ayuda, { color: verError ? t.peligro : t.textoSuave }]}>
        {verError ? error : 'Código de área sin el 0 y número sin el 15.'}
      </Text>
    </View>
  );
}

const st = StyleSheet.create({
  etiqueta: { fontWeight: '600', fontSize: 14, marginBottom: 6 },
  fila: { flexDirection: 'row', gap: 8 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11, fontSize: 16, letterSpacing: 0.5 },
  area: { width: 80, textAlign: 'center' },
  num: { flex: 1 },
  ayuda: { fontSize: 12.5, marginTop: 5 },
});
