import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, errorText, type JobView } from "../api";

export function Modal({
  title,
  onClose,
  children,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? "modal wide" : "modal"}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <header className="modal-header">
        <h2>{title}</h2>
        <button type="button" className="ghost" aria-label="Cerrar" onClick={onClose}>
          ✕
        </button>
      </header>
      <div className="modal-body">{children}</div>
    </dialog>
  );
}

export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <div className="alert error" role="alert">
      {errorText(error)}
    </div>
  );
}

export function Notice({
  children,
  kind = "info",
}: {
  children: ReactNode;
  kind?: "info" | "ok" | "warn";
}) {
  return <div className={`alert ${kind}`}>{children}</div>;
}

/** Consulta un job cada 1,5 s hasta que termina. */
export function useJob(jobId: string | null, onDone?: (job: JobView) => void) {
  const [job, setJob] = useState<JobView | null>(null);
  const [error, setError] = useState<unknown>(null);
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  });

  useEffect(() => {
    if (!jobId) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const current = await api.job(jobId);
        if (stopped) return;
        setJob(current);
        if (current.status === "running") timer = setTimeout(tick, 1500);
        else onDoneRef.current?.(current);
      } catch (err) {
        if (!stopped) setError(err);
      }
    };
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [jobId]);

  return { job: jobId ? job : null, error };
}

const STATUS_LABEL: Record<JobView["status"], string> = {
  running: "En curso",
  done: "Terminado",
  failed: "Falló",
  cancelled: "Cancelado",
};

export function JobProgress({ job, onCancel }: { job: JobView; onCancel?: () => void }) {
  const pct = job.total ? Math.round((job.completed / job.total) * 100) : 100;
  const labels =
    job.kind === "generate"
      ? { created: "preguntas creadas", discarded: "descartadas por el validador" }
      : { created: "letras encontradas", discarded: "no encontradas" };
  return (
    <div className="job">
      <div className="job-head">
        <strong>
          {STATUS_LABEL[job.status]} · {job.completed}/{job.total} canciones
        </strong>
        {job.status === "running" && onCancel && (
          <button type="button" className="ghost small" onClick={onCancel}>
            Cancelar
          </button>
        )}
      </div>
      <progress max={100} value={pct} />
      <p className="muted">
        {job.created} {labels.created} · {job.discarded} {labels.discarded}
        {job.errors.length > 0 && ` · ${job.errors.length} con error`}
      </p>
      {job.errors.length > 0 && (
        <details>
          <summary>Ver errores</summary>
          <ul className="errors">
            {job.errors.map((e) => (
              <li key={e.songId}>
                <strong>{e.songTitle}:</strong> {e.message}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleString("es", { dateStyle: "short", timeStyle: "short" });
}
