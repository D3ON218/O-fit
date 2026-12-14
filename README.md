# O-fit

Tu clóset en el celular y un outfit nuevo cada mañana.

O-fit es una app móvil (Expo / React Native) para fotografiar tus prendas, organizarlas por tipo y sortear outfits. Cada perfil tiene su propio clóset, y con una cuenta de **O-fit Cloud** todo se sincroniza entre tus dispositivos.

## Funciones

- **Clóset:** toma fotos de tus prendas o elígelas de la galería, recórtalas y clasifícalas en torso, piernas o calzado.
- **Outfit:** sortea un outfit con una prenda de cada tipo, cambia una sola pieza y guarda tus favoritos.
- **Selector:** carga varias fotos a la vez y clasifícalas después.
- **Perfiles:** varias personas pueden compartir el celular, cada una con su clóset.
- **Administrar perfiles:** elimina varios perfiles a la vez o fusiónalos en uno, conservando el nombre y la foto que elijas o poniendo unos nuevos.
- **O-fit Cloud:** crea una cuenta (nombre, usuario, correo y contraseña) o entra con Google. Tus perfiles, prendas, fotos y outfits se sincronizan entre dispositivos y la app sigue funcionando sin internet.
- **Al iniciar sesión** en un celular que ya tiene perfiles, la app pregunta si juntar todo, quedarse con lo de la cuenta o decidir perfil por perfil.

## Tecnologías

| Parte | Herramienta |
| --- | --- |
| App | Expo SDK 58, React Native, Expo Router, Reanimated |
| Base de datos local | SQLite administrado por PowerSync |
| Nube | Supabase (Auth, Postgres y Storage) |
| Sincronización | PowerSync (Sync Streams) |
| Inicio con Google | Supabase Auth (OAuth) con `expo-web-browser` |

## Primeros pasos

1. Instala las dependencias:
   ```bash
   npm install
   ```
2. Copia `.env.example` a `.env.local` y llena los valores de Supabase y PowerSync. Sin ellos la app funciona igual, pero solo de forma local.
3. Compila e instala la app en un teléfono Android o un emulador:
   ```bash
   npx expo run:android
   ```
   PowerSync usa SQLite nativo, así que **Expo Go no sirve**: hace falta un *development build*. Para compilar se necesita el Android SDK (Android Studio). Si no lo tienes, puedes compilar en la nube con `npx eas-cli@latest build --profile development --platform android`.
4. Después de la primera compilación, los cambios de JavaScript se cargan solos con Metro (`npx expo start`). Solo hay que volver a compilar cuando cambia algo nativo, como una dependencia nueva o `app.json`.

La configuración completa de Supabase, PowerSync y Google está en [docs/sincronizacion.md](docs/sincronizacion.md).

## Estructura

```
src/
  app/          View: pantallas (Expo Router): inicio, perfiles, main, administrar-perfiles, auth-callback
  screens/      View: clóset, outfit, selector, detalle, cámara, favoritos, perfil
  components/   View: botones, íconos, formularios, panel de cuenta
  store/        ViewModel: useCloset() (SQLite en móvil, almacenamiento local en web)
  domain/       Model: reglas de negocio (outfits, validación de cuentas)
  data/         Model: tipos, catálogo y repositorio SQLite
  sync/         Model + ViewModel: Supabase, PowerSync, useAccount() y fotos
  lib/          Fotos, galería y gesto de volver en Android
  theme/        Colores, tipografías y medidas
plugins/        Plugin de Expo para firmar el APK release
supabase/migrations/   Tablas, seguridad (RLS) y bucket de fotos
powersync/             Sync Streams de PowerSync
docs/                  Guías y aviso de privacidad
```

## Comandos útiles

```bash
npx expo start        # servidor de desarrollo
npx expo run:android  # compilar e instalar en Android
npx expo lint         # lint
npx tsc --noEmit      # revisión de tipos
```

## Generar el APK

```bash
npm run apk   # android/app/build/outputs/apk/release/app-release.apk
```

La firma con llave propia y la instalación están en [docs/distribucion.md](docs/distribucion.md).

## Documentación

- [Arquitectura (MVVM), carpetas y flujo de datos](docs/arquitectura.md)
- [Sincronización, cuentas y Google](docs/sincronizacion.md)
- [Compilación y distribución del APK](docs/distribucion.md)
- [Aviso de privacidad](docs/privacidad.md)
