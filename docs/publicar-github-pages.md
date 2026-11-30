# Publicar el juego en GitHub Pages

Instructivo paso a paso para subir este proyecto a GitHub por primera vez y dejar el juego publicado en:

> **https://lpavia.github.io/QuizNavidad/**

Solo se publica el **juego** (`apps/game`), que es un sitio estático. **Admin no se publica**: sigue corriendo en tu equipo, porque no tiene autenticación.

El repositorio ya trae todo lo necesario para la publicación automática: el flujo [`.github/workflows/deploy-game.yml`](../.github/workflows/deploy-game.yml) valida `questions.json`, ejecuta las pruebas del juego, compila y publica en GitHub Pages cada vez que haces push a `main`. Lo que falta es crear el repositorio, activar Pages y hacer el primer push.

---

## Resumen rápido

1. Preparar `apps/game/public/data/questions.json` con preguntas reales (o dejar las de ejemplo).
2. Probar el juego compilado en local.
3. Hacer el primer commit (verificando que no se cuelen letras ni la API key).
4. Crear el repositorio **público** `lpavia/QuizNavidad` en GitHub, **vacío**.
5. En el repositorio: _Settings → Pages → Source: GitHub Actions_.
6. Conectar el repositorio local con GitHub y hacer push.
7. Revisar la pestaña _Actions_ y abrir el sitio.

---

## 0. Antes de empezar

### Qué necesitas

- Tu cuenta de GitHub (`lpavia`).
- Git configurado en el equipo. Ya lo está (`user.name` = Leonardo Pavia, y el correo configurado). Puedes comprobarlo con:

  ```bash
  git config user.name
  git config user.email
  ```

  El correo que uses en los commits será visible en el historial público. Si prefieres no exponerlo, usa el correo privado que GitHub te asigna (_Settings → Emails → «Keep my email addresses private»_ te muestra uno del tipo `NNNN+lpavia@users.noreply.github.com`):

  ```bash
  git config user.email "NNNN+lpavia@users.noreply.github.com"
  ```

- Node ≥ 22.12 (ya lo tienes; `node -v`).

### El repositorio debe ser público

Con el plan gratuito de GitHub, Pages solo funciona en repositorios **públicos**. Eso significa que cualquiera podrá ver:

- Todo el código (Admin, juego, `packages/shared`).
- La documentación (`docs/especificacion.md`, `docs/ideas.txt`).
- El archivo `questions.json` publicado (eso es público de todas formas, porque el juego lo descarga).

**No** se suben (están en `.gitignore`):

- `apps/admin/data/` — la base de datos con las letras, los respaldos y la exportación completa inicial.
- `apps/admin/.env` — tu `ANTHROPIC_API_KEY`.

En el paso 3 se verifica que efectivamente queden fuera.

---

## 1. Preparar las preguntas del juego

Ahora mismo `apps/game/public/data/questions.json` contiene **10 preguntas de ejemplo ficticias**. Puedes publicar así para probar que todo funciona y cambiar las preguntas después, o dejar las reales desde el principio:

1. Arranca Admin:

   ```bash
   npm run dev:admin
   ```

   y abre http://localhost:5173.

2. En la pestaña **Preguntas**, revisa y **publica** las preguntas que quieras en el juego (las 263 del banco inicial nacen sin publicar). Puedes publicarlas en lote.
3. En la pestaña **Exportar**, pulsa **«Exportar para el juego»**. El navegador descarga un archivo `questions.json`.
4. Reemplaza el archivo del juego por el descargado (ajusta la ruta si tu carpeta de descargas es otra):

   ```bash
   mv ~/Descargas/questions.json apps/game/public/data/questions.json
   ```

5. Valida el archivo:

   ```bash
   npm run validate:game-data
   ```

   Debe responder algo como `✓ apps/game/public/data/questions.json: 263 preguntas de 53 canciones (…)`. Si dice que es una exportación _completa_, exportaste el archivo equivocado: la completa incluye las letras y **nunca** debe ir al juego.

