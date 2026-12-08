// =========================================================
// Perico Express — App de Android (React Native + Expo)
// Al abrirla se elige cómo ingresar:
//  - Cliente:  pestañas Pedir retiro · Mis pedidos · Seguimiento · Ajustes (sin cuenta)
//  - Personal: el sistema del personal (iniciar sesión) dentro de la app (pantallas/Personal.js)
// Habla con la misma API REST en PHP que usa el sistema web. La app recuerda la última opción elegida.
//
// Conceptos de React Native que se usan en toda la app:
//  - Componente: una función que devuelve lo que se ve (<View>, <Text>…), como una pieza de LEGO.
//  - props: los datos que un componente recibe de su "padre" (ej: <MisPedidos activa={true} />).
//  - useState: guarda un dato que, al cambiar, vuelve a dibujar el componente (ej: la pestaña elegida).
//  - useEffect: corre código cuando algo cambia (ej: cargar los pedidos al abrir la pestaña).
// No hay HTML ni CSS: <View> es una caja, <Text> un texto y los estilos son objetos de JavaScript.
// =========================================================
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, Pressable, StyleSheet, BackHandler } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { useTema } from './src/tema';
import PedirRetiro from './src/pantallas/PedirRetiro';
import MisPedidos from './src/pantallas/MisPedidos';
import Seguimiento from './src/pantallas/Seguimiento';
import Ajustes from './src/pantallas/Ajustes';
import Inicio from './src/pantallas/Inicio';
import Personal from './src/pantallas/Personal';
import { servidor } from './src/api';

const CLAVE_MODO = 'perico_modo';   // última forma de ingresar elegida: 'cliente' o 'personal'
// El sistema del personal está al lado de la API: …/perico/api → …/perico/sistema/
const urlDelSistema = (api) => String(api || '').replace(/\/+$/, '').replace(/\/api$/, '') + '/sistema/';

const PESTANAS = [
  { id: 'pedir', texto: 'Pedir retiro', icono: '📦' },
  { id: 'pedidos', texto: 'Mis pedidos', icono: '🧾' },
  { id: 'seguir', texto: 'Seguimiento', icono: '🔎' },
  { id: 'ajustes', texto: 'Ajustes', icono: '⚙️' },
];

function Cliente({ salir }) {
  const t = useTema();                                  // colores según el modo claro/oscuro del celular
  const [pestana, setPestana] = useState('pedir');      // pestaña visible; setPestana la cambia y redibuja
  const [codigoSeguir, setCodigoSeguir] = useState(null);

  const verPaquete = (codigo) => { setCodigoSeguir(codigo + '#' + Date.now()); setPestana('seguir'); };

  return (
    <SafeAreaView style={[st.raiz, { backgroundColor: t.barra }]} edges={['top']}>
      <StatusBar style="light" />
      <View style={[st.barra, { backgroundColor: t.barra }]}>
        <View style={st.logo}><Text style={st.logoTxt}>🦜</Text></View>
        <View>
          <Text style={[st.marca, { color: t.barraTexto }]}>Perico <Text style={{ fontWeight: '400' }}>Express</Text></Text>
          <Text style={[st.sub, { color: t.barraTexto }]}>RETIROS A DOMICILIO</Text>
        </View>
        <Pressable onPress={salir} style={st.cambiar} accessibilityRole="button" accessibilityLabel="Volver al inicio">
          <Text style={[st.cambiarTxt, { color: t.barraTexto }]}>Inicio</Text>
        </Pressable>
      </View>
      <View style={[st.cuerpo, { backgroundColor: t.fondo }]}>
        {/* Las pantallas quedan montadas para no perder lo que se estaba escribiendo */}
        <View style={[st.pantalla, pestana !== 'pedir' && st.oculta]}>
          <PedirRetiro alTerminar={() => setPestana('pedidos')} />
        </View>
        <View style={[st.pantalla, pestana !== 'pedidos' && st.oculta]}>
          <MisPedidos activa={pestana === 'pedidos'} verPaquete={verPaquete} pedirNuevo={() => setPestana('pedir')} />
        </View>
        <View style={[st.pantalla, pestana !== 'seguir' && st.oculta]}>
          <Seguimiento codigoInicial={codigoSeguir} />
        </View>
        <View style={[st.pantalla, pestana !== 'ajustes' && st.oculta]}>
          <Ajustes />
        </View>
      </View>
      <SafeAreaView edges={['bottom']} style={{ backgroundColor: t.superficie }}>
        <View style={[st.tabs, { backgroundColor: t.superficie, borderTopColor: t.borde }]}>
          {PESTANAS.map((p) => {
            const activa = p.id === pestana;
            return (
              <Pressable key={p.id} onPress={() => setPestana(p.id)} style={st.tab} accessibilityRole="tab" accessibilityState={{ selected: activa }}>
                <View style={[st.tabIcono, activa && { backgroundColor: t.primarioSuave }]}>
                  <Text style={{ fontSize: 20 }}>{p.icono}</Text>
                </View>
                <Text style={[st.tabTxt, { color: activa ? t.primario : t.textoSuave, fontWeight: activa ? '700' : '500' }]}>{p.texto}</Text>
              </Pressable>
            );
          })}
        </View>
      </SafeAreaView>
    </SafeAreaView>
  );
}

