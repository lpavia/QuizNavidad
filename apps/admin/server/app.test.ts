import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { GameExportSchema, isCorrectAnswer, type Question, type Song } from "@quiz/shared";
import { buildApp } from "./app";
import { loadConfig } from "./config";
import { Repository } from "./db/repository";
import type { JobView } from "./services/jobs";
import type { GeneratedQuestion, QuestionModel } from "./services/generator/types";

const LYRICS = "En Navidad fui invitado\nA la casa de Tavín\nPara un tremendo festín";

const generated: GeneratedQuestion = {
  type: "persona",
  text: "¿A casa de quién fue invitado?",
  correctAnswer: "Tavín",
  distractors: ["Tomás", "Tito", "Teo"],
  excerpt: "A la casa de Tavín",
};

let dir: string;
let repo: Repository;
let app: FastifyInstance;
let model: QuestionModel;

async function setup(questionModel: QuestionModel | null) {
  const config = { ...loadConfig({}), dataDir: dir, webDistDir: path.join(dir, "no-web") };
  repo = await Repository.open(dir, config.playlistUrl);
  app = await buildApp({
    config,
    repo,
    questionModel,
    fetchImpl: vi.fn() as unknown as typeof fetch,
  });
}

async function createSong(lyrics = LYRICS): Promise<Song> {
  const res = await app.inject({
    method: "POST",
    url: "/api/songs",
    payload: { title: "No Hay Cama", artist: "El Gran Combo", lyrics },
  });
  expect(res.statusCode).toBe(201);
  return res.json();
}

function questionPayload(songId: string, extra: Record<string, unknown> = {}) {
  return {
    songId,
    type: "persona",
    text: "¿A casa de quién fue invitado?",
    excerpt: "A la casa de Tavín",
    published: true,
    options: [{ text: "Tavín" }, { text: "Tomás" }, { text: "Tito" }],
    correctIndex: 0,
    ...extra,
  };
}

async function waitJob(id: string): Promise<JobView> {
  for (let i = 0; i < 200; i++) {
    const job: JobView = (await app.inject({ method: "GET", url: `/api/jobs/${id}` })).json();
    if (job.status !== "running") return job;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("job no terminó");
}

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "quiz-admin-"));
  model = { generate: vi.fn(async () => [generated]) };
  await setup(model);
});

afterEach(async () => {
  await app.close();
  await fs.rm(dir, { recursive: true, force: true });
});

describe("repositorio", () => {
  it("persiste en disco de forma atómica", async () => {
    await createSong();
    const onDisk = JSON.parse(await fs.readFile(path.join(dir, "db.json"), "utf8"));
    expect(onDisk.songs).toHaveLength(1);
    await expect(fs.access(path.join(dir, "db.json.tmp"))).rejects.toThrow();
    const reopened = await Repository.open(dir, "x");
    expect(reopened.snapshot.songs[0]!.title).toBe("No Hay Cama");
  });

  it("no guarda cambios que dejan la base inválida", async () => {
    await expect(
      repo.update((db) => {
        db.songs.push({ id: "no-uuid" } as unknown as Song);
      }),
    ).rejects.toThrow();
    expect(repo.snapshot.songs).toHaveLength(0);
  });
});

describe("API de canciones y preguntas", () => {
  it("CRUD de preguntas con validación", async () => {
    const song = await createSong();

    const bad = await app.inject({
      method: "POST",
      url: "/api/questions",
      payload: questionPayload(song.id, { options: [{ text: "A" }, { text: "a" }, { text: "B" }] }),
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error.details.messages.join()).toContain("Opción repetida");

    const created = await app.inject({
      method: "POST",
      url: "/api/questions",
      payload: questionPayload(song.id),
    });
    expect(created.statusCode).toBe(201);
    const q: Question = created.json();
    expect(q.origin).toBe("manual");
    expect(q.options.find((o) => o.id === q.correctOptionId)!.text).toBe("Tavín");

    // Cambiar la correcta conservando ids de opción
    const put = await app.inject({
      method: "PUT",
      url: `/api/questions/${q.id}`,
      payload: questionPayload(song.id, {
        options: q.options.map((o) => ({ id: o.id, text: o.text })),
        correctIndex: 1,
      }),
    });
    const updated: Question = put.json();
    expect(updated.options.map((o) => o.id)).toEqual(q.options.map((o) => o.id));
    expect(updated.correctOptionId).toBe(q.options[1]!.id);

    const patch = await app.inject({
      method: "PATCH",
      url: `/api/questions/${q.id}`,
      payload: { published: false },
    });
    expect(patch.json().published).toBe(false);

    const list = await app.inject({ method: "GET", url: "/api/questions?published=false&q=tavin" });
    expect(list.json()).toHaveLength(1);

    const bulk = await app.inject({
      method: "POST",
      url: "/api/questions/bulk",
      payload: { ids: [q.id], action: "delete" },
    });
    expect(bulk.json()).toEqual({ affected: 1 });
    expect(repo.snapshot.questions).toHaveLength(0);
  });

  it("editar una canción actualiza las copias en sus preguntas y borrarla elimina sus preguntas", async () => {
    const song = await createSong();
    await app.inject({ method: "POST", url: "/api/questions", payload: questionPayload(song.id) });
    await app.inject({
      method: "PATCH",
      url: `/api/songs/${song.id}`,
      payload: { title: "Nuevo título" },
    });
    expect(repo.snapshot.questions[0]!.songTitle).toBe("Nuevo título");

    const summary = (await app.inject({ method: "GET", url: "/api/songs" })).json();
    expect(summary[0]).toMatchObject({ hasLyrics: true, questionCount: 1, publishedCount: 1 });
    expect(summary[0].lyrics).toBeUndefined();

    const del = await app.inject({ method: "DELETE", url: `/api/songs/${song.id}` });
    expect(del.statusCode).toBe(204);
    expect(repo.snapshot.questions).toHaveLength(0);
  });

  it("importa lista manual", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/songs/import",
      payload: {
        text: "Feliz Navidad - José Feliciano\nNavidad - Binomio de Oro\nFeliz Navidad - José Feliciano",
      },
    });
    expect(res.json()).toMatchObject({ added: 2, invalidLines: [] });
  });
});

