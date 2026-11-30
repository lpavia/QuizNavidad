import type {
  FullExport,
  GenerateParams,
  Question,
  QuestionInput,
  Song,
  SongInput,
} from "@quiz/shared";
import type {
  ApiErrorBody,
  ImportSongsResponse,
  JobView,
  SongSummary,
  StatusResponse,
  SyncResponse,
} from "../server/api-types";

export type { JobView, SongSummary, StatusResponse } from "../server/api-types";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly messages: string[] = [],
    readonly issues: { path: (string | number)[]; message: string }[] = [],
  ) {
    super(message);
  }
}

async function toApiError(res: Response): Promise<ApiError> {
  let body: Partial<ApiErrorBody> = {};
  try {
    body = await res.json();
  } catch {
    // respuesta sin JSON
  }
  const err = body.error;
  const details = err?.details as
    { messages?: string[]; issues?: { path: (string | number)[]; message: string }[] } | undefined;
  return new ApiError(
    res.status,
    err?.code ?? "http_error",
    err?.message ?? `Error HTTP ${res.status}`,
    details?.messages ?? [],
    details?.issues ?? [],
  );
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw await toApiError(res);
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export interface QuestionFilter {
  songId?: string;
  published?: "true" | "false";
  type?: string;
  origin?: string;
  q?: string;
}

export const api = {
  status: () => request<StatusResponse>("GET", "/api/status"),

  songs: () => request<SongSummary[]>("GET", "/api/songs"),
  song: (id: string) => request<Song>("GET", `/api/songs/${id}`),
  createSong: (input: SongInput) => request<Song>("POST", "/api/songs", input),
  updateSong: (id: string, input: Partial<SongInput>) =>
    request<Song>("PATCH", `/api/songs/${id}`, input),
  deleteSong: (id: string) => request<void>("DELETE", `/api/songs/${id}`),
  importSongs: (text: string) =>
    request<ImportSongsResponse>("POST", "/api/songs/import", { text }),
  syncPlaylist: () => request<SyncResponse>("POST", "/api/playlist/sync"),
  fetchLyrics: (opts: { songIds?: string[]; force?: boolean } = {}) =>
    request<{ jobId: string }>("POST", "/api/lyrics/fetch", opts),

  questions: (filter: QuestionFilter = {}) => {
    const qs = new URLSearchParams(
      Object.entries(filter).filter((e): e is [string, string] => !!e[1]),
    ).toString();
    return request<Question[]>("GET", `/api/questions${qs ? `?${qs}` : ""}`);
  },
  createQuestion: (input: QuestionInput) => request<Question>("POST", "/api/questions", input),
  updateQuestion: (id: string, input: QuestionInput) =>
    request<Question>("PUT", `/api/questions/${id}`, input),
  setPublished: (id: string, published: boolean) =>
    request<Question>("PATCH", `/api/questions/${id}`, { published }),
  deleteQuestion: (id: string) => request<void>("DELETE", `/api/questions/${id}`),
  bulk: (ids: string[], action: "publish" | "unpublish" | "delete") =>
    request<{ affected: number }>("POST", "/api/questions/bulk", { ids, action }),

  generate: (params: GenerateParams) => request<{ jobId: string }>("POST", "/api/generate", params),
  job: (id: string) => request<JobView>("GET", `/api/jobs/${id}`),
  cancelJob: (id: string) => request<JobView>("POST", `/api/jobs/${id}/cancel`),

  importFull: (data: FullExport | unknown) =>
    request<{ songs: number; questions: number; backup: string }>("POST", "/api/import/full", data),

  /** Descarga un archivo de exportación (muestra el error del servidor si falla). */
  async download(url: string, fallbackName: string): Promise<void> {
    const res = await fetch(url);
    if (!res.ok) throw await toApiError(res);
    const name =
      /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? fallbackName;
    const blobUrl = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = name;
    a.click();
    URL.revokeObjectURL(blobUrl);
  },
};

export function errorText(err: unknown): string {
  if (err instanceof ApiError) {
    return [err.message, ...err.messages].join("\n");
  }
  return err instanceof Error ? err.message : String(err);
}
