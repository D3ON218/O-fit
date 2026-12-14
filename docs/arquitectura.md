# Arquitectura de O-fit

O-fit sigue el patrón **MVVM (Model – View – ViewModel)**:

- **View:** pantallas y componentes de React Native. Solo dibujan el estado y avisan de lo que hace el usuario. No escriben SQL ni llaman a Supabase.
- **ViewModel:** hooks de React (`useCloset`, `useAccount`) que exponen el estado ya listo para la interfaz y las acciones (`addItem`, `mergeProfiles`, `signIn`…). Deciden *qué* hacer y llaman al modelo.
- **Model:** tipos, reglas de negocio y acceso a datos: repositorio de SQLite, PowerSync, Supabase y archivos de fotos.

## Diagrama

```mermaid
flowchart TB
  subgraph View["View · src/app, src/screens, src/components"]
    A[Pantallas Expo Router<br/>index, perfiles, main,<br/>administrar-perfiles, auth-callback]
    B[Vistas y capas<br/>closet-view, outfit-view, selector-view,<br/>capture-overlay, profile-overlay…]
    C[Componentes<br/>ui, sheet, account-panel,<br/>sign-in-choice, profile-form…]
  end

  subgraph ViewModel["ViewModel · hooks"]
    D["useCloset()<br/>src/store/closet.tsx"]
    E["useAccount()<br/>src/sync/account.tsx"]
    F["useBack()<br/>src/lib/back.ts"]
  end

  subgraph Model["Model · datos y reglas"]
    G[Reglas de negocio<br/>src/domain/outfit.ts<br/>src/domain/account-rules.ts]
    H[Repositorio SQLite<br/>src/data/closet-repository.ts]
    I[Tipos y catálogo<br/>src/data/types.ts, catalog.ts]
    J[Fotos en disco<br/>src/lib/photos.ts]
    K[PowerSync<br/>src/sync/db.ts, schema.ts]
    L[Supabase Auth / Postgres / Storage<br/>src/sync/supabase.ts]
    M[Elección al iniciar sesión<br/>src/sync/sign-in-merge.ts]
  end

  A --> B --> C
  A & B & C -- "estado y acciones" --> D
  C -- "sesión" --> E
  B -- "reglas" --> G
  C -- "validación" --> G
  D --> H & J & I
  E --> L & M & K
  H --> K
  K <-- "sube cambios / descarga" --> L
  K -. "consultas en vivo (useQuery)" .-> D
```

## Carpetas y responsabilidades

| Carpeta / archivo | Capa | Responsabilidad |
| --- | --- | --- |
| `src/app/` | View | Rutas de Expo Router. `_layout.tsx` monta los proveedores (`AccountProvider`, `ClosetProvider`, `SheetProvider`) y la pila de navegación. `index` (bienvenida), `perfiles` (elegir o crear perfil), `main` (pestañas Clóset, Outfit y Selector), `administrar-perfiles` (eliminar y fusionar), `auth-callback` (regreso del correo y de Google). |
| `src/screens/` | View | Vistas grandes: `closet-view`, `outfit-view`, `selector-view` y las capas animadas `capture-overlay` (cámara), `detail-overlay`, `favorites-overlay`, `profile-overlay`. |
| `src/components/` | View | Piezas reutilizables: botones y tipografía (`ui`), íconos, avatar, recortador de imagen, diálogos (`sheet`), formulario de perfil, panel de O-fit Cloud y la pregunta al iniciar sesión. |
| `src/store/closet.tsx` | ViewModel | `useCloset()`: perfiles, prendas, outfits, fotos pendientes y preferencias, listos para la interfaz, más todas las acciones del clóset. Convierte filas de SQLite en objetos (`Profile`, `Garment`) y decide qué archivos borrar. |
| `src/store/closet.web.tsx` | ViewModel | La misma API en web, guardada en el navegador (sin PowerSync). |
| `src/sync/account.tsx` | ViewModel | `useAccount()`: sesión de Supabase, registro, inicio con Google, enlaces `ofit://auth-callback`, estado de sincronización y cuándo conectar PowerSync. |
| `src/lib/back.ts` | ViewModel | `useBack()`: gesto de volver de Android (cierra la capa abierta antes de salir). |
| `src/domain/` | Model | Reglas de negocio puras, sin interfaz: cómo se arma un outfit (`outfit.ts`) y validaciones de cuenta y mensajes de error (`account-rules.ts`). |
| `src/data/closet-repository.ts` | Model | Único lugar con SQL del clóset: consultas en vivo e inserciones, actualizaciones, fusiones y borrados en transacciones. |
| `src/data/types.ts`, `catalog.ts` | Model | Tipos (`Profile`, `Garment`, `FavOutfit`…) y catálogo de categorías, tipos de prenda y colores. |
| `src/lib/photos.ts`, `media.ts` | Model | Guardar, optimizar y borrar fotos en el almacenamiento de la app; abrir la galería y explicar permisos negados. |
| `src/sync/db.ts`, `schema.ts` | Model | Base SQLite de PowerSync, esquema local y el *uploader* que manda cada cambio a Supabase (sube la foto antes que la fila). |
| `src/sync/supabase.ts`, `env.ts` | Model | Cliente de Supabase y variables `EXPO_PUBLIC_*` de `.env.local`. |
| `src/sync/photo-sync.ts` | Model | Descarga las fotos que subieron otros dispositivos y limpia las huérfanas. |
| `src/sync/sign-in-merge.ts` | Model | Decide si preguntar al iniciar sesión y aplica la respuesta a la base local antes de subir nada. |
| `src/sync/migrate.ts` | Model | Migración única de la versión anterior (AsyncStorage) a SQLite. |
| `src/theme/` | — | Colores, fuentes, medidas y animaciones compartidas. |
| `supabase/migrations/` | Nube | Tablas, RLS, bucket de fotos y cuentas con usuario único. |
| `powersync/sync-config.yaml` | Nube | Qué filas descarga cada cuenta. |
| `plugins/with-release-signing.js` | Build | Firma del APK release con una llave fuera del repositorio. |

