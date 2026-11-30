import { randomUUID } from "node:crypto";
import { normalize, randomId, type Question, type QuestionInput, type Song } from "@quiz/shared";

export interface QuestionFilter {
  songId?: string;
  published?: boolean;
  type?: string;
  origin?: string;
  q?: string;
}

/** Crea o reemplaza una pregunta a partir del formulario de Admin. */
export function questionFromInput(
  input: QuestionInput,
  song: Song,
  existing: Question | undefined,
  now = new Date(),
): Question {
  const knownIds = new Set(existing?.options.map((o) => o.id) ?? []);
  const used = new Set<string>();
  const options = input.options.map((o) => {
    let id = o.id && knownIds.has(o.id) && !used.has(o.id) ? o.id : randomId(8);
    while (used.has(id)) id = randomId(8);
    used.add(id);
    return { id, text: o.text.trim() };
  });
  const nowIso = now.toISOString();
  return {
    id: existing?.id ?? randomUUID(),
    songId: song.id,
    songTitle: song.title,
    songArtist: song.artist,
    type: input.type,
    text: input.text.trim(),
    options,
    correctOptionId: options[input.correctIndex]!.id,
    excerpt: input.excerpt.trim(),
    published: input.published,
    origin: existing?.origin ?? "manual",
    generationBatchId: existing?.generationBatchId,
    createdAt: existing?.createdAt ?? nowIso,
    updatedAt: nowIso,
  };
}

export function filterQuestions(questions: Question[], f: QuestionFilter): Question[] {
  const needle = f.q ? normalize(f.q) : "";
  return questions.filter(
    (q) =>
      (!f.songId || q.songId === f.songId) &&
      (f.published === undefined || q.published === f.published) &&
      (!f.type || q.type === f.type) &&
      (!f.origin || q.origin === f.origin) &&
      (!needle ||
        normalize(q.text).includes(needle) ||
        q.options.some((o) => normalize(o.text).includes(needle))),
  );
}
