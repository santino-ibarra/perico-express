// Mapa para marcar dónde retiramos el paquete.
// Usa Leaflet + OpenStreetMap dentro de un WebView (no hace falta clave de Google Maps).
// Tocando el mapa (o arrastrando el pin) se avisa la ubicación a la app.
import React, { useEffect, useRef } from 'react';
import { View, StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';
import { CENTRO_MAPA } from '../config';
import { useTema } from '../tema';

const html = (lat, lng) => `<!doctype html><html><head>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.css">
<style>html,body,#m{height:100%;margin:0;background:#e8efe9}</style>
</head><body><div id="m"></div>
<script src="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.js"></script>
<script>
  var mapa = L.map('m', { zoomControl: true }).setView([${lat}, ${lng}], 14);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(mapa);
  var pin = null;
  function avisar(p) { window.ReactNativeWebView.postMessage(JSON.stringify({ lat: p.lat, lng: p.lng })); }
  function ponerPin(lat, lng, centrar) {
    if (!pin) {
      pin = L.marker([lat, lng], { draggable: true }).addTo(mapa);
      pin.on('dragend', function () { avisar(pin.getLatLng()); });
    } else pin.setLatLng([lat, lng]);
    if (centrar) mapa.setView([lat, lng], 17);
  }
  mapa.on('click', function (e) { ponerPin(e.latlng.lat, e.latlng.lng, false); avisar(e.latlng); });
</script></body></html>`;

export default function Mapa({ ubicacion, onCambio }) {
  const t = useTema();
  const web = useRef(null);
  const inicio = useRef(ubicacion || CENTRO_MAPA).current;

  // Cuando la ubicación llega del GPS, se mueve el pin
  useEffect(() => {
    if (ubicacion && web.current) web.current.injectJavaScript(`ponerPin(${ubicacion.lat}, ${ubicacion.lng}, true); true;`);
  }, [ubicacion && ubicacion.desdeGps ? ubicacion.lat + ',' + ubicacion.lng : null]);

  return (
    <View style={[st.caja, { borderColor: t.borde }]}>
      <WebView
        ref={web}
        originWhitelist={['*']}
        source={{ html: html(inicio.lat, inicio.lng), baseUrl: 'https://perico-express.app/' }}
        onMessage={(e) => {
          try { const p = JSON.parse(e.nativeEvent.data); onCambio({ lat: p.lat, lng: p.lng }); } catch (err) { /* nada */ }
        }}
        onLoadEnd={() => { if (ubicacion) web.current.injectJavaScript(`ponerPin(${ubicacion.lat}, ${ubicacion.lng}, true); true;`); }}
        nestedScrollEnabled
        setBuiltInZoomControls={false}
        style={{ flex: 1 }}
      />
    </View>
  );
}

const st = StyleSheet.create({
  caja: { height: 260, borderRadius: 12, overflow: 'hidden', borderWidth: 1, marginBottom: 8 },
});
