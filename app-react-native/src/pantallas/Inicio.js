// =========================================================
// Pantalla de inicio: elegir cómo entrar a la app
//  - Cliente  → pedir retiros, ver mis pedidos y seguir paquetes (sin cuenta)
//  - Personal → sistema del personal (iniciar sesión: depósito, repartidor o administrador)
// =========================================================
import React from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet } from 'react-native';
import { useTema } from '../tema';

function Opcion({ icono, titulo, texto, onPress, t, principal }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [st.opcion, {
        backgroundColor: principal ? t.primario : t.superficie,
        borderColor: principal ? t.primario : t.borde,
        opacity: pressed ? 0.85 : 1,
      }]}
    >
      <View style={[st.opIcono, { backgroundColor: principal ? 'rgba(255,255,255,0.18)' : t.primarioSuave }]}>
        <Text style={{ fontSize: 30 }}>{icono}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[st.opTitulo, { color: principal ? t.sobrePrimario : t.texto }]}>{titulo}</Text>
        <Text style={[st.opTexto, { color: principal ? t.sobrePrimario : t.textoSuave }]}>{texto}</Text>
      </View>
      <Text style={{ fontSize: 26, color: principal ? t.sobrePrimario : t.primario }}>›</Text>
    </Pressable>
  );
}

export default function Inicio({ elegir, servidorTexto }) {
  const t = useTema();
  return (
    <ScrollView contentContainerStyle={[st.pantalla, { backgroundColor: t.fondo }]}>
      <View style={st.cabeza}>
        <View style={[st.logo, { backgroundColor: t.primario }]}><Text style={{ fontSize: 44 }}>🦜</Text></View>
        <Text style={[st.marca, { color: t.texto }]}>Perico <Text style={{ fontWeight: '400' }}>Express</Text></Text>
        <Text style={{ color: t.textoSuave, fontSize: 15 }}>Envíos y retiros en Formosa y El Chorro</Text>
      </View>

      <Text style={[st.pregunta, { color: t.texto }]}>¿Cómo querés ingresar?</Text>
      <Opcion t={t} principal icono="📦" titulo="Ingresar como cliente"
        texto="Pedí que pasen a buscar tu paquete, mirá tus pedidos y seguí tus envíos. No hace falta cuenta."
        onPress={() => elegir('cliente')} />
      <Opcion t={t} icono="🧑‍💼" titulo="Ingresar como personal"
        texto="Depósito, repartidor o administrador: iniciá sesión con tu usuario y contraseña."
        onPress={() => elegir('personal')} />

      <Pressable onPress={() => elegir('ajustes')} style={st.servidor} accessibilityRole="button">
        <Text style={{ color: t.textoSuave, fontSize: 12.5, textAlign: 'center' }}>
          Servidor: {servidorTexto || '…'}{'\n'}<Text style={{ color: t.primario, fontWeight: '700' }}>⚙ Cambiar servidor</Text>
        </Text>
      </Pressable>
    </ScrollView>
  );
}

const st = StyleSheet.create({
  pantalla: { flexGrow: 1, padding: 20, paddingTop: 36, gap: 14 },
  cabeza: { alignItems: 'center', gap: 6, marginBottom: 12 },
  logo: { width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  marca: { fontSize: 30, fontWeight: '800' },
  pregunta: { fontSize: 18, fontWeight: '800', marginTop: 4 },
  opcion: { flexDirection: 'row', alignItems: 'center', gap: 14, borderWidth: 1.5, borderRadius: 18, padding: 16 },
  opIcono: { width: 58, height: 58, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  opTitulo: { fontSize: 18, fontWeight: '800', marginBottom: 3 },
  opTexto: { fontSize: 14, lineHeight: 19 },
  servidor: { marginTop: 'auto', paddingVertical: 18 },
});
