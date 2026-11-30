import { randomUUID } from "node:crypto";
import { songKey, type Database, type Song } from "@quiz/shared";

/** Canción tal como llega de la playlist o de la lista manual. */
export interface ParsedTrack {
  title: string;
  artist: string;
  album?: string;
  durationSec?: number;
  appleMusicUrl?: string;
}

export interface UpsertSummary {
  added: number;
  updated: number;
  missing: number;
}

export function newSong(track: ParsedTrack, nowIso: string): Song {
  return {
    id: randomUUID(),
    title: track.title.trim(),
    artist: track.artist.trim(),
    album: track.album?.trim() || undefined,
    durationSec: track.durationSec,
    appleMusicUrl: track.appleMusicUrl,
    lyricsSource: null,
    lyricsStatus: "pending",
    inPlaylist: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Inserta o actualiza canciones por título + artista normalizados. Nunca toca
 * letras ni preguntas. Con `markMissing`, las canciones que ya no vienen en la
 * lista quedan con `inPlaylist: false` (no se borran).
 */
export function upsertTracks(
  db: Database,
  tracks: ParsedTrack[],
  opts: { markMissing: boolean; now?: Date },
): UpsertSummary {
  const nowIso = (opts.now ?? new Date()).toISOString();
  const byKey = new Map(db.songs.map((s) => [songKey(s.title, s.artist), s]));
  const seen = new Set<string>();
  const summary: UpsertSummary = { added: 0, updated: 0, missing: 0 };

  for (const track of tracks) {
    const key = songKey(track.title, track.artist);
    if (!track.title.trim() || !track.artist.trim() || seen.has(key)) continue;
    seen.add(key);

    const existing = byKey.get(key);
    if (!existing) {
      const song = newSong(track, nowIso);
      db.songs.push(song);
      byKey.set(key, song);
      summary.added++;
      continue;
    }
    const changed =
      (track.album !== undefined && track.album !== existing.album) ||
      (track.durationSec !== undefined && track.durationSec !== existing.durationSec) ||
      (track.appleMusicUrl !== undefined && track.appleMusicUrl !== existing.appleMusicUrl) ||
      (opts.markMissing && !existing.inPlaylist);
    if (track.album !== undefined) existing.album = track.album;
    if (track.durationSec !== undefined) existing.durationSec = track.durationSec;
    if (track.appleMusicUrl !== undefined) existing.appleMusicUrl = track.appleMusicUrl;
    if (opts.markMissing) existing.inPlaylist = true;
    if (changed) {
      existing.updatedAt = nowIso;
      summary.updated++;
    }
  }

  if (opts.markMissing) {
    for (const song of db.songs) {
      if (!seen.has(songKey(song.title, song.artist)) && song.inPlaylist) {
        song.inPlaylist = false;
        song.updatedAt = nowIso;
        summary.missing++;
      }
    }
  }
  return summary;
}

/**
 * Lista manual: una canción por línea, `Título - Artista`, `Título<TAB>Artista`
 * o CSV `título,artista`. Se separa por el último separador encontrado.
 */
export function parseManualList(text: string): { tracks: ParsedTrack[]; invalidLines: string[] } {
  const tracks: ParsedTrack[] = [];
  const invalidLines: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const parts = splitLast(line, [" - ", " – ", " — ", "\t", ","]);
    if (!parts) {
      invalidLines.push(line);
      continue;
    }
    const [title, artist] = parts.map((p) =>
      p
        .trim()
        .replace(/^"(.*)"$/, "$1")
        .trim(),
    );
    if (!title || !artist) invalidLines.push(line);
    else tracks.push({ title, artist });
  }
  return { tracks, invalidLines };
}

function splitLast(line: string, separators: string[]): [string, string] | null {
  for (const sep of separators) {
    const idx = line.lastIndexOf(sep);
    if (idx > 0) return [line.slice(0, idx), line.slice(idx + sep.length)];
  }
  return null;
}
