import { invoke } from "@tauri-apps/api/core";
import axios from "../../Xplode_Frontend/src/utils/axios";

const encode = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException("Cancelled", "AbortError"));
    const timer = setTimeout(() => { signal.removeEventListener("abort", cancel); resolve(); }, ms);
    function cancel() { clearTimeout(timer); reject(new DOMException("Cancelled", "AbortError")); }
    signal.addEventListener("abort", cancel, { once: true });
  });
}

export async function desktopGoogleSignIn({ signal }) {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const verifier = encode(bytes);
  const challenge = encode(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  const { data } = await axios.post("/auth/google/desktop/start", { challenge }, { signal });
  if (!/^desktop_v1_[A-Za-z0-9_-]{43}$/.test(data?.flowId || "")) throw new Error("Could not start Google sign-in.");
  const server = new URL(axios.defaults.baseURL, window.location.href);
  const browserUrl = new URL("/api/auth/google/desktop/authorize", server.origin);
  browserUrl.searchParams.set("state", data.flowId);
  await invoke("open_google_login", { url: browserUrl.href });
  const deadline = Date.now() + Math.min(Number(data.expiresIn) || 300, 300) * 1000;
  while (Date.now() < deadline) {
    await wait(2500, signal);
    const response = await axios.post("/auth/google/desktop/poll", { flowId: data.flowId, verifier }, { signal });
    if (response.data?.status === "complete" && response.data.token) return response.data.token;
    if (response.data?.status !== "pending") throw new Error("Google sign-in could not be completed.");
  }
  throw new Error("Sign-in timed out. Please try again.");
}
