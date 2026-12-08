// =========================================================
// Personal: el sistema del personal (el mismo de la web) dentro de la app.
// Se abre {servidor}/perico/sistema/ en un WebView: iniciar sesión, escanear con la cámara,
// entregas con foto y firma, retiros, gastos, ganancias… todo lo que ya tiene la web.
//  - La cámara para escanear necesita https (por ejemplo el link de ngrok o el hosting).
//  - Los links a WhatsApp, Google Maps o teléfono se abren en sus propias apps.
//  - El botón "atrás" del celular vuelve dentro del sistema; al principio, vuelve al inicio de la app.
// =========================================================
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, ActivityIndicator, BackHandler, Linking, StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';
import Constants from 'expo-constants';
import { useTema } from '../tema';
import { Boton } from '../componentes/ui';

// Identificación propia (no de navegador): así el aviso de ngrok no frena los pedidos al servidor
const AGENTE = 'PericoExpressApp/' + ((Constants.expoConfig && Constants.expoConfig.version) || '2') + ' (Android; personal)';

export default function Personal({ urlSistema, salir }) {
  const t = useTema();
  const web = useRef(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);
  const [puedeVolver, setPuedeVolver] = useState(false);
  // Separa "https://servidor" y "/ruta" (sin depender de URL(), que en React Native está incompleto)
  const partes = (url) => { const m = String(url).match(/^(https?:\/\/[^/?#]+)([^?#]*)/i); return m ? { origen: m[1].toLowerCase(), ruta: m[2] || '/' } : null; };
  const origen = (partes(urlSistema) || {}).origen;

  // Botón "atrás" del celular
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (puedeVolver && web.current) { web.current.goBack(); return true; }
      salir();
      return true;
    });
    return () => sub.remove();
  }, [puedeVolver, salir]);

  // Qué links se abren dentro de la app y cuáles afuera
  function permitir(req) {
    const url = req.url || '';
    if (url.startsWith('about:') || url.startsWith('blob:') || url.startsWith('data:')) return true;
    if (!/^https?:/i.test(url)) { Linking.openURL(url).catch(() => {}); return false; }   // tel:, whatsapp:, intent:
    const u = partes(url);
    if (!u) return false;
    if (u.origen !== origen) { Linking.openURL(url).catch(() => {}); return false; }   // wa.me, Google Maps…
    // "Volver a la página" del sistema → vuelve al inicio de la app
    if (!/\/sistema\//.test(u.ruta) && !/\/api\//.test(u.ruta)) { salir(); return false; }
    return true;
  }

  return (
    <View style={{ flex: 1, backgroundColor: t.fondo }}>
      <View style={[st.barra, { backgroundColor: t.barra }]}>
        <Pressable onPress={salir} style={st.volver} accessibilityRole="button" accessibilityLabel="Volver al inicio">
          <Text style={[st.volverTxt, { color: t.barraTexto }]}>‹ Inicio</Text>
        </Pressable>
        <Text style={[st.titulo, { color: t.barraTexto }]}>Personal</Text>
        <Pressable onPress={() => { setError(null); web.current && web.current.reload(); }} style={st.volver} accessibilityRole="button" accessibilityLabel="Recargar">
          <Text style={[st.volverTxt, { color: t.barraTexto }]}>⟳</Text>
        </Pressable>
      </View>

      {error ? (
        <View style={st.error}>
          <Text style={{ fontSize: 40 }}>📡</Text>
          <Text style={[st.errTitulo, { color: t.texto }]}>No se pudo abrir el sistema</Text>
          <Text style={{ color: t.textoSuave, textAlign: 'center', lineHeight: 20 }}>
            Revisá que haya internet y que la dirección del servidor sea correcta (en el inicio: "Cambiar servidor").{'\n'}{urlSistema}
          </Text>
          <Boton texto="Probar de nuevo" onPress={() => { setError(null); setCargando(true); web.current && web.current.reload(); }} estilo={{ alignSelf: 'stretch', marginTop: 16 }} />
          <Boton texto="Volver al inicio" tipo="secundario" onPress={salir} estilo={{ alignSelf: 'stretch', marginTop: 10 }} />
        </View>
      ) : null}

      <WebView
        ref={web}
        source={{ uri: urlSistema }}
        // Si hubo error se achica a nada (queda montado para poder recargar) y se ve solo el aviso de arriba
        style={error ? { flex: 0, height: 0, opacity: 0 } : { flex: 1 }}
        renderError={() => <View />}
        userAgent={AGENTE}
        javaScriptEnabled
        domStorageEnabled
        allowFileAccess
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        geolocationEnabled
        setSupportMultipleWindows={false}
        originWhitelist={['*']}
        onShouldStartLoadWithRequest={permitir}
        // Dentro de la app, el botón "Volver a la página" del login sobra: la app ya tiene "‹ Inicio"
        injectedJavaScript={"(function(){var s=document.createElement('style');s.textContent='.login-volver{display:none!important}';document.head.appendChild(s);})();true;"}
        onNavigationStateChange={(n) => setPuedeVolver(n.canGoBack)}
        onLoadStart={() => setCargando(true)}
        onLoadEnd={() => setCargando(false)}
        onError={(e) => setError(e.nativeEvent.description || 'error')}
        onHttpError={(e) => { if (e.nativeEvent.statusCode >= 500) setError('Error ' + e.nativeEvent.statusCode); }}
      />
      {cargando && !error ? (
        <View style={st.cargando} pointerEvents="none">
          <ActivityIndicator size="large" color={t.primario} />
          <Text style={{ color: t.textoSuave, marginTop: 10 }}>Abriendo el sistema…</Text>
        </View>
      ) : null}
    </View>
  );
}

const st = StyleSheet.create({
  barra: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 6 },
  volver: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
  volverTxt: { fontSize: 17, fontWeight: '700' },
  titulo: { flex: 1, textAlign: 'center', fontSize: 16, fontWeight: '800' },
  error: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 6 },
  errTitulo: { fontSize: 18, fontWeight: '800' },
  cargando: { position: 'absolute', top: 60, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
});
