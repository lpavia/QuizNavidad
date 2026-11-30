import { LIMITS, containsNormalized, normalize } from "@quiz/shared";
import type { GeneratedQuestion } from "./types";

export interface ValidationContext {
  lyrics: string;
  optionsPerQuestion: 3 | 4;
  /** Enunciados ya existentes para la canción. */
  existingTexts: string[];
}

export interface Rejection {
  question: GeneratedQuestion;
  reason: string;
}

const BLANK = /_{3,}/;
const ANSWER_MUST_BE_IN_EXCERPT = new Set(["lugar", "persona", "objeto", "completar"]);

/**
 * Comprueba una pregunta generada. Devuelve el motivo de rechazo, o `null`
 * si es válida. Recorta los distractores sobrantes en `normalizeGenerated`.
 */
export function rejectionReason(q: GeneratedQuestion, ctx: ValidationContext): string | null {
  const text = q.text.trim();
  const answer = q.correctAnswer.trim();
  const excerpt = q.excerpt.trim();
  const distractors = q.distractors.map((d) => d.trim()).filter(Boolean);
  const needed = ctx.optionsPerQuestion - 1;

  if (!text) return "enunciado vacío";
  if (text.length > LIMITS.questionText) return "enunciado demasiado largo";
  if (!answer) return "respuesta vacía";
  if (!excerpt) return "fragmento vacío";
  if (excerpt.length > LIMITS.excerpt) return "fragmento demasiado largo";
  if (distractors.length < needed) return `se esperaban ${needed} distractores`;

  const options = [answer, ...distractors.slice(0, needed)];
  if (options.some((o) => o.length > LIMITS.optionText)) return "opción demasiado larga";
  if (new Set(options.map(normalize)).size !== options.length) return "opciones repetidas";

  if (!containsNormalized(ctx.lyrics, excerpt)) return "el fragmento no aparece en la letra";
  if (ANSWER_MUST_BE_IN_EXCERPT.has(q.type) && !containsNormalized(excerpt, answer)) {
    return "la respuesta no aparece en el fragmento";
  }
  if (q.type === "completar" && !BLANK.test(text)) return "falta el hueco ___ en el enunciado";
  if (containsNormalized(text.replace(BLANK, " "), answer))
    return "el enunciado contiene la respuesta";

  const key = normalize(text);
  if (ctx.existingTexts.some((t) => normalize(t) === key)) return "pregunta repetida";
  return null;
}

/** Limpia espacios y deja exactamente `optionsPerQuestion - 1` distractores. */
export function normalizeGenerated(
  q: GeneratedQuestion,
  optionsPerQuestion: 3 | 4,
): GeneratedQuestion {
  return {
    type: q.type,
    text: q.text.trim(),
    correctAnswer: q.correctAnswer.trim(),
    distractors: q.distractors
      .map((d) => d.trim())
      .filter(Boolean)
      .slice(0, optionsPerQuestion - 1),
    excerpt: q.excerpt.trim(),
  };
}

/** Valida un lote, descartando también los duplicados dentro del mismo lote. */
export function validateBatch(
  questions: GeneratedQuestion[],
  ctx: ValidationContext,
): { accepted: GeneratedQuestion[]; rejected: Rejection[] } {
  const accepted: GeneratedQuestion[] = [];
  const rejected: Rejection[] = [];
  const texts = [...ctx.existingTexts];
  for (const q of questions) {
    const reason = rejectionReason(q, { ...ctx, existingTexts: texts });
    if (reason) {
      rejected.push({ question: q, reason });
      continue;
    }
    const clean = normalizeGenerated(q, ctx.optionsPerQuestion);
    accepted.push(clean);
    texts.push(clean.text);
  }
  return { accepted, rejected };
}
