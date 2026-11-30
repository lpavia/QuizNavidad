# Quiz Navidad — Especificación funcional y técnica

> Documento fuente: [ideas.txt](ideas.txt). Esta especificación está escrita para que un agente de IA implemente el code base completo. Donde la idea original era ambigua se tomó una decisión explícita, marcada con **[Decisión]**; las decisiones que conviene confirmar con el dueño del producto están en la sección 12.

---

## 1. Resumen

El sistema tiene dos aplicaciones escritas en **TypeScript**:

| | **Admin** (Parte 1) | **Juego** (Parte 2) |
|---|---|---|
| Propósito | Gestionar la base de datos de preguntas y generarlas automáticamente a partir de las letras de las canciones de una playlist de Apple Music | Juego de trivia navideño de 5 preguntas al azar |
| Contenido | La playlist reúne canciones navideñas **en español de distintos géneros populares** | — |
| Usuarios | Administrador (uso interno, nunca expuesto) | Público general |
| Ejecución | Servidor Node + UI web sencilla, accesible por todas las interfaces del servidor (red interna) | Sitio estático en GitHub Pages, sin backend |
| Datos | Archivo JSON local como base de datos | Archivo `questions.json` exportado desde Admin y copiado a mano en el repo |

Flujo general:

```
Playlist Apple Music ──► Admin: sincronizar canciones ──► obtener letras (LRCLIB / manual)
        ──► generar preguntas con IA (Claude) ──► revisar / editar / publicar
        ──► exportar JSON de juego ──► copiar a apps/game/public/data/questions.json
        ──► commit + push ──► GitHub Actions publica el juego en GitHub Pages
```

---

## 2. Estructura del repositorio

Monorepo con **npm workspaces**.

```
QuizNavidad/
├── package.json                 # workspaces: ["packages/*", "apps/*"], scripts raíz
├── tsconfig.base.json           # strict: true, target ES2022, moduleResolution "bundler"
├── .editorconfig / .gitignore / .nvmrc (Node 22 LTS o superior)
├── eslint.config.js / .prettierrc
├── docs/
│   ├── ideas.txt
│   └── especificacion.md
├── packages/
│   └── shared/                  # Tipos, esquemas Zod, formato de exportación, utilidades puras
│       ├── src/schemas.ts
│       ├── src/export-format.ts
│       ├── src/answer-hash.ts   # funciona en Node y navegador (Web Crypto)
│       ├── src/text-normalize.ts
│       └── src/index.ts
├── apps/
│   ├── admin/
│   │   ├── server/              # Fastify + TS
│   │   │   ├── index.ts
│   │   │   ├── config.ts
│   │   │   ├── db/              # repositorio sobre archivo JSON
│   │   │   ├── routes/
│   │   │   ├── services/        # playlist, lyrics, generator, export, jobs
│   │   │   └── prompts/
│   │   ├── web/                 # Vite + React + TS (UI de administración)
│   │   ├── data/                # db.json (ignorado por git), backups/
│   │   └── .env.example
│   └── game/                    # Vite + React + TS (sitio estático)
│       ├── public/data/questions.json
│       ├── public/data/questions.sample.json
│       └── src/
└── .github/workflows/deploy-game.yml
```

Scripts raíz requeridos:

| Script | Acción |
|---|---|
| `npm run dev:admin` | Levanta servidor Admin (tsx watch) y UI Admin (Vite) con proxy `/api` → servidor |
| `npm run build:admin` / `npm run start:admin` | Compila y sirve la UI estática desde el mismo servidor Fastify |
| `npm run dev:game` | Vite dev server del juego |
| `npm run build:game` | Build estático en `apps/game/dist` |
| `npm run validate:game-data` | Valida `apps/game/public/data/questions.json` contra el esquema de juego |
| `npm test` | Vitest en todos los workspaces |
| `npm run lint` / `npm run typecheck` | ESLint + `tsc --noEmit` en todos los workspaces |

---

## 3. Modelo de datos (packages/shared)

Todos los tipos se definen como **esquemas Zod** y los tipos TypeScript se infieren con `z.infer`. El servidor valida toda entrada con estos esquemas.

### 3.1 Song

```ts
type LyricsStatus = "pending" | "found" | "not_found" | "error";
type LyricsSource = "lrclib" | "manual" | null;

interface Song {
  id: string;               // UUID v4
  title: string;
  artist: string;
  album?: string;
  durationSec?: number;
  appleMusicUrl?: string;
  lyrics?: string;          // letra completa en texto plano (solo vive en Admin)
  lyricsSource: LyricsSource;
  lyricsStatus: LyricsStatus;
  lyricsError?: string;
  inPlaylist: boolean;      // false si desapareció de la playlist en la última sincronización
  createdAt: string;        // ISO 8601
  updatedAt: string;
}
```

Clave de deduplicación: `normalize(title) + "|" + normalize(artist)` (minúsculas, sin tildes, sin signos, espacios colapsados; ver `text-normalize.ts`).

### 3.2 Question

