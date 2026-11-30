import fs from "node:fs/promises";
import path from "node:path";
import { DatabaseSchema, emptyDatabase, type Database } from "@quiz/shared";

const DB_FILE = "db.json";
const BACKUP_DIR = "backups";
const MAX_BACKUPS = 20;

/**
 * Base de datos en un único archivo JSON. Es la única pieza que toca el disco.
 *
 * - Lecturas: `snapshot` devuelve el estado en memoria (no mutarlo).
 * - Escrituras: `update(fn)` aplica `fn` sobre una copia, valida el resultado,
 *   lo escribe de forma atómica (archivo temporal + rename) y lo publica.
 *   Las escrituras se serializan en una cola.
 */
export class Repository {
  private db: Database;
  private queue: Promise<unknown> = Promise.resolve();

  private constructor(
    readonly dataDir: string,
    initial: Database,
  ) {
    this.db = initial;
  }

  static async open(dataDir: string, playlistUrl: string): Promise<Repository> {
    await fs.mkdir(dataDir, { recursive: true });
    const file = path.join(dataDir, DB_FILE);
    let db: Database;
    try {
      const raw = await fs.readFile(file, "utf8");
      db = DatabaseSchema.parse(JSON.parse(raw));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        throw new Error(`No se pudo leer ${file}: ${(err as Error).message}`, { cause: err });
      }
      db = emptyDatabase(playlistUrl);
      await writeAtomic(file, db);
    }
    return new Repository(dataDir, db);
  }

  get snapshot(): Database {
    return this.db;
  }

  get file(): string {
    return path.join(this.dataDir, DB_FILE);
  }

  update<T>(fn: (draft: Database) => T): Promise<T> {
    const run = async () => {
      const draft = structuredClone(this.db);
      const result = fn(draft);
      const validated = DatabaseSchema.parse(draft);
      await writeAtomic(this.file, validated);
      this.db = validated;
      return result;
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** Guarda una copia de la base actual en `backups/` y conserva las más recientes. */
  async backup(reason: string): Promise<string> {
    const dir = path.join(this.dataDir, BACKUP_DIR);
    await fs.mkdir(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const file = path.join(dir, `db-${stamp}-${reason.replace(/[^a-z0-9-]/gi, "")}.json`);
    await fs.writeFile(file, JSON.stringify(this.db, null, 2), "utf8");

    const files = (await fs.readdir(dir)).filter((f) => f.startsWith("db-") && f.endsWith(".json"));
    files.sort();
    for (const old of files.slice(0, Math.max(0, files.length - MAX_BACKUPS))) {
      await fs.rm(path.join(dir, old), { force: true });
    }
    return file;
  }
}

async function writeAtomic(file: string, db: Database): Promise<void> {
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(db, null, 2) + "\n", "utf8");
  await fs.rename(tmp, file);
}
