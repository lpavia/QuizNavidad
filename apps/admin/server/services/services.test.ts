import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { emptyDatabase, type Song } from "@quiz/shared";
import { parsePlaylistHtml } from "./playlist";
import {
  cleanTitleForSearch,
  fetchLyrics,
  pickSearchResult,
  primaryArtist,
  stripLrcTimestamps,
} from "./lyrics";
import { parseManualList, upsertTracks } from "./tracks";
import { rejectionReason, validateBatch } from "./generator/validate";
import { generateForSong, toQuestion } from "./generator/generate";
import type { GeneratedQuestion, QuestionModel } from "./generator/types";
import { buildUserPrompt } from "./generator/prompt";

const fixture = fs.readFileSync(
  path.join(import.meta.dirname, "../__fixtures__/apple-music-playlist.html"),
  "utf8",
);

const LYRICS = `En Navidad fui invitado
A la casa de Tavín
Para un tremendo festín
Que Vivo había preparado

Allí llegó Pérez Prado, oiga
Los guaracheros de Oriente
La fiesta estaba caliente`;

describe("parsePlaylistHtml", () => {
  it("extrae canciones de serialized-server-data (página real reducida)", () => {
    const { name, tracks } = parsePlaylistHtml(fixture);
    expect(name).toBe("Navidad 🎄");
    expect(tracks).toHaveLength(5);
    expect(tracks[0]).toEqual({
      title: "No Hay Cama Pa' Tanta Gente",
      artist: "El Gran Combo de Puerto Rico",
      album: "Nuestra Música (Remastered)",
      durationSec: 268,
      appleMusicUrl:
        "https://music.apple.com/co/album/no-hay-cama-pa-tanta-gente/291665034?i=291665058",
    });
    expect(tracks[2]!.artist).toBe("Diomedes Díaz, Colacho Mendoza");
  });

  it("acepta el formato JSON-LD como respaldo", () => {
    const html = `<script type="application/ld+json">${JSON.stringify({
      "@type": "MusicPlaylist",
      name: "Navidad",
      track: [
        {
          "@type": "MusicRecording",
          name: "Feliz Navidad",
          byArtist: { name: "José Feliciano" },
          duration: "PT3M2S",
        },
      ],
    })}</script>`;
    expect(parsePlaylistHtml(html)).toEqual({
      name: "Navidad",
      tracks: [
        {
          title: "Feliz Navidad",
          artist: "José Feliciano",
          album: undefined,
          durationSec: 182,
          appleMusicUrl: undefined,
        },
      ],
    });
  });

  it("devuelve lista vacía si no reconoce el HTML", () => {
    expect(parsePlaylistHtml("<html></html>").tracks).toEqual([]);
  });
});

describe("tracks", () => {
  it("upsert deduplica y marca las que faltan", () => {
    const db = emptyDatabase("x");
    const { tracks } = parsePlaylistHtml(fixture);
    const first = upsertTracks(db, tracks, { markMissing: true });
    expect(first).toEqual({ added: 4, updated: 0, missing: 0 }); // 5 pistas, 1 duplicada
    db.songs[0]!.lyrics = "letra";
    const second = upsertTracks(db, tracks.slice(1), { markMissing: true });
    expect(second.missing).toBe(1);
    expect(db.songs[0]!.inPlaylist).toBe(false);
    expect(db.songs[0]!.lyrics).toBe("letra");
  });

  it("parseManualList acepta guion, tabulador y CSV", () => {
    const { tracks, invalidLines } = parseManualList(
      "Feliz Navidad - José Feliciano\nNavidad\tBinomio de Oro\nEl Año Viejo,Tony Camargo\nsin separador\n\n",
    );
    expect(tracks).toEqual([
      { title: "Feliz Navidad", artist: "José Feliciano" },
      { title: "Navidad", artist: "Binomio de Oro" },
      { title: "El Año Viejo", artist: "Tony Camargo" },
    ]);
    expect(invalidLines).toEqual(["sin separador"]);
  });
});

