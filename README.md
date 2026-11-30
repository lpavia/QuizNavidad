# Quiz Navidad 🎄

Trivia sobre las letras de canciones navideñas. Dos aplicaciones en TypeScript:

|                          | Qué es                                                                                                                                                         | Dónde corre                                                                                                                   |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| **Admin** (`apps/admin`) | Gestiona la base de preguntas: sincroniza la playlist de Apple Music, busca letras, genera preguntas con Claude, permite editarlas, publicarlas y exportarlas. | En este servidor, accesible por todas sus interfaces, IPs y hostnames. **No tiene autenticación: no lo expongas a internet.** |
| **Juego** (`apps/game`)  | Trivia de 5 preguntas al azar, con 1 pista por partida, pensada para móvil.                                                                                    | Sitio estático en GitHub Pages.                                                                                               |

La especificación completa está en [docs/especificacion.md](docs/especificacion.md).

## Requisitos

- Node.js 22.12 o superior (`nvm use` lee `.nvmrc`).
- Opcional: una API key de Claude ([console.anthropic.com](https://console.anthropic.com/)) para generar preguntas automáticamente. Sin ella Admin funciona igual (crear, editar, publicar, exportar); solo la pestaña «Generar» queda deshabilitada.

```bash
npm install
```

## Flujo de trabajo

```
Admin: Sincronizar playlist → Buscar letras → Generar → revisar / editar / publicar
     → Exportar para el juego (questions.json)
     → copiar a apps/game/public/data/questions.json → npm run validate:game-data
     → commit + push a main → GitHub Actions publica el juego
```

### 1. Admin

```bash
cp apps/admin/.env.example apps/admin/.env   # ANTHROPIC_API_KEY es opcional
npm run dev:admin                             # http://<ip-o-hostname>:5173 (UI) + API en :4310
```

O, sin modo desarrollo: `npm run build:admin && npm run start:admin` → http://<ip-o-hostname>:4310 (al arrancar se listan las URLs disponibles).

Admin escucha en todas las interfaces (`HOST=::`). Si quieres limitarlo a este equipo, pon `HOST=127.0.0.1` en `apps/admin/.env`; en modo desarrollo Vite (puerto 5173) también escucha en todas las interfaces.

- **Canciones**: «Sincronizar playlist» lee la página pública de la playlist (`PLAYLIST_URL`). Si Apple Music cambia su formato, usa «Importar lista manual» (`Título - Artista`, una por línea).
- **Letras**: se buscan en [LRCLIB](https://lrclib.net) (gratis, sin API key). Las que no aparezcan se pegan a mano en la ficha de la canción.
- **Generar** (requiere `ANTHROPIC_API_KEY`): una llamada a Claude por canción. Cada pregunta pasa por un validador (el fragmento debe estar en la letra, la respuesta en el fragmento, opciones sin repetir…); las inválidas se descartan y se reintenta una vez. Las preguntas nacen **no publicadas** salvo que marques «Publicar al crear». El modo «Reemplazar» borra antes las preguntas de IA no publicadas de esas canciones.
- **Preguntas**: filtra, edita (incluida la opción correcta), publica/despublica (también en lote) o elimina.
- **Exportar / Importar**:
  - _Para el juego_ → `questions.json`: solo preguntas publicadas, sin letras ni fragmentos, y la respuesta correcta como hash SHA-256 con sal. Es un disuasorio, no seguridad: con 3–4 opciones alguien con conocimientos técnicos podría calcular cuál es la correcta.
  - _Completa_ → respaldo con todo (canciones, letras, todas las preguntas). Se puede reimportar (reemplaza la base; antes se guarda un respaldo).

La base de datos es `apps/admin/data/db.json` (ignorada por git). Antes de operaciones destructivas se guardan copias en `apps/admin/data/backups/` (las 20 más recientes).

**Banco inicial de preguntas.** La primera versión (263 preguntas sobre las 53 canciones con letra, sin publicar) se escribió a mano siguiendo las mismas reglas del generador y pasó por el mismo validador. Está cargada en `db.json` y guardada como exportación completa en `apps/admin/data/quiz-navidad-full-2026-11-29-inicial.json`. Para restaurarla en otro equipo: Admin → Exportar / Importar → Importar completa con ese archivo.

### 2. Juego

```bash
npm run dev:game          # http://localhost:5174/QuizNavidad/
npm run validate:game-data
npm run build:game && npm run preview:game
```

`apps/game/public/data/questions.json` trae **preguntas de ejemplo ficticias** (las mismas de `questions.sample.json`, regenerables con `npx tsx apps/game/scripts/make-sample-data.ts`). Reemplázalo por el archivo exportado desde Admin antes de publicar.

### 3. Publicar en GitHub Pages

Instructivo detallado (crear el repositorio, autenticación, primer push, solución de problemas): [docs/publicar-github-pages.md](docs/publicar-github-pages.md).

1. Sube el repositorio a GitHub (rama `main`).
2. En _Settings → Pages_, elige **GitHub Actions** como fuente.
3. Cada push a `main` que toque `apps/game/` o `packages/shared/` valida `questions.json`, ejecuta las pruebas, compila y publica en `https://<usuario>.github.io/<repositorio>/`.

La ruta base se toma del nombre del repositorio. Para compilar a mano con otra ruta: `VITE_BASE=/otra-ruta/ npm run build:game` (o `VITE_BASE=./`).

## Desarrollo

```bash
npm test            # Vitest: shared, admin y game
npm run typecheck
npm run lint
```

```
packages/shared   esquemas Zod, formatos de exportación, hash de respuestas, utilidades
apps/admin        server/ (Fastify) + web/ (React + Vite)
apps/game         React + Vite, sitio estático
```

## Configuración de Admin (`apps/admin/.env`)

| Variable                 | Por defecto        | Uso                                            |
| ------------------------ | ------------------ | ---------------------------------------------- |
| `ANTHROPIC_API_KEY`      | —                  | Opcional; habilita la generación automática    |
| `CLAUDE_MODEL`           | `claude-opus-5-5`  | Modelo de Claude                               |
| `PLAYLIST_URL`           | playlist «Navidad» | Playlist pública de Apple Music                |
| `HOST` / `PORT`          | `::` / `4310`      | Todas las interfaces; `127.0.0.1` = solo local |
| `DATA_DIR`               | `./data`           | Carpeta de `db.json` y respaldos               |
| `GENERATION_CONCURRENCY` | `3`                | Canciones generadas en paralelo                |
