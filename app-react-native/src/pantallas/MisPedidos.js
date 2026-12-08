// =========================================================
// Mis pedidos: estado de los retiros que pidió el cliente desde este celular
// (se guardan los códigos secretos de cada pedido; solo ve los suyos)
// =========================================================
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView, RefreshControl, Alert, Pressable, StyleSheet } from 'react-native';
import { useTema, ESTADOS_RETIRO, ESTADOS_PAQUETE } from '../tema';
import { api } from '../api';
import { almacen } from '../almacen';
import { Tarjeta, Boton, Chip } from '../componentes/ui';

const fecha = (iso) => (iso ? new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');

const pesosTxt = (n) => '$ ' + Math.round(Number(n) || 0).toLocaleString('es-AR');

export default function MisPedidos({ activa, verPaquete, pedirNuevo }) {
  const t = useTema();
  const [pedidos, setPedidos] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');

  const cargar = useCallback(async () => {
    setCargando(true);
    setError('');
    try {
      const tokens = await almacen.pedidos();
      if (!tokens.length) { setPedidos([]); return; }
      const lista = await api.misPedidos(tokens);
      // Se olvidan los pedidos que ya no existen
      await almacen.guardarPedidos(tokens.filter((tk) => lista.some((p) => p.token === tk)));
      setPedidos(lista);
    } catch (e) {
      setError(e.message);
      if (pedidos === null) setPedidos([]);
    } finally {
      setCargando(false);
    }
  }, [pedidos]);

  // Se actualiza cada vez que se abre la pestaña
  useEffect(() => { if (activa) cargar(); }, [activa]);

  function cancelar(p) {
    Alert.alert('Cancelar pedido', `¿Cancelar el pedido ${p.numero}?`, [
      { text: 'No', style: 'cancel' },
      {
        text: 'Sí, cancelar', style: 'destructive', onPress: async () => {
          try {
            const r = await api.cancelar(p.token);
            Alert.alert(r.cancelado ? 'Pedido cancelado' : 'No se puede cancelar', r.cancelado ? '' : 'El paquete ya fue retirado.');
            cargar();
          } catch (e) { Alert.alert('Error', e.message); }
        },
      },
    ]);
  }

  return (
    <ScrollView contentContainerStyle={st.pantalla} refreshControl={<RefreshControl refreshing={cargando} onRefresh={cargar} colors={[t.primario]} />}>
      {error ? (
        <View style={[st.aviso, { backgroundColor: t.peligroSuave }]}><Text style={{ color: t.peligro }}>{error}</Text></View>
      ) : null}
      {pedidos && !pedidos.length && !error ? (
        <Tarjeta estilo={{ alignItems: 'center', paddingVertical: 30 }}>
          <Text style={{ fontSize: 40, marginBottom: 8 }}>📦</Text>
          <Text style={[st.vacioTit, { color: t.texto }]}>Todavía no pediste retiros</Text>
          <Text style={{ color: t.textoSuave, textAlign: 'center', marginBottom: 16 }}>Cuando pidas uno, acá vas a ver en qué estado está.</Text>
          <Boton texto="Pedir un retiro" onPress={pedirNuevo} />
        </Tarjeta>
      ) : null}
      {(pedidos || []).map((p) => {
        const est = ESTADOS_RETIRO[p.estado] || { texto: p.estado, color: 'textoSuave' };
        return (
          <Tarjeta key={p.token}>
            <View style={st.cabeza}>
              <Text style={[st.numero, { color: t.texto }]}>{p.numero}</Text>
              <Chip texto={est.texto} color={est.color} />
            </View>
            <Text style={{ color: t.textoSuave, marginBottom: 6 }}>Pedido el {fecha(p.creado)}</Text>
            <Text style={{ color: t.texto }}>📍 {p.direccion}</Text>
            <Text style={{ color: t.texto, marginTop: 2 }}>➜ Para {p.dest_nombre} · {p.cantidad} paquete{p.cantidad === 1 ? '' : 's'}</Text>
            {(() => {
              // Precio: estimado mientras se espera; final (con el peso real) cuando ya se retiró
              const conPrecio = (p.paquetes || []).filter((q) => q.precio != null);
              if (conPrecio.length) {
                const total = conPrecio.reduce((a, q) => a + q.precio, 0);
                const estado = conPrecio.every((q) => q.pagado) ? ' · pagado' : p.paga === 'destinatario' ? ' · lo paga quien lo recibe' : '';
                return <Text style={{ color: t.texto, marginTop: 6 }}>Precio final: <Text style={{ fontWeight: '800', color: t.primario }}>{pesosTxt(total)}</Text>{estado}</Text>;
              }
              if (p.precio_estimado != null && p.estado !== 'cancelado') {
                return <Text style={{ color: t.texto, marginTop: 6 }}>Precio estimado: <Text style={{ fontWeight: '800', color: t.primario }}>{pesosTxt(p.precio_estimado)}</Text> (≈ {String(p.peso_estimado).replace('.', ',')} kg c/u). Se confirma al pesarlo.</Text>;
              }
              return null;
            })()}
            {p.estado === 'asignado' && p.repartidor ? (
              <Text style={{ color: t.info, marginTop: 6, fontWeight: '600' }}>{p.repartidor} pasa a buscarlo.</Text>
            ) : null}
            {p.paquetes && p.paquetes.length ? (
              <View style={{ marginTop: 10, gap: 6 }}>
                <Text style={{ color: t.textoSuave, fontWeight: '600' }}>Seguimiento de tus paquetes:</Text>
                {p.paquetes.map((pq) => (
                  <Pressable key={pq.codigo} onPress={() => verPaquete(pq.codigo)} style={[st.paquete, { borderColor: t.borde, backgroundColor: t.superficie2 }]}>
                    <Text style={{ color: t.texto, fontWeight: '800', fontFamily: 'monospace' }}>{pq.codigo}</Text>
                    <Text style={{ color: t.primario, fontWeight: '600' }}>
                      {pq.precio != null ? `${String(pq.peso).replace('.', ',')} kg · ${pesosTxt(pq.precio)} · ` : ''}{ESTADOS_PAQUETE[pq.estado] || pq.estado} ›
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : p.estado === 'pendiente' || p.estado === 'asignado' ? (
              <Text style={{ color: t.textoSuave, marginTop: 8, fontSize: 13 }}>
                Cuando retiremos el paquete, acá vas a ver su código de seguimiento (empieza con PE).
              </Text>
            ) : null}
            {p.estado === 'pendiente' || p.estado === 'asignado' ? (
              <Boton texto="Cancelar pedido" tipo="peligro" onPress={() => cancelar(p)} estilo={{ marginTop: 12, paddingVertical: 10 }} />
            ) : null}
          </Tarjeta>
        );
      })}
      {pedidos && pedidos.length ? <Text style={[st.pie, { color: t.textoSuave }]}>Deslizá hacia abajo para actualizar.</Text> : null}
    </ScrollView>
  );
}

const st = StyleSheet.create({
  pantalla: { padding: 16, paddingBottom: 40 },
  aviso: { borderRadius: 12, padding: 12, marginBottom: 12 },
  cabeza: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, gap: 8 },
  numero: { fontSize: 18, fontWeight: '800' },
  vacioTit: { fontSize: 18, fontWeight: '800', marginBottom: 6 },
  paquete: { flexDirection: 'row', justifyContent: 'space-between', borderWidth: 1, borderRadius: 10, padding: 10 },
  pie: { textAlign: 'center', fontSize: 13 },
});