describe("lyrics (LRCLIB)", () => {
  it("limpia títulos y artistas para buscar", () => {
    expect(cleanTitleForSearch("Aires de Navidad (feat. Héctor Lavoe) [Remastered 2025]")).toBe(
      "Aires de Navidad",
    );
    expect(cleanTitleForSearch("Carnaval de Curramba (En Vivo)")).toBe("Carnaval de Curramba");
    expect(cleanTitleForSearch("Jingle Bells (Cascabeles)")).toBe("Jingle Bells (Cascabeles)");
    expect(primaryArtist("Joe Arroyo, La Verdad")).toBe("Joe Arroyo");
    expect(primaryArtist("Richie Ray & Bobby Cruz")).toBe("Richie Ray & Bobby Cruz");
  });

  it("quita marcas de tiempo LRC", () => {
    expect(stripLrcTimestamps("[00:01.20] Hola\n[00:03.00][00:10.00] Navidad")).toBe(
      "Hola\nNavidad",
    );
  });

  it("pickSearchResult tolera variaciones de artista y prefiere la duración más cercana", () => {
    const results = [
      {
        trackName: "No Hay Cama Pa Tanta Gente",
        artistName: "El Gran Combo",
        duration: 381,
        plainLyrics: "larga",
      },
      {
        trackName: "No Hay Cama Pa' Tanta Gente",
        artistName: "El Gran Combo",
        duration: 267,
        plainLyrics: "buena",
      },
      { trackName: "Otra canción", artistName: "El Gran Combo", duration: 268, plainLyrics: "no" },
    ];
    const best = pickSearchResult(results, {
      title: "No Hay Cama Pa' Tanta Gente",
      artist: "El Gran Combo de Puerto Rico",
      durationSec: 268,
    });
    expect(best?.plainLyrics).toBe("buena");
  });

  const json = (status: number, body: unknown) =>
    new Response(status === 404 ? "" : JSON.stringify(body), { status });
  const fast = { sleep: async () => {}, minIntervalMs: 0 };

  it("usa /api/get cuando hay coincidencia exacta", async () => {
    const fetchMock = vi.fn(async () => json(200, { plainLyrics: LYRICS }));
    const res = await fetchLyrics(
      { title: "No Hay Cama", artist: "El Gran Combo" },
      fetchMock as typeof fetch,
      fast,
    );
    expect(res).toEqual({ status: "found", lyrics: LYRICS });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("cae a /api/search tras un 404", async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) =>
      String(url).includes("/get?")
        ? json(404, null)
        : json(200, [
            {
              trackName: "No Hay Cama",
              artistName: "El Gran Combo",
              syncedLyrics: "[00:01.00] Hola",
            },
          ]),
    );
    const res = await fetchLyrics(
      { title: "No Hay Cama", artist: "El Gran Combo" },
      fetchMock as typeof fetch,
      fast,
    );
    expect(res).toEqual({ status: "found", lyrics: "Hola" });
  });

  it("devuelve not_found si nada coincide y error si falla la red", async () => {
    const empty = vi.fn(async (url: string | URL | Request) =>
      String(url).includes("/get?") ? json(404, null) : json(200, []),
    );
    expect(await fetchLyrics({ title: "X", artist: "Y" }, empty as typeof fetch, fast)).toEqual({
      status: "not_found",
    });

    const broken = vi.fn(async () => {
      throw new Error("sin red");
    });
    expect(await fetchLyrics({ title: "X", artist: "Y" }, broken as typeof fetch, fast)).toEqual({
      status: "error",
      error: "sin red",
    });
    expect(broken).toHaveBeenCalledTimes(2); // un reintento
  });

  it("espera y reintenta cuando LRCLIB responde 429", async () => {
    const waits: number[] = [];
    let calls = 0;
    const limited = vi.fn(async () =>
      ++calls < 3
        ? new Response("", { status: 429, headers: { "Retry-After": "3" } })
        : json(200, { plainLyrics: LYRICS }),
    );
    const res = await fetchLyrics({ title: "X", artist: "Y" }, limited as typeof fetch, {
      minIntervalMs: 0,
      sleep: async (ms) => void waits.push(ms),
    });
    expect(res.status).toBe("found");
    expect(waits).toEqual([3000, 3000]);
  });
});

const good: GeneratedQuestion = {
  type: "persona",
  text: "¿A casa de quién fue invitado el cantante en Navidad?",
  correctAnswer: "Tavín",
  distractors: ["Tomás", "Tito", "Teo"],
  excerpt: "En Navidad fui invitado\nA la casa de Tavín",
};