```ts
type QuestionType = "lugar" | "persona" | "objeto" | "completar" | "otro";

interface AnswerOption {
  id: string;               // id corto único dentro de la pregunta (p. ej. nanoid de 8)
  text: string;
}

interface Question {
  id: string;               // UUID v4
  songId: string;           // referencia a Song
  songTitle: string;        // copia desnormalizada (nombre de la canción)
  songArtist: string;       // copia desnormalizada (autor/intérprete)
  type: QuestionType;
  text: string;             // enunciado, en español
  options: AnswerOption[];  // 3 o 4 opciones
  correctOptionId: string;  // debe existir en options
  excerpt: string;          // fragmento de la letra del que se generó y que contiene la respuesta
  published: boolean;       // flag encendido/apagado: solo las publicadas van al juego
  origin: "ai" | "manual";
  generationBatchId?: string;
  createdAt: string;
  updatedAt: string;
}
```

Reglas de validación (`QuestionSchema.superRefine`):

- `text` no vacío, máximo 200 caracteres.
- `options.length` ∈ {3, 4}; textos no vacíos, máximo 80 caracteres, **únicos** tras normalizar.
- `correctOptionId` pertenece a `options`.
- `excerpt` no vacío, máximo 400 caracteres.
- `songId` debe existir (validación en el repositorio, no en el esquema).

`songTitle`/`songArtist` se desnormalizan para que la exportación sea autocontenida; si se edita una canción, el servidor actualiza esas copias en sus preguntas.

### 3.3 Base de datos (archivo)

**[Decisión]** El volumen es pequeño (decenas de canciones × ~5 preguntas), así que la base de datos es un único archivo JSON: `apps/admin/data/db.json`.

```ts
interface Database {
  schemaVersion: 1;
  playlist: { url: string; name?: string; lastSyncedAt?: string };
  songs: Song[];
  questions: Question[];
}
```

- Acceso exclusivo a través de un módulo `db/repository.ts` (CRUD + queries); ninguna ruta toca el archivo directamente.
- Escrituras **atómicas**: escribir `db.json.tmp` y renombrar. Serializar escrituras con una cola/mutex en memoria.
- Antes de operaciones destructivas masivas (regenerar en modo reemplazo, importar, borrar en lote) se guarda copia en `data/backups/db-<timestamp>.json` (conservar las 20 más recientes).
- Si `db.json` no existe se crea vacío con la URL de playlist de la configuración.

---

## 4. Formatos de exportación

`packages/shared/src/export-format.ts` define dos formatos versionados.

### 4.1 Exportación completa (respaldo / reimportación)

Contiene la base de datos con **todas** sus características: canciones (incluida la letra), preguntas publicadas y no publicadas, respuesta correcta y fragmento.

```json
{
  "format": "quiz-navidad",
  "kind": "full",
  "version": 1,
  "exportedAt": "2026-12-01T10:00:00.000Z",
  "playlist": { "url": "https://music.apple.com/co/playlist/navidad/pl.u-e98lGaDHPa2bP1", "name": "Navidad" },
  "songs": [ /* Song[] */ ],
  "questions": [ /* Question[] */ ]
}
```

Archivo sugerido: `quiz-navidad-full-<fecha>.json`. Puede reimportarse en Admin (sección 5.6).

### 4.2 Exportación para el juego

**[Decisión]** El juego es un sitio público: cualquiera puede abrir el JSON desde las herramientas del navegador. Para cumplir “nunca mostrar cuál es la respuesta” y no publicar letras con derechos de autor, el archivo del juego:

- incluye **solo preguntas publicadas**;
- **no incluye** la letra ni el fragmento (`excerpt`);
- **no incluye** `correctOptionId` en claro: lo reemplaza por un hash.

```json
{
  "format": "quiz-navidad",
  "kind": "game",
  "version": 1,
  "exportedAt": "2026-12-01T10:00:00.000Z",
  "salt": "b3f1c2…",
  "questions": [
    {
      "id": "6f0c…",
      "type": "lugar",
      "text": "¿A qué ciudad quiere volver el protagonista en Navidad?",
      "options": [
        { "id": "k3J9aQ1x", "text": "Bogotá" },
        { "id": "Zp8LmN2c", "text": "Medellín" },
        { "id": "Qr5TyU7b", "text": "Cali" },
        { "id": "Hw2EvB4n", "text": "Cartagena" }
      ],
      "answerHash": "9c1e…",
      "song": { "title": "…", "artist": "…" }
    }
  ]
}
```

- `answerHash = hex(SHA-256(`${salt}:${question.id}:${correctOption.id}`))`.
- `salt`: 16 bytes aleatorios en hex, nuevo en cada exportación.
- **Los ids de opción se regeneran aleatoriamente en cada exportación de juego** y el orden de las opciones se baraja, para que no se pueda inferir la respuesta por posición o id.
- Implementación de hash única en `shared/answer-hash.ts` usando `crypto.subtle.digest` (disponible en Node ≥ 20 y navegadores).
- Nota honesta para el README: esto es disuasorio, no seguridad criptográfica (con 4 opciones se puede probar cada hash). Es suficiente para un juego casual.

Archivo descargado: `questions.json`, que se copia a `apps/game/public/data/questions.json`.

---

## 5. Parte 1 — Aplicación de administración

### 5.1 Requisitos no funcionales

