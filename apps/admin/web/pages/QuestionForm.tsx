import { useEffect, useState, type FormEvent } from "react";
import {
  LIMITS,
  QUESTION_TYPES,
  QUESTION_TYPE_LABELS,
  QuestionInputSchema,
  type Question,
  type QuestionInput,
  type QuestionType,
} from "@quiz/shared";
import { ApiError, api, type SongSummary } from "../api";
import { ErrorBox, Modal } from "../components/ui";

interface Draft {
  songId: string;
  type: QuestionType;
  text: string;
  excerpt: string;
  published: boolean;
  options: { id?: string; text: string }[];
  correctIndex: number;
}

function draftFrom(question: Question | undefined, defaultSongId: string | undefined): Draft {
  if (!question) {
    return {
      songId: defaultSongId ?? "",
      type: "lugar",
      text: "",
      excerpt: "",
      published: false,
      options: [{ text: "" }, { text: "" }, { text: "" }, { text: "" }],
      correctIndex: 0,
    };
  }
  return {
    songId: question.songId,
    type: question.type,
    text: question.text,
    excerpt: question.excerpt,
    published: question.published,
    options: question.options.map((o) => ({ id: o.id, text: o.text })),
    correctIndex: question.options.findIndex((o) => o.id === question.correctOptionId),
  };
}

type FieldErrors = Record<string, string>;

function issuesToFields(issues: { path: PropertyKey[]; message: string }[]): FieldErrors {
  const out: FieldErrors = {};
  for (const i of issues) {
    const key = i.path.map(String).join(".") || "_";
    out[key] ??= i.message;
  }
  return out;
}

export function QuestionForm({
  question,
  songs,
  defaultSongId,
  onClose,
  onSaved,
}: {
  question?: Question;
  songs: SongSummary[];
  defaultSongId?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => draftFrom(question, defaultSongId));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [serverError, setServerError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);
  const [lyrics, setLyrics] = useState<string | null>(null);

  useEffect(() => {
    if (!draft.songId) return;
    let active = true;
    api.song(draft.songId).then(
      (s) => active && setLyrics(s.lyrics ?? ""),
      () => active && setLyrics(""),
    );
    return () => {
      active = false;
    };
  }, [draft.songId]);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

  const setOption = (i: number, text: string) =>
    setDraft((d) => ({ ...d, options: d.options.map((o, j) => (j === i ? { ...o, text } : o)) }));

  const removeOption = (i: number) =>
    setDraft((d) => ({
      ...d,
      options: d.options.filter((_, j) => j !== i),
      correctIndex:
        d.correctIndex === i ? 0 : d.correctIndex > i ? d.correctIndex - 1 : d.correctIndex,
    }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setServerError(null);
    const parsed = QuestionInputSchema.safeParse(draft);
    if (!parsed.success) {
      setErrors(issuesToFields(parsed.error.issues));
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      const input: QuestionInput = parsed.data;
      if (question) await api.updateQuestion(question.id, input);
      else await api.createQuestion(input);
      onSaved();
    } catch (err) {
      if (err instanceof ApiError && err.issues.length) setErrors(issuesToFields(err.issues));
      setServerError(err);
    } finally {
      setSaving(false);
    }
  };

  const fieldError = (key: string) =>
    errors[key] && <span className="field-error">{errors[key]}</span>;

  return (
    <Modal title={question ? "Editar pregunta" : "Nueva pregunta"} onClose={onClose} wide>
      <div className="form-grid">
        <form onSubmit={submit} noValidate>
          <label>
            Canción
            <select value={draft.songId} onChange={(e) => set("songId", e.target.value)}>
              <option value="">Selecciona una canción…</option>
              {songs.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title} — {s.artist}
                </option>
              ))}
            </select>
            {fieldError("songId")}
          </label>

          <label>
            Tipo
            <select
              value={draft.type}
              onChange={(e) => set("type", e.target.value as QuestionType)}
            >
              {QUESTION_TYPES.map((t) => (
                <option key={t} value={t}>
                  {QUESTION_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </label>

          <label>
            Enunciado
            <textarea
              rows={2}
              maxLength={LIMITS.questionText}
              value={draft.text}
              onChange={(e) => set("text", e.target.value)}
            />
            {fieldError("text")}
          </label>

          <fieldset>
            <legend>Opciones (marca la correcta)</legend>
            {draft.options.map((o, i) => (
              <div key={i} className="option-row">
                <input
                  type="radio"
                  name="correct"
                  aria-label={`Opción ${i + 1} es la correcta`}
                  checked={draft.correctIndex === i}
                  onChange={() => set("correctIndex", i)}
                />
                <input
                  type="text"
                  maxLength={LIMITS.optionText}
                  placeholder={`Opción ${i + 1}`}
                  value={o.text}
                  onChange={(e) => setOption(i, e.target.value)}
                />
                <button
                  type="button"
                  className="ghost small"
                  aria-label={`Quitar opción ${i + 1}`}
                  disabled={draft.options.length <= LIMITS.minOptions}
                  onClick={() => removeOption(i)}
                >
                  ✕
                </button>
                {fieldError(`options.${i}.text`)}
              </div>
            ))}
            {draft.options.length < LIMITS.maxOptions && (
              <button
                type="button"
                className="small"
                onClick={() => set("options", [...draft.options, { text: "" }])}
              >
                + Añadir opción
              </button>
            )}
            {fieldError("options")}
            {fieldError("correctOptionId")}
          </fieldset>

          <label>
            Fragmento de la letra que contiene la respuesta
            <textarea
              rows={3}
              maxLength={LIMITS.excerpt}
              value={draft.excerpt}
              onChange={(e) => set("excerpt", e.target.value)}
            />
            {fieldError("excerpt")}
          </label>

          <label className="inline">
            <input
              type="checkbox"
              checked={draft.published}
              onChange={(e) => set("published", e.target.checked)}
            />
            Publicada (aparece en el juego)
          </label>

          <ErrorBox error={serverError} />

          <div className="actions">
            <button type="button" onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className="primary" disabled={saving}>
              {saving ? "Guardando…" : "Guardar"}
            </button>
          </div>
        </form>

        <aside className="lyrics-panel">
          <h3>Letra</h3>
          {!draft.songId && <p className="muted">Selecciona una canción para ver su letra.</p>}
          {draft.songId && lyrics === null && <p className="muted">Cargando…</p>}
          {draft.songId && lyrics === "" && (
            <p className="muted">Esta canción no tiene letra guardada.</p>
          )}
          {lyrics && <pre className="lyrics">{lyrics}</pre>}
        </aside>
      </div>
    </Modal>
  );
}
