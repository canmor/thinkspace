import http from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { resolve, dirname, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import { isDeepStrictEqual as equal } from "node:util";
import { providers } from "./providers.mjs";
import { openVault } from "./vault.mjs";
import { openStore } from "./store.mjs";
import { workspace } from "./domain.mjs";
import { generate } from "./generate.mjs";
import { requestOperations } from "./requests.mjs";
import { upgrade } from "./topics.mjs";

export async function serve({ path, port = 4178, provider, accounts }) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  if (provider && accounts) throw Error("Choose one provider boundary");
  if (!provider) accounts ??= providers(openVault());
  const store = openStore(path);
  const requests = requestOperations(store, provider || accounts);
  requests.recover();
  const root = fileURLToPath(
    new URL("../genui-lab/dist-workspace/", import.meta.url),
  );
  const server = http.createServer(async (req, res) => {
    try {
      const origin = "http://127.0.0.1:" + server.address().port;
      if (req.headers.host !== new URL(origin).host)
        throw Error("Invalid host");
      const route = new URL(req.url, origin).pathname;
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Referrer-Policy", "same-origin");
      if (route === "/auth/callback" && req.method === "GET" && accounts) {
        let success = false;
        try {
          await accounts.callback(new URL(req.url, origin).searchParams);
          success = true;
        } catch { /* Show a local, fixed message. Never echo callback data. */ }
        res.writeHead(303, { Location: success ? "/auth/finished" : "/auth/stopped" });
        return res.end();
      }
      if (route === "/auth/finished" || route === "/auth/stopped") {
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        return res.end((route === "/auth/finished" ? "Signed in." : "Authorization stopped.") +
          " Return to Model settings in Thinkspace. You can close this tab.");
      }
      if (route === "/api") {
        if (
          req.method !== "POST" ||
          req.headers.origin !== origin ||
          req.headers["content-type"] !== "application/json"
        )
          throw Error("Invalid request origin or type");
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 8 * 1024 * 1024)
            throw Error("Workspace request too large");
          chunks.push(chunk);
        }
        const input = JSON.parse(Buffer.concat(chunks)),
          { op, id, revision } = input;
        let result;
        if (op === "settings") result = accounts ? accounts.view() : { controlled: true };
        else if (op === "account" && accounts) result = await accounts.action(input, origin);
        else if (op === "list") result = input.settings
          ? { rows: store.list(), settings: accounts ? accounts.view() : { controlled: true } }
          : store.list();
        else if (op === "create") {
          const value = upgrade(workspace(input.name));
          // The client can look up a lost INSERT receipt by this UUID. The
          // primary key still rejects duplicate inserts and never overwrites.
          if (id !== undefined) {
            if (typeof id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))
              throw Error("Invalid workspace creation ID");
            value.id = id;
          }
          if (typeof input.first === "string" && input.first.trim()) {
            const target = { kind: "conversation", id: value.conversations[0].id };
            value.drafts["conversation:" + target.id] = {
              target, revision: crypto.randomUUID(), text: input.first, attachments: [],
            };
          }
          result = { revision: store.save(value, 0), value };
        } else if (op === "read") result = requests.read(id);
        else if (op === "accept") result = await requests.accept(input);
        else if (op === "run") result = requests.run(input);
        else if (op === "result" && input.stream && accounts) {
          res.setHeader("Content-Type", "application/x-ndjson");
          let last = 0;
          const generation = await requests.result(input, text => {
            if (res.destroyed || res.writableNeedDrain || Date.now() - last < 70) return;
            last = Date.now();
            res.write(JSON.stringify({ text }) + "\n");
          });
          return res.end(JSON.stringify({ generation }) + "\n");
        }
        else if (op === "result") result = await requests.result(input);
        else if (op === "finish") result = await requests.finish(input);
        else if (op === "save") {
          if (revision === 0) throw Error("Use create to open a new workspace");
          const stored = store.read(input.value.id);
          if (stored.revision !== revision) throw Error("Workspace changed. Reopen the latest revision.");
          const before = stored.value;
          if (before.schema === 2 && (input.value.schema !== 2 ||
              !equal(before.requests, input.value.requests) ||
              !equal(before.generations, input.value.generations) ||
              before.conversations.some(c => !equal(c.messages,
                input.value.conversations?.find(n => n.id === c.id)?.messages))))
            throw Error("Published messages, inputs and attempts can only change through request operations");
          result = { revision: store.save(input.value, revision) };
        }
        else if (op === "generate" && provider) {
          const current = store.read(id);
          if (current.value.schema !== 1) throw Error("Use a saved draft to submit");
          if (current.revision !== revision) throw Error("Workspace changed");
          const node = current.value.conversations.find(
            (c) => c.id === input.node,
          );
          if (!node) throw Error("Conversation unavailable");
          result = await generate(
            current.value,
            node,
            input.instruction,
            provider,
            { context: input.context, refinement: input.refinement },
          );
        } else throw Error("Unknown operation");
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(result));
        return;
      }
      const file = resolve(root, "." + (route === "/" ? "/index.html" : route));
      if (!file.startsWith(resolve(root) + sep)) throw Error("Invalid asset");
      const type = extname(file),
        asset = await readFile(file);
      res.setHeader(
        "Content-Type",
        {
          ".js": "text/javascript",
          ".css": "text/css",
          ".html": "text/html",
          ".woff2": "font/woff2",
        }[type] || "application/octet-stream",
      );
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'none'; script-src 'self'; worker-src 'self'; connect-src " +
          (type === ".html" ? "'self'" : "'none'") +
          "; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
      );
      res.end(asset);
    } catch (e) {
      if (res.headersSent) return res.end();
      res.statusCode = 400;
      res.end(JSON.stringify({ error: e instanceof SyntaxError ? "Invalid request" : e.message }));
    }
  });
  function release() {
    accounts?.close();
    store.close();
  }
  try {
    await new Promise((ok, fail) => {
      server.once("error", fail);
      server.listen(port, "127.0.0.1", ok);
    });
  } catch (e) {
    release();
    throw e;
  }
  server.on("close", release);
  return server;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = await serve({
    path:
      process.env.THINKSPACE_DB ||
      resolve(homedir(), ".thinkspace/workspaces.sqlite"),
  });
  console.log("Thinkspace http://127.0.0.1:" + server.address().port);
}