- Uso interno en red: el servidor escucha en **todas las interfaces, direcciones IP y hostnames** del servidor (`HOST=::`, IPv6 + IPv4 dual-stack; si no hay IPv6, `0.0.0.0`), puerto por defecto `4310`. Al arrancar lista las URLs disponibles. En desarrollo, Vite también escucha en todas las interfaces (`host: true`) y acepta cualquier hostname (`allowedHosts: true`). `HOST=127.0.0.1` lo limita al equipo local. Sin autenticación: documentar en el README que **no debe exponerse a internet**.
- UI sencilla y funcional: sin diseño elaborado, tablas y formularios limpios. Idioma de la UI: español.
- Stack: Node ≥ 22, **Fastify** + `@fastify/static`, **Zod** para validación, **tsx** para desarrollo; UI con **Vite + React + TypeScript**, CSS simple (sin framework pesado; se permite una hoja CSS propia o Pico.css).
- Configuración en `apps/admin/.env` (cargada con `dotenv` o `--env-file`), con `.env.example`:

| Variable | Default | Uso |
|---|---|---|
| `ANTHROPIC_API_KEY` | — (requerida para generar) | API de Claude |
| `CLAUDE_MODEL` | `claude-opus-5-5` | Modelo para generación |
| `PLAYLIST_URL` | `https://music.apple.com/co/playlist/navidad/pl.u-e98lGaDHPa2bP1` | Playlist fuente |
| `HOST` / `PORT` | `::` / `4310` | Servidor (todas las interfaces) |
| `DATA_DIR` | `./data` | Ubicación de `db.json` y backups |
| `GENERATION_CONCURRENCY` | `3` | Canciones procesadas en paralelo |

### 5.2 Sincronización de la playlist

Objetivo: obtener título, artista, álbum y duración de cada canción de la playlist.

1. `GET` de la URL pública de la playlist con un `User-Agent` de navegador genérico.
2. Extraer la lista de pistas, en este orden de preferencia:
   1. `<script id="serialized-server-data">` (JSON interno de Apple Music; es el formato verificado en noviembre de 2026): objetos con `contentDescriptor.kind === "song"`, `title`, `subtitleLinks[].title` (artistas, se unen con ", "), `tertiaryLinks[0].title` (álbum) y `duration` en milisegundos. El nombre de la playlist es el `title` del objeto que tiene `trackCount`.
   2. `<script type="application/ld+json">` con un objeto `MusicPlaylist` cuyo arreglo `track` contiene `MusicRecording` (`name`, `byArtist`, `duration` ISO 8601, `url`, `inAlbum`), como respaldo.
3. Si ninguno funciona, devolver un error claro y ofrecer el **import manual** (5.2.1).
4. Hacer *upsert* por la clave de deduplicación: canciones nuevas se crean con `lyricsStatus: "pending"`; las existentes se actualizan (álbum, duración, URL) sin tocar letras ni preguntas; las que ya no están quedan con `inPlaylist: false` (no se borran).
5. Devolver resumen: `{ added, updated, missing }`.

El parser vive en `services/playlist.ts` como función pura `parsePlaylistHtml(html): ParsedTrack[]` con tests sobre fixtures HTML guardadas en `server/__fixtures__/`. **El agente debe descargar la página real al implementar para crear la fixture y verificar la estructura**, ya que Apple Music puede cambiar su HTML.

#### 5.2.1 Import manual de canciones

Textarea donde se pega una canción por línea con formato `Título - Artista` (o CSV `título,artista`). Mismo upsert que la sincronización. También se puede crear/editar/eliminar una canción individualmente.

### 5.3 Obtención de letras

**[Decisión]** Apple Music no ofrece letras por API pública. Se usa **LRCLIB** (`https://lrclib.net`, gratuita, sin API key) con respaldo manual.

Por cada canción con `lyricsStatus` `pending`, `not_found` o `error` (o forzado por el admin):

0. Limpiar el título para buscar (quitar «(feat. …)», «[Remastered …]», «(En Vivo)», «(Versión …)») y usar el primer artista acreditado.
1. `GET https://lrclib.net/api/get?track_name=…&artist_name=…&album_name=…&duration=…` (duración en segundos si se conoce).
2. Si responde 404: `GET https://lrclib.net/api/search?track_name=…&artist_name=…` y, si no hay coincidencia, `GET …/api/search?track_name=…` (los nombres de artista varían: «El Gran Combo» vs «El Gran Combo de Puerto Rico»). Se elige el resultado cuyo título y artista normalizados coincidan o se contengan, con `plainLyrics`, y la duración más cercana.
3. Guardar `plainLyrics` (si solo hay `syncedLyrics`, quitar las marcas de tiempo `[mm:ss.xx]`). `lyricsSource: "lrclib"`, `lyricsStatus: "found"`.
4. Si no hay resultado: `lyricsStatus: "not_found"`. Errores de red: `"error"` con mensaje.
5. Enviar un `User-Agent` genérico identificando la app (p. ej. `QuizNavidad-Admin/1.0`), sin datos personales. Espaciar las peticiones (mínimo 400 ms entre una y otra), reintentar una vez ante 5xx/timeout (timeout 10 s) y, ante **HTTP 429**, esperar lo que indique `Retry-After` (o un backoff exponencial, máximo 30 s) y reintentar hasta 5 veces. LRCLIB limita la frecuencia: sin esto, una playlist de ~60 canciones recibe 429 a partir de la canción ~20.
6. La búsqueda corre como **job** (igual que la generación, ver 5.4) para mostrar progreso: con ~60 canciones tarda unos minutos.

