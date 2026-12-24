import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const config = JSON.parse(read("vercel.json"));
const download = "/src/modules/season-review/voice-download.mjs";
const inference = "/src/modules/season-review/voice-transcribe.mjs";

function policy(path) {
  const rules = config.headers.filter(row => new RegExp("^" + row.source + "$").test(path))
    .flatMap(row => row.headers).filter(h => h.key === "Content-Security-Policy");
  assert.equal(rules.length, 1);
  return rules[0].value;
}

test("Only the local speech worker is allowed to compile WASM. It cannot connect to a server", () => {
  const global = policy("/");
  for (const path of ["/index.html", "/src/modules/season-review/voice.mjs", "/api/season-review", inference + ".js"]) {
    assert.equal(policy(path), global);
  }
  assert.doesNotMatch(global, /unsafe-eval|huggingface|hf\.co/);
  assert.match(policy(download), /default-src 'none'; connect-src https:\/\/huggingface.co/);
  assert.doesNotMatch(policy(download), /script-src|unsafe-eval/);
  assert.match(policy(inference), /script-src 'self' 'wasm-unsafe-eval'; connect-src 'none'; worker-src 'none'/);
  const bundle = read("assets/season-review/transformers-3.8.1/transformers.min.js");
  assert.equal(createHash("sha256").update(bundle).digest("hex"),
    "aa5002b70e789798da263f5f99c62bd3e8fcd0c119258a493c40c180648365fa");
});

test("The model loader checks consent and rejects corrupt local and remote files before any cache write", async () => {
  const calls = [];
  const invalid = () => new Response(new Uint8Array(2248));
  const cache = { match: invalid, put: () => calls.push("unexpected write") };
  const self = {};
  let receive;
  const ask = data => new Promise(resolve => { receive = resolve; self.onmessage({ data }); });
  runInNewContext(read(download.slice(1)), { self, crypto, Response, caches: { open: () => cache },
    postMessage: result => receive(result.type),
    fetch: async (url, options) => { calls.push([url, options.credentials, options.referrerPolicy]); return invalid(); },
  });
  assert.equal(await ask("check"), "permission");
  assert.deepEqual(calls, []);
  assert.equal(await ask("download"), "error");
  assert.deepEqual(calls, [[
    "https://huggingface.co/Xenova/whisper-base/resolve/64da57285918e20ea79ea5c88eed7197933abaa8/config.json",
    "omit", "no-referrer",
  ]]);
});

test("Reflection warm-up only checks pinned cached assets and never passes audio to the network", async () => {
  const calls = [], replies = [];
  const cache = { match: async () => undefined, put: () => calls.push("write") };
  const self = {};
  let complete;
  const request = data => new Promise(resolve => { complete = resolve; self.onmessage({ data }); });
  runInNewContext(read(download.slice(1)), {
    self, crypto, Response, caches: { open: () => cache },
    postMessage(data) { replies.push(data.type); complete(); },
    fetch: async (url, options) => {
      calls.push([url, options.credentials, options.referrerPolicy, options.body]);
      return new Response(new Uint8Array(2248));
    },
  });
  await request("check-reflection");
  self.onmessage({ data: { type: "download-reflection", samples: new Float32Array(8) } });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(replies, ["permission"]);
  assert.equal(calls.length, 0);
  await request("download-reflection");
  assert.deepEqual(replies, ["permission", "error"]);
  assert.deepEqual(calls, [[
    "https://huggingface.co/Xenova/whisper-tiny/resolve/5332fcc35e32a33b86612b9a57a89be7906102b1/config.json",
    "omit", "no-referrer", undefined,
  ]]);
});
