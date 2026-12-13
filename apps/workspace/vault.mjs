import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ProviderError } from "./provider-errors.mjs";

// Only a random wrapping key passes over the private stdin/stdout pipes.
// No credentials in command arguments, the shell, environment or stderr.
function keychain(host, create) {
  const service = "com.thinkspace.providers";
  const options = { encoding: "utf8", timeout: 30_000, env: {} };
  if (create) {
    const key = randomBytes(32).toString("hex");
    const input = "add-generic-password -s " + service + " -a " + host + " -w " + key + "\n";
    const added = spawnSync("/usr/bin/security", ["-i"], { ...options, input });
    if (added.status !== 0) throw new ProviderError("storage");
  }
  const found = spawnSync(
    "/usr/bin/security",
    ["find-generic-password", "-s", service, "-a", host, "-w"],
    options,
  );
  if (found.status !== 0 || !/^[a-f0-9]{64}$/.test(found.stdout.trim())) throw new ProviderError("storage");
  return Buffer.from(found.stdout.trim(), "hex");
}

function privatePath(path, directory = false) {
  const stat = lstatSync(path);
  if (stat.uid !== process.getuid() || stat.mode & 0o077 || !(directory ? stat.isDirectory() : stat.isFile()))
    throw new ProviderError("storage");
}

export function openVault(
  dir = join(homedir(), ".thinkspace", "providers"),
  wrappingKey = process.platform === "darwin" ? keychain : null,
) {
  let lock;
  try {
    mkdirSync(dir, { mode: 0o700, recursive: true });
    privatePath(dir, true);
    // Process-lifetime exclusive lock. SQLite never sees provider credentials.
    lock = new DatabaseSync(join(dir, "owner.sqlite"));
    lock.exec("BEGIN EXCLUSIVE");
    const path = join(dir, "accounts.json");
    const write = (value) => {
      const temp = join(dir, randomUUID() + ".tmp");
      const directory = openSync(dir, "r");
      try {
        writeFileSync(temp, JSON.stringify(value), { flag: "wx", mode: 0o600, flush: true });
        renameSync(temp, path);
        // The recovery record's directory entry must be committed before
        // sending a rotating token to the issuer.
        fsyncSync(directory);
      } catch (e) {
        try {
          unlinkSync(temp);
        } catch {
          // The rename may already have completed.
        }
        throw e;
      } finally {
        closeSync(directory);
      }
    };
    if (!existsSync(path)) write({ host: "urn:uuid:" + randomUUID() });
    privatePath(path);
    const stored = JSON.parse(readFileSync(path, "utf8"));
    const { host } = stored;
    if (!/^urn:uuid:[a-f0-9-]{36}$/.test(host)) throw new ProviderError("storage");
    let key,
      state = { accounts: [], active: null };
    if (stored.ciphertext) {
      key = wrappingKey(host, false);
      const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(stored.iv, "base64"));
      decipher.setAuthTag(Buffer.from(stored.tag, "base64"));
      state = JSON.parse(Buffer.concat([decipher.update(stored.ciphertext, "base64"), decipher.final()]));
    } else if (stored.state) {
      if (wrappingKey) throw new ProviderError("storage");
      state = stored.state;
    }
    return {
      host,
      get state() {
        return state;
      },
      save(next) {
        try {
          if (!wrappingKey) {
            write({ host, state: next });
            state = next;
            return;
          }
          key ??= wrappingKey(host, true);
          const iv = randomBytes(12);
          const cipher = createCipheriv("aes-256-gcm", key, iv);
          const bytes = Buffer.concat([cipher.update(JSON.stringify(next)), cipher.final()]);
          write({
            host,
            ciphertext: bytes.toString("base64"),
            iv: iv.toString("base64"),
            tag: cipher.getAuthTag().toString("base64"),
          });
          state = next;
        } catch {
          throw new ProviderError("storage");
        }
      },
      close() {
        key?.fill(0);
        lock.close();
      },
    };
  } catch {
    lock?.close();
    throw new ProviderError("storage");
  }
}
