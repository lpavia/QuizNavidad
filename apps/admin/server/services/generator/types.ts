import { z } from "zod";
import { QUESTION_TYPES } from "@quiz/shared";

/**
 * Esquema de salida estructurada que se pide al modelo. Sin restricciones de
 * longitud: los límites se comprueban después en `validate.ts`.
 */
export const GeneratedQuestionsSchema = z.object({
  questions: z.array(
    z.object({
      type: z.enum(QUESTION_TYPES),
      text: z.string(),
      correctAnswer: z.string(),
      distractors: z.array(z.string()),
      excerpt: z.string(),
    }),
  ),
});

export type GeneratedQuestion = z.infer<typeof GeneratedQuestionsSchema>["questions"][number];

export interface QuestionModelInput {
  title: string;
  artist: string;
  lyrics: string;
  count: number;
  optionsPerQuestion: 3 | 4;
  /** Enunciados que ya existen para esta canción (para no repetirlos). */
  existingQuestions: string[];
}

/** Abstracción del generador (Claude en producción, un doble en las pruebas). */
export interface QuestionModel {
  generate(input: QuestionModelInput): Promise<GeneratedQuestion[]>;
}

export class GenerationError extends Error {}
