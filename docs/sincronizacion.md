# O-fit Cloud: sincronización, cuentas y Google

O-fit guarda el clóset en una base SQLite local administrada por **PowerSync**. Funciona sin internet y sin cuenta. Al entrar a **O-fit Cloud** (una cuenta de Supabase), PowerSync sube los cambios pendientes y descarga los de tus otros dispositivos.

```
App (SQLite local) ──cambios──▶ Supabase (Postgres + Storage)
        ▲                               │ replicación lógica
        └──────── PowerSync Service ◀───┘
```

## Cómo funciona

- **Se sincronizan:** perfiles, prendas, outfits favoritos y sus fotos (bucket privado `prendas`, una carpeta por cuenta). Cada cuenta solo puede leer y escribir lo suyo (RLS).
- **Solo en el dispositivo:** las fotos pendientes del Selector y las preferencias (perfil actual, elegir perfil al abrir, sonido de cámara).
- **Clóset existente:** la primera vez que se abre esta versión, la app copia lo que había en AsyncStorage a SQLite.
- **Primer inicio de sesión en un celular con perfiles propios:** si la cuenta también tiene perfiles, la sincronización espera y la app pregunta:
  - **Juntar todo:** sube los perfiles del celular junto a los de la cuenta.
  - **Quedarme con lo de la cuenta:** borra los perfiles del celular y descarga los de la cuenta.
  - **Elegir perfil por perfil:** cada perfil se sube, se descarta o junta sus prendas con un perfil de la cuenta. Los perfiles con el mismo nombre ya vienen emparejados.

  Si el celular no tiene perfiles, si la cuenta está vacía o si ese celular ya había sincronizado con esa cuenta, no pregunta nada.
- **Cerrar sesión de la cuenta** borra la copia local (los datos siguen en la nube). Si hay cambios sin subir, la app avisa antes.
- **Administrar perfiles** (Perfil → Administrar perfiles): elimina varios perfiles o fusiónalos en uno. Al fusionar, las prendas, outfits y fotos pendientes pasan al perfil que se conserva, con el nombre y la foto de uno de ellos o unos nuevos. Con cuenta, el cambio se sincroniza como cualquier otro.
- **Web:** PowerSync necesita SQLite nativo, así que en web el clóset sigue solo en el navegador y O-fit Cloud no aparece.

## 1. Supabase

