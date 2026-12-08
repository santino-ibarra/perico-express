// =========================================================
// Seguimiento de un paquete por su código (no muestra datos personales)
// =========================================================
import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, ScrollView, StyleSheet } from 'react-native';
import { useTema } from '../tema';
import { api } from '../api';
import { Tarjeta, Boton, Chip } from '../componentes/ui';

const ESTADOS = {
  deposito: { titulo: 'En nuestro depósito', texto: 'Tu paquete está en un depósito de Perico Express.', color: 'primario' },
  transito: { titulo: 'En viaje', texto: 'Tu paquete está viajando.', color: 'info' },
  reparto: { titulo: 'Salió a reparto', texto: 'Un repartidor lo está llevando. ¡Hoy llega!', color: 'aviso' },
  entregado: { titulo: 'Entregado', texto: 'El paquete ya fue entregado.', color: 'primario' },
  devuelto: { titulo: 'Devuelto', texto: 'El paquete fue devuelto al remitente.', color: 'peligro' },
  retenido: { titulo: 'Con una demora', texto: 'Tuvimos un inconveniente con la entrega. Escribinos y lo coordinamos.', color: 'peligro' },
};
const PASOS = [
  { nombre: 'Recibido', estados: ['deposito', 'transito', 'reparto', 'entregado', 'retenido'] },
  { nombre: 'En viaje', estados: ['transito', 'reparto', 'entregado'] },
  { nombre: 'En reparto', estados: ['reparto', 'entregado'] },
  { nombre: 'Entregado', estados: ['entregado'] },
];
const fecha = (iso) => (iso ? new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');

export default function Seguimiento({ codigoInicial }) {
  const t = useTema();
  const [codigo, setCodigo] = useState('');
  const [p, setP] = useState(null);
  const [msg, setMsg] = useState('');
  const [buscando, setBuscando] = useState(false);

  async function buscar(c) {
    const cod = String(c || codigo).trim().toUpperCase();
    if (!cod) return;
    setCodigo(cod);
    // R-000012 es el número del pedido de retiro, no de un paquete
    if (/^R-?\d+$/.test(cod)) {
      setP(null);
      setMsg(`${cod} es el número de tu pedido de retiro, no el código de un paquete. Fijate en "Mis pedidos": cuando retiremos el paquete, ahí aparece su código de seguimiento (empieza con PE).`);
      return;
    }
    setBuscando(true);
    setMsg('');
    setP(null);
    try {
      const r = await api.seguimiento(cod);
      if (!r) setMsg(`No encontramos el paquete ${cod}. Revisá que el código esté bien escrito.`);
      else setP(r);
    } catch (e) {
      setMsg(e.message);
    } finally {
      setBuscando(false);
    }
  }

  useEffect(() => { if (codigoInicial) buscar(codigoInicial.split('#')[0]); }, [codigoInicial]);

  const est = p ? ESTADOS[p.estado] || { titulo: p.estado, texto: '', color: 'textoSuave' } : null;
  return (
    <ScrollView contentContainerStyle={st.pantalla} keyboardShouldPersistTaps="handled">
      <Tarjeta titulo="¿Dónde está mi paquete?">
        <Text style={{ color: t.textoSuave, marginBottom: 10 }}>Escribí el código que figura en la etiqueta (ej: PE0000123).</Text>
        <TextInput
          value={codigo}
          onChangeText={setCodigo}
          onSubmitEditing={() => buscar()}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={60}
          placeholder="PE0000123"
          placeholderTextColor={t.textoSuave}
          returnKeyType="search"
          style={[st.input, { color: t.texto, backgroundColor: t.superficie2, borderColor: t.borde }]}
        />
        <Boton texto="Buscar" onPress={() => buscar()} cargando={buscando} estilo={{ marginTop: 10 }} />
      </Tarjeta>

      {msg ? <View style={[st.aviso, { backgroundColor: t.peligroSuave }]}><Text style={{ color: t.peligro }}>{msg}</Text></View> : null}

      {p ? (
        <Tarjeta>
          <View style={st.cabeza}>
            <Text style={[st.codigo, { color: t.texto }]}>{p.codigo}</Text>
            <Chip texto={est.titulo} color={est.color} />
          </View>
          <Text style={{ color: t.texto, fontSize: 15, marginBottom: 14 }}>
            {est.texto}{p.estado === 'deposito' && p.deposito ? ` (${p.deposito})` : ''}
          </Text>
          {p.estado !== 'devuelto' ? (
            <View style={st.pasos}>
              {PASOS.map((s, i) => {
                const hecho = s.estados.includes(p.estado);
                return (
                  <View key={s.nombre} style={st.paso}>
                    <View style={[st.punto, { backgroundColor: hecho ? t.primario : t.borde }]}>
                      <Text style={{ color: hecho ? t.sobrePrimario : t.textoSuave, fontWeight: '800', fontSize: 12 }}>{hecho ? '✓' : i + 1}</Text>
                    </View>
                    <Text style={{ color: hecho ? t.texto : t.textoSuave, fontSize: 12, textAlign: 'center', fontWeight: hecho ? '700' : '400' }}>{s.nombre}</Text>
                  </View>
                );
              })}
            </View>
          ) : null}
          {p.destino ? <Text style={{ color: t.textoSuave }}>Destino: <Text style={{ color: t.texto }}>{p.destino}</Text></Text> : null}
          <Text style={{ color: t.textoSuave }}>Ingresó: <Text style={{ color: t.texto }}>{fecha(p.creado)}</Text></Text>
          <Text style={{ color: t.textoSuave }}>{p.entregado ? 'Entregado' : 'Última novedad'}: <Text style={{ color: t.texto }}>{fecha(p.entregado || p.actualizado)}</Text></Text>
          {p.eventos && p.eventos.length ? (
            <View style={{ marginTop: 14 }}>
              <Text style={{ color: t.texto, fontWeight: '800', fontSize: 16, marginBottom: 8 }}>Recorrido</Text>
              {p.eventos.slice().reverse().map((ev, i) => (
                <View key={i} style={[st.evento, { borderColor: t.borde }]}>
                  <Text style={{ color: t.texto, fontWeight: '700', flex: 1 }}>
                    {(ESTADOS[ev.estado] || { titulo: ev.estado }).titulo}{ev.deposito ? ` · Depósito ${ev.deposito}` : ''}
                  </Text>
                  <Text style={{ color: t.textoSuave }}>{fecha(ev.fecha)}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </Tarjeta>
      ) : null}
    </ScrollView>
  );
}

const st = StyleSheet.create({
  pantalla: { padding: 16, paddingBottom: 40 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 12, fontSize: 18, fontFamily: 'monospace', letterSpacing: 1 },
  aviso: { borderRadius: 12, padding: 12, marginBottom: 12 },
  cabeza: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 8 },
  codigo: { fontSize: 20, fontWeight: '800', fontFamily: 'monospace' },
  pasos: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 14 },
  paso: { alignItems: 'center', flex: 1, gap: 4 },
  punto: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  evento: { flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 1, paddingVertical: 8, gap: 8 },
});
