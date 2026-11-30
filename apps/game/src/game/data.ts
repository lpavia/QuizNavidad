import {
  GameExportSchema,
  isCorrectAnswer,
  type GameExport,
  type GameQuestion,
} from "@quiz/shared";

export class DataError extends Error {}

/** URL del archivo de preguntas, relativa a la base del sitio. */
export const QUESTIONS_URL = `${import.meta.env.BASE_URL}data/questions.json`;

/** Valida el contenido de `questions.json` (formato de exportación para el juego). */
export function parseGameData(raw: unknown): GameExport {
  const parsed = GameExportSchema.safeParse(raw);
  if (!parsed.success) {
    throw new DataError("El archivo de preguntas no tiene el formato esperado.");
  }
  if (parsed.data.questions.length === 0) {
    throw new DataError("Todavía no hay preguntas publicadas.");
  }
  return parsed.data;
}

export async function loadGameData(
  url = QUESTIONS_URL,
  fetchImpl: typeof fetch = fetch,
): Promise<GameExport> {
  let res: Response;
  try {
    res = await fetchImpl(url, { cache: "no-cache" });
  } catch {
    throw new DataError("Revisa tu conexión a internet.");
  }
  if (!res.ok) throw new DataError(`No se encontró el archivo de preguntas (HTTP ${res.status}).`);
  let json: unknown;
  try {
    json = await res.json();
  } catch {
    throw new DataError("El archivo de preguntas no es un JSON válido.");
  }
  return parseGameData(json);
}

/** Cuenta los aciertos comparando el hash de cada respuesta. Solo devuelve el total. */
export async function computeScore(
  salt: string,
  questions: GameQuestion[],
  answers: Record<string, string>,
): Promise<number> {
  const results = await Promise.all(
    questions.map((q) => {
      const chosen = answers[q.id];
      return chosen ? isCorrectAnswer(salt, q.id, chosen, q.answerHash) : Promise.resolve(false);
    }),
  );
  return results.filter(Boolean).length;
}
