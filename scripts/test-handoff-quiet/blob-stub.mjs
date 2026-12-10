import { W } from "./state.mjs";
export async function put(path, body) { W.blobs.set(path, String(body)); return { url: "mem://" + path, pathname: path }; }
export async function list({ prefix = "" } = {}) {
  const blobs = [...W.blobs.keys()].filter((p) => p.startsWith(prefix)).sort().map((p) => ({ url: "mem://" + p, pathname: p }));
  return { blobs, hasMore: false, cursor: undefined };
}
export async function del(urls) { for (const u of [].concat(urls)) W.blobs.delete(String(u).replace(/^mem:\/\//, "")); }
export async function head() { return null; }
