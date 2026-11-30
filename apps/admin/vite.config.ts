import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

// La UI de Admin vive en web/; en desarrollo Vite redirige /api/ al servidor Fastify.
// Escucha en todas las interfaces y acepta cualquier hostname de este servidor.
export default defineConfig(({ mode }) => {
  // Mismo PORT que el servidor (apps/admin/.env o variable de entorno).
  const env = { ...loadEnv(mode, import.meta.dirname, ""), ...process.env };
  const apiPort = Number(env.PORT ?? 4310);

  return {
    root: "web",
    plugins: [react()],
    server: {
      host: true,
      allowedHosts: true,
      port: 5173,
      // Con barra final: "/api" a secas también capturaría módulos como /api.ts.
      proxy: { "/api/": `http://127.0.0.1:${apiPort}` },
    },
    build: { outDir: "../dist/web", emptyOutDir: true },
  };
});
