import { z } from "zod";
import { hashAnswer } from "./answer-hash";
import { cryptoRng, randomHex, randomId, shuffle, type Rng } from "./random";
import {
  DatabaseSchema,
  PlaylistInfoSchema,
  QuestionSchema,
  QuestionTypeSchema,
  SongSchema,
  type Database,
} from "./schemas";

export const EXPORT_FORMAT = "quiz-navidad";
export const EXPORT_VERSION = 1;

// ---------------------------------------------------------------------------
// 4.1 Exportación completa (respaldo / reimportación)
// ---------------------------------------------------------------------------

export const FullExportSchema = z.object({
  format: z.literal(EXPORT_FORMAT),
  kind: z.literal("full"),
  version: z.literal(EXPORT_VERSION),
  exportedAt: z.iso.datetime(),
  playlist: PlaylistInfoSchema,
  songs: z.array(SongSchema),
  questions: z.array(QuestionSchema),
});
export type FullExport = z.infer<typeof FullExportSchema>;

export function toFullExport(db: Database, now = new Date()): FullExport {
  return {
    format: EXPORT_FORMAT,
    kind: "full",
    version: EXPORT_VERSION,
    exportedAt: now.toISOString(),
    playlist: db.playlist,
    songs: db.songs,
    questions: db.questions,
  };
}

/** Convierte una exportación completa en base de datos, validando referencias. */
export function fullExportToDatabase(exp: FullExport): Database {
  const songIds = new Set(exp.songs.map((s) => s.id));
  const orphan = exp.questions.find((q) => !songIds.has(q.songId));
  if (orphan) {
    throw new Error(
      `La pregunta ${orphan.id} referencia una canción inexistente (${orphan.songId})`,
    );
  }
  return DatabaseSchema.parse({
    schemaVersion: 1,
    playlist: exp.playlist,
    songs: exp.songs,
    questions: exp.questions,
  });
}

// ---------------------------------------------------------------------------
// 4.2 Exportación para el juego
// ---------------------------------------------------------------------------

export const GameQuestionSchema = z.object({
  id: z.string().min(1),
  type: QuestionTypeSchema,
  text: z.string().min(1),
  options: z
    .array(z.object({ id: z.string().min(1), text: z.string().min(1) }))
    .min(2)
    .max(4),
  answerHash: z.string().regex(/^[0-9a-f]{64}$/, "answerHash debe ser SHA-256 en hexadecimal"),
  song: z.object({ title: z.string().min(1), artist: z.string().min(1) }),
});
export type GameQuestion = z.infer<typeof GameQuestionSchema>;

export const GameExportSchema = z.object({
  format: z.literal(EXPORT_FORMAT),
  kind: z.literal("game"),
  version: z.literal(EXPORT_VERSION),
  exportedAt: z.iso.datetime(),
  salt: z.string().min(8),
  questions: z.array(GameQuestionSchema),
});
export type GameExport = z.infer<typeof GameExportSchema>;

export interface GameExportOptions {
  salt?: string;
  idGen?: () => string;
  rng?: Rng;
  now?: Date;
}

/**
 * Genera el archivo del juego: solo preguntas publicadas, sin letra ni
 * fragmento, con ids de opción nuevos, opciones barajadas y la respuesta
 * correcta como hash.
 */
export async function toGameExport(
  db: Database,
  opts: GameExportOptions = {},
): Promise<GameExport> {
  const salt = opts.salt ?? randomHex(16);
  const idGen = opts.idGen ?? (() => randomId(8));
  const rng = opts.rng ?? cryptoRng;

  const questions: GameQuestion[] = [];
  for (const q of db.questions) {
    if (!q.published) continue;
    const remapped = q.options.map((o) => ({ oldId: o.id, id: idGen(), text: o.text }));
    const correct = remapped.find((o) => o.oldId === q.correctOptionId);
    if (!correct) throw new Error(`La pregunta ${q.id} no tiene opción correcta válida`);
    questions.push({
      id: q.id,
      type: q.type,
      text: q.text,
      options: shuffle(remapped, rng).map(({ id, text }) => ({ id, text })),
      answerHash: await hashAnswer(salt, q.id, correct.id),
      song: { title: q.songTitle, artist: q.songArtist },
    });
  }

  return {
    format: EXPORT_FORMAT,
    kind: "game",
    version: EXPORT_VERSION,
    exportedAt: (opts.now ?? new Date()).toISOString(),
    salt,
    questions,
  };
}

/** Formatea los errores de Zod en líneas legibles. */
export function formatZodError(error: z.ZodError): string[] {
  return error.issues.map((i) => `${i.path.length ? i.path.join(".") + ": " : ""}${i.message}`);
}