El admin puede **pegar o editar la letra manualmente** en la ficha de la canción (`lyricsSource: "manual"`), lo cual es el camino para canciones que LRCLIB no tenga.

Las letras solo se almacenan localmente en Admin; nunca se exportan al juego.

### 5.4 Generación automática de preguntas (IA)

**[Decisión]** La generación usa la API de Claude (SDK oficial `@anthropic-ai/sdk`), porque el requisito de distractores *relacionados entre sí* (si la respuesta es “fresa”, las demás opciones deben ser frutas) exige comprensión semántica que reglas heurísticas no ofrecen.

#### Parámetros (formulario “Generar”)

| Parámetro | Default | Rango |
|---|---|---|
| Canciones | Todas las que tienen letra | Selección múltiple |
| Preguntas por canción | 5 | 1–15 |
| Opciones por pregunta | 4 | 3 o 4 |
| Modo | `añadir` | `añadir` (agrega a las existentes) / `reemplazar` (borra las preguntas `origin: "ai"` **no publicadas** de esas canciones antes de generar; las publicadas y las manuales se conservan) |
| Publicar al crear | No | Sí/No (valor inicial del flag `published`) |

“Generar un nuevo conjunto de preguntas random” se cubre ejecutando la generación en modo `reemplazar` (o `añadir`): cada ejecución produce un lote nuevo, con un `generationBatchId` común.

#### Llamada al modelo (una por canción)

- `client.messages.parse(...)` con **structured outputs**: `output_config: { format: zodOutputFormat(GeneratedQuestionsSchema), effort: "medium" }` (importar `zodOutputFormat` de `@anthropic-ai/sdk/helpers/zod`). Usar el modelo de `CLAUDE_MODEL` (por defecto `claude-opus-5-5`) y `max_tokens: 16000`. No enviar `thinking` con `budget_tokens` ni `temperature` (son rechazados por el modelo).
- Comprobar `stop_reason` antes de leer la salida: si es `"refusal"` o `parsed_output` es `null`, marcar la canción como fallida en el job y continuar con las demás. Habilitar el *fallback* del lado del servidor (`betas: ["server-side-fallback-2026-07-01"]`, `fallbacks: "default"`) si el SDK instalado lo permite junto con `parse`; si no, basta el manejo de `refusal`. **El agente debe consultar la documentación vigente del SDK** antes de escribir esta llamada en lugar de suponer firmas.
- Manejo de errores con las clases tipadas del SDK (`Anthropic.RateLimitError`, `Anthropic.APIConnectionError`, `Anthropic.APIError`…), aprovechando los reintentos integrados del SDK.
- Entrada del mensaje de usuario: título, artista, letra completa, número de preguntas pedido, número de opciones, y la lista de enunciados ya existentes para esa canción (para evitar duplicados).

Esquema de salida (Zod):

```ts
const GeneratedQuestionsSchema = z.object({
  questions: z.array(z.object({
    type: z.enum(["lugar", "persona", "objeto", "completar", "otro"]),
    text: z.string(),
    correctAnswer: z.string(),
    distractors: z.array(z.string()),   // 2 o 3 según opciones pedidas
    excerpt: z.string(),                // copia literal de la letra
  })),
});
```

#### Prompt de sistema (base, en `server/prompts/generate-questions.ts`)

Debe expresar, en español, al menos:

1. Rol: autor de trivias musicales navideñas para un público familiar. Las canciones son **canciones navideñas en español de distintos géneros populares**; las preguntas se redactan **en español** y el `excerpt` se copia tal cual de la letra.
2. Prioridad de tipos: primero preguntas sobre **lugares**, **nombres de personas/personajes** y **objetos** mencionados en la letra; solo si la letra no da para eso, preguntas de tipo **completar** (“Completa la letra: ‘…y en la mesa no puede faltar ___’”) u otras sobre el contenido.
3. Cada pregunta debe poder responderse con la letra, y el `excerpt` debe ser un fragmento **literal y contiguo** de la letra (1–4 versos) que contenga la respuesta.
4. Distractores de la **misma categoría semántica** que la respuesta (frutas con frutas, ciudades con ciudades, nombres con nombres, palabras de longitud y registro similares en las de completar), plausibles, no sinónimos de la respuesta correcta y que **no aparezcan en la letra en un rol que los haga también correctos**.
5. No incluir la respuesta dentro del enunciado; no preguntas de sí/no; enunciados cortos (≤ 200 caracteres) y opciones cortas (≤ 80).
6. No repetir preguntas ya existentes listadas en la entrada; variar los fragmentos usados.

#### Validación posterior (código, no IA)

Por cada pregunta devuelta (`services/generator/validate.ts`, funciones puras con tests):

