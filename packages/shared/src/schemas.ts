import { z } from "zod";
import es from "zod/v4/locales/es.js";
import { normalize } from "./text-normalize";

// Mensajes de validación en español.
z.config(es());

export const LIMITS = {
  questionText: 200,
  optionText: 80,
  excerpt: 400,
  minOptions: 3,
  maxOptions: 4,
} as const;

export const QUESTION_TYPES = ["lugar", "persona", "objeto", "completar", "otro"] as const;
export const QuestionTypeSchema = z.enum(QUESTION_TYPES);
export type QuestionType = z.infer<typeof QuestionTypeSchema>;

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  lugar: "Lugar",
  persona: "Persona",
  objeto: "Objeto",
  completar: "Completar letra",
  otro: "Otro",
};

const isoDate = z.iso.datetime();

// ---------------------------------------------------------------------------
// Song
// ---------------------------------------------------------------------------

export const LyricsStatusSchema = z.enum(["pending", "found", "not_found", "error"]);
export type LyricsStatus = z.infer<typeof LyricsStatusSchema>;

export const LyricsSourceSchema = z.enum(["lrclib", "manual"]).nullable();
export type LyricsSource = z.infer<typeof LyricsSourceSchema>;

export const SongSchema = z.object({
  id: z.uuid(),
  title: z.string().trim().min(1),
  artist: z.string().trim().min(1),
  album: z.string().optional(),
  durationSec: z.number().nonnegative().optional(),
  appleMusicUrl: z.string().optional(),
  lyrics: z.string().optional(),
  lyricsSource: LyricsSourceSchema,
  lyricsStatus: LyricsStatusSchema,
  lyricsError: z.string().optional(),
  inPlaylist: z.boolean(),
  createdAt: isoDate,
  updatedAt: isoDate,
});
export type Song = z.infer<typeof SongSchema>;

/** Datos editables de una canción (crear / editar). */
export const SongInputSchema = z.object({
  title: z.string().trim().min(1, "El título es obligatorio"),
  artist: z.string().trim().min(1, "El artista es obligatorio"),
  album: z.string().trim().optional(),
  lyrics: z.string().optional(),
});
export type SongInput = z.infer<typeof SongInputSchema>;

// ---------------------------------------------------------------------------
// Question
// ---------------------------------------------------------------------------

export const AnswerOptionSchema = z.object({
  id: z.string().min(1),
  text: z.string().trim().min(1, "La opción no puede estar vacía").max(LIMITS.optionText),
});
export type AnswerOption = z.infer<typeof AnswerOptionSchema>;

/** Reglas comunes al contenido de una pregunta (pregunta guardada o formulario). */
function checkQuestionContent(
  value: { options: { text: string }[]; correctIndex: number },
  ctx: z.RefinementCtx,
) {
  const { options, correctIndex } = value;
  if (options.length < LIMITS.minOptions || options.length > LIMITS.maxOptions) {
    ctx.addIssue({
      code: "custom",
      path: ["options"],
      message: `Debe haber entre ${LIMITS.minOptions} y ${LIMITS.maxOptions} opciones`,
    });
  }
  const seen = new Map<string, number>();
  options.forEach((opt, i) => {
    const key = normalize(opt.text);
    if (!key) return;
    if (seen.has(key)) {
      ctx.addIssue({
        code: "custom",
        path: ["options", i, "text"],
        message: "Opción repetida",
      });
    }
    seen.set(key, i);
  });
  if (correctIndex < 0 || correctIndex >= options.length) {
    ctx.addIssue({
      code: "custom",
      path: ["correctOptionId"],
      message: "Marca cuál es la opción correcta",
    });
  }
}

const questionBase = {
  songId: z.uuid({ error: "Selecciona una canción" }),
  type: QuestionTypeSchema,
  text: z.string().trim().min(1, "El enunciado es obligatorio").max(LIMITS.questionText),
  excerpt: z.string().trim().min(1, "El fragmento de letra es obligatorio").max(LIMITS.excerpt),
  published: z.boolean(),
};

export const QuestionSchema = z
  .object({
    id: z.uuid(),
    ...questionBase,
    songTitle: z.string().min(1),
    songArtist: z.string().min(1),
    options: z.array(AnswerOptionSchema),
    correctOptionId: z.string().min(1),
    origin: z.enum(["ai", "manual"]),
    generationBatchId: z.string().optional(),
    createdAt: isoDate,
    updatedAt: isoDate,
  })
  .superRefine((q, ctx) =>
    checkQuestionContent(
      { options: q.options, correctIndex: q.options.findIndex((o) => o.id === q.correctOptionId) },
      ctx,
    ),
  );
export type Question = z.infer<typeof QuestionSchema>;

/**
 * Datos de una pregunta desde el formulario de Admin. Las opciones sin `id`
 * reciben uno nuevo en el servidor; la correcta se indica por índice.
 */
export const QuestionInputSchema = z
  .object({
    ...questionBase,
    options: z.array(
      z.object({
        id: z.string().min(1).optional(),
        text: AnswerOptionSchema.shape.text,
      }),
    ),
    correctIndex: z.number().int(),
  })
  .superRefine((q, ctx) => checkQuestionContent(q, ctx));
export type QuestionInput = z.infer<typeof QuestionInputSchema>;

export const QuestionPatchSchema = z.object({ published: z.boolean() });

// ---------------------------------------------------------------------------
// Base de datos
// ---------------------------------------------------------------------------

export const PlaylistInfoSchema = z.object({
  url: z.string(),
  name: z.string().optional(),
  lastSyncedAt: isoDate.optional(),
});
export type PlaylistInfo = z.infer<typeof PlaylistInfoSchema>;

export const DatabaseSchema = z.object({
  schemaVersion: z.literal(1),
  playlist: PlaylistInfoSchema,
  songs: z.array(SongSchema),
  questions: z.array(QuestionSchema),
});
export type Database = z.infer<typeof DatabaseSchema>;

export function emptyDatabase(playlistUrl: string): Database {
  return { schemaVersion: 1, playlist: { url: playlistUrl }, songs: [], questions: [] };
}

// ---------------------------------------------------------------------------
// Generación
// ---------------------------------------------------------------------------

export const GenerateParamsSchema = z.object({
  songIds: z.array(z.uuid()).min(1, "Selecciona al menos una canción"),
  questionsPerSong: z.number().int().min(1).max(15).default(5),
  optionsPerQuestion: z.union([z.literal(3), z.literal(4)]).default(4),
  mode: z.enum(["add", "replace"]).default("add"),
  publish: z.boolean().default(false),
});
export type GenerateParams = z.infer<typeof GenerateParamsSchema>;
