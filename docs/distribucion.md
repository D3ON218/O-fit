# Compilación y distribución (APK de Android)

El APK *release* lleva el código JavaScript empaquetado dentro, así que funciona sin Metro ni computadora. Se firma con una llave propia que **no** está en el repositorio.

## Herramientas

- Node.js y las dependencias del proyecto (`npm install`)
- Android SDK y JDK 17 o superior (vienen con Android Studio)
- `adb` para instalar en el teléfono (Android SDK → `platform-tools`)
- `.env.local` con las variables de Supabase y PowerSync. Se incrustan en el APK al compilar, por eso deben existir antes del build.

## 1. Crear la llave de firma (una sola vez)

Guárdala fuera del proyecto y no la subas a GitHub:

```bash
mkdir -p ~/keystores
keytool -genkeypair -v -storetype PKCS12 \
  -keystore ~/keystores/ofit-release.jks \
  -alias ofit -keyalg RSA -keysize 2048 -validity 10000
```

Si `keytool` no está en el PATH, usa el que trae Android Studio, por ejemplo `/opt/android-studio/jbr/bin/keytool`.

## 2. Decirle a Gradle dónde está la llave

Agrega esto a `~/.gradle/gradle.properties` (en tu carpeta personal, **no** en el proyecto):

```properties
OFIT_UPLOAD_STORE_FILE=/home/<tu-usuario>/keystores/ofit-release.jks
OFIT_UPLOAD_STORE_PASSWORD=<la contraseña que elegiste>
OFIT_UPLOAD_KEY_ALIAS=ofit
OFIT_UPLOAD_KEY_PASSWORD=<la contraseña que elegiste>
```

El plugin [`plugins/with-release-signing.js`](../plugins/with-release-signing.js) agrega esa configuración al `android/app/build.gradle` generado. Si las propiedades no existen, el release se firma con la llave de depuración, así que el build no falla.

## 3. Generar el APK

```bash
npm run apk
```

Equivale a:

```bash
npx expo prebuild --platform android --no-install
cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
```

`arm64-v8a` cubre prácticamente todos los teléfonos actuales y hace el build mucho más rápido. Para incluir todas las arquitecturas, quita esa opción.

El APK queda en:

```
android/app/build/outputs/apk/release/app-release.apk
```

## 4. Instalar y verificar

Con el teléfono conectado por USB y la depuración USB activada:

```bash
adb install -r android/app/build/outputs/apk/release/app-release.apk
```

O copia el APK al teléfono (por Drive, WhatsApp o un cable) y ábrelo; Android pedirá permitir "instalar apps desconocidas".

Para comprobar la firma:

```bash
$ANDROID_HOME/build-tools/*/apksigner verify --print-certs android/app/build/outputs/apk/release/app-release.apk
```

Debe mostrar el certificado de tu llave (`CN=` con los datos que pusiste en `keytool`), no `Android Debug`.

Verificación en el teléfono:

1. Abre O-fit sin la computadora conectada: debe iniciar sin Metro.
2. Crea un perfil, agrega una prenda con la cámara, cierra la app por completo y vuelve a abrirla: la prenda sigue ahí.
3. Entra a O-fit Cloud y comprueba en Supabase → Table Editor → `garments` que la prenda se subió.

## Notas

- Si ya tenías instalada la versión de desarrollo (`expo run:android`), puede que Android no deje reemplazarla porque está firmada con otra llave. Desinstálala primero (`adb uninstall com.anonymous.Ofit`).
- La carpeta `android/` se genera con `expo prebuild` y está en `.gitignore`. La configuración nativa vive en `app.json` y en el plugin.
- Alternativa en la nube sin Android Studio: `npx eas-cli@latest build --platform android --profile preview` con un perfil `preview` de tipo APK en `eas.json`; EAS guarda la llave en su servidor.
