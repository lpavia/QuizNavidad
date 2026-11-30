import { randomUUID } from "node:crypto";
import { randomId, shuffle, type Question, type Song } from "@quiz/shared";
import { validateBatch, type Rejection } from "./validate";
import type { GeneratedQuestion, QuestionModel } from "./types";

export interface SongGenerationResult {
  accepted: GeneratedQuestion[];
  rejected: Rejection[];
}

/**
 * Genera preguntas para una canción: una llamada al modelo, validación, y un
 * único reintento pidiendo solo las que falten.
 */
export async function generateForSong(
  model: QuestionModel,
  song: Song,
  opts: { count: number; optionsPerQuestion: 3 | 4; existingTexts: string[] },
): Promise<SongGenerationResult> {
  if (!song.lyrics?.trim()) throw new Error("La canción no tiene letra");
  const accepted: GeneratedQuestion[] = [];
  const rejected: Rejection[] = [];

  for (let attempt = 0; attempt < 2 && accepted.length < opts.count; attempt++) {
    const existing = [...opts.existingTexts, ...accepted.map((q) => q.text)];
    const generated = await model.generate({
      title: song.title,
      artist: song.artist,
      lyrics: song.lyrics,
      count: opts.count - accepted.length,
      optionsPerQuestion: opts.optionsPerQuestion,
      existingQuestions: existing,
    });
    const batch = validateBatch(generated, {
      lyrics: song.lyrics,
      optionsPerQuestion: opts.optionsPerQuestion,
      existingTexts: existing,
    });
    accepted.push(...batch.accepted.slice(0, opts.count - accepted.length));
    rejected.push(...batch.rejected);
  }
  return { accepted, rejected };
}

/** Convierte una pregunta generada (ya validada) en una `Question` guardable. */
export function toQuestion(
  gen: GeneratedQuestion,
  song: Song,
  opts: { published: boolean; batchId: string; now: Date },
): Question {
  const correct = { id: randomId(8), text: gen.correctAnswer };
  const options = shuffle([correct, ...gen.distractors.map((text) => ({ id: randomId(8), text }))]);
  const nowIso = opts.now.toISOString();
  return {
    id: randomUUID(),
    songId: song.id,
    songTitle: song.title,
    songArtist: song.artist,
    type: gen.type,
    text: gen.text,
    options,
    correctOptionId: correct.id,
    excerpt: gen.excerpt,
    published: opts.published,
    origin: "ai",
    generationBatchId: opts.batchId,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}
