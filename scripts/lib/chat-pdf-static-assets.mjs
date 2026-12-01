import { cp, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { CHAT_PDF_ASSET_BASE, CHAT_PDF_ASSET_VERSION } from "../../src/modules/chat/chat-pdf-assets.mjs";

const require = createRequire(import.meta.url);
const packageFiles = new Map([
  ["pdf.min.mjs", "legacy/build/pdf.min.mjs"],
  ["pdf.worker.min.mjs", "legacy/build/pdf.worker.min.mjs"],
  ["LICENSE", "LICENSE"],
]);
const packageDirectories = new Set(["cmaps", "standard_fonts", "wasm", "iccs"]);

function getPackageRoot() {
  const manifest = require.resolve("pdfjs-dist/package.json");
  if (require(manifest).version !== CHAT_PDF_ASSET_VERSION) {
    throw new Error(`Expected pdfjs-dist ${CHAT_PDF_ASSET_VERSION} for the Chat PDF viewer.`);
  }
  return dirname(manifest);
}

export async function copyChatPdfAssets(outputDirectory) {
  const packageRoot = getPackageRoot();
  const destination = join(outputDirectory, CHAT_PDF_ASSET_BASE.slice(1));
  await mkdir(destination, { recursive: true });
  for (const [name, source] of packageFiles) {
    await cp(join(packageRoot, source), join(destination, name));
  }
  for (const directory of packageDirectories) {
    await cp(join(packageRoot, directory), join(destination, directory), { recursive: true });
  }
}

export function resolveChatPdfPackageAsset(pathname) {
  const [name, child, ...rest] = pathname.slice(CHAT_PDF_ASSET_BASE.length).split("/");
  if (child === undefined && packageFiles.has(name)) {
    return join(getPackageRoot(), packageFiles.get(name));
  }
  if (rest.length || !packageDirectories.has(name) || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(child || "")) {
    return null;
  }
  return join(getPackageRoot(), name, child);
}
