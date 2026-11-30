import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { QUESTION_TYPES, QuestionInputSchema, QuestionPatchSchema } from "@quiz/shared";
import type { AppContext } from "../app";
import { HttpError, notFound, parseOr400 } from "../errors";
import { filterQuestions, questionFromInput } from "../services/questions";

const IdParams = z.object({ id: z.uuid() });

const ListQuery = z.object({
  songId: z.uuid().optional(),
  published: z.enum(["true", "false"]).optional(),
  type: z.enum(QUESTION_TYPES).optional(),
  origin: z.enum(["ai", "manual"]).optional(),
  q: z.string().optional(),
});

const BulkSchema = z.object({
  ids: z.array(z.uuid()).min(1),
  action: z.enum(["publish", "unpublish", "delete"]),
});

export function questionRoutes(app: FastifyInstance, { repo }: AppContext) {
  app.get("/api/questions", async (req) => {
    const query = parseOr400(ListQuery, req.query);
    const list = filterQuestions(repo.snapshot.questions, {
      ...query,
      published: query.published === undefined ? undefined : query.published === "true",
    });
    return [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  });

  app.get("/api/questions/:id", async (req) => {
    const { id } = parseOr400(IdParams, req.params);
    const question = repo.snapshot.questions.find((q) => q.id === id);
    if (!question) throw notFound("Pregunta");
    return question;
  });

  app.post("/api/questions", async (req, reply) => {
    const input = parseOr400(QuestionInputSchema, req.body);
    const question = await repo.update((db) => {
      const song = db.songs.find((s) => s.id === input.songId);
      if (!song) throw new HttpError(400, "unknown_song", "La canción seleccionada no existe");
      const created = questionFromInput(input, song, undefined);
      db.questions.push(created);
      return created;
    });
    reply.code(201);
    return question;
  });

  app.put("/api/questions/:id", async (req) => {
    const { id } = parseOr400(IdParams, req.params);
    const input = parseOr400(QuestionInputSchema, req.body);
    return repo.update((db) => {
      const index = db.questions.findIndex((q) => q.id === id);
      if (index < 0) throw notFound("Pregunta");
      const song = db.songs.find((s) => s.id === input.songId);
      if (!song) throw new HttpError(400, "unknown_song", "La canción seleccionada no existe");
      const updated = questionFromInput(input, song, db.questions[index]);
      db.questions[index] = updated;
      return updated;
    });
  });

  app.patch("/api/questions/:id", async (req) => {
    const { id } = parseOr400(IdParams, req.params);
    const patch = parseOr400(QuestionPatchSchema, req.body);
    return repo.update((db) => {
      const question = db.questions.find((q) => q.id === id);
      if (!question) throw notFound("Pregunta");
      question.published = patch.published;
      question.updatedAt = new Date().toISOString();
      return question;
    });
  });

  app.delete("/api/questions/:id", async (req, reply) => {
    const { id } = parseOr400(IdParams, req.params);
    await repo.update((db) => {
      const before = db.questions.length;
      db.questions = db.questions.filter((q) => q.id !== id);
      if (db.questions.length === before) throw notFound("Pregunta");
    });
    reply.code(204);
  });

  app.post("/api/questions/bulk", async (req) => {
    const { ids, action } = parseOr400(BulkSchema, req.body);
    const wanted = new Set(ids);
    if (action === "delete") await repo.backup("bulk-delete");
    const affected = await repo.update((db) => {
      const nowIso = new Date().toISOString();
      if (action === "delete") {
        const before = db.questions.length;
        db.questions = db.questions.filter((q) => !wanted.has(q.id));
        return before - db.questions.length;
      }
      let n = 0;
      for (const q of db.questions) {
        if (!wanted.has(q.id)) continue;
        q.published = action === "publish";
        q.updatedAt = nowIso;
        n++;
      }
      return n;
    });
    return { affected };
  });
}