- `excerpt` aparece en la letra (comparación normalizada: minúsculas, sin tildes, sin puntuación, espacios colapsados).
- Tipos `lugar`/`persona`/`objeto`: la respuesta correcta aparece en el `excerpt` (normalizado). Tipo `completar`: la respuesta aparece en el excerpt y el enunciado contiene un hueco (`___`).
- Número de distractores = opciones − 1; todas las opciones distintas tras normalizar; ninguna vacía.
- El enunciado no contiene la respuesta correcta.
- No duplica (normalizado) un enunciado existente de la misma canción.

Preguntas inválidas se descartan. Si faltan preguntas válidas para llegar al número pedido, hacer **un** reintento para esa canción pidiendo solo las que faltan (pasando también las ya aceptadas). Las válidas se convierten en `Question` con ids nuevos, `options` = respuesta + distractores barajados, `origin: "ai"`.

#### Ejecución como job

La generación puede durar minutos, así que corre como job en memoria:

- `POST /api/generate` crea el job y responde `{ jobId }` de inmediato.
- Procesa canciones con concurrencia `GENERATION_CONCURRENCY`; persiste las preguntas de cada canción en cuanto termina.
- `GET /api/jobs/:id` devuelve `{ kind: "generate" | "lyrics", status: "running" | "done" | "failed" | "cancelled", total, completed, created, discarded, errors: [{ songId, songTitle, message }] }`. La UI consulta cada 1,5 s y muestra una barra de progreso. En los jobs de letras, `created` = letras encontradas y `discarded` = no encontradas.
- `POST /api/jobs/:id/cancel` detiene las canciones pendientes.
- Solo un job (de generación o de letras) a la vez (409 si ya hay uno corriendo).
- Si no hay `ANTHROPIC_API_KEY`, la sección Generar muestra el aviso y deshabilita el botón (el resto de la app funciona).

### 5.5 Gestión de preguntas (CRUD)

Pantalla “Preguntas”:

- Tabla con: interruptor **Publicada**, enunciado, canción — artista, tipo, opciones (la correcta marcada), origen, fecha.
- Filtros: canción, publicada (todas/sí/no), tipo, origen, texto libre (enunciado u opciones).
- Contador: total / publicadas.
- Acciones por fila: alternar publicación (inmediato, PATCH), editar, eliminar (con confirmación).
- Acciones en lote sobre la selección: publicar, despublicar, eliminar.
- **Editar / crear** (formulario modal o página):
  - canción (select), tipo, enunciado;
  - 3 o 4 opciones con botón de radio para **marcar la correcta**, añadir/quitar opción;
  - fragmento de letra (`excerpt`), con la letra de la canción visible al lado para copiar;
  - interruptor publicada.
  - Validación en cliente y servidor con el mismo esquema Zod; errores mostrados junto al campo.
- Al editar, `updatedAt` se actualiza; una pregunta `ai` editada conserva `origin: "ai"`.

Pantalla “Canciones”:

- Tabla: título, artista, en playlist, estado de letra, nº de preguntas (publicadas/total).
- Botones: “Sincronizar playlist”, “Buscar letras faltantes”, “Importar lista manual”, “Nueva canción”.
- Ficha de canción: editar título/artista/álbum, ver/pegar/editar letra, reintentar búsqueda de letra, ver sus preguntas, eliminar canción (con confirmación; elimina también sus preguntas).

### 5.6 Exportar / importar

Pantalla “Exportar”:

- **Exportar para el juego** → descarga `questions.json` (formato 4.2). Muestra antes cuántas preguntas publicadas se incluirán y advierte si son menos de 5. Bloquea la exportación si hay 0 publicadas.
- **Exportar completo** → descarga `quiz-navidad-full-<fecha>.json` (formato 4.1).
- **Importar completo** → sube un archivo 4.1, lo valida con Zod, muestra un resumen y, tras confirmar, **reemplaza** la base actual (con backup previo). Rechaza archivos `kind: "game"` o versiones desconocidas con mensaje claro.
- Instrucciones visibles: “Copia `questions.json` en `apps/game/public/data/` y haz push a `main`”.

### 5.7 API REST del servidor Admin

Todas bajo `/api`, JSON, validadas con Zod. Errores: `{ error: { code, message, details? } }` con 400/404/409/500.

| Método y ruta | Descripción |
|---|---|
| `GET /api/songs` | Lista canciones (sin letra completa; incluye `hasLyrics` y conteos de preguntas) |
| `GET /api/songs/:id` | Canción con letra |
| `POST /api/songs` | Crear canción |
| `PATCH /api/songs/:id` | Editar canción (incl. letra manual) |
| `DELETE /api/songs/:id` | Eliminar canción y sus preguntas |
| `POST /api/songs/import` | Import manual `{ text }` |
| `POST /api/playlist/sync` | Sincronizar playlist → `{ added, updated, missing }` |
| `POST /api/lyrics/fetch` | `{ songIds?: string[], force?: boolean }` → `{ jobId }` (202). Sin `force` solo busca las que no tienen letra; con `force` global no toca las letras pegadas a mano; con `force` + `songIds`, sí |
| `GET /api/questions` | Filtros por query: `songId`, `published`, `type`, `origin`, `q` |
| `POST /api/questions` | Crear pregunta manual |
| `PUT /api/questions/:id` | Reemplazar pregunta |
| `PATCH /api/questions/:id` | Cambios parciales (p. ej. `{ published }`) |
| `DELETE /api/questions/:id` | Eliminar |
| `POST /api/questions/bulk` | `{ ids, action: "publish" \| "unpublish" \| "delete" }` |
| `POST /api/generate` | Iniciar job de generación (parámetros 5.4) |
| `GET /api/jobs/:id` / `POST /api/jobs/:id/cancel` | Estado / cancelar |
| `GET /api/export/game` | Descarga formato 4.2 (`Content-Disposition: attachment`) |
| `GET /api/export/full` | Descarga formato 4.1 |
| `POST /api/import/full` | Importar formato 4.1 |
| `GET /api/status` | `{ hasApiKey, playlistUrl, counts }` para la UI |

