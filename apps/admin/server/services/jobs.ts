import { randomUUID } from "node:crypto";
import { HttpError } from "../errors";

export type JobKind = "lyrics" | "generate";
export type JobStatus = "running" | "done" | "failed" | "cancelled";

export interface JobError {
  songId: string;
  songTitle: string;
  message: string;
}

/** Estado público de un job (lo que consulta la UI). */
export interface JobView {
  id: string;
  kind: JobKind;
  status: JobStatus;
  total: number;
  completed: number;
  /** generate: preguntas creadas · lyrics: letras encontradas. */
  created: number;
  /** generate: preguntas descartadas por el validador · lyrics: no encontradas. */
  discarded: number;
  errors: JobError[];
  startedAt: string;
  finishedAt?: string;
}

export interface JobContext {
  readonly cancelled: boolean;
  addCreated(n: number): void;
  addDiscarded(n: number): void;
  addError(error: JobError): void;
}

interface Job {
  view: JobView;
  cancelRequested: boolean;
}

/**
 * Ejecuta trabajos largos en memoria, uno a la vez, procesando elementos con
 * concurrencia limitada. La UI consulta el progreso con `get(id)`.
 */
export class JobManager {
  private readonly jobs = new Map<string, Job>();
  private runningId: string | null = null;

  get running(): JobView | null {
    return this.runningId ? (this.jobs.get(this.runningId)?.view ?? null) : null;
  }

  get(id: string): JobView | undefined {
    const job = this.jobs.get(id);
    return job ? structuredClone(job.view) : undefined;
  }

  cancel(id: string): JobView | undefined {
    const job = this.jobs.get(id);
    if (job && job.view.status === "running") job.cancelRequested = true;
    return this.get(id);
  }

  /**
   * Arranca un job sobre `items`. `handle` procesa un elemento; si lanza, el
   * error se registra y el job continúa con los demás.
   */
  start<T extends { id: string; title: string }>(
    kind: JobKind,
    items: T[],
    concurrency: number,
    handle: (item: T, ctx: JobContext) => Promise<void>,
  ): JobView {
    if (this.runningId) {
      throw new HttpError(409, "job_running", "Ya hay un proceso en curso; espera a que termine.");
    }
    const job: Job = {
      cancelRequested: false,
      view: {
        id: randomUUID(),
        kind,
        status: "running",
        total: items.length,
        completed: 0,
        created: 0,
        discarded: 0,
        errors: [],
        startedAt: new Date().toISOString(),
      },
    };
    this.jobs.set(job.view.id, job);
    this.runningId = job.view.id;

    const ctx: JobContext = {
      get cancelled() {
        return job.cancelRequested;
      },
      addCreated: (n) => void (job.view.created += n),
      addDiscarded: (n) => void (job.view.discarded += n),
      addError: (e) => void job.view.errors.push(e),
    };

    const queue = [...items];
    const worker = async () => {
      for (let item = queue.shift(); item && !job.cancelRequested; item = queue.shift()) {
        try {
          await handle(item, ctx);
        } catch (err) {
          ctx.addError({ songId: item.id, songTitle: item.title, message: (err as Error).message });
        }
        job.view.completed++;
      }
    };

    void Promise.all(
      Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, worker),
    )
      .then(() => {
        job.view.status = job.cancelRequested
          ? "cancelled"
          : items.length > 0 && job.view.errors.length === items.length
            ? "failed"
            : "done";
      })
      .catch(() => {
        job.view.status = "failed";
      })
      .finally(() => {
        job.view.finishedAt = new Date().toISOString();
        this.runningId = null;
      });

    return structuredClone(job.view);
  }

  /** Espera a que termine el job (útil en pruebas). */
  async waitFor(id: string, timeoutMs = 5000): Promise<JobView> {
    const start = Date.now();
    for (;;) {
      const view = this.get(id);
      if (!view) throw new Error(`Job ${id} no existe`);
      if (view.status !== "running") return view;
      if (Date.now() - start > timeoutMs) throw new Error("Tiempo de espera agotado");
      await new Promise((r) => setTimeout(r, 10));
    }
  }
}
