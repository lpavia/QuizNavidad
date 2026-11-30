import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { GenerateParamsSchema } from "@quiz/shared";
import type { AppContext } from "../app";
import { HttpError, notFound, parseOr400 } from "../errors";
import { generateForSong, toQuestion } from "../services/generator/generate";

const IdParams = z.object({ id: z.uuid() });

export function generateRoutes(app: FastifyInstance, ctx: AppContext) {
  const { repo, jobs, config } = ctx;

  app.post("/api/generate", async (req, reply) => {
    const params = parseOr400(GenerateParamsSchema, req.body);
    const model = ctx.questionModel;
    if (!model) {
      throw new HttpError(
        400,
        "no_api_key",
        "Falta ANTHROPIC_API_KEY en apps/admin/.env; la generación automática está deshabilitada.",
      );
    }
    if (jobs.running) {
      throw new HttpError(409, "job_running", "Ya hay un proceso en curso; espera a que termine.");
    }

    const wanted = new Set(params.songIds);
    const songs = repo.snapshot.songs.filter((s) => wanted.has(s.id));
    if (songs.length !== wanted.size)
      throw new HttpError(400, "unknown_song", "Alguna canción no existe");
    const withoutLyrics = songs.filter((s) => !s.lyrics?.trim());
    if (withoutLyrics.length > 0) {
      throw new HttpError(400, "missing_lyrics", "Hay canciones seleccionadas sin letra", {
        messages: withoutLyrics.map((s) => `${s.title} — ${s.artist}`),
      });
    }

    if (params.mode === "replace") {
      await repo.backup("replace");
      await repo.update((db) => {
        db.questions = db.questions.filter(
          (q) => !(wanted.has(q.songId) && q.origin === "ai" && !q.published),
        );
      });
    }

    const batchId = randomUUID();
    const job = jobs.start("generate", songs, config.generationConcurrency, async (song, job) => {
      const existingTexts = repo.snapshot.questions
        .filter((q) => q.songId === song.id)
        .map((q) => q.text);
      const result = await generateForSong(model, song, {
        count: params.questionsPerSong,
        optionsPerQuestion: params.optionsPerQuestion,
        existingTexts,
      });
      job.addDiscarded(result.rejected.length);
      if (job.cancelled && result.accepted.length === 0) return;
      const now = new Date();
      await repo.update((db) => {
        const current = db.songs.find((s) => s.id === song.id);
        if (!current) return;
        db.questions.push(
          ...result.accepted.map((g) =>
            toQuestion(g, current, { published: params.publish, batchId, now }),
          ),
        );
      });
      job.addCreated(result.accepted.length);
      if (result.accepted.length === 0) {
        throw new Error(
          `Ninguna pregunta válida (${result.rejected.map((r) => r.reason).join("; ") || "sin respuesta"})`,
        );
      }
    });
    reply.code(202);
    return { jobId: job.id };
  });

  app.get("/api/jobs/:id", async (req) => {
    const { id } = parseOr400(IdParams, req.params);
    const job = jobs.get(id);
    if (!job) throw notFound("Proceso");
    return job;
  });

  app.post("/api/jobs/:id/cancel", async (req) => {
    const { id } = parseOr400(IdParams, req.params);
    const job = jobs.cancel(id);
    if (!job) throw notFound("Proceso");
    return job;
  });
}
