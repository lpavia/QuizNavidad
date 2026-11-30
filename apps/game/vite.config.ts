import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// En GitHub Pages el sitio vive en https://<usuario>.github.io/QuizNavidad/.
// Para otro nombre de repositorio o dominio propio: VITE_BASE=/otro/ o VITE_BASE=./
const base = process.env.VITE_BASE ?? "/QuizNavidad/";

// URL pública absoluta del sitio, para las etiquetas Open Graph / X (las redes no aceptan rutas
// relativas). En el workflow de despliegue sale de actions/configure-pages.
const siteUrl = withTrailingSlash(process.env.SITE_URL ?? `https://lpavia.github.io${base}`);

function withTrailingSlash(url: string): string {
  return url.endsWith("/") ? url : `${url}/`;
}

/** Reemplaza %SITE_URL% en index.html. */
function siteUrlPlugin(): Plugin {
  return {
    name: "quiz-site-url",
    transformIndexHtml: (html) => html.replaceAll("%SITE_URL%", siteUrl),
  };
}

export default defineConfig({
  base,
  server: { port: 5174 },
  plugins: [react(), siteUrlPlugin()],
  build: { target: "es2022", chunkSizeWarningLimit: 600 },
});