1. Crea un proyecto en [supabase.com](https://supabase.com) con **Data API** activado.
2. En **SQL Editor**, ejecuta en orden:
   - [`supabase/migrations/20261213000000_closet_sync.sql`](../supabase/migrations/20261213000000_closet_sync.sql): tablas del clóset, políticas RLS, bucket `prendas` y publicación `powersync`.
   - [`supabase/migrations/20261214000000_accounts.sql`](../supabase/migrations/20261214000000_accounts.sql): tabla `accounts` con el nombre y el **usuario único** de cada cuenta. Un trigger la llena al registrarse.
3. En **Authentication → Sign In / Providers**, deja activo **Email**.
4. En **Authentication → URL Configuration → Redirect URLs**, agrega `ofit://auth-callback`. Es a donde regresan el enlace de confirmación de correo y el inicio con Google. Sin esto, Supabase manda al usuario a `localhost:3000`.
5. En **Project Settings → API Keys** copia la *publishable key* y la URL del proyecto (sin `/rest/v1/`).

## 2. PowerSync

1. Crea una instancia en [powersync.com](https://www.powersync.com). En **Database Connection** usa **Connect Supabase**, elige el proyecto y marca las tablas `profiles`, `garments` y `favorites`. El asistente crea la conexión y el usuario de replicación.
   - Si prefieres hacerlo a mano, crea el rol en el SQL Editor y usa la cadena de conexión directa de Supabase:
     ```sql
     create role powersync_role with replication bypassrls login password '<tu-contraseña>';
     grant select on public.profiles, public.garments, public.favorites to powersync_role;
     ```
2. En **Client Auth**, activa **Use Supabase Auth** y agrega `authenticated` como **JWT audience**. Sin la audiencia, PowerSync responde 401 y no sincroniza.
3. En **Sync Streams**, pega [`powersync/sync-config.yaml`](../powersync/sync-config.yaml) y despliega.
4. Copia la URL de la instancia (botón **Connect**).

## 3. Google

1. En [Google Cloud Console](https://console.cloud.google.com) crea un proyecto y abre **Google Auth Platform**.
2. **Información de la marca:** nombre de la app, correo de soporte, página principal (`https://github.com/D3ON218/O-fit`), política de privacidad (`https://github.com/D3ON218/O-fit/blob/main/docs/privacidad.md`) y dominios autorizados (`github.com` y el dominio de Supabase). No subas logo: con logo, Google exige verificar la app.
3. **Clientes → Crear cliente**, de tipo **Aplicación web**, con este URI de redireccionamiento autorizado:
   ```
   https://<tu-proyecto>.supabase.co/auth/v1/callback
   ```
4. Copia el **ID de cliente** y el **secreto**, y pégalos en Supabase → **Authentication → Sign In / Providers → Google**.
5. **Público → Publicar app.** Como O-fit solo pide nombre, correo y foto, no hace falta verificación y cualquier cuenta de Google puede entrar. En modo prueba, solo entran los correos de la lista de usuarios de prueba.

El inicio con Google abre el navegador del teléfono (`expo-web-browser`) y regresa a la app por `ofit://auth-callback`, así que no necesita SDK nativo de Google ni huella SHA-1.

## 4. App

1. Copia `.env.example` a `.env.local` y llena las tres variables:
   ```
   EXPO_PUBLIC_SUPABASE_URL=https://<tu-proyecto>.supabase.co
   EXPO_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_...
   EXPO_PUBLIC_POWERSYNC_URL=https://<tu-instancia>.powersync.journeyapps.com
   ```
2. PowerSync usa módulos nativos (`@op-engineering/op-sqlite`), así que **Expo Go no sirve**. Usa un development build:
   ```bash
   npx expo run:android   # o run:ios
   # o en la nube:
   npx eas-cli@latest build --profile development
   ```
3. Abre el perfil → **O-fit Cloud** → crea una cuenta o entra con Google.

## Problemas comunes

| Síntoma | Causa |
| --- | --- |
| El enlace del correo abre `localhost:3000` | Falta `ofit://auth-callback` en Redirect URLs |
| "Ese nombre de usuario ya está ocupado" | Otra cuenta ya usa ese usuario (tabla `accounts`) |
| "El acceso con Google aún no está activado" | Falta activar el proveedor Google en Supabase |
| No sincroniza y PowerSync da 401 | Falta `authenticated` como JWT audience en Client Auth |
| `SDK location not found` al compilar | Falta el Android SDK o `ANDROID_HOME` |

## Archivos

| Archivo | Qué hace |
| --- | --- |
| `src/sync/schema.ts` | Esquema SQLite local de PowerSync |
| `src/sync/db.ts` | Base de datos, token de Supabase y subida de cambios (sube la foto antes que la fila) |
| `src/sync/photo-sync.ts` | Descarga las fotos que faltan y limpia las huérfanas |
| `src/sync/account.tsx` | Sesión, registro, Google, enlaces `ofit://auth-callback`, elección al iniciar sesión y estado de sincronización |
| `src/sync/migrate.ts` | Migración única desde AsyncStorage |
| `src/store/closet.tsx` | El clóset sobre SQLite, incluida la fusión de perfiles |
| `src/store/closet.web.tsx` | Versión web, solo local |
| `src/components/account-panel.tsx` | O-fit Cloud: iniciar sesión, crear cuenta, Google y estado |
| `src/components/sign-in-choice.tsx` | Pregunta qué hacer con los perfiles del celular al iniciar sesión |
| `src/app/administrar-perfiles.tsx` | Administrador de perfiles: eliminar y fusionar |
| `src/app/auth-callback.tsx` | Ruta de regreso del correo de confirmación y de Google |
| `supabase/migrations/` | Tablas, RLS, bucket de fotos y cuentas |
| `powersync/sync-config.yaml` | Qué descarga cada cuenta |
