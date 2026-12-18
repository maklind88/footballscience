// Bundled from the project's locked @noble/hashes/esm/sha256.js (MIT).
import { sha256 } from "../../../vendor/noble-hashes-1.8.0/sha256.mjs";

self.onmessage = async ({data:file}) => {
  try {
    const hash=sha256.create();
    const size=4*1024*1024;
    for (let start=0;start<file.size;start+=size) {
      hash.update(new Uint8Array(await file.slice(start,start+size).arrayBuffer()));
    }
    self.postMessage(Array.from(hash.digest(),b=>b.toString(16).padStart(2,"0")).join(""));
  } catch { self.postMessage(""); }
};
