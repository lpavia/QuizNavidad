import { describe, expect, it } from "vitest";
import {
  GameExportSchema,
  QuestionInputSchema,
  QuestionSchema,
  containsNormalized,
  fullExportToDatabase,
  hashAnswer,
  isCorrectAnswer,
  normalize,
  pickDiverse,
  seededRng,
  sha256Hex,
  shuffle,
  songKey,
  toFullExport,
  toGameExport,
  type Database,
  type Question,
} from "./index";

const now = "2026-12-01T10:00:00.000Z";
const SONG_A = "11111111-1111-4111-8111-111111111111";
const SONG_B = "22222222-2222-4222-8222-222222222222";

function question(
  id: string,
  songId: string,
  published: boolean,
  extra: Partial<Question> = {},
): Question {
  return {
    id,
    songId,
    songTitle: songId === SONG_A ? "Canción A" : "Canción B",
    songArtist: "Artista",
    type: "lugar",
    text: "¿A qué casa fue invitado?",
    options: [
      { id: "o1", text: "Tavín" },
      { id: "o2", text: "Pedro" },
      { id: "o3", text: "Juan" },
      { id: "o4", text: "Luis" },
    ],
    correctOptionId: "o1",
    excerpt: "A la casa de Tavín",
    published,
    origin: "ai",
    createdAt: now,
    updatedAt: now,
    ...extra,
  };
}

function db(): Database {
  return {
    schemaVersion: 1,
    playlist: { url: "https://example.com/playlist" },
    songs: [SONG_A, SONG_B].map((id) => ({
      id,
      title: id === SONG_A ? "Canción A" : "Canción B",
      artist: "Artista",
      lyrics: "En Navidad fui invitado\nA la casa de Tavín",
      lyricsSource: "manual" as const,
      lyricsStatus: "found" as const,
      inPlaylist: true,
      createdAt: now,
      updatedAt: now,
    })),
    questions: [
      question("aaaaaaaa-0000-4000-8000-000000000001", SONG_A, true),
      question("aaaaaaaa-0000-4000-8000-000000000002", SONG_A, false),
      question("aaaaaaaa-0000-4000-8000-000000000003", SONG_B, true),
    ],
  };
}

describe("normalize", () => {
  it("quita tildes, puntuación, mayúsculas y espacios extra", () => {
    expect(normalize("¡Feliz  Navidad, Tavín!")).toBe("feliz navidad tavin");
    expect(normalize("Pa' tanta   gente…")).toBe("pa tanta gente");
    expect(normalize("Año")).toBe("ano");
  });

  it("containsNormalized respeta palabras completas", () => {
    expect(containsNormalized("A la casa de Tavín", "tavin")).toBe(true);
    expect(containsNormalized("Mi soledad", "sol")).toBe(false);
    expect(containsNormalized("algo", "")).toBe(false);
  });

  it("songKey ignora diferencias de formato", () => {
    expect(songKey("No Hay Cama Pa' Tanta Gente", "El Gran Combo")).toBe(
      songKey("no hay cama pa tanta gente", "EL GRAN COMBO"),
    );
  });
});