---

## 6. Parte 2 — Juego (GitHub Pages)

### 6.1 Restricciones técnicas

- 100 % del lado del cliente: **sin backend, sin peticiones a servidores propios ni APIs externas**. La única petición de datos es `fetch` del archivo estático `data/questions.json` del mismo sitio. Las fuentes (Google Fonts) pueden cargarse, o mejor empaquetarse con `@fontsource/*` para no depender de terceros.
- Stack: **Vite + React + TypeScript**, CSS propio (CSS Modules o un archivo global con variables). Dependencias permitidas: `react`, `react-dom`, `zod` (o reutilizar el esquema de `packages/shared`), `canvas-confetti`. Nada de routers con historial de servidor: la navegación es por estado interno (una sola página), evitando problemas de rutas 404 en GitHub Pages.
- `vite.config.ts`: `base` configurable por variable de entorno (`VITE_BASE`, por defecto `/QuizNavidad/` o `./`); la ruta del JSON se construye con `import.meta.env.BASE_URL + "data/questions.json"`.
- `fetch` con `cache: "no-cache"` para que un JSON actualizado se vea sin limpiar caché.
- Rendimiento: bundle JS < 150 kB gzip; primera carga rápida en móvil 4G.

### 6.2 Carga y validación de datos

- Al iniciar, cargar y validar `questions.json` con el esquema del formato 4.2.
- Estados: cargando (animación breve), error (mensaje amable: “No pudimos cargar las preguntas 🎄”, botón reintentar), listo.
- Si hay entre 1 y 4 preguntas: la partida usa todas las disponibles (el texto “de 5” se adapta). Si hay 0 o el archivo es inválido: estado de error.
- Se incluye `questions.sample.json` con ~10 preguntas ficticias para desarrollo, y el script `validate:game-data` para validar el archivo real antes de hacer push.

### 6.3 Flujo y pantallas

1. **Inicio**
   - Título del juego (p. ej. “Trivia Navideña 🎄”), subtítulo corto (“¿Cuánto sabes de las letras de tus canciones navideñas favoritas?”).
   - Reglas en 3 viñetas: 5 preguntas, 1 pista por partida, el resultado se ve al final.
   - Botón grande “¡Jugar!”.
2. **Pregunta** (×5)
   - Indicador de progreso “Pregunta 2 de 5” + barra/puntos (estrellas o adornos) que muestran respondidas/pendientes.
   - Tarjeta con el enunciado y las opciones como botones grandes (A, B, C, D). Al tocar una opción queda **seleccionada** (resaltada) — **sin** indicar si es correcta.
   - Botón **“💡 Pista”**: ver 6.4.
   - Navegación: “Anterior” y “Siguiente”; en la última, “Ver resultado”. Se puede volver y cambiar respuestas antes de terminar. En móvil, además, se puede deslizar (swipe) entre preguntas.
   - “Ver resultado” solo se habilita cuando todas tienen respuesta; si no, se indica cuáles faltan (los puntos del progreso son tocables para saltar a ellas).
   - Confirmación ligera antes de terminar (“¿Listo para ver tu resultado?”).
3. **Resultado**
   - Puntuación grande: “¡Acertaste 4 de 5! 🎁” con animación de conteo.
   - Mensaje según puntuación (5: “¡Eres el alma de la fiesta! 🌟”; 3–4: “¡Muy bien, casi un experto navideño!”; 1–2: “¡Ponle más música a tu Navidad! 🎶”; 0: “¡El Grinch estaría orgulloso! 😅”).
   - Confeti si la puntuación ≥ 4 (respetando `prefers-reduced-motion`).
   - Botón “Jugar otra vez” (nueva selección aleatoria) y botón “Compartir” (Web Share API si existe, si no copiar texto al portapapeles; el texto solo contiene la puntuación).
   - **Nunca** se muestra qué preguntas se acertaron ni cuáles eran las respuestas correctas.

### 6.4 Pista (“Pista”)

- **[Decisión]** Se llama **“Pista”** 💡.
- Una sola pista por partida. Al usarla en una pregunta se muestra en esa tarjeta: “🎵 Canción: *{título}* — {artista}”.
- Una vez usada, el botón desaparece/queda deshabilitado en las demás preguntas con el texto “Pista usada”; en la pregunta donde se usó, la información sigue visible al volver a ella.
- Confirmación antes de gastarla (“Solo tienes una pista por partida. ¿Usarla aquí?”).
- Usar la pista no resta puntos.

