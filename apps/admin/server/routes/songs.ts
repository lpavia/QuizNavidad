import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { SongInputSchema, songKey, type Song } from "@quiz/shared";
import type { AppContext } from "../app";
import type { ImportSongsResponse, SongSummary, SyncResponse } from "../api-types";
import { HttpError, notFound, parseOr400 } from "../errors";
import { fetchLyrics } from "../services/lyrics";
import { fetchPlaylist, PlaylistError } from "../services/playlist";
import { newSong, parseManualList, upsertTracks } from "../services/tracks";

const IdParams = z.object({ id: z.uuid() });

const LyricsFetchSchema = z.object({
  songIds: z.array(z.uuid()).optional(),
  force: z.boolean().default(false),
});

const LYRICS_CONCURRENCY = 2;

export function songRoutes(app: FastifyInstance, ctx: AppContext) {
  const { repo, jobs } = ctx;

  const summarize = (song: Song): SongSummary => {
    const questions = repo.snapshot.questions.filter((q) => q.songId === song.id);
    const { lyrics, ...rest } = song;
    return {
      ...rest,
      hasLyrics: !!lyrics?.trim(),
      questionCount: questions.length,
      publishedCount: questions.filter((q) => q.published).length,
    };
  };

  const findSong = (id: string) => {
    const song = repo.snapshot.songs.find((s) => s.id === id);
    if (!song) throw notFound("Canción");
    return song;
  };

  app.get("/api/songs", async () => repo.snapshot.songs.map(summarize));

  app.get("/api/songs/:id", async (req) => findSong(parseOr400(IdParams, req.params).id));

  app.post("/api/songs", async (req, reply) => {
    const input = parseOr400(SongInputSchema, req.body);
    const song = await repo.update((db) => {
      const key = songKey(input.title, input.artist);
      if (db.songs.some((s) => songKey(s.title, s.artist) === key)) {
        throw new HttpError(409, "duplicate", "Ya existe una canción con ese título y artista");
      }
      const created = newSong(input, new Date().toISOString());
      created.inPlaylist = false;
      applyLyrics(created, input.lyrics);
      db.songs.push(created);
      return created;
    });
    reply.code(201);
    return song;
  });

  app.patch("/api/songs/:id", async (req) => {
    const { id } = parseOr400(IdParams, req.params);
    const input = parseOr400(SongInputSchema.partial(), req.body);
    return repo.update((db) => {
      const song = db.songs.find((s) => s.id === id);
      if (!song) throw notFound("Canción");
      const title = input.title ?? song.title;
      const artist = input.artist ?? song.artist;
      const key = songKey(title, artist);
      if (db.songs.some((s) => s.id !== id && songKey(s.title, s.artist) === key)) {
        throw new HttpError(409, "duplicate", "Ya existe una canción con ese título y artista");
      }
      song.title = title;
      song.artist = artist;
      if (input.album !== undefined) song.album = input.album || undefined;
      if (input.lyrics !== undefined) applyLyrics(song, input.lyrics);
      song.updatedAt = new Date().toISOString();
      // Mantener sincronizadas las copias desnormalizadas en las preguntas.
      for (const q of db.questions) {
        if (q.songId === id) {
          q.songTitle = song.title;
          q.songArtist = song.artist;
        }
      }
      return song;
    });
  });

  app.delete("/api/songs/:id", async (req, reply) => {
    const { id } = parseOr400(IdParams, req.params);
    findSong(id);
    await repo.backup("delete-song");
    await repo.update((db) => {
      db.songs = db.songs.filter((s) => s.id !== id);
      db.questions = db.questions.filter((q) => q.songId !== id);
    });
    reply.code(204);
  });

  app.post("/api/songs/import", async (req): Promise<ImportSongsResponse> => {
    const { text } = parseOr400(z.object({ text: z.string() }), req.body);
    const { tracks, invalidLines } = parseManualList(text);
    if (tracks.length === 0) {
      throw new HttpError(
        400,
        "empty",
        "No se encontró ninguna línea con formato «Título - Artista»",
        {
          messages: invalidLines.slice(0, 10),
        },
      );
    }
    const summary = await repo.update((db) => upsertTracks(db, tracks, { markMissing: false }));
    return { ...summary, invalidLines };
  });

  app.post("/api/playlist/sync", async (): Promise<SyncResponse> => {
    const url = repo.snapshot.playlist.url;
    let parsed;
    try {
      parsed = await fetchPlaylist(url, ctx.fetchImpl);
    } catch (err) {
      if (err instanceof PlaylistError) throw new HttpError(502, "playlist_error", err.message);
      throw err;
    }
    const summary = await repo.update((db) => {
      const result = upsertTracks(db, parsed.tracks, { markMissing: true });
      db.playlist.name = parsed.name ?? db.playlist.name;
      db.playlist.lastSyncedAt = new Date().toISOString();
      return result;
    });
    return { ...summary, name: parsed.name, total: parsed.tracks.length };
  });

  app.post("/api/lyrics/fetch", async (req, reply) => {
    const { songIds, force } = parseOr400(LyricsFetchSchema, req.body ?? {});
    const wanted = songIds ? new Set(songIds) : null;
    const hasLyrics = (s: Song) => !!s.lyrics?.trim();
    // Sin `force` solo se buscan las que no tienen letra. Con `force` global se
    // vuelven a buscar todas menos las pegadas a mano; con `force` sobre
    // canciones concretas, también esas.
    const songs = repo.snapshot.songs.filter((s) =>
      wanted
        ? wanted.has(s.id) && (force || !hasLyrics(s))
        : force
          ? s.lyricsSource !== "manual"
          : !hasLyrics(s),
    );
    const job = jobs.start("lyrics", songs, LYRICS_CONCURRENCY, async (song, job) => {
      const result = await fetchLyrics(
        {
          title: song.title,
          artist: song.artist,
          album: song.album,
          durationSec: song.durationSec,
        },
        ctx.fetchImpl,
      );
      await repo.update((db) => {
        const target = db.songs.find((s) => s.id === song.id);
        if (!target) return;
        target.updatedAt = new Date().toISOString();
        if (result.status === "found") {
          target.lyrics = result.lyrics;
          target.lyricsSource = "lrclib";
          target.lyricsStatus = "found";
          target.lyricsError = undefined;
        } else if (!target.lyrics?.trim()) {
          target.lyricsStatus = result.status;
          target.lyricsError = result.status === "error" ? result.error : undefined;
        }
      });
      if (result.status === "found") job.addCreated(1);
      else if (result.status === "not_found") job.addDiscarded(1);
      else job.addError({ songId: song.id, songTitle: song.title, message: result.error });
    });
    reply.code(202);
    return { jobId: job.id };
  });
}

function applyLyrics(song: Song, lyrics: string | undefined) {
  if (lyrics === undefined) return;
  const text = lyrics.replace(/\r\n/g, "\n").trim();
  if (text) {
    song.lyrics = text;
    song.lyricsSource = "manual";
    song.lyricsStatus = "found";
    song.lyricsError = undefined;
  } else {
    song.lyrics = undefined;
    song.lyricsSource = null;
    song.lyricsStatus = "pending";
  }
}
