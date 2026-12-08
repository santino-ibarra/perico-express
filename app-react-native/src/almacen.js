// Datos que la app guarda en el celular (AsyncStorage): los códigos de los pedidos y el nombre/teléfono del cliente
import AsyncStorage from '@react-native-async-storage/async-storage';

async function leer(clave, porDefecto) {
  try {
    const v = await AsyncStorage.getItem(clave);
    return v ? JSON.parse(v) : porDefecto;
  } catch (e) {
    return porDefecto;
  }
}
const guardar = (clave, valor) => AsyncStorage.setItem(clave, JSON.stringify(valor)).catch(() => {});

export const almacen = {
  pedidos: () => leer('perico_pedidos', []),
  guardarPedidos: (lista) => guardar('perico_pedidos', lista.slice(0, 20)),
  async agregarPedido(token) {
    const lista = await leer('perico_pedidos', []);
    if (!lista.includes(token)) lista.unshift(token);
    await guardar('perico_pedidos', lista.slice(0, 20));
  },
  datosCliente: () => leer('perico_cliente', {}),
  guardarDatosCliente: (d) => guardar('perico_cliente', d),
};
