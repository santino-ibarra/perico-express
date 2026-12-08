// Colores de Perico Express (verde y blanco), con modo claro y oscuro, iguales a la página web
import { useColorScheme } from 'react-native';

const claro = {
  oscuro: false,
  fondo: '#f3f8f5',
  superficie: '#ffffff',
  superficie2: '#effaf3',
  borde: '#dbe9e0',
  texto: '#11261a',
  textoSuave: '#5c7466',
  primario: '#138a48',
  primarioSuave: '#d7f3e1',
  sobrePrimario: '#ffffff',
  barra: '#0f6e3a',
  barraTexto: '#ffffff',
  peligro: '#c62f2f',
  peligroSuave: '#fde8e8',
  aviso: '#b7791f',
  avisoSuave: '#fdf3dc',
  info: '#1d6fb8',
  infoSuave: '#e1eefa',
};

const oscuro = {
  oscuro: true,
  fondo: '#08130d',
  superficie: '#0f1f16',
  superficie2: '#132a1d',
  borde: '#1f3a2a',
  texto: '#ecf7f0',
  textoSuave: '#94b3a1',
  primario: '#3fbf74',
  primarioSuave: 'rgba(63,191,116,0.16)',
  sobrePrimario: '#04150b',
  barra: '#0b1a12',
  barraTexto: '#ecf7f0',
  peligro: '#f07070',
  peligroSuave: 'rgba(240,112,112,0.14)',
  aviso: '#f0b955',
  avisoSuave: 'rgba(240,185,85,0.14)',
  info: '#6cb4f0',
  infoSuave: 'rgba(108,180,240,0.14)',
};

export function useTema() {
  return useColorScheme() === 'dark' ? oscuro : claro;
}

// Estados de un retiro y de un paquete, con su color
export const ESTADOS_RETIRO = {
  pendiente: { texto: 'Esperando que lo asignemos', color: 'aviso' },
  asignado: { texto: 'Un repartidor va en camino', color: 'info' },
  retirado: { texto: 'Retirado', color: 'primario' },
  cancelado: { texto: 'Cancelado', color: 'peligro' },
};

export const ESTADOS_PAQUETE = {
  deposito: 'En nuestro depósito',
  transito: 'En viaje',
  reparto: 'En reparto',
  entregado: 'Entregado',
  devuelto: 'Devuelto',
  retenido: 'Con una demora',
};
