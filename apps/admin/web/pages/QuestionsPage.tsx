import { useCallback, useEffect, useMemo, useState } from "react";
import { QUESTION_TYPES, QUESTION_TYPE_LABELS, type Question } from "@quiz/shared";
import { api, type QuestionFilter, type SongSummary } from "../api";
import { ErrorBox, formatDate } from "../components/ui";
import { QuestionForm } from "./QuestionForm";

export function QuestionsPage({ onChange }: { onChange: () => void }) {
  const [songs, setSongs] = useState<SongSummary[]>([]);
  const [questions, setQuestions] = useState<Question[] | null>(null);
  const [filter, setFilter] = useState<QuestionFilter>({});
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<Question | "new" | null>(null);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(() => {
    api.questions(filter).then((list) => {
      setQuestions(list);
      setSelected((prev) => new Set([...prev].filter((id) => list.some((q) => q.id === id))));
    }, setError);
  }, [filter]);

  useEffect(load, [load]);
  useEffect(() => {
    api.songs().then(setSongs, setError);
  }, []);

  // Búsqueda de texto con pequeño retardo
  useEffect(() => {
    const t = setTimeout(() => setFilter((f) => ({ ...f, q: search.trim() || undefined })), 250);
    return () => clearTimeout(t);
  }, [search]);

  const changed = () => {
    load();
    onChange();
  };

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      changed();
    } catch (err) {
      setError(err);
    }
  };

  const published = useMemo(() => questions?.filter((q) => q.published).length ?? 0, [questions]);
  const allSelected = !!questions?.length && questions.every((q) => selected.has(q.id));

  const toggleOne = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const bulk = (action: "publish" | "unpublish" | "delete") => {
    const ids = [...selected];
    if (
      action === "delete" &&
      !confirm(`¿Eliminar ${ids.length} pregunta(s)? Se guarda un respaldo antes.`)
    )
      return;
    void run(() => api.bulk(ids, action));
  };

  return (
    <section>
      <div className="toolbar">
        <input
          type="search"
          placeholder="Buscar en enunciado u opciones…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          value={filter.songId ?? ""}
          onChange={(e) => setFilter({ ...filter, songId: e.target.value || undefined })}
        >
          <option value="">Todas las canciones</option>
          {songs.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title} — {s.artist}
            </option>
          ))}
        </select>
        <select
          value={filter.published ?? ""}
          onChange={(e) =>
            setFilter({
              ...filter,
              published: (e.target.value || undefined) as QuestionFilter["published"],
            })
          }
        >
          <option value="">Publicadas y no publicadas</option>
          <option value="true">Solo publicadas</option>
          <option value="false">Solo no publicadas</option>
        </select>
        <select
          value={filter.type ?? ""}
          onChange={(e) => setFilter({ ...filter, type: e.target.value || undefined })}
        >
          <option value="">Todos los tipos</option>
          {QUESTION_TYPES.map((t) => (
            <option key={t} value={t}>
              {QUESTION_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
        <select
          value={filter.origin ?? ""}
          onChange={(e) => setFilter({ ...filter, origin: e.target.value || undefined })}
        >
          <option value="">Cualquier origen</option>
          <option value="ai">Generadas (IA)</option>
          <option value="manual">Manuales</option>
        </select>
        <button
          type="button"
          className="primary"
          onClick={() => setEditing("new")}
          disabled={songs.length === 0}
        >
          + Nueva pregunta
        </button>
      </div>

      <ErrorBox error={error} />

      <div className="toolbar">
        <span className="muted">
          {questions ? `${questions.length} pregunta(s) · ${published} publicada(s)` : "Cargando…"}
        </span>
        {selected.size > 0 && (
          <span className="bulk">
            <strong>{selected.size} seleccionada(s):</strong>
            <button type="button" onClick={() => bulk("publish")}>
              Publicar
            </button>
            <button type="button" onClick={() => bulk("unpublish")}>
              Despublicar
            </button>
            <button type="button" className="danger" onClick={() => bulk("delete")}>
              Eliminar
            </button>
          </span>
        )}
      </div>

      {questions && questions.length === 0 && (
        <p className="empty">
          No hay preguntas con estos filtros. Genera preguntas en la pestaña «Generar» o crea una a
          mano.
        </p>
      )}

      {questions && questions.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>
                  <input
                    type="checkbox"
                    aria-label="Seleccionar todas"
                    checked={allSelected}
                    onChange={() =>
                      setSelected(allSelected ? new Set() : new Set(questions.map((q) => q.id)))
                    }
                  />
                </th>
                <th>Publicada</th>
                <th>Pregunta</th>
                <th>Canción</th>
                <th>Tipo</th>
                <th>Opciones</th>
                <th>Origen</th>
                <th>Creada</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {questions.map((q) => (
                <tr key={q.id} className={q.published ? "" : "unpublished"}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label="Seleccionar"
                      checked={selected.has(q.id)}
                      onChange={() => toggleOne(q.id)}
                    />
                  </td>
                  <td>
                    <label className="switch">
                      <input
                        type="checkbox"
                        checked={q.published}
                        onChange={() => void run(() => api.setPublished(q.id, !q.published))}
                      />
                      <span aria-hidden="true" />
                      <span className="sr-only">Publicada</span>
                    </label>
                  </td>
                  <td className="question-text">
                    {q.text}
                    <div className="excerpt" title="Fragmento de la letra">
                      «{q.excerpt}»
                    </div>
                  </td>
                  <td>
                    {q.songTitle}
                    <div className="muted">{q.songArtist}</div>
                  </td>
                  <td>{QUESTION_TYPE_LABELS[q.type]}</td>
                  <td>
                    <ul className="options">
                      {q.options.map((o) => (
                        <li key={o.id} className={o.id === q.correctOptionId ? "correct" : ""}>
                          {o.id === q.correctOptionId ? "✔ " : ""}
                          {o.text}
                        </li>
                      ))}
                    </ul>
                  </td>
                  <td>{q.origin === "ai" ? "IA" : "Manual"}</td>
                  <td className="nowrap">{formatDate(q.createdAt)}</td>
                  <td className="nowrap">
                    <button type="button" className="small" onClick={() => setEditing(q)}>
                      Editar
                    </button>{" "}
                    <button
                      type="button"
                      className="small danger"
                      onClick={() =>
                        confirm("¿Eliminar esta pregunta?") &&
                        void run(() => api.deleteQuestion(q.id))
                      }
                    >
                      Eliminar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <QuestionForm
          question={editing === "new" ? undefined : editing}
          songs={songs}
          defaultSongId={filter.songId}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            changed();
          }}
        />
      )}
    </section>
  );
}