describe("generación", () => {
  it("crea preguntas no publicadas por defecto y respeta el modo reemplazar", async () => {
    const song = await createSong();
    const start = await app.inject({
      method: "POST",
      url: "/api/generate",
      payload: { songIds: [song.id], questionsPerSong: 1 },
    });
    expect(start.statusCode).toBe(202);
    const job = await waitJob(start.json().jobId);
    expect(job).toMatchObject({ status: "done", total: 1, completed: 1, created: 1, discarded: 0 });
    expect(repo.snapshot.questions).toHaveLength(1);
    expect(repo.snapshot.questions[0]).toMatchObject({ origin: "ai", published: false });

    // Una manual que debe sobrevivir al reemplazo
    await app.inject({
      method: "POST",
      url: "/api/questions",
      payload: questionPayload(song.id, { text: "¿Manual?" }),
    });
    vi.mocked(model.generate).mockResolvedValueOnce([
      { ...generated, text: "¿Quién era el anfitrión?" },
    ]);
    const again = await app.inject({
      method: "POST",
      url: "/api/generate",
      payload: { songIds: [song.id], questionsPerSong: 1, mode: "replace" },
    });
    await waitJob(again.json().jobId);
    const texts = repo.snapshot.questions.map((q) => q.text).sort();
    expect(texts).toEqual(["¿Manual?", "¿Quién era el anfitrión?"]);
  });

  it("registra error cuando ninguna pregunta es válida", async () => {
    const song = await createSong();
    vi.mocked(model.generate).mockResolvedValue([{ ...generated, excerpt: "no está" }]);
    const start = await app.inject({
      method: "POST",
      url: "/api/generate",
      payload: { songIds: [song.id], questionsPerSong: 1 },
    });
    const job = await waitJob(start.json().jobId);
    expect(job.status).toBe("failed");
    expect(job.errors[0]!.message).toContain("el fragmento no aparece en la letra");
  });

  it("rechaza canciones sin letra y la falta de API key", async () => {
    const song = await createSong("");
    const res = await app.inject({
      method: "POST",
      url: "/api/generate",
      payload: { songIds: [song.id] },
    });
    expect(res.json().error.code).toBe("missing_lyrics");

    await app.close();
    await setup(null);
    const noKey = await app.inject({
      method: "POST",
      url: "/api/generate",
      payload: { songIds: [song.id] },
    });
    expect(noKey.json().error.code).toBe("no_api_key");
    expect((await app.inject({ method: "GET", url: "/api/status" })).json().hasApiKey).toBe(false);
  });
});

describe("exportar / importar", () => {
  it("exporta el archivo del juego sin respuestas en claro", async () => {
    const song = await createSong();
    await app.inject({ method: "POST", url: "/api/questions", payload: questionPayload(song.id) });
    await app.inject({
      method: "POST",
      url: "/api/questions",
      payload: questionPayload(song.id, { text: "¿Oculta?", published: false }),
    });

    const res = await app.inject({ method: "GET", url: "/api/export/game" });
    expect(res.headers["content-disposition"]).toContain("questions.json");
    const exp = GameExportSchema.parse(res.json());
    expect(exp.questions).toHaveLength(1);
    expect(res.body).not.toContain("excerpt");
    expect(res.body).not.toContain(LYRICS.split("\n")[0]);
    const q = exp.questions[0]!;
    const tavin = q.options.find((o) => o.text === "Tavín")!;
    expect(await isCorrectAnswer(exp.salt, q.id, tavin.id, q.answerHash)).toBe(true);
  });

  it("no exporta si no hay publicadas", async () => {
    const res = await app.inject({ method: "GET", url: "/api/export/game" });
    expect(res.statusCode).toBe(400);
  });

  it("exportación completa + importación restauran la misma base", async () => {
    const song = await createSong();
    await app.inject({ method: "POST", url: "/api/questions", payload: questionPayload(song.id) });
    const before = structuredClone(repo.snapshot);
    const full = (await app.inject({ method: "GET", url: "/api/export/full" })).json();

    await app.inject({ method: "DELETE", url: `/api/songs/${song.id}` });
    expect(repo.snapshot.songs).toHaveLength(0);

    const imp = await app.inject({ method: "POST", url: "/api/import/full", payload: full });
    expect(imp.statusCode).toBe(200);
    expect(repo.snapshot).toEqual(before);

    const backups = await fs.readdir(path.join(dir, "backups"));
    expect(backups.length).toBeGreaterThanOrEqual(2);
  });

  it("rechaza importar el archivo del juego", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/import/full",
      payload: { format: "quiz-navidad", kind: "game" },
    });
    expect(res.json().error.code).toBe("wrong_kind");
  });
});