describe("validador de preguntas generadas", () => {
  const ctx = { lyrics: LYRICS, optionsPerQuestion: 4 as const, existingTexts: [] };

  it("acepta una pregunta correcta", () => {
    expect(rejectionReason(good, ctx)).toBeNull();
  });

  it.each([
    [{ excerpt: "A la casa de Pedro" }, "el fragmento no aparece en la letra"],
    [{ correctAnswer: "Pedro" }, "la respuesta no aparece en el fragmento"],
    [{ distractors: ["Tomás", "Tito"] }, "se esperaban 3 distractores"],
    [{ distractors: ["Tomás", "tavin", "Teo"] }, "opciones repetidas"],
    [{ text: "¿Tavín invitó al cantante?" }, "el enunciado contiene la respuesta"],
    [
      { type: "completar" as const, text: "Completa: A la casa de…" },
      "falta el hueco ___ en el enunciado",
    ],
    [{ text: "" }, "enunciado vacío"],
    [
      { correctAnswer: "x".repeat(81), excerpt: "Para un tremendo festín" },
      "opción demasiado larga",
    ],
  ])("rechaza %o", (change, reason) => {
    expect(rejectionReason({ ...good, ...change }, ctx)).toBe(reason);
  });

  it("acepta completar con hueco y recorta distractores sobrantes", () => {
    const q = {
      ...good,
      type: "completar" as const,
      text: "Completa la letra: «A la casa de ___»",
      distractors: ["Tomás", "Tito", "Teo", "Toño"],
    };
    const { accepted } = validateBatch([q], ctx);
    expect(accepted).toHaveLength(1);
    expect(accepted[0]!.distractors).toEqual(["Tomás", "Tito", "Teo"]);
  });

  it("descarta duplicados del lote y de las existentes", () => {
    const { accepted, rejected } = validateBatch([good, { ...good }], {
      ...ctx,
      existingTexts: [],
    });
    expect(accepted).toHaveLength(1);
    expect(rejected[0]!.reason).toBe("pregunta repetida");
    expect(rejectionReason(good, { ...ctx, existingTexts: [good.text.toUpperCase()] })).toBe(
      "pregunta repetida",
    );
  });
});

describe("generador", () => {
  const song: Song = {
    id: "11111111-1111-4111-8111-111111111111",
    title: "No Hay Cama Pa' Tanta Gente",
    artist: "El Gran Combo de Puerto Rico",
    lyrics: LYRICS,
    lyricsSource: "lrclib",
    lyricsStatus: "found",
    inPlaylist: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  it("reintenta una vez pidiendo solo las que faltan", async () => {
    const second: GeneratedQuestion = {
      type: "persona",
      text: "¿Qué músico llegó a la fiesta?",
      correctAnswer: "Pérez Prado",
      distractors: ["Benny Moré", "Tito Puente", "Celia Cruz"],
      excerpt: "Allí llegó Pérez Prado, oiga",
    };
    const calls: number[] = [];
    const model: QuestionModel = {
      generate: vi.fn(async (input) => {
        calls.push(input.count);
        return calls.length === 1 ? [good, { ...good, excerpt: "inventado" }] : [second];
      }),
    };
    const result = await generateForSong(model, song, {
      count: 2,
      optionsPerQuestion: 4,
      existingTexts: [],
    });
    expect(calls).toEqual([2, 1]);
    expect(result.accepted.map((q) => q.correctAnswer)).toEqual(["Tavín", "Pérez Prado"]);
    expect(result.rejected).toHaveLength(1);
    expect(
      (model.generate as ReturnType<typeof vi.fn>).mock.calls[1]![0].existingQuestions,
    ).toContain(good.text);
  });

  it("toQuestion baraja opciones y marca la correcta", () => {
    const q = toQuestion(good, song, { published: false, batchId: "b1", now: new Date() });
    expect(q.options).toHaveLength(4);
    expect(q.options.find((o) => o.id === q.correctOptionId)?.text).toBe("Tavín");
    expect(q).toMatchObject({
      origin: "ai",
      published: false,
      songTitle: song.title,
      generationBatchId: "b1",
    });
  });

  it("el prompt incluye la letra, el número de distractores y las existentes", () => {
    const prompt = buildUserPrompt({
      title: song.title,
      artist: song.artist,
      lyrics: LYRICS,
      count: 5,
      optionsPerQuestion: 3,
      existingQuestions: ["¿Pregunta vieja?"],
    });
    expect(prompt).toContain("exactamente 5 pregunta(s)");
    expect(prompt).toContain("exactamente 2 distractores");
    expect(prompt).toContain("- ¿Pregunta vieja?");
    expect(prompt).toContain("A la casa de Tavín");
  });
});