// Ajustes del servidor abiertos desde el inicio (sirven para el cliente y para el personal)
function AjustesSueltos({ salir }) {
  const t = useTema();
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { salir(); return true; });
    return () => sub.remove();
  }, [salir]);
  return (
    <SafeAreaView style={[st.raiz, { backgroundColor: t.barra }]} edges={['top']}>
      <StatusBar style="light" />
      <View style={[st.barra, { backgroundColor: t.barra }]}>
        <Pressable onPress={salir} style={[st.cambiar, { marginLeft: 0 }]}><Text style={[st.cambiarTxt, { color: t.barraTexto }]}>‹ Inicio</Text></Pressable>
        <Text style={[st.marca, { color: t.barraTexto, fontSize: 18 }]}>Servidor</Text>
      </View>
      <View style={{ flex: 1, backgroundColor: t.fondo }}><Ajustes /></View>
    </SafeAreaView>
  );
}

function Contenido() {
  const t = useTema();
  const [modo, setModo] = useState(null);         // null = cargando · 'inicio' · 'cliente' · 'personal' · 'ajustes'
  const [api, setApi] = useState('');

  // Al abrir: la dirección del servidor y la última forma de ingresar
  useEffect(() => {
    (async () => {
      setApi(await servidor());
      let m = null;
      try { m = await AsyncStorage.getItem(CLAVE_MODO); } catch (e) { /* sin almacenamiento */ }
      setModo(m === 'cliente' || m === 'personal' ? m : 'inicio');
    })();
  }, []);

  const elegir = useCallback(async (m) => {
    if (m === 'cliente' || m === 'personal') AsyncStorage.setItem(CLAVE_MODO, m).catch(() => {});
    setApi(await servidor());   // por si se cambió en Ajustes
    setModo(m);
  }, []);
  const alInicio = useCallback(() => {
    AsyncStorage.removeItem(CLAVE_MODO).catch(() => {});
    servidor().then(setApi);
    setModo('inicio');
  }, []);

  if (!modo) return <View style={{ flex: 1, backgroundColor: t.fondo }} />;
  if (modo === 'cliente') return <Cliente salir={alInicio} />;
  if (modo === 'ajustes') return <AjustesSueltos salir={alInicio} />;
  if (modo === 'personal') {
    return (
      <SafeAreaView style={[st.raiz, { backgroundColor: t.barra }]} edges={['top', 'bottom']}>
        <StatusBar style="light" />
        <Personal urlSistema={urlDelSistema(api)} salir={alInicio} />
      </SafeAreaView>
    );
  }
  return (
    <SafeAreaView style={[st.raiz, { backgroundColor: t.fondo }]} edges={['top', 'bottom']}>
      <StatusBar style={t.oscuro ? 'light' : 'dark'} />
      <Inicio elegir={elegir} servidorTexto={api} />
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <Contenido />
    </SafeAreaProvider>
  );
}

const st = StyleSheet.create({
  raiz: { flex: 1 },
  cambiar: { marginLeft: 'auto', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.14)' },
  cambiarTxt: { fontSize: 14, fontWeight: '700' },
  barra: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  logo: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#ffffff', alignItems: 'center', justifyContent: 'center' },
  logoTxt: { fontSize: 22 },
  marca: { fontSize: 20, fontWeight: '800' },
  sub: { fontSize: 11, letterSpacing: 1.2, opacity: 0.85 },
  cuerpo: { flex: 1 },
  pantalla: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  oculta: { display: 'none' },
  tabs: { flexDirection: 'row', borderTopWidth: 1, paddingTop: 6, paddingBottom: 6 },
  tab: { flex: 1, alignItems: 'center', gap: 2 },
  tabIcono: { paddingHorizontal: 14, paddingVertical: 3, borderRadius: 999 },
  tabTxt: { fontSize: 11.5 },
});