### 6.5 Lógica del juego

- Selección: barajado Fisher–Yates con `crypto.getRandomValues`; tomar 5 preguntas, **priorizando canciones distintas** (primero una por canción en orden aleatorio, luego completar si hay menos de 5 canciones).
- Las opciones se vuelven a barajar en cada partida.
- Estado de la partida (React `useReducer`): `{ questions, currentIndex, answers: Record<questionId, optionId>, hintQuestionId: string | null, phase: "start" | "playing" | "result" }`. Sin persistencia obligatoria; opcional guardar la mejor puntuación en `localStorage` (envuelto en try/catch).
- Corrección al terminar: para cada pregunta calcular `sha256(salt:questionId:optionIdElegida)` y comparar con `answerHash` (`shared/answer-hash.ts`). Solo se conserva el **total**.

### 6.6 Diseño visual y animaciones

- Estilo moderno y alegre, tema navideño, sin recargar.
- Paleta (variables CSS):
  - fondo azul noche `#0F1B2D` con degradado sutil a `#16283F`;
  - rojo navideño `#D7263D`; verde pino `#1B7F4B`; dorado `#F4C152`; blanco nieve `#F8F9FB`; texto secundario `#B8C4D6`.
  - Contraste AA mínimo en todos los textos.
- Tipografía: títulos con una fuente redondeada y festiva (p. ej. **Fredoka** o **Baloo 2**); texto con **Nunito** o **Inter**.
- Fondo con **nieve cayendo** ligera (CSS o canvas con pocas partículas; se pausa con `prefers-reduced-motion` y cuando la pestaña no está visible).
- Animaciones (CSS / Web Animations API, 200–450 ms):
  - entrada de la tarjeta de pregunta con rebote/deslizamiento lateral según la dirección de navegación;
  - opciones aparecen escalonadas;
  - selección con pequeño “pop” y brillo dorado;
  - pista: la información aparece como un regalo que se abre o con un destello;
  - resultado: conteo animado de la puntuación + confeti.
- Emojis puntuales (🎄 🎁 ⭐ 💡 🎵 ❄️), nunca más de uno o dos por pantalla en títulos/botones.
- Respetar `prefers-reduced-motion: reduce`: desactivar nieve, confeti y desplazamientos; mantener solo fundidos cortos.

### 6.7 Responsive y accesibilidad

- **Mobile-first**: diseño base para 360–430 px de ancho; en desktop la tarjeta se centra con ancho máximo ~640 px.
- Áreas táctiles ≥ 48 px; botones de opción a ancho completo en móvil; navegación accesible con el pulgar (barra inferior fija en móvil).
- Soporte `safe-area-inset` (notch), sin scroll horizontal, orientación vertical y horizontal.
- Teclado: opciones seleccionables con 1–4 / A–D, flechas para navegar, Enter para confirmar; foco visible.
- Semántica: opciones como `radiogroup`/`radio` con `aria-checked`; anuncios con `aria-live` al cambiar de pregunta y en el resultado.
- `<html lang="es">`, título y meta description, favicon navideño, meta `theme-color`, etiquetas Open Graph básicas.

### 6.8 Despliegue en GitHub Pages

- Workflow `.github/workflows/deploy-game.yml`: en push a `main` que toque `apps/game/**` o `packages/shared/**` (y manual con `workflow_dispatch`): `npm ci` → `npm run validate:game-data` → `npm run test -w apps/game` → `npm run build:game` → `actions/upload-pages-artifact` (`apps/game/dist`) → `actions/deploy-pages`. Permisos `pages: write`, `id-token: write`.
- El README explica cómo activar Pages con “GitHub Actions” como fuente y cómo ajustar `VITE_BASE` al nombre del repositorio.
- `apps/admin/data/` y `.env` están en `.gitignore`; el workflow nunca construye Admin.

---

## 7. Paquete compartido (packages/shared)

Contenido mínimo:

- `schemas.ts`: `SongSchema`, `QuestionSchema`, `AnswerOptionSchema`, `DatabaseSchema`, `QuestionInputSchema` (crear/editar), `GenerateParamsSchema`.
- `export-format.ts`: `FullExportSchema`, `GameExportSchema`, `toGameExport(db, opts)` (pura, recibe salt y generador de ids inyectables para tests), `toFullExport(db)`.
- `answer-hash.ts`: `hashAnswer(salt, questionId, optionId): Promise<string>`, `isCorrect(...)`.
- `text-normalize.ts`: `normalize(text)` (NFD sin diacríticos, minúsculas, sin puntuación, espacios colapsados) y `containsNormalized(haystack, needle)`.
- `random.ts`: `shuffle<T>(arr, rng?)`, `pickQuestions(questions, n, rng?)` (usada por el juego, testeable con RNG determinista).

Sin dependencias de Node ni del DOM más allá de `crypto.subtle` y `crypto.getRandomValues`.

---

## 8. Calidad y pruebas

