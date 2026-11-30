// Tipos de respuesta de la API, compartidos con la UI (solo tipos).
import type { PlaylistInfo, Song } from "@quiz/shared";
import type { UpsertSummary } from "./services/tracks";

export type { JobView, JobError, JobKind, JobStatus } from "./services/jobs";
export type { UpsertSummary } from "./services/tracks";

export type SongSummary = Omit<Song, "lyrics"> & {
  hasLyrics: boolean;
  questionCount: number;
  publishedCount: number;
};

export interface StatusResponse {
  hasApiKey: boolean;
  model: string;
  playlist: PlaylistInfo;
  counts: { songs: number; songsWithLyrics: number; questions: number; published: number };
  runningJobId: string | null;
}

export interface ImportSongsResponse extends UpsertSummary {
  invalidLines: string[];
}

export interface SyncResponse extends UpsertSummary {
  name?: string;
  total: number;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: { messages?: string[] } & Record<string, unknown>;
  };
}