describe("hash de respuestas", () => {
  it("calcula SHA-256 conocido", async () => {
    expect(await sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("verifica la opción correcta", async () => {
    const h = await hashAnswer("sal", "q1", "o1");
    expect(await isCorrectAnswer("sal", "q1", "o1", h)).toBe(true);
    expect(await isCorrectAnswer("sal", "q1", "o2", h)).toBe(false);
  });
});

describe("random", () => {
  it("shuffle conserva los elementos y no muta el original", () => {
    const original = [1, 2, 3, 4, 5];
    const out = shuffle(original, seededRng(1));
    expect(out.sort()).toEqual([1, 2, 3, 4, 5]);
    expect(original).toEqual([1, 2, 3, 4, 5]);
  });

  it("pickDiverse prioriza grupos distintos", () => {
    const items = [
      { id: 1, g: "a" },
      { id: 2, g: "a" },
      { id: 3, g: "a" },
      { id: 4, g: "b" },
      { id: 5, g: "c" },
    ];
    for (let seed = 0; seed < 20; seed++) {
      const picked = pickDiverse(items, 3, (i) => i.g, seededRng(seed));
      expect(new Set(picked.map((p) => p.g)).size).toBe(3);
    }
  });

  it("pickDiverse completa con repetidos y no excede lo disponible", () => {
    const items = [
      { id: 1, g: "a" },
      { id: 2, g: "a" },
      { id: 3, g: "b" },
    ];
    expect(pickDiverse(items, 5, (i) => i.g, seededRng(3))).toHaveLength(3);
    expect(
      pickDiverse(items, 2, (i) => i.g, seededRng(3))
        .map((i) => i.g)
        .sort(),
    ).toEqual(["a", "b"]);
  });
});

describe("esquemas", () => {
  it("acepta una pregunta válida", () => {
    expect(QuestionSchema.safeParse(question(db().questions[0]!.id, SONG_A, true)).success).toBe(
      true,
    );
  });

  it("rechaza opciones repetidas, correcta inexistente y número de opciones inválido", () => {
    const base = question(db().questions[0]!.id, SONG_A, true);
    const repeated = {
      ...base,
      options: [...base.options.slice(0, 3), { id: "o4", text: "tavin" }],
    };
    expect(QuestionSchema.safeParse(repeated).success).toBe(false);
    expect(QuestionSchema.safeParse({ ...base, correctOptionId: "zz" }).success).toBe(false);
    expect(QuestionSchema.safeParse({ ...base, options: base.options.slice(0, 2) }).success).toBe(
      false,
    );
  });

  it("QuestionInputSchema valida el índice de la correcta", () => {
    const input = {
      songId: SONG_A,
      type: "objeto",
      text: "¿Qué había en la mesa?",
      excerpt: "En la mesa había pan",
      published: false,
      options: [{ text: "Pan" }, { text: "Vino" }, { text: "Queso" }],
      correctIndex: 0,
    };
    expect(QuestionInputSchema.safeParse(input).success).toBe(true);
    expect(QuestionInputSchema.safeParse({ ...input, correctIndex: 3 }).success).toBe(false);
  });
});

describe("exportaciones", () => {
  it("la exportación completa se puede reimportar sin pérdidas", () => {
    const original = db();
    const restored = fullExportToDatabase(toFullExport(original));
    expect(restored).toEqual(original);
  });

  it("rechaza preguntas con canción inexistente al importar", () => {
    const exp = toFullExport(db());
    exp.songs = exp.songs.slice(0, 1);
    expect(() => fullExportToDatabase(exp)).toThrow(/inexistente/);
  });

  it("el archivo del juego solo trae publicadas, sin respuesta en claro ni fragmentos", async () => {
    const source = db();
    let n = 0;
    const exp = await toGameExport(source, {
      salt: "salsalsal",
      idGen: () => `new${n++}`,
      rng: seededRng(7),
    });

    expect(GameExportSchema.parse(exp)).toEqual(exp);
    expect(exp.questions).toHaveLength(2);

    const json = JSON.stringify(exp);
    expect(json).not.toContain("correctOptionId");
    expect(json).not.toContain("excerpt");
    expect(json).not.toContain("lyrics");
    expect(json).not.toContain("A la casa de Tavín");
    // ids de opción regenerados
    for (const q of exp.questions) {
      for (const o of q.options) expect(o.id).toMatch(/^new\d+$/);
    }

    // La opción "Tavín" sigue siendo la correcta según el hash
    for (const q of exp.questions) {
      const correct = q.options.find((o) => o.text === "Tavín")!;
      expect(await isCorrectAnswer(exp.salt, q.id, correct.id, q.answerHash)).toBe(true);
      const wrong = q.options.find((o) => o.text !== "Tavín")!;
      expect(await isCorrectAnswer(exp.salt, q.id, wrong.id, q.answerHash)).toBe(false);
    }
  });

  it("cada exportación usa una sal distinta", async () => {
    const a = await toGameExport(db());
    const b = await toGameExport(db());
    expect(a.salt).not.toBe(b.salt);
  });
});
