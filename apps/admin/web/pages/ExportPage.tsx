import { useState, type ChangeEvent } from "react";
import { api, type StatusResponse } from "../api";
import { ErrorBox, Notice } from "../components/ui";

interface PendingImport {
  data: unknown;
  fileName: string;
  songs: number;
  questions: number;
  published: number;
}

export function ExportPage({
  onChange,
  status,
}: {
  onChange: () => void;
  status: StatusResponse | null;
}) {
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingImport | null>(null);

  const published = status?.counts.published ?? 0;

  const download = async (url: string, name: string) => {
    setError(null);
    try {
      await api.download(url, name);
    } catch (err) {
      setError(err);
    }
  };

  const pickFile = async (e: ChangeEvent<HTMLInputElement>) => {
    setError(null);
    setNotice(null);
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const data = JSON.parse(await file.text()) as {
        kind?: string;
        songs?: unknown[];
        questions?: { published?: boolean }[];
      };
      if (data.kind === "game") {
        throw new Error(
          "Ese es el archivo del juego (questions.json). Para importar usa una exportación completa.",
        );
      }
      setPending({
        data,
        fileName: file.name,
        songs: data.songs?.length ?? 0,
        questions: data.questions?.length ?? 0,
        published: data.questions?.filter((q) => q.published).length ?? 0,
      });
    } catch (err) {
      setError(err instanceof SyntaxError ? new Error("El archivo no es un JSON válido") : err);
    }
  };

  const confirmImport = async () => {
    if (!pending) return;
    try {
      const r = await api.importFull(pending.data);
      setNotice(
        `Importadas ${r.songs} canciones y ${r.questions} preguntas. Respaldo anterior: ${r.backup}`,
      );
      setPending(null);
      onChange();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <section className="export">
      <ErrorBox error={error} />
      {notice && <Notice kind="ok">{notice}</Notice>}

      <article className="card">
        <h2>Exportar para el juego</h2>
        <p>
          Descarga <code>questions.json</code> con las{" "}
          <strong>{published} preguntas publicadas</strong>. No incluye letras ni fragmentos, y la
          respuesta correcta va cifrada (hash).
        </p>
        {published > 0 && published < 5 && (
          <Notice kind="warn">
            Hay menos de 5 preguntas publicadas: la partida tendrá solo {published}.
          </Notice>
        )}
        <button
          type="button"
          className="primary"
          disabled={published === 0}
          onClick={() => download("/api/export/game", "questions.json")}
        >
          Descargar questions.json
        </button>
        <ol className="steps">
          <li>
            Copia el archivo en <code>apps/game/public/data/questions.json</code>.
          </li>
          <li>
            Valídalo con <code>npm run validate:game-data</code>.
          </li>
          <li>
            Haz commit y push a <code>main</code>: GitHub Actions publica el juego.
          </li>
        </ol>
      </article>

      <article className="card">
        <h2>Exportación completa</h2>
        <p>
          Respaldo con todo: canciones (con letra) y todas las preguntas, publicadas o no, con su
          respuesta correcta y fragmento. Sirve para reimportar en Admin.
        </p>
        <button
          type="button"
          onClick={() => download("/api/export/full", "quiz-navidad-full.json")}
        >
          Descargar exportación completa
        </button>
      </article>

      <article className="card">
        <h2>Importar exportación completa</h2>
        <p>
          <strong>Reemplaza</strong> toda la base actual. Antes se guarda un respaldo en{" "}
          <code>apps/admin/data/backups/</code>.
        </p>
        <input type="file" accept="application/json,.json" onChange={pickFile} />
        {pending && (
          <Notice kind="warn">
            <p>
              <strong>{pending.fileName}</strong>: {pending.songs} canciones, {pending.questions}{" "}
              preguntas ({pending.published} publicadas). Esto reemplazará la base actual (
              {status?.counts.songs ?? 0} canciones, {status?.counts.questions ?? 0} preguntas).
            </p>
            <div className="actions">
              <button type="button" onClick={() => setPending(null)}>
                Cancelar
              </button>
              <button type="button" className="danger" onClick={confirmImport}>
                Reemplazar base de datos
              </button>
            </div>
          </Notice>
        )}
      </article>
    </section>
  );
}
