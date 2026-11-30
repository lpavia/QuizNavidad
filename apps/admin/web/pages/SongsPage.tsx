import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { LyricsStatus, Question, Song } from "@quiz/shared";
import { api, type SongSummary, type StatusResponse } from "../api";
import { ErrorBox, JobProgress, Modal, Notice, formatDate, useJob } from "../components/ui";

const LYRICS_LABEL: Record<LyricsStatus, string> = {
  pending: "Pendiente",
  found: "✔ Con letra",
  not_found: "No encontrada",
  error: "Error",
};

export function SongsPage({
  onChange,
  status,
}: {
  onChange: () => void;
  status: StatusResponse | null;
}) {
  const [songs, setSongs] = useState<SongSummary[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const [openSong, setOpenSong] = useState<string | "new" | null>(null);
  const [importing, setImporting] = useState(false);

  const load = useCallback(() => {
    api.songs().then(setSongs, setError);
  }, []);
  useEffect(load, [load]);

  const changed = () => {
    load();
    onChange();
  };

  const { job } = useJob(jobId, (finished) => {
    changed();
    setNotice(
      `Búsqueda de letras terminada: ${finished.created} encontradas, ${finished.discarded} no encontradas.`,
    );
  });

  const sync = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const r = await api.syncPlaylist();
      setNotice(
        `Playlist «${r.name ?? "sin nombre"}»: ${r.total} pistas · ${r.added} nuevas · ${r.updated} actualizadas · ${r.missing} ya no están en la playlist.`,
      );
      changed();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const fetchLyrics = async (opts: { songIds?: string[]; force?: boolean } = {}) => {
    setError(null);
    setNotice(null);
    try {
      setJobId((await api.fetchLyrics(opts)).jobId);
    } catch (err) {
      setError(err);
    }
  };

  const running = job?.status === "running" || !!status?.runningJobId;
  const missingLyrics = songs?.filter((s) => !s.hasLyrics).length ?? 0;

  return (
    <section>
      <div className="toolbar">
        <button type="button" className="primary" onClick={sync} disabled={busy || running}>
          {busy ? "Sincronizando…" : "Sincronizar playlist"}
        </button>
        <button
          type="button"
          onClick={() => fetchLyrics()}
          disabled={running || missingLyrics === 0}
        >
          Buscar letras faltantes ({missingLyrics})
        </button>
        <button type="button" onClick={() => setImporting(true)}>
          Importar lista manual
        </button>
        <button type="button" onClick={() => setOpenSong("new")}>
          + Nueva canción
        </button>
      </div>
      {status && (
        <p className="muted">
          Playlist:{" "}
          <a href={status.playlist.url} target="_blank" rel="noreferrer">
            {status.playlist.url}
          </a>
          {status.playlist.lastSyncedAt &&
            ` · última sincronización ${formatDate(status.playlist.lastSyncedAt)}`}
        </p>
      )}

      <ErrorBox error={error} />
      {notice && <Notice kind="ok">{notice}</Notice>}
      {job && <JobProgress job={job} onCancel={() => api.cancelJob(job.id)} />}

      {songs && songs.length === 0 && (
        <p className="empty">
          Aún no hay canciones. Sincroniza la playlist o importa una lista manual.
        </p>
      )}

      {songs && songs.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Canción</th>
                <th>Artista</th>
                <th>En playlist</th>
                <th>Letra</th>
                <th>Preguntas (publicadas/total)</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {songs.map((s) => (
                <tr key={s.id} className={s.inPlaylist ? "" : "unpublished"}>
                  <td>
                    {s.title}
                    {s.album && <div className="muted">{s.album}</div>}
                  </td>
                  <td>{s.artist}</td>
                  <td>{s.inPlaylist ? "Sí" : "No"}</td>
                  <td title={s.lyricsError}>
                    <span className={`badge ${s.lyricsStatus}`}>
                      {LYRICS_LABEL[s.lyricsStatus]}
                    </span>
                    {s.lyricsSource === "manual" && <div className="muted">manual</div>}
                  </td>
                  <td>
                    {s.publishedCount}/{s.questionCount}
                  </td>
                  <td className="nowrap">
                    <button type="button" className="small" onClick={() => setOpenSong(s.id)}>
                      Abrir
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {importing && (
        <ImportListModal
          onClose={() => setImporting(false)}
          onDone={(msg) => {
            setImporting(false);
            setNotice(msg);
            changed();
          }}
        />
      )}

      {openSong && (
        <SongModal
          songId={openSong === "new" ? null : openSong}
          lyricsBusy={running}
          onFetchLyrics={(id) => {
            setOpenSong(null);
            void fetchLyrics({ songIds: [id], force: true });
          }}
          onClose={() => setOpenSong(null)}
          onSaved={() => {
            setOpenSong(null);
            changed();
          }}
        />
      )}
    </section>
  );
}

function ImportListModal({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState<unknown>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const r = await api.importSongs(text);
      onDone(
        `Importadas: ${r.added} nuevas, ${r.updated} actualizadas.` +
          (r.invalidLines.length ? ` Líneas ignoradas: ${r.invalidLines.join(" | ")}` : ""),
      );
    } catch (err) {
      setError(err);
    }
  };
  return (
    <Modal title="Importar lista de canciones" onClose={onClose}>
      <form onSubmit={submit}>
        <p className="muted">
          Una canción por línea: <code>Título - Artista</code>, <code>Título,Artista</code> o
          separadas por tabulador.
        </p>
        <textarea
          rows={12}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={
            "No Hay Cama Pa' Tanta Gente - El Gran Combo de Puerto Rico\nFeliz Navidad - José Feliciano"
          }
        />
        <ErrorBox error={error} />
        <div className="actions">
          <button type="button" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="primary" disabled={!text.trim()}>
            Importar
          </button>
        </div>
      </form>
    </Modal>
  );
}

function SongModal({
  songId,
  lyricsBusy,
  onFetchLyrics,
  onClose,
  onSaved,
}: {
  songId: string | null;
  lyricsBusy: boolean;
  onFetchLyrics: (id: string) => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [song, setSong] = useState<Song | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [form, setForm] = useState({ title: "", artist: "", album: "", lyrics: "" });
  const [error, setError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!songId) return;
    api.song(songId).then((s) => {
      setSong(s);
      setForm({ title: s.title, artist: s.artist, album: s.album ?? "", lyrics: s.lyrics ?? "" });
    }, setError);
    api.questions({ songId }).then(setQuestions, setError);
  }, [songId]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      if (songId) {
        const lyricsChanged = form.lyrics.trim() !== (song?.lyrics ?? "").trim();
        await api.updateSong(songId, {
          title: form.title,
          artist: form.artist,
          album: form.album,
          ...(lyricsChanged ? { lyrics: form.lyrics } : {}),
        });
      } else {
        await api.createSong(form);
      }
      onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!songId) return;
    if (
      !confirm(
        `¿Eliminar la canción y sus ${questions.length} pregunta(s)? Se guarda un respaldo antes.`,
      )
    )
      return;
    try {
      await api.deleteSong(songId);
      onSaved();
    } catch (err) {
      setError(err);
    }
  };

  const field = (key: keyof typeof form, label: string) => (
    <label>
      {label}
      <input
        type="text"
        value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
      />
    </label>
  );

  return (
    <Modal title={songId ? "Canción" : "Nueva canción"} onClose={onClose} wide>
      <form onSubmit={submit}>
        <div className="form-row">
          {field("title", "Título")}
          {field("artist", "Artista")}
          {field("album", "Álbum")}
        </div>
        <label>
          Letra{" "}
          {song?.lyricsSource && (
            <span className="muted">
              (fuente: {song.lyricsSource === "lrclib" ? "LRCLIB" : "manual"})
            </span>
          )}
          <textarea
            rows={16}
            className="lyrics-input"
            value={form.lyrics}
            onChange={(e) => setForm({ ...form, lyrics: e.target.value })}
            placeholder="Pega aquí la letra si no se encontró automáticamente."
          />
        </label>
        {song?.lyricsError && (
          <Notice kind="warn">Último error al buscar la letra: {song.lyricsError}</Notice>
        )}
        <ErrorBox error={error} />
        <div className="actions">
          {songId && (
            <>
              <button type="button" className="danger" onClick={remove}>
                Eliminar canción
              </button>
              <button type="button" disabled={lyricsBusy} onClick={() => onFetchLyrics(songId)}>
                Volver a buscar letra en LRCLIB
              </button>
            </>
          )}
          <span className="spacer" />
          <button type="button" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="primary" disabled={saving}>
            {saving ? "Guardando…" : "Guardar"}
          </button>
        </div>
      </form>
      {songId && (
        <>
          <h3>Preguntas de esta canción ({questions.length})</h3>
          {questions.length === 0 ? (
            <p className="muted">Sin preguntas todavía.</p>
          ) : (
            <ul className="song-questions">
              {questions.map((q) => (
                <li key={q.id}>
                  {q.published ? "🟢" : "⚪"} {q.text}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Modal>
  );
}
