import { normalize } from "@quiz/shared";

const LRCLIB = "https://lrclib.net/api";
const USER_AGENT = "QuizNavidad-Admin/1.0";
const TIMEOUT_MS = 10_000;

export interface LyricsQuery {
  title: string;
  artist: string;
  album?: string;
  durationSec?: number;
}

export type LyricsResult =
  | { status: "found"; lyrics: string }
  | { status: "not_found" }
  | { status: "error"; error: string };

interface LrclibRecord {
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

/** Quita "(feat. …)", "[Remastered 2025]", "(En Vivo)", "(Versión …)" para buscar. */
export function cleanTitleForSearch(title: string): string {
  return title
    .replace(
      /[([](?:[^)\]]*?)(feat\.?|ft\.?|remaster\w*|en vivo|live|versi[oó]n|version)[^)\]]*[)\]]/gi,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim();
}

/** El primer artista acreditado ("Joe Arroyo, La Verdad" → "Joe Arroyo"). */
export function primaryArtist(artist: string): string {
  return artist.split(/\s*,\s*/)[0]!.trim();
}

/** Convierte letra LRC (`[00:12.34] texto`) en texto plano. */
export function stripLrcTimestamps(synced: string): string {
  return synced
    .split(/\r?\n/)
    .map((line) => line.replace(/^(\s*\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\])+\s*/, ""))
    .join("\n")
    .trim();
}

function lyricsOf(rec: LrclibRecord): string | undefined {
  if (rec.instrumental) return undefined;
  const plain = rec.plainLyrics?.trim();
  if (plain) return plain;
  const synced = rec.syncedLyrics?.trim();
  return synced ? stripLrcTimestamps(synced) || undefined : undefined;
}

function looselyEqual(a: string, b: string): boolean {
  const na = normalize(a).replace(/ /g, "");
  const nb = normalize(b).replace(/ /g, "");
  return !!na && !!nb && (na === nb || na.includes(nb) || nb.includes(na));
}

/** Elige el mejor resultado de búsqueda: título y artista compatibles, duración más cercana. */
export function pickSearchResult(
  results: LrclibRecord[],
  query: LyricsQuery,
): LrclibRecord | undefined {
  const title = cleanTitleForSearch(query.title);
  const artists = query.artist
    .split(/,| & /)
    .map((a) => a.trim())
    .filter(Boolean);
  const candidates = results.filter(
    (r) =>
      lyricsOf(r) &&
      looselyEqual(cleanTitleForSearch(r.trackName ?? ""), title) &&
      artists.some((a) => looselyEqual(r.artistName ?? "", a)),
  );
  if (query.durationSec === undefined) return candidates[0];
  const d = query.durationSec;
  return [...candidates].sort(
    (x, y) => Math.abs((x.duration ?? 1e9) - d) - Math.abs((y.duration ?? 1e9) - d),
  )[0];
}

export interface LrclibOptions {
  /** Espera entre reintentos (inyectable en pruebas). */
  sleep?: (ms: number) => Promise<void>;
  /** Intervalo mínimo entre peticiones, para no saturar LRCLIB. */
  minIntervalMs?: number;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const MAX_ATTEMPTS = 5;
let nextSlot = 0;

/** Reserva el siguiente turno para hacer una petición (espaciado global). */
async function throttle(minIntervalMs: number, sleep: (ms: number) => Promise<void>) {
  const now = Date.now();
  const wait = Math.max(0, nextSlot - now);
  nextSlot = Math.max(now, nextSlot) + minIntervalMs;
  if (wait > 0) await sleep(wait);
}

function retryAfterMs(res: Response, attempt: number): number {
  const header = Number(res.headers.get("Retry-After"));
  const base = Number.isFinite(header) && header > 0 ? header * 1000 : 2000 * 2 ** attempt;
  return Math.min(base, 30_000);
}

async function getJson(
  url: string,
  fetchImpl: typeof fetch,
  opts: LrclibOptions,
): Promise<{ status: number; body: unknown }> {
  const sleep = opts.sleep ?? defaultSleep;
  let lastError: unknown;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    await throttle(opts.minIntervalMs ?? 400, sleep);
    try {
      const res = await fetchImpl(url, {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.status === 429 || res.status >= 500) {
        lastError = new Error(`LRCLIB respondió HTTP ${res.status}`);
        // Errores de servidor: un solo reintento. Límite de uso (429): esperar y reintentar.
        if (res.status >= 500 && attempt >= 1) break;
        await sleep(res.status === 429 ? retryAfterMs(res, attempt) : 1000);
        continue;
      }
      const body = res.status === 404 ? null : await res.json();
      return { status: res.status, body };
    } catch (err) {
      lastError = err;
      if (attempt >= 1) break;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

/**
 * Busca la letra en LRCLIB: primero coincidencia exacta (`/api/get`), luego
 * búsqueda (`/api/search`) con comparación tolerante.
 */
export async function fetchLyrics(
  query: LyricsQuery,
  fetchImpl: typeof fetch = fetch,
  opts: LrclibOptions = {},
): Promise<LyricsResult> {
  try {
    const title = cleanTitleForSearch(query.title);
    const artist = primaryArtist(query.artist);

    const get = new URLSearchParams({ track_name: title, artist_name: artist });
    if (query.album) get.set("album_name", query.album);
    if (query.durationSec) get.set("duration", String(query.durationSec));
    const exact = await getJson(`${LRCLIB}/get?${get}`, fetchImpl, opts);
    if (exact.status === 200 && exact.body) {
      const lyrics = lyricsOf(exact.body as LrclibRecord);
      if (lyrics) return { status: "found", lyrics };
    } else if (exact.status !== 404) {
      return { status: "error", error: `LRCLIB respondió HTTP ${exact.status}` };
    }

    // Búsqueda con artista y, si no hay coincidencia, solo por título
    // (los nombres de artista varían: "El Gran Combo" vs "El Gran Combo de Puerto Rico").
    const searches: Record<string, string>[] = [
      { track_name: title, artist_name: artist },
      { track_name: title },
    ];
    for (const params of searches) {
      const found = await getJson(
        `${LRCLIB}/search?${new URLSearchParams(params)}`,
        fetchImpl,
        opts,
      );
      if (found.status === 404) continue;
      if (found.status !== 200 || !Array.isArray(found.body)) {
        return { status: "error", error: `LRCLIB respondió HTTP ${found.status}` };
      }
      const best = pickSearchResult(found.body as LrclibRecord[], query);
      const lyrics = best && lyricsOf(best);
      if (lyrics) return { status: "found", lyrics };
    }
    return { status: "not_found" };
  } catch (err) {
    return { status: "error", error: (err as Error).message };
  }
}