> Consejo: una partida usa 5 preguntas y procura no repetir canción, así que conviene publicar preguntas de muchas canciones distintas.

---

## 2. Probar el juego compilado en local

Esto reproduce lo que hará GitHub Actions:

```bash
npm install
npm run validate:game-data
npx vitest run --project shared --project game
npm run build:game
npm run preview:game
```

Abre http://localhost:4173/QuizNavidad/ (fíjate en la ruta `/QuizNavidad/` al final; es la misma que tendrá en GitHub Pages). Juega una partida completa. Cierra el servidor con `Ctrl+C`.

---

## 3. Primer commit

El repositorio local existe pero aún no tiene ningún commit.

1. Comprueba que lo sensible queda ignorado:

   ```bash
   git check-ignore -v apps/admin/data/db.json apps/admin/.env
   ```

   Debe mostrar una línea de `.gitignore` para **cada uno** de los dos archivos. Si alguno no aparece, detente y revisa `.gitignore`.

2. Agrega todo y revisa la lista antes de confirmar:

   ```bash
   git add -A
   git status --short
   ```

3. Doble verificación: este comando **no debe imprimir nada**:

   ```bash
   git diff --cached --name-only | grep -E '^apps/admin/data/|(^|/)\.env$'
   ```

   (Sí es normal que aparezca `apps/admin/.env.example`: es la plantilla sin secretos.)

4. Crea el commit:

   ```bash
   git commit -m "Versión inicial del quiz de canciones de Navidad"
   ```

5. La rama debe llamarse `main` (el flujo de publicación solo reacciona a esa rama):

   ```bash
   git branch --show-current     # debe decir: main
   ```

---

## 4. Crear el repositorio en GitHub

1. Entra a https://github.com/new.
2. Completa:
   - **Owner**: `lpavia`
   - **Repository name**: `QuizNavidad` — exactamente así, porque el nombre forma la URL del sitio (`https://lpavia.github.io/QuizNavidad/`). Si eliges otro nombre, la URL cambia, pero el flujo toma el nombre automáticamente y no hay que tocar nada más.
   - **Description** (opcional): por ejemplo, «Trivia sobre las letras de canciones de Navidad: salsa, vallenato, merengue, porro…».
   - **Visibility**: **Public**.
   - **No** marques «Add a README file», ni agregues `.gitignore` ni licencia. El repositorio tiene que nacer **vacío**; si no, tendrás un historial distinto al local y el primer push será rechazado.
3. Pulsa **Create repository**.

GitHub mostrará una página con instrucciones; puedes ignorarlas y seguir este documento.

---

## 5. Activar GitHub Pages con GitHub Actions

1. En el repositorio, ve a **Settings → Pages** (menú izquierdo, sección «Code and automation»).
2. En **Build and deployment → Source**, elige **GitHub Actions** (no «Deploy from a branch»).

No hace falta elegir ninguna plantilla de flujo que GitHub sugiera: el repositorio ya trae el suyo.

> Si haces el push antes de este paso, la primera ejecución fallará en «configure-pages» (error tipo _Get Pages site failed_). No pasa nada: activa Pages como se indica y vuelve a ejecutar el flujo (paso 7).

---

## 6. Conectar el repositorio local y hacer push

Tu equipo todavía no tiene credenciales de GitHub (no hay llaves SSH ni la CLI `gh`). Elige **una** de estas dos opciones.

### Opción A (recomendada): GitHub CLI

La CLI `gh` se encarga de la autenticación por ti.

1. Instálala (Ubuntu/Debian):

   ```bash
   sudo apt update && sudo apt install gh
   ```

   Para otras distribuciones: https://github.com/cli/cli#installation.

2. Inicia sesión:

   ```bash
   gh auth login --scopes workflow
   ```

   Responde:
   - _Where do you use GitHub?_ → **GitHub.com**
   - _Preferred protocol for Git operations?_ → **HTTPS**
   - _Authenticate Git with your GitHub credentials?_ → **Yes**
   - _How would you like to authenticate?_ → **Login with a web browser** (copia el código de un solo uso, pulsa Enter y autoriza en el navegador).

   El permiso `workflow` es necesario porque el commit incluye un archivo en `.github/workflows/`; sin él GitHub rechaza el push.

