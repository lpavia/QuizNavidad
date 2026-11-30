import { useCallback, useEffect, useState } from "react";
import { api, type StatusResponse } from "./api";
import { ErrorBox } from "./components/ui";
import { ExportPage } from "./pages/ExportPage";
import { GeneratePage } from "./pages/GeneratePage";
import { QuestionsPage } from "./pages/QuestionsPage";
import { SongsPage } from "./pages/SongsPage";

const TABS = [
  { id: "questions", label: "Preguntas" },
  { id: "songs", label: "Canciones" },
  { id: "generate", label: "Generar" },
  { id: "export", label: "Exportar / Importar" },
] as const;
type Tab = (typeof TABS)[number]["id"];

function initialTab(): Tab {
  const hash = location.hash.slice(1);
  return TABS.some((t) => t.id === hash) ? (hash as Tab) : "questions";
}

export function App() {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [error, setError] = useState<unknown>(null);

  const refreshStatus = useCallback(() => {
    api.status().then(setStatus, setError);
  }, []);

  useEffect(refreshStatus, [refreshStatus]);

  const go = (next: Tab) => {
    setTab(next);
    history.replaceState(null, "", `#${next}`);
  };

  return (
    <div className="app">
      <header className="topbar">
        <h1>🎄 Quiz Navidad · Admin</h1>
        {status && (
          <p className="muted">
            {status.counts.songs} canciones ({status.counts.songsWithLyrics} con letra) ·{" "}
            {status.counts.questions} preguntas ·{" "}
            <strong>{status.counts.published} publicadas</strong>
          </p>
        )}
      </header>
      <nav className="tabs" aria-label="Secciones">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={tab === t.id ? "tab active" : "tab"}
            aria-current={tab === t.id ? "page" : undefined}
            onClick={() => go(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>
      <ErrorBox error={error} />
      <main>
        {tab === "questions" && <QuestionsPage onChange={refreshStatus} />}
        {tab === "songs" && <SongsPage onChange={refreshStatus} status={status} />}
        {tab === "generate" && <GeneratePage onChange={refreshStatus} status={status} />}
        {tab === "export" && <ExportPage onChange={refreshStatus} status={status} />}
      </main>
    </div>
  );
}
