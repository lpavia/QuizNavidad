import type { ParsedTrack } from "./tracks";

export interface ParsedPlaylist {
  name?: string;
  tracks: ParsedTrack[];
}

const BROWSER_UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

export class PlaylistError extends Error {}

/** Descarga la página pública de la playlist y extrae sus canciones. */
export async function fetchPlaylist(
  url: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ParsedPlaylist> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      headers: { "User-Agent": BROWSER_UA, "Accept-Language": "es" },
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    throw new PlaylistError(`No se pudo descargar la playlist: ${(err as Error).message}`);
  }
  if (!res.ok) throw new PlaylistError(`Apple Music respondió HTTP ${res.status}`);
  const parsed = parsePlaylistHtml(await res.text());
  if (parsed.tracks.length === 0) {
    throw new PlaylistError(
      "No se encontraron canciones en la página de la playlist. Apple Music pudo cambiar su formato: usa la importación manual.",
    );
  }
  return parsed;
}

/**
 * Extrae canciones del HTML de una playlist de Apple Music.
 *
 * 1. `<script id="serialized-server-data">` (formato actual): objetos con
 *    `contentDescriptor.kind === "song"`, `title`, `subtitleLinks` (artistas),
 *    `tertiaryLinks` (álbum) y `duration` en milisegundos.
 * 2. `<script type="application/ld+json">` con `MusicPlaylist.track[]` (formato antiguo).
 */
export function parsePlaylistHtml(html: string): ParsedPlaylist {
  const fromServerData = parseServerData(html);
  if (fromServerData.tracks.length > 0) return fromServerData;
  return parseJsonLd(html);
}

function extractScripts(html: string, attrPattern: RegExp): string[] {
  const out: string[] = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  for (const m of html.matchAll(re)) {
    if (attrPattern.test(m[1] ?? "")) out.push(m[2] ?? "");
  }
  return out;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;

function walk(node: unknown, visit: (o: Obj) => void): void {
  if (Array.isArray(node)) {
    for (const item of node) walk(item, visit);
  } else if (isObj(node)) {
    visit(node);
    for (const value of Object.values(node)) walk(value, visit);
  }
}

function linkTitles(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((l) => (isObj(l) ? str(l.title) : undefined)).filter((t): t is string => !!t);
}

function parseServerData(html: string): ParsedPlaylist {
  const tracks: ParsedTrack[] = [];
  let name: string | undefined;
  for (const script of extractScripts(html, /id=["']serialized-server-data["']/)) {
    const data = safeJson(script);
    walk(data, (o) => {
      if (name === undefined && typeof o.trackCount === "number") name = str(o.title);
      const descriptor = isObj(o.contentDescriptor) ? o.contentDescriptor : undefined;
      if (descriptor?.kind !== "song") return;
      const title = str(o.title);
      const artists = linkTitles(o.subtitleLinks);
      if (!title || artists.length === 0) return;
      const album = linkTitles(o.tertiaryLinks)[0];
      const durationMs = typeof o.duration === "number" ? o.duration : undefined;
      tracks.push({
        title,
        artist: artists.join(", "),
        album,
        durationSec: durationMs !== undefined ? Math.round(durationMs / 1000) : undefined,
        appleMusicUrl: str(descriptor.url),
      });
    });
  }
  return { name, tracks };
}

function parseIsoDuration(value: unknown): number | undefined {
  const m = typeof value === "string" ? /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(value) : null;
  if (!m) return undefined;
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

function parseJsonLd(html: string): ParsedPlaylist {
  const tracks: ParsedTrack[] = [];
  let name: string | undefined;
  for (const script of extractScripts(html, /type=["']application\/ld\+json["']/)) {
    walk(safeJson(script), (o) => {
      if (o["@type"] !== "MusicPlaylist" || !Array.isArray(o.track)) return;
      name ??= str(o.name);
      for (const t of o.track) {
        if (!isObj(t)) continue;
        const title = str(t.name);
        const byArtist = Array.isArray(t.byArtist) ? t.byArtist : [t.byArtist];
        const artists = byArtist
          .map((a) => (isObj(a) ? str(a.name) : str(a)))
          .filter((a): a is string => !!a);
        if (!title || artists.length === 0) continue;
        tracks.push({
          title,
          artist: artists.join(", "),
          album: isObj(t.inAlbum) ? str(t.inAlbum.name) : undefined,
          durationSec: parseIsoDuration(t.duration),
          appleMusicUrl: str(t.url),
        });
      }
    });
  }
  return { name, tracks };
}
