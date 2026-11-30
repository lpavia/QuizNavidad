import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// En GitHub Pages el sitio vive en https://<usuario>.github.io/QuizNavidad/.
// Para otro nombre de repositorio o dominio propio: VITE_BASE=/otro/ o VITE_BASE=./
export default defineConfig({
  base: process.env.VITE_BASE ?? "/QuizNavidad/",
  server: { port: 5174 },
  plugins: [react()],
  build: { target: "es2022", chunkSizeWarningLimit: 600 },
});