## Modelo de datos

```mermaid
erDiagram
  AUTH_USERS ||--o| ACCOUNTS : "tiene"
  AUTH_USERS ||--o{ PROFILES : "es dueño de"
  PROFILES ||--o{ GARMENTS : "tiene"
  PROFILES ||--o{ FAVORITES : "guarda"
  ACCOUNTS {
    uuid id PK
    text name
    text username UK
  }
  PROFILES {
    text id PK
    uuid user_id FK
    text name
    text color
    text photo_id
    bigint created_at
  }
  GARMENTS {
    text id PK
    uuid user_id FK
    text profile_id FK
    text name
    text cat
    text kind
    text fill
    text bg
    text image_id
    bigint created_at
  }
  FAVORITES {
    text id PK
    uuid user_id FK
    text profile_id FK
    text name
    text item_ids
    bigint created_at
  }
```

`pending_photos` (fotos del Selector) existe solo en SQLite local y nunca se sube. Las fotos de prendas y perfiles se guardan como archivo en el teléfono y en el bucket privado `prendas/<user_id>/<photo_id>` de Supabase Storage.

## Flujo completo: agregar una prenda con la cámara

```mermaid
sequenceDiagram
  actor U as Usuario
  participant V as CaptureOverlay (View)
  participant P as lib/photos (Model)
  participant VM as useCloset (ViewModel)
  participant R as closet-repository (Model)
  participant DB as SQLite · PowerSync
  participant UP as uploader (sync/db.ts)
  participant S as Supabase (Storage + Postgres)
  participant PS as PowerSync Service

  U->>V: Toca el botón más, da permiso de cámara y toma la foto
  V->>V: Revisa la foto y elige la categoría (Torso, Piernas o Calzado)
  V->>P: persistPhoto(uri)
  P-->>V: URI permanente prendas/img_x.jpg (máx. 1080 px, JPEG 85%)
  V->>VM: addItem(garment)
  VM->>R: insertGarment(profileId, garment)
  R->>DB: INSERT INTO garments (…, image_id)
  DB-->>VM: useQuery de garments emite la nueva fila
  VM-->>V: items cambia y el clóset muestra la prenda (también sin internet)
  Note over DB,UP: PowerSync guarda el cambio en su cola (ps_crud)
  UP->>S: 1. Storage.upload(prendas/user_id/img_x.jpg)
  UP->>S: 2. upsert en public.garments (RLS: user_id = auth.uid())
  S-->>UP: OK, se completa la transacción de la cola
  S->>PS: Replicación lógica (publicación "powersync")
  PS-->>DB: Otros dispositivos de la cuenta reciben la fila (Sync Streams)
  DB-->>VM: Su useQuery emite y photo-sync descarga la foto
```

Puntos clave del flujo:

1. **La interfaz nunca espera a la red.** La prenda aparece en cuanto se escribe en SQLite. Si no hay internet o no hay cuenta, el cambio queda en la cola de PowerSync y se sube después.
2. **La foto se sube antes que la fila**, así ningún otro dispositivo recibe una prenda que apunte a una foto que todavía no existe.
3. **Errores:** si Supabase rechaza un cambio para siempre (datos inválidos, permisos), el uploader lo descarta y lo registra para no bloquear la cola. Si es un error de red, PowerSync reintenta.
4. **Seguridad:** cada tabla tiene RLS, así que una cuenta solo puede leer y escribir sus filas. La app solo usa la *publishable key*; los secretos no están en el repositorio.

## Otras decisiones

- **SQLite + PowerSync en lugar de AsyncStorage:** consultas con filtros y transacciones, funciona sin internet y sincroniza solo. AsyncStorage guardaba todo el clóset en un solo JSON y no permitía compartir entre dispositivos.
- **Supabase:** Postgres con RLS, Auth (correo y Google) y Storage para fotos en un solo servicio.
- **Inicio con Google por navegador** (`expo-web-browser` + OAuth de Supabase): no requiere SDK nativo de Google ni huella SHA-1.
- **Web:** PowerSync necesita SQLite nativo, por eso existen `closet.web.tsx` y `account.web.tsx` con la misma API pero solo locales.
