// =========================================================
// Genera el APK firmado de Perico Retiros (React Native) → descargas/Perico-Retiros.apk
// Uso (en esta carpeta):  npm run apk
// La primera vez tarda varios minutos (descarga Gradle y compila todo).
// Usa la misma firma que la app anterior (../privado/firma-app — NO compartir), así se instala como actualización.
// =========================================================
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const AQUI = __dirname;
const ANDROID = path.join(AQUI, 'android');
const FIRMA = path.join(AQUI, '..', 'privado', 'firma-app');
const correr = (cmd, cwd = AQUI, env = {}) => execSync(cmd, { cwd, stdio: 'inherit', env: { ...process.env, ...env } });

// 1) Proyecto nativo de Android (se genera desde app.json)
if (!fs.existsSync(ANDROID)) correr('npx expo prebuild --platform android --no-install');

// 2) Java 21 y el SDK de Android (los mismos que usa Android Studio)
const jdk = [path.join(os.homedir(), '.jdks')].filter(fs.existsSync)
  .flatMap((d) => fs.readdirSync(d).filter((n) => /jdk-?21/.test(n)).map((n) => path.join(d, n)))[0];
if (!jdk) throw new Error('No se encontró Java 21 en ' + path.join(os.homedir(), '.jdks'));
const sdk = process.env.ANDROID_HOME || path.join(os.homedir(), 'AppData', 'Local', 'Android', 'Sdk');
const barras = (p) => p.replace(/\\/g, '/');
fs.writeFileSync(path.join(ANDROID, 'local.properties'), `sdk.dir=${barras(sdk)}\n`);
const props = path.join(ANDROID, 'gradle.properties');
let gp = fs.readFileSync(props, 'utf8').replace(/^org\.gradle\.java\.home=.*\n?/m, '');
fs.writeFileSync(props, gp.trimEnd() + `\norg.gradle.java.home=${barras(jdk)}\n`);

// 3) Firma propia de Perico Express (si no está, queda firmada con la clave de prueba)
const gradle = path.join(ANDROID, 'app', 'build.gradle');
let g = fs.readFileSync(gradle, 'utf8');
const conFirma = fs.existsSync(path.join(FIRMA, 'keystore.properties'));
if (conFirma && !g.includes('perico-firma')) {
  g = g.replace(/signingConfigs \{/, `signingConfigs {
        // perico-firma: la misma clave que la app anterior
        release {
            def p = new Properties()
            file('${barras(path.join(FIRMA, 'keystore.properties'))}').withInputStream { p.load(it) }
            storeFile file('${barras(FIRMA)}/' + p['storeFile'])
            storePassword p['storePassword']
            keyAlias p['keyAlias']
            keyPassword p['keyPassword']
        }`);
  g = g.replace(/(release \{\s*\n\s*\/\/ Caution![^\n]*\n\s*\/\/ see[^\n]*\n\s*)signingConfig signingConfigs\.debug/, '$1signingConfig signingConfigs.release');
  fs.writeFileSync(gradle, g);
}

// Solo los celulares actuales (arm64) y el emulador (x86_64): compila mucho más rápido
gp = fs.readFileSync(props, 'utf8').replace(/^reactNativeArchitectures=.*$/m, 'reactNativeArchitectures=arm64-v8a,x86_64');
fs.writeFileSync(props, gp);

// 4) Compilar
console.log(`\nCompilando la versión final${conFirma ? ' firmada por Perico Express' : ''} (la primera vez tarda varios minutos)…\n`);
if (process.platform === 'win32') {
  // Windows no acepta rutas de más de 260 letras y React Native las genera muy largas:
  // se compila desde una unidad virtual (ej: R:\) que apunta a la carpeta de arriba
  // (no a esta: algunas herramientas no buscan archivos en la raíz de una unidad).
  const libre = 'RSTUVWXYZ'.split('').find((l) => !fs.existsSync(l + ':\\'));
  if (!libre) throw new Error('No hay ninguna letra de unidad libre para compilar');
  const carpeta = path.basename(AQUI);
  execSync(`subst ${libre}: "${path.dirname(AQUI)}"`);
  try {
    correr(`"${libre}:\\${carpeta}\\android\\gradlew.bat" assembleRelease`, `${libre}:\\${carpeta}\\android`);
  } finally {
    execSync(`subst ${libre}: /D`);
  }
} else {
  correr('./gradlew assembleRelease', ANDROID);
}

// 5) Copiar el APK
const apk = path.join(ANDROID, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
const destinos = [path.join(AQUI, '..', 'descargas', 'Perico-Retiros.apk')];
destinos.forEach((d) => { fs.mkdirSync(path.dirname(d), { recursive: true }); fs.copyFileSync(apk, d); });
const mb = (fs.statSync(apk).size / 1048576).toFixed(1);
console.log(`\nListo: ${destinos[0]} (${mb} MB${conFirma ? ', firmada' : ''})`);
console.log('(se publica junto con el sistema con preparar-publicacion.bat)');