3. Conecta y sube:

   ```bash
   git remote add origin https://github.com/lpavia/QuizNavidad.git
   git push -u origin main
   ```

### Opción B: token de acceso personal (sin instalar nada)

1. En GitHub: foto de perfil → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. Configura:
   - **Token name**: por ejemplo `QuizNavidad push`.
   - **Expiration**: la que prefieras (p. ej. 90 días).
   - **Repository access**: _Only select repositories_ → `lpavia/QuizNavidad`.
   - **Permissions → Repository permissions**:
     - **Contents**: Read and write
     - **Workflows**: Read and write (imprescindible para subir `.github/workflows/deploy-game.yml`)
3. Pulsa **Generate token** y copia el token (empieza por `github_pat_…`; solo se muestra una vez).
4. Opcional, para no tener que pegarlo en cada push (lo guarda en texto plano en `~/.git-credentials`):

   ```bash
   git config --global credential.helper store
   ```

   Si prefieres que solo se recuerde un rato en memoria: `git config --global credential.helper 'cache --timeout=3600'`.

5. Conecta y sube:

   ```bash
   git remote add origin https://github.com/lpavia/QuizNavidad.git
   git push -u origin main
   ```

   Cuando lo pida: **Username** = `lpavia`, **Password** = el token (no tu contraseña de GitHub).

---

## 7. Verificar la publicación

1. En el repositorio, abre la pestaña **Actions**. Verás la ejecución **«Publicar juego en GitHub Pages»** iniciada por el push.
2. Tiene dos trabajos:
   - **build**: `npm ci` → «Validar questions.json» → «Pruebas» → «Compilar» → sube el sitio.
   - **deploy**: lo publica en Pages.

   Suele tardar uno o dos minutos. Si todo sale en verde, el trabajo _deploy_ muestra el enlace del sitio.

3. Abre **https://lpavia.github.io/QuizNavidad/** (también aparece en _Settings → Pages_ como «Your site is live at…»). La primera vez puede tardar unos minutos más en responder.
4. Pruébalo también desde el celular, que es para lo que está pensado.

**Para volver a ejecutar el flujo a mano** (por ejemplo, tras activar Pages o si falló algo externo): _Actions → Publicar juego en GitHub Pages → Run workflow → Branch: main → Run workflow_. En una ejecución fallida también tienes el botón **Re-run all jobs**.

**Recomendado:** en la página principal del repositorio, pulsa el engranaje de **About** y marca «Use your GitHub Pages website» para que el enlace del juego aparezca ahí.

---

## 8. Actualizar las preguntas más adelante

Cada vez que cambies preguntas en Admin:

```bash
# 1. Admin → Preguntas: publicar / editar
# 2. Admin → Exportar → «Exportar para el juego» (descarga questions.json)
mv ~/Descargas/questions.json apps/game/public/data/questions.json
npm run validate:game-data
git add apps/game/public/data/questions.json
git commit -m "Actualizar preguntas del juego"
git push
```

El push dispara la publicación automáticamente. Detalles:

- El flujo solo se ejecuta si el push toca `apps/game/`, `packages/shared/`, `package-lock.json` o el propio flujo. Los cambios que solo afecten a Admin o a la documentación **no** vuelven a publicar el juego (no hace falta).
- Cada exportación genera una sal y unos ids nuevos, así que `questions.json` cambia completo aunque hayas tocado una sola pregunta. Es normal.
- Si el sitio sigue mostrando las preguntas viejas, recarga sin caché (`Ctrl+Shift+R`) o espera unos minutos: GitHub Pages cachea los archivos hasta ~10 minutos.

---

## 9. Opcional: dominio propio

Si algún día quieres servir el juego en un dominio tuyo (p. ej. `quiz.tudominio.com`):

