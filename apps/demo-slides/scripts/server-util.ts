import { createReadStream, existsSync, statSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import type { AddressInfo } from "node:net";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".map": "application/json; charset=utf-8",
  ".pdf": "application/pdf",
};

export type StaticServerOptions = {
  rootDir: string;
  /** Optional prefix aliases mapped to directories (e.g. "/reveal/" -> node_modules/reveal.js). */
  aliases?: Record<string, string>;
  host?: string;
  port?: number;
};

function safeResolve(baseDir: string, relativeUrlPath: string): string | null {
  const cleaned = decodeURIComponent(relativeUrlPath).replace(/^\/+/, "");
  const resolved = path.resolve(baseDir, cleaned);
  const baseWithSep = baseDir.endsWith(path.sep) ? baseDir : `${baseDir}${path.sep}`;
  if (resolved !== baseDir && !resolved.startsWith(baseWithSep)) return null;
  return resolved;
}

export async function startStaticServer(options: StaticServerOptions): Promise<{
  server: http.Server;
  url: string;
  port: number;
  close: () => Promise<void>;
}> {
  const rootDir = path.resolve(options.rootDir);
  const aliases = Object.entries(options.aliases ?? {}).map(([prefix, dir]) => [
    prefix.endsWith("/") ? prefix : `${prefix}/`,
    path.resolve(dir),
  ] as const);

  const server = http.createServer((req, res) => {
    const rawUrl = req.url ?? "/";
    const pathname = rawUrl.split("?")[0] || "/";
    let targetPath: string | null = null;

    for (const [prefix, aliasDir] of aliases) {
      if (pathname.startsWith(prefix)) {
        targetPath = safeResolve(aliasDir, pathname.slice(prefix.length));
        break;
      }
    }
    if (!targetPath) {
      const rel = pathname === "/" ? "index.html" : pathname;
      targetPath = safeResolve(rootDir, rel);
    }

    if (!targetPath || !existsSync(targetPath)) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }

    let finalPath = targetPath;
    if (statSync(finalPath).isDirectory()) {
      finalPath = path.join(finalPath, "index.html");
      if (!existsSync(finalPath)) {
        res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
        res.end("Not found");
        return;
      }
    }

    const ext = path.extname(finalPath).toLowerCase();
    res.writeHead(200, {
      "content-type": MIME[ext] ?? "application/octet-stream",
      "cache-control": "no-store",
    });
    createReadStream(finalPath).pipe(res);
  });

  const host = options.host ?? "127.0.0.1";
  const port = options.port ?? 0;

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => resolve());
  });

  const addr = server.address() as AddressInfo;
  const close = () =>
    new Promise<void>((resolve, reject) => {
      server.close(err => (err ? reject(err) : resolve()));
    });

  return { server, url: `http://${host}:${addr.port}`, port: addr.port, close };
}
