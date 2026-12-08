// =========================================================
// Ajustes: dirección del servidor (API en PHP) e información de la app
// =========================================================
import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, Alert, StyleSheet } from 'react-native';
import Constants from 'expo-constants';
import { useTema } from '../tema';
import { api, servidor, cambiarServidor } from '../api';
import { API_POR_DEFECTO } from '../config';
import { Tarjeta, Campo, Boton } from '../componentes/ui';

export default function Ajustes() {
  const t = useTema();
  const [url, setUrl] = useState('');
  const [estado, setEstado] = useState('');
  const [probando, setProbando] = useState(false);

  useEffect(() => { servidor().then(setUrl); }, []);

  async function probarYGuardar() {
    const limpia = url.trim().replace(/\/+$/, '');
    if (!/^https?:\/\/.+/.test(limpia)) { Alert.alert('Dirección no válida', 'Tiene que empezar con http:// o https://'); return; }
    setProbando(true);
    setEstado('');
    try {
      await api.probar(limpia);
      await cambiarServidor(limpia);
      setEstado('ok');
    } catch (e) {
      setEstado('No se pudo conectar: ' + (e.message || 'sin respuesta'));
    } finally {
      setProbando(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={st.pantalla} keyboardShouldPersistTaps="handled">
      <Tarjeta titulo="Servidor de Perico Express">
        <Text style={{ color: t.textoSuave, marginBottom: 10, lineHeight: 20 }}>
          Dirección de la API en PHP. Si el sistema corre en una PC con XAMPP, poné la IP de esa PC en la red wifi
          (por ejemplo http://192.168.0.10/perico/api), o el link público (ej: https://….ngrok-free.dev/perico/api).
          En el emulador de Android la PC es 10.0.2.2. Esta misma dirección la usa el ingreso del personal.
        </Text>
        <Campo etiqueta="Dirección de la API" value={url} onChangeText={setUrl} autoCapitalize="none" autoCorrect={false} keyboardType="url" />
        {estado ? (
          <Text style={{ color: estado === 'ok' ? t.primario : t.peligro, marginBottom: 10, fontWeight: '600' }}>
            {estado === 'ok' ? '✓ Conectado. La dirección quedó guardada.' : estado}
          </Text>
        ) : null}
        <Boton texto="Probar y guardar" onPress={probarYGuardar} cargando={probando} />
        <Boton texto="Volver a la dirección original" tipo="secundario" estilo={{ marginTop: 10 }}
          onPress={async () => { setUrl(await cambiarServidor('')); setEstado(''); }} />
        <Text style={{ color: t.textoSuave, fontSize: 12, marginTop: 8 }}>Original: {API_POR_DEFECTO}</Text>
      </Tarjeta>
      <Tarjeta titulo="Acerca de la app">
        <Text style={{ color: t.texto, lineHeight: 21 }}>
          Perico Express {Constants.expoConfig && Constants.expoConfig.version ? 'v' + Constants.expoConfig.version : ''}{'\n'}
          Clientes: pedir que pasen a buscar un paquete, ver el estado del pedido y seguir los envíos.{'\n'}
          Personal: el sistema del personal (depósito, repartidor y administrador) dentro de la app.
        </Text>
        <Text style={{ color: t.textoSuave, marginTop: 8, fontSize: 13 }}>Hecha con React Native (Expo). Usa la misma API REST en PHP que el sistema web.</Text>
      </Tarjeta>
    </ScrollView>
  );
}

const st = StyleSheet.create({ pantalla: { padding: 16, paddingBottom: 40 } });
