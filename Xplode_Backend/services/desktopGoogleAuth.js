const crypto = require("crypto");

const PREFIX = "desktop_v1_";
const FLOW_RE = /^desktop_v1_[A-Za-z0-9_-]{43}$/;
const SECRET_RE = /^[A-Za-z0-9_-]{43}$/;
const TTL_MS = 5 * 60 * 1000;
const hash = (value) => crypto.createHash("sha256").update(value).digest("base64url");

function makeFlow(challenge, now = Date.now()) {
  if (typeof challenge !== "string" || !SECRET_RE.test(challenge)) throw new Error("Invalid login challenge.");
  const flowId = PREFIX + crypto.randomBytes(32).toString("base64url");
  return { flowId, document: { flowHash: hash(flowId), challenge, expiresAt: new Date(now + TTL_MS) } };
}

function redeemFilter(flowId, verifier, now = new Date()) {
  if (typeof flowId !== "string" || !FLOW_RE.test(flowId) || typeof verifier !== "string" || !SECRET_RE.test(verifier)) return null;
  return { flowHash: hash(flowId), challenge: hash(verifier), expiresAt: { $gt: now } };
}

module.exports = { PREFIX, FLOW_RE, TTL_MS, hash, makeFlow, redeemFilter };
