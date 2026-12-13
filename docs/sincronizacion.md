# Sincronización en la nube (Supabase + PowerSync)

O-fit guarda el clóset en una base SQLite local administrada por **PowerSync**. Funciona sin internet y sin cuenta. Al iniciar sesión con una cuenta de **Supabase**, PowerSync sube los cambios pendientes y descarga los de tus otros dispositivos.

```
App (SQLite local) ──cambios──▶ Supabase (Postgres + Storage)
        ▲                               │ replicación lógica
        └──────── PowerSync Service ◀───┘
```

- **Se sincronizan:** perfiles, prendas, outfits favoritos y sus fotos (bucket privado `prendas`, una carpeta por cuenta).
- **Solo en el dispositivo:** las fotos pendientes del Selector y las preferencias (perfil actual, elegir perfil al abrir, sonido de cámara).
- **Closet existente:** la primera vez que abre la nueva versión, la app copia lo que había en AsyncStorage a SQLite. Al iniciar sesión, eso se sube a la cuenta.
- **Cerrar sesión de la cuenta** borra la copia local (los datos siguen en la nube). Si hay cambios sin subir, la app avisa antes.
- **Web:** PowerSync necesita SQLite nativo, así que en web el clóset sigue solo en el navegador y la opción de nube no aparece.

## 1. Supabase

1. Crea un proyecto en [supabase.com](https://supabase.com).
2. En **SQL Editor**, ejecuta [`supabase/migrations/20261213000000_closet_sync.sql`](../supabase/migrations/20261213000000_closet_sync.sql). Crea las tablas, las políticas RLS, el bucket `prendas` y la publicación `powersync`.
3. En el mismo editor, crea el rol para PowerSync con una contraseña tuya (no la subas al repo):
   ```sql
   create role powersync_role with replication bypassrls login password '<tu-contraseña>';
   grant select on public.profiles, public.garments, public.favorites to powersync_role;
   ```
4. En **Authentication → Providers**, deja activo **Email**. Si quieres probar rápido, puedes desactivar "Confirm email".

## 2. PowerSync

1. Crea una instancia en [powersync.com](https://www.powersync.com) y conéctala a la base de Supabase con el rol `powersync_role` (usa la cadena de conexión directa de Supabase).
2. En **Client Auth**, activa **Use Supabase Auth**. Si tu proyecto usa las nuevas JWT signing keys, deja vacío el campo del secreto.
3. En **Sync Streams**, pega [`powersync/sync-config.yaml`](../powersync/sync-config.yaml) y despliega.
4. Copia la URL de la instancia.

## 3. App

1. Copia `.env.example` a `.env.local` y llena las tres variables.
2. PowerSync usa módulos nativos (`@op-engineering/op-sqlite`), así que **Expo Go ya no sirve**. Usa un development build:
   ```bash
   npx expo run:android   # o run:ios
   # o en la nube:
   npx eas-cli@latest build --profile development
   ```
3. Abre el perfil → **Sincronizar en la nube** → crea una cuenta o inicia sesión.

## Archivos

| Archivo | Qué hace |
| --- | --- |
| `src/sync/schema.ts` | Esquema SQLite local de PowerSync |
| `src/sync/db.ts` | Base de datos, token de Supabase y subida de cambios (sube la foto antes que la fila) |
| `src/sync/photo-sync.ts` | Descarga las fotos que faltan y limpia las huérfanas |
| `src/sync/account.tsx` | Sesión, conexión y estado de sincronización |
| `src/sync/migrate.ts` | Migración única desde AsyncStorage |
| `src/store/closet.tsx` | El clóset sobre SQLite (misma API que antes para las pantallas) |
| `src/store/closet.web.tsx` | Versión web, solo local |
| `src/components/account-panel.tsx` | Inicio de sesión y estado en el perfil |