1. _Settings → Pages → Custom domain_: escribe el dominio y guarda; crea en tu proveedor DNS el registro `CNAME` hacia `lpavia.github.io` y, cuando GitHub lo verifique, marca **Enforce HTTPS**.
2. Con dominio propio el sitio queda en la raíz (`/`), no en `/QuizNavidad/`. Hay que cambiar en [`.github/workflows/deploy-game.yml`](../.github/workflows/deploy-game.yml) la línea `VITE_BASE: /${{ github.event.repository.name }}/` por `VITE_BASE: /`, o el juego cargará en blanco.

---

## 10. Solución de problemas

| Síntoma                                                                                                                         | Causa probable y solución                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `git push` rechazado: _refusing to allow a Personal Access Token / OAuth App to create or update workflow … without `workflow` scope_ | Al token le falta el permiso de workflows. Opción A: `gh auth refresh -s workflow`. Opción B: edita el token y da **Workflows: Read and write**.                                                                |
| `git push` rechazado: _Updates were rejected because the remote contains work that you do not have locally_                     | El repositorio se creó con README/licencia. Lo más limpio, como aún no hay nada valioso en GitHub: borra el repositorio (_Settings → Danger Zone → Delete this repository_) y créalo de nuevo **vacío**.        |
| `Authentication failed` al hacer push                                                                                           | Escribiste la contraseña de GitHub en lugar del token, o el token expiró / no tiene acceso a `QuizNavidad`. Si usaste `credential.helper store`, borra la línea de github.com en `~/.git-credentials` y reintenta. |
| En _Actions_ falla **configure-pages** (_Get Pages site failed_ / _Not Found_)                                                  | Pages no está activado con fuente **GitHub Actions** (paso 5). Actívalo y vuelve a ejecutar el flujo.                                                                                                           |
| Falla **deploy**: _Branch "main" is not allowed to deploy to github-pages due to environment protection rules_                  | _Settings → Environments → github-pages → Deployment branches and tags_: permite la rama `main`.                                                                                                                |
| Falla **Validar questions.json**                                                                                                | El archivo no es una exportación «para el juego» válida, está vacío o es la exportación completa. Ejecuta `npm run validate:game-data` en local, lee el mensaje y vuelve a exportar desde Admin.               |
| Falla **Pruebas** o **Compilar**                                                                                                | Reprodúcelo en local con los comandos del paso 2; corrige, haz commit y push.                                                                                                                                   |
| No aparece ninguna ejecución en _Actions_                                                                                       | El push no fue a `main`, o no tocó ninguna de las rutas del flujo. Lánzalo a mano con **Run workflow**. Revisa también _Settings → Actions → General_ que las Actions estén permitidas.                         |
| La URL da **404**                                                                                                               | Espera unos minutos tras el primer despliegue. Revisa que la URL sea exactamente `https://lpavia.github.io/QuizNavidad/` (mayúsculas incluidas).                                                               |
| La página carga **en blanco** o sin estilos (en la consola del navegador hay 404 de `/assets/…`)                                | La ruta base no coincide con la URL real: pasa si renombraste el repositorio (vuelve a ejecutar el flujo) o si usas dominio propio (ver paso 9).                                                               |
| El juego dice que no pudo cargar las preguntas                                                                                  | `questions.json` no llegó o no es válido. Ábrelo directamente en `https://lpavia.github.io/QuizNavidad/data/questions.json` y valídalo en local.                                                               |
| Se ven las preguntas viejas                                                                                                     | Caché: recarga con `Ctrl+Shift+R` o espera ~10 minutos.                                                                                                                                                         |

### Si subiste algo sensible por error

Si un `db.json`, una exportación completa o el `.env` llegan a GitHub:

1. **API key**: revócala de inmediato en https://console.anthropic.com/ y crea otra. Considérala comprometida aunque borres el archivo.
2. **Letras**: borrar el archivo en un commit nuevo no basta, sigue en el historial. Como el repositorio es nuevo, lo más simple es borrar el repositorio en GitHub, corregir el commit local (`git rm --cached <archivo>`, revisar `.gitignore`, `git commit --amend`) y volver a crearlo y subirlo.
