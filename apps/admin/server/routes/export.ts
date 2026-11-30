import type { FastifyInstance } from "fastify";
import { FullExportSchema, fullExportToDatabase, toFullExport, toGameExport } from "@quiz/shared";
import type { AppContext } from "../app";
import type { StatusResponse } from "../api-types";
import { HttpError, parseOr400 } from "../errors";

export function exportRoutes(
  app: FastifyInstance,
  { repo, jobs, config, questionModel }: AppContext,
) {
  app.get("/api/status", async (): Promise<StatusResponse> => {
    const db = repo.snapshot;
    return {
      hasApiKey: !!questionModel,
      model: config.claudeModel,
      playlist: db.playlist,
      counts: {
        songs: db.songs.length,
        songsWithLyrics: db.songs.filter((s) => s.lyrics?.trim()).length,
        questions: db.questions.length,
        published: db.questions.filter((q) => q.published).length,
      },
      runningJobId: jobs.running?.id ?? null,
    };
  });

  app.get("/api/export/game", async (_req, reply) => {
    const db = repo.snapshot;
    if (!db.questions.some((q) => q.published)) {
      throw new HttpError(400, "nothing_published", "No hay preguntas publicadas para exportar");
    }
    const exp = await toGameExport(db);
    reply
      .header("Content-Type", "application/json; charset=utf-8")
      .header("Content-Disposition", 'attachment; filename="questions.json"');
    return JSON.stringify(exp, null, 2) + "\n";
  });

  app.get("/api/export/full", async (_req, reply) => {
    const exp = toFullExport(repo.snapshot);
    const date = exp.exportedAt.slice(0, 10);
    reply
      .header("Content-Type", "application/json; charset=utf-8")
      .header("Content-Disposition", `attachment; filename="quiz-navidad-full-${date}.json"`);
    return JSON.stringify(exp, null, 2) + "\n";
  });

  app.post("/api/import/full", async (req) => {
    const body = req.body as { kind?: unknown } | null;
    if (body && typeof body === "object" && body.kind === "game") {
      throw new HttpError(
        400,
        "wrong_kind",
        "Este es el archivo del juego (questions.json). Para importar usa una exportación completa.",
      );
    }
    if (jobs.running) {
      throw new HttpError(409, "job_running", "Hay un proceso en curso; espera a que termine.");
    }
    const exp = parseOr400(FullExportSchema, body);
    let db;
    try {
      db = fullExportToDatabase(exp);
    } catch (err) {
      throw new HttpError(400, "invalid_import", (err as Error).message);
    }
    const backup = await repo.backup("import");
    await repo.update((draft) => {
      Object.assign(draft, db);
    });
    return { songs: db.songs.length, questions: db.questions.length, backup };
  });
}
