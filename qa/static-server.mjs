import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveChatPdfPackageAsset } from "../scripts/lib/chat-pdf-static-assets.mjs";
import { CHAT_PDF_ASSET_BASE } from "../src/modules/chat/chat-pdf-assets.mjs";
import {
  createQaServerIdentity,
  isQaServerReadyPath,
  isQaServerReadyRequest,
} from "./qa-server-identity.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const args = new Map(
  process.argv.slice(2).reduce((pairs, item, index, source) => {
    if (item.startsWith("--")) {
      pairs.push([item.slice(2), source[index + 1]]);
    }
    return pairs;
  }, [])
);
const port = Number(args.get("port") || process.env.QA_PORT || 4173);
const host = "127.0.0.1";
const qaServerIdentity = createQaServerIdentity(rootDir);

const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".cjs": "text/javascript; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".mp4": "video/mp4",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
  ".webp": "image/webp",
};

function sendText(res, statusCode, text, contentType = "text/plain; charset=utf-8") {
  res.writeHead(statusCode, {
    "Content-Type": contentType,
    "Cache-Control": "no-store",
  });
  res.end(text);
}

function sendJson(res, statusCode, payload) {
  sendText(res, statusCode, JSON.stringify(payload), "application/json; charset=utf-8");
}

function handleMockApi(req, res) {
  const parsedUrl = new URL(req.url || "/", `http://${host}:${port}`);
  if (parsedUrl.pathname === "/api/leaderboard") {
    if (String(req.method || "GET").toUpperCase() !== "GET") {
      sendJson(res, 405, { ok: false, reason: "Leaderboard writes are not supported by the QA static server." });
      return true;
    }

    const month = parsedUrl.searchParams.get("month") || "";
    const teamId = parsedUrl.searchParams.get("teamId") || "";
    if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) {
      sendJson(res, 400, { ok: false, reason: "month must use YYYY-MM format." });
      return true;
    }
    if (teamId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(teamId)) {
      sendJson(res, 400, { ok: false, reason: "teamId must be a valid UUID when provided." });
      return true;
    }

    sendJson(res, 200, {
      ok: true,
      schema: "footballscience-leaderboard-v1",
      month,
      competition: null,
      summary: { participantCount: 0, scoredPlayerCount: 0, totalPoints: 0, eventCount: 0, leaderGap: 0 },
      roster: [],
      standings: [],
      events: [],
    });
    return true;
  }

  if (parsedUrl.pathname === "/api/idp") {
    const action = parsedUrl.searchParams.get("action") || "dashboard";
    if (action === "dashboard") {
      sendJson(res, 200, {
        ok: true,
        dashboard: {
          activePlans: 0,
          dueReviews: 0,
          developmentClips: 0,
          focusAreas: [],
        },
      });
      return true;
    }

    if (action === "player") {
      sendJson(res, 200, {
        ok: true,
        player: {
          id: parsedUrl.searchParams.get("playerId") || "",
          plan: null,
          notes: [],
          reviews: [],
        },
      });
      return true;
    }

    sendJson(res, 200, { ok: true, result: null });
    return true;
  }

  return false;
}

function resolveRequestPath(url = "/") {
  const parsedUrl = new URL(url, `http://${host}:${port}`);
  const pathname = decodeURIComponent(parsedUrl.pathname);
  if (pathname.startsWith(CHAT_PDF_ASSET_BASE)) {
    return resolveChatPdfPackageAsset(pathname);
  }
  const relativePath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const filePath = path.resolve(rootDir, relativePath);

  if (!filePath.startsWith(rootDir + path.sep) && filePath !== rootDir) {
    return null;
  }

  return filePath;
}

async function handleRequest(req, res) {
  const parsedUrl = new URL(req.url || "/", `http://${host}:${port}`);
  if (isQaServerReadyPath(parsedUrl.pathname, rootDir)) {
    sendJson(res, 200, { ok: true, identity: qaServerIdentity });
    return;
  }
  if (isQaServerReadyRequest(parsedUrl.pathname)) {
    sendJson(res, 409, { ok: false, reason: "QA server belongs to a different worktree." });
    return;
  }

  if (req.url?.startsWith("/api/")) {
    if (handleMockApi(req, res)) {
      return;
    }

    sendJson(res, 404, { ok: false, reason: "API routes are not served by QA static server." });
    return;
  }

  const filePath = resolveRequestPath(req.url);
  if (!filePath) {
    sendText(res, 403, "Forbidden");
    return;
  }

  try {
    const fileStat = await stat(filePath);
    if (!fileStat.isFile()) {
      sendText(res, 404, "Not found");
      return;
    }

    res.writeHead(200, {
      "Content-Type": contentTypes[path.extname(filePath)] || "application/octet-stream",
      "Content-Length": fileStat.size,
      "Cache-Control": "no-store",
    });
    const stream = createReadStream(filePath);
    stream.on("error", () => {
      if (!res.destroyed) {
        res.destroy();
      }
    });
    res.on("close", () => {
      stream.destroy();
    });
    stream.pipe(res);
  } catch {
    sendText(res, 404, "Not found");
  }
}

const server = createServer((req, res) => {
  handleRequest(req, res).catch((error) => {
    process.stderr.write(`QA static server request failed: ${error?.message || error}\n`);
    if (!res.headersSent && !res.destroyed) {
      sendText(res, 500, "Internal server error");
      return;
    }
    if (!res.destroyed) res.destroy();
  });
});

server.on("clientError", (_error, socket) => {
  socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
});

server.listen(port, host, () => {
  process.stdout.write(`Football Science QA server running at http://${host}:${port}\n`);
});
