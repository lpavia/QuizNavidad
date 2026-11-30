import path from "node:path";

export const APP_ROOT = path.resolve(import.meta.dirname, "..");

export const DEFAULT_PLAYLIST_URL =
  "https://music.apple.com/co/playlist/navidad/pl.u-e98lGaDHPa2bP1";

export interface AdminConfig {
  anthropicApiKey?: string;
  claudeModel: string;
  playlistUrl: string;
  host: string;
  port: number;
  dataDir: string;
  generationConcurrency: number;
  webDistDir: string;
}

/** Carga `apps/admin/.env` si existe (sin sobrescribir variables ya definidas). */
export function loadEnvFile(file = path.join(APP_ROOT, ".env")): void {
  try {
    process.loadEnvFile(file);
  } catch {
    // Sin .env: se usan los valores por defecto y las variables del entorno.
  }
}

function intFrom(value: string | undefined, fallback: number): number {
  const n = Number.parseInt(value ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AdminConfig {
  return {
    anthropicApiKey: env.ANTHROPIC_API_KEY?.trim() || undefined,
    claudeModel: env.CLAUDE_MODEL?.trim() || "claude-opus-5-5",
    playlistUrl: env.PLAYLIST_URL?.trim() || DEFAULT_PLAYLIST_URL,
    host: env.HOST?.trim() || "::",
    port: intFrom(env.PORT, 4310),
    dataDir: path.resolve(APP_ROOT, env.DATA_DIR?.trim() || "data"),
    generationConcurrency: intFrom(env.GENERATION_CONCURRENCY, 3),
    webDistDir: path.join(APP_ROOT, "dist", "web"),
  };
}
