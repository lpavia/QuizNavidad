import { useEffect, useMemo, useState, type FormEvent } from "react";
import { api, type SongSummary, type StatusResponse } from "../api";
import { ErrorBox, JobProgress, Notice, useJob } from "../components/ui";

export function GeneratePage({
  onChange,
  status,
}: {
  onChange: () => void;
  status: StatusResponse | null;
}) {
  const [songs, setSongs] = useState<SongSummary[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [perSong, setPerSong] = useState(5);
  const [options, setOptions] = useState<3 | 4>(4);
  const [mode, setMode] = useState<"add" | "replace">("add");
  const [publish, setPublish] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [jobId, setJobId] = useState<string | null>(null);

  useEffect(() => {
    api.songs().then((list) => {
      setSongs(list);
      setSelected(new Set(list.filter((s) => s.hasLyrics).map((s) => s.id)));
    }, setError);
  }, []);

  // Retomar un proceso en curso al volver a esta pestaña.
  const activeJobId = jobId ?? status?.runningJobId ?? null;

  const { job } = useJob(activeJobId, () => {
    onChange();
    api.songs().then(setSongs, setError);
  });

  const withLyrics = useMemo(() => songs?.filter((s) => s.hasLyrics) ?? [], [songs]);
  const withoutLyrics = (songs?.length ?? 0) - withLyrics.length;
  const running = job?.status === "running";

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (
      mode === "replace" &&
      !confirm(
        "Se borrarán las preguntas generadas por IA NO publicadas de las canciones seleccionadas (se guarda un respaldo). ¿Continuar?",
      )
    ) {
      return;
    }
    try {
      const { jobId } = await api.generate({
        songIds: [...selected],
        questionsPerSong: perSong,
        optionsPerQuestion: options,
        mode,
        publish,
      });
      setJobId(jobId);
    } catch (err) {
      setError(err);
    }
  };

  if (status && !status.hasApiKey) {
    return (
      <section>
        <Notice kind="warn">
          La generación automática está deshabilitada porque no hay API key de Claude. Puedes seguir
          creando, editando y publicando preguntas en la pestaña «Preguntas». Para habilitarla,
          copia <code>apps/admin/.env.example</code> como <code>apps/admin/.env</code>, completa{" "}
          <code>ANTHROPIC_API_KEY</code> y reinicia el servidor.
        </Notice>
      </section>
    );
  }

  const estimate = selected.size * perSong;

  return (
    <section>
      <form className="generate" onSubmit={submit}>
        <div className="form-row">
          <label>
            Preguntas por canción
            <input
              type="number"
              min={1}
              max={15}
              value={perSong}
              onChange={(e) => setPerSong(Number(e.target.value))}
            />
          </label>
          <label>
            Opciones por pregunta
            <select value={options} onChange={(e) => setOptions(Number(e.target.value) as 3 | 4)}>
              <option value={4}>4</option>
              <option value={3}>3</option>
            </select>
          </label>
          <label>
            Modo
            <select value={mode} onChange={(e) => setMode(e.target.value as "add" | "replace")}>
              <option value="add">Añadir a las existentes</option>
              <option value="replace">Reemplazar (borra IA no publicadas)</option>
            </select>
          </label>
          <label className="inline">
            <input
              type="checkbox"
              checked={publish}
              onChange={(e) => setPublish(e.target.checked)}
            />
            Publicar al crear
          </label>
        </div>

        <p className="muted">
          Modelo: <code>{status?.model}</code> · Se pedirán ~{estimate} preguntas para{" "}
          {selected.size} canción(es). Las preguntas pasan por un validador (el fragmento debe estar
          en la letra, la respuesta en el fragmento, sin opciones repetidas…) y las inválidas se
          descartan.
        </p>

        <ErrorBox error={error} />
        {job && <JobProgress job={job} onCancel={() => api.cancelJob(job.id)} />}

        <div className="actions">
          <button
            type="submit"
            className="primary"
            disabled={running || selected.size === 0 || perSong < 1}
          >
            {running ? "Generando…" : "Generar preguntas"}
          </button>
        </div>

        <h3>Canciones con letra ({withLyrics.length})</h3>
        {withoutLyrics > 0 && (
          <p className="muted">
            {withoutLyrics} canción(es) sin letra no aparecen aquí: búscalas o pégalas en la pestaña
            «Canciones».
          </p>
        )}
        <div className="toolbar">
          <button
            type="button"
            className="small"
            onClick={() => setSelected(new Set(withLyrics.map((s) => s.id)))}
          >
            Todas
          </button>
          <button type="button" className="small" onClick={() => setSelected(new Set())}>
            Ninguna
          </button>
          <button
            type="button"
            className="small"
            onClick={() =>
              setSelected(new Set(withLyrics.filter((s) => s.questionCount === 0).map((s) => s.id)))
            }
          >
            Solo sin preguntas
          </button>
        </div>
        <ul className="song-pick">
          {withLyrics.map((s) => (
            <li key={s.id}>
              <label className="inline">
                <input type="checkbox" checked={selected.has(s.id)} onChange={() => toggle(s.id)} />
                {s.title}{" "}
                <span className="muted">
                  — {s.artist} · {s.questionCount} pregunta(s)
                </span>
              </label>
            </li>
          ))}
        </ul>
      </form>
    </section>
  );
}
