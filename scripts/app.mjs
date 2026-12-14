import { spawn } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

function newEnough(version) {
  const [major, minor] = version.split(".").map(Number);
  return major > 22 || (major === 22 && minor >= 12);
}

function compareVersions(left, right) {
  const a = left.split(".").map(Number);
  const b = right.split(".").map(Number);
  for (let index = 0; index < 3; index += 1) {
    const gap = (a[index] ?? 0) - (b[index] ?? 0);
    if (gap !== 0) return gap;
  }
  return 0;
}

function node22() {
  const root = join(process.env.NVM_DIR ?? join(homedir(), ".nvm"), "versions", "node");
  if (!existsSync(root)) return null;
  const installed = readdirSync(root)
    .filter((name) => name.startsWith("v") && newEnough(name.slice(1)))
    .sort((left, right) => compareVersions(left.slice(1), right.slice(1)));
  const latest = installed.at(-1);
  if (!latest) return null;
  const executable = join(root, latest, "bin", "node");
  return existsSync(executable) ? executable : null;
}

function loadEnv(file) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(trimmed);
    if (!match || process.env[match[1]] !== undefined) continue;
    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[match[1]] = value;
  }
}

if (!newEnough(process.versions.node)) {
  const executable = node22();
  if (!executable) {
    console.error(`Node.js 22.12 or newer is required. This shell is running ${process.versions.node}.`);
    process.exit(1);
  }
  const child = spawn(executable, [fileURLToPath(import.meta.url)], {
    stdio: "inherit",
    env: {
      ...process.env,
      PATH: `${join(executable, "..")}${delimiter}${process.env.PATH ?? ""}`,
    },
  });
  process.on("SIGINT", () => child.kill("SIGINT"));
  process.on("SIGTERM", () => child.kill("SIGTERM"));
  await new Promise((resolve) => {
    child.on("exit", (code) => {
      process.exitCode = code ?? 1;
      resolve();
    });
  });
  process.exit(process.exitCode);
}

loadEnv(".env.local");

const children = [];
let stopping = false;

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: "inherit" });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} ${args.join(" ")} exited with ${code}`));
    });
  });
}

function prefix(child, name) {
  const pending = new Map([[process.stdout, ""], [process.stderr, ""]]);
  const forward = (stream, chunk) => {
    const text = pending.get(stream) + chunk.toString();
    const lines = text.split("\n");
    pending.set(stream, lines.pop() ?? "");
    for (const line of lines) stream.write(`[${name}] ${line}\n`);
  };
  child.stdout.on("data", (chunk) => forward(process.stdout, chunk));
  child.stderr.on("data", (chunk) => forward(process.stderr, chunk));
  child.on("exit", () => {
    for (const [stream, rest] of pending) {
      if (rest) stream.write(`[${name}] ${rest}\n`);
    }
  });
}

function start(command, args, name) {
  const child = spawn(command, args, { stdio: ["inherit", "pipe", "pipe"] });
  prefix(child, name);
  children.push(child);
  child.on("error", (error) => {
    console.error(`[${name}] ${error.message}`);
    shutdown("SIGTERM", 1);
  });
  child.on("exit", (code, signal) => {
    if (stopping) return;
    console.error(`[${name}] stopped (${signal ?? code})`);
    shutdown("SIGTERM", code ?? 1);
  });
}

function shutdown(signal, code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill(signal);
}

process.on("SIGINT", () => shutdown("SIGINT", 0));
process.on("SIGTERM", () => shutdown("SIGTERM", 0));

try {
  await run("docker", ["compose", "up", "-d", "--wait", "db"]);
  await run(process.execPath, ["scripts/db.mjs", "migrate"]);
  await run(process.execPath, ["scripts/db.mjs", "seed-interview"]);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

start(process.execPath, ["node_modules/next/dist/bin/next", "dev"], "web");
start(process.execPath, ["--experimental-strip-types", "worker/index.mts"], "worker");
console.log("Site and library worker are starting. Ctrl+C stops both. The database stays up.");

await new Promise((resolve) => {
  const finished = () => {
    if (children.every((child) => child.exitCode !== null || child.signalCode !== null)) resolve();
  };
  for (const child of children) child.on("exit", finished);
});