- TypeScript `strict` en todo el monorepo, sin `any` implícito; `tsc --noEmit` debe pasar.
- ESLint (typescript-eslint) + Prettier.
- **Vitest**:
  - shared: normalización, hash (vector conocido), `toGameExport` (no filtra respuesta en claro, solo publicadas, sin excerpt, ids regenerados), `pickQuestions` (canciones distintas, n < 5 disponible).
  - admin: `parsePlaylistHtml` con fixture real; cliente LRCLIB con `fetch` simulado (found / 404→search / not_found / error); validador de preguntas generadas (cada regla con casos positivos y negativos); generador con el cliente de Claude simulado (sin llamadas reales en tests); repositorio (escritura atómica, backups); rutas con `fastify.inject`.
  - game: reducer de la partida (pista única, navegación, habilitar resultado), corrección por hash, pantalla de resultado no renderiza respuestas (Testing Library).
- Opcional: Playwright para un e2e del juego en viewport móvil (jugar partida completa usando `questions.sample.json`).

---

## 9. Criterios de aceptación

### Admin
1. Con `npm run start:admin` la UI abre en `http://<cualquier-ip-o-hostname-del-servidor>:4310` (en dev, puerto 5173 de Vite).
2. “Sincronizar playlist” importa las canciones de la playlist configurada; si falla, se puede importar la lista manualmente.
3. “Buscar letras” llena la letra de las canciones encontradas en LRCLIB y marca las demás como “no encontrada”; se puede pegar la letra a mano.
4. “Generar” con 5 preguntas × canción y 4 opciones crea preguntas válidas (pasan el validador de 5.4), muestra progreso, y las opciones incorrectas son de la misma categoría que la correcta.
5. Cada pregunta guarda canción, autor y el fragmento de letra que contiene la respuesta.
6. Se pueden crear, editar (incluido marcar otra opción como correcta), eliminar y publicar/despublicar preguntas, individualmente y en lote.
7. “Exportar para el juego” descarga un JSON válido según 4.2 que contiene solo preguntas publicadas, sin respuesta en claro, sin letras ni fragmentos.
8. “Exportar completo” + “Importar completo” restauran exactamente la misma base de datos.

### Juego
1. Con el `questions.json` exportado en `public/data/`, el build se despliega en GitHub Pages y funciona sin ninguna otra petición de red de datos.
2. Cada partida muestra 5 preguntas aleatorias (distintas canciones cuando es posible) con opciones barajadas.
3. Se puede navegar adelante/atrás y cambiar respuestas; el resultado solo se puede ver con todas respondidas.
4. La pista solo se puede usar una vez por partida y muestra canción y artista de la pregunta en la que se usa.
5. El resultado muestra solo el número de aciertos; en ningún momento se indica qué respuesta era correcta.
6. Se ve y se usa bien en móvil (360 px) y en desktop; respeta `prefers-reduced-motion`.

---

## 10. Orden de implementación sugerido

1. Monorepo, configuración TS/ESLint/Vitest, `packages/shared` con esquemas, normalización, hash y exportaciones + tests.
2. Admin servidor: config, repositorio JSON, CRUD de canciones y preguntas, export/import.
3. Admin UI: pantallas Preguntas, Canciones y Exportar.
4. Sincronización de playlist (con fixture real) e import manual.
5. Letras con LRCLIB + edición manual.
6. Generación con Claude: prompt, esquema, validador, job y pantalla Generar.
7. Juego: carga/validación de datos, lógica (reducer) y tests.
8. Juego: diseño, animaciones, responsive, accesibilidad.
9. Workflow de GitHub Pages, `questions.sample.json`, README raíz con instrucciones de uso de ambas partes.

---

## 11. Fuera de alcance

- Autenticación o despliegue público de Admin.
- Cuentas de usuario, rankings en línea o cualquier backend para el juego.
- Reproducción de audio de las canciones.
- Internacionalización (todo en español).

---

## 12. Decisiones confirmadas

Confirmadas por el dueño del producto el 2026-11-29 (todas según la recomendación). También se confirmó: repositorio `QuizNavidad` (base `/QuizNavidad/` en GitHub Pages).

| # | Decisión | Alternativa descartada |
|---|---|---|
| 1 | El archivo del juego es un formato derivado (solo publicadas, sin letra ni fragmento, respuesta como hash). La exportación “con todas las características” es la completa, usada como respaldo. | Subir al juego el archivo completo (expondría respuestas y letras a cualquiera que inspeccione la página). |
| 2 | Generación de preguntas con la API de Claude (requiere `ANTHROPIC_API_KEY`, tiene costo por uso). | Generación por reglas/NER sin IA (distractores de peor calidad). |
| 3 | Letras desde LRCLIB con respaldo manual; Apple Music solo aporta la lista de canciones. | Otro proveedor de letras. |
| 4 | Durante la partida no hay retroalimentación por pregunta (ni correcta ni incorrecta), solo el total al final. | Mostrar acierto/error por pregunta (contradice “nunca mostrar la respuesta” con 3–4 opciones). |
| 5 | Las preguntas generadas nacen **no publicadas** por defecto para revisión. | Publicarlas automáticamente. |
| 6 | “Generar un nuevo conjunto random” = nueva ejecución de generación en modo añadir/reemplazar. | Un botón que publique al azar N preguntas del banco existente. |
