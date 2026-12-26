import { createHash, randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const configPath = path.join(os.homedir(), ".football-science", "video-folder.json");
export const digest = value => createHash("sha256").update(value).digest("hex");
const mediaTypes = new Map([
  [".mp4", "video/mp4"], [".m4v", "video/x-m4v"], [".mov", "video/quicktime"], [".webm", "video/webm"],
]);
const identity = stat => String(stat.dev) + ":" + String(stat.ino);

export async function readFolder(file = configPath) {
  const info = await fs.lstat(file);
  if (!info.isFile() || info.uid !== process.getuid() || (info.mode & 0o077)) throw Error("Private configuration required.");
  const folder = JSON.parse(await fs.readFile(file, "utf8"));
  if (!/^[0-9a-f]{64}$/.test(folder.device) || !path.isAbsolute(folder.path) || !folder.identity) throw Error("Invalid folder.");
  return folder;
}

// Only the local operator can choose the folder and pin the account fingerprint.
export async function configureFolder(action, value, file = configPath) {
  let folder;
  if (action === "add") {
    const root = await fs.realpath(value);
    const stat = await fs.stat(root, { bigint: true });
    if (!stat.isDirectory() || path.dirname(root) === root || root === os.homedir()) throw Error("Choose a video folder.");
    folder = { path: root, identity: identity(stat), device: randomBytes(32).toString("hex"), owner: "" };
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    await fs.writeFile(file, JSON.stringify(folder), { mode: 0o600, flag: "wx" });
    return;
  }
  folder = await readFolder(file);
  if (action === "forget") return fs.unlink(file);
  if (action !== "approve" || folder.owner || !/^[a-f0-9]{32}$/.test(value)) throw Error("Check the account fingerprint.");
  const temp = file + "." + randomBytes(8).toString("hex");
  await fs.writeFile(temp, JSON.stringify({ ...folder, owner: value }), { flag: "wx", mode: 0o600 });
  await fs.rename(temp, file);
}

async function resolveRoot(folder) {
  const matches = async candidate => {
    const stat = await fs.lstat(candidate, { bigint: true }).catch(() => null);
    return stat?.isDirectory() && identity(stat) === folder.identity && await fs.realpath(candidate) === candidate;
  };
  if (await matches(folder.path)) return folder.path;
  // A rename on the same desktop keeps the directory identity. Never follow
  // a replacement at the old path or descend into unrelated sibling folders.
  const parent = path.dirname(folder.path);
  for (const entry of await fs.readdir(parent, { withFileTypes: true })) {
    const candidate = path.join(parent, entry.name);
    if (entry.isDirectory() && await matches(candidate)) return candidate;
  }
  throw Error("Folder unavailable.");
}

function matchesVideo(name, stat, type, identifier) {
  const display = name.replace(/[\\/]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 180);
  // Same File fields as localVideoIdentifierForFile; never use the date or name alone.
  const modified = Number(stat.mtimeNs / 1000000n);
  const names = new Set([display, display.normalize("NFC"), display.normalize("NFD")]);
  for (const text of names) {
    for (const mime of [type, ""]) {
      if ("local-video-" + digest([text, stat.size, modified, mime].join("|")).slice(0, 40) === identifier) return true;
    }
  }
  return false;
}

export function fileStamp(stat) {
  return [identity(stat), stat.size, stat.mtimeNs, stat.ctimeNs].join(":");
}

export async function locateVideo(folder, identifier) {
  const root = await resolveRoot(folder);
  let budget = 4096;
  let found = null;
  async function visit(directory, depth) {
    if (await fs.realpath(directory) !== directory) throw Error("Folder changed.");
    for await (const entry of await fs.opendir(directory)) {
      if (--budget < 0) throw Error("Folder too large.");
      if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
      const file = path.join(directory, entry.name);
      if (entry.isDirectory() && depth < 3) await visit(file, depth + 1);
      const type = mediaTypes.get(path.extname(entry.name).toLowerCase());
      if (!type || !entry.isFile()) continue;
      const stat = await fs.lstat(file, { bigint: true });
      if (!stat.isFile() || !matchesVideo(entry.name, stat, type, identifier)) continue;
      if (found || await fs.realpath(file) !== file) throw Error("Ambiguous video.");
      found = { file, type, stamp: fileStamp(stat), size: Number(stat.size) };
    }
  }
  await visit(root, 0);
  return found;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await configureFolder(process.argv[2], process.argv[3]);
  console.log("Local video folder configuration updated.");
}
