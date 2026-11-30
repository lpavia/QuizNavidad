import os from "node:os";
import { buildApp } from "./app";
import { loadConfig, loadEnvFile } from "./config";
import { Repository } from "./db/repository";

loadEnvFile();
const config = loadConfig();
const repo = await Repository.open(config.dataDir, config.playlistUrl);
const app = await buildApp({ config, repo, logger: true });

/**
 * "::" escucha en todas las interfaces IPv6 y, en sistemas dual-stack, también
 * en todas las IPv4. Si el sistema no tiene IPv6, se cae a "0.0.0.0".
 */
async function listen(): Promise<string> {
  try {
    await app.listen({ host: config.host, port: config.port });
    return config.host;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (config.host === "::" && (code === "EAFNOSUPPORT" || code === "EADDRNOTAVAIL")) {
      app.log.warn("IPv6 no disponible; escuchando solo en IPv4 (0.0.0.0).");
      await app.listen({ host: "0.0.0.0", port: config.port });
      return "0.0.0.0";
    }
    throw err;
  }
}

/** URLs por las que se puede abrir Admin desde otras máquinas. */
function reachableUrls(host: string, port: number): string[] {
  if (host !== "::" && host !== "0.0.0.0") return [`http://${host}:${port}`];
  const urls = [`http://localhost:${port}`, `http://${os.hostname()}:${port}`];
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.internal || (host === "0.0.0.0" && a.family !== "IPv4")) continue;
      if (a.family === "IPv6" && a.address.startsWith("fe80")) continue; // link-local
      urls.push(
        a.family === "IPv6" ? `http://[${a.address}]:${port}` : `http://${a.address}:${port}`,
      );
    }
  }
  return urls;
}

const boundHost = await listen();

app.log.info(`Admin disponible en:\n  ${reachableUrls(boundHost, config.port).join("\n  ")}`);
if (boundHost === "::" || boundHost === "0.0.0.0") {
  app.log.warn(
    "Admin no tiene autenticación: cualquiera que alcance este servidor por la red puede editar y borrar preguntas. No lo expongas a internet.",
  );
}
app.log.info(`Base de datos: ${repo.file}`);
app.log.info(
  config.anthropicApiKey
    ? `Generación con ${config.claudeModel} habilitada`
    : "Sin ANTHROPIC_API_KEY: la generación automática está deshabilitada",
);
