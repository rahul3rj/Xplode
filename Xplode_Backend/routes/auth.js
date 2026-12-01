const express = require("express");
const router = express.Router();
const passport = require("passport");
const { userModel } = require("../models/user");
const jwt = require('jsonwebtoken');
const crypto = require("crypto");
const rateLimit = require("express-rate-limit");
const DesktopGoogleAuth = require("../models/DesktopGoogleAuth");
const desktopAuth = require("../services/desktopGoogleAuth");

const desktopStarts = rateLimit({ windowMs: 60 * 1000, max: 15, standardHeaders: true, legacyHeaders: false });
const desktopPolls = rateLimit({ windowMs: 60 * 1000, max: 600, standardHeaders: true, legacyHeaders: false });
const browserResult = (success) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Xplode sign-in</title><style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#080808;color:#f4f4f4;font-family:system-ui,sans-serif;padding:24px}.wrap{width:min(100%,510px)}.brand{display:flex;align-items:center;margin-bottom:24px}.brand img{display:block;width:112px;height:auto}.card{background:#ececec;color:#111;padding:44px;clip-path:polygon(10px 0,100% 0,100% calc(100% - 10px),calc(100% - 10px) 100%,0 100%,0 10px)}.label{display:flex;justify-content:space-between;gap:12px;padding-bottom:17px;border-bottom:1px dotted #999;font:10px ui-monospace,monospace;letter-spacing:.1em;text-transform:uppercase}.icon{display:grid;place-items:center;width:42px;height:42px;margin-top:34px;border-radius:50%;background:#111;color:#fff;font-size:23px}.card h1{margin:20px 0 12px;font-size:clamp(29px,5vw,42px);line-height:1.05;letter-spacing:-.045em}.card p{margin:0;color:#555;font-size:15px;line-height:1.6}.footer{display:flex;justify-content:space-between;gap:10px;margin-top:16px;color:#777;font:10px ui-monospace,monospace;letter-spacing:.08em}@media(max-width:480px){.card{padding:28px}}</style></head><body><main class="wrap"><div class="brand"><img src="/auth/xplode-logo.svg" alt="Xplode"></div><div class="card"><div class="label"><span>YOUR XPLODE ACCOUNT</span><span>${success ? "SIGN-IN COMPLETE" : "SIGN-IN"}</span></div><div class="icon" aria-hidden="true">${success ? "✓" : "×"}</div><h1>${success ? "You're signed in." : "Sign-in wasn't completed."}</h1><p>${success ? "You can close this tab and return to Xplode." : "Return to Xplode and try again."}</p></div><div class="footer"><span>GAMES / PEOPLE / COMMUNITY</span><span>XPLODE</span></div></main></body></html>`;
const browserHeaders = (res) => res.set("Cache-Control", "no-store").set("Referrer-Policy", "no-referrer").set("X-Content-Type-Options", "nosniff");
const stateCookie = (state) => `xplode_google_${desktopAuth.hash(state).slice(0, 24)}`;
const browserRedirect = (res, success, client, returnOrigin) => {
  browserHeaders(res);
  if (client === "web") {
    const origin = returnOrigin || (process.env.CLIENT_ORIGIN || "http://localhost:5173").split(",")[0].trim();
    return res.redirect(303, `${origin}/login?google=${success ? "complete" : "failed"}`);
  }
  return res.redirect(303, `/api/auth/google/desktop/result?status=${success ? "complete" : "failed"}`);
};

router.get("/google/desktop/result", (req, res) => {
  browserHeaders(res).set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'");
  return res.send(browserResult(req.query.status === "complete"));
});

router.post("/google/desktop/start", desktopStarts, async (req, res) => {
  try {
    const flow = desktopAuth.makeFlow(req.body?.challenge);
    flow.document.client = req.body?.client === "web" ? "web" : "desktop";
    if (flow.document.client === "web") {
      const allowed = (process.env.CLIENT_ORIGIN || (process.env.NODE_ENV === "production" ? "" : "http://localhost:5173")).split(",").map((origin) => origin.trim()).filter(Boolean);
      const origin = req.get("origin");
      if (!allowed.includes(origin)) return res.status(400).json({ message: "Invalid sign-in origin." });
      flow.document.returnOrigin = origin;
    }
    await DesktopGoogleAuth.create(flow.document);
    res.set("Cache-Control", "no-store").json({ flowId: flow.flowId, expiresIn: desktopAuth.TTL_MS / 1000 });
  } catch (error) {
    if (error.message === "Invalid login challenge.") return res.status(400).json({ message: error.message });
    res.status(503).json({ message: "Google sign-in is temporarily unavailable." });
  }
});

router.get("/google/desktop/authorize", desktopStarts, async (req, res, next) => {
  try {
    const state = req.query.state;
    if (typeof state !== "string" || !desktopAuth.FLOW_RE.test(state)) return browserRedirect(res, false);
    const filter = { flowHash: desktopAuth.hash(state), status: "pending", expiresAt: { $gt: new Date() } };
    let browserSecret = req.cookies?.[stateCookie(state)];
    const alreadyBound = typeof browserSecret === "string" && /^[A-Za-z0-9_-]{43}$/.test(browserSecret) && await DesktopGoogleAuth.exists({ ...filter, browserHash: desktopAuth.hash(browserSecret) });
    if (!alreadyBound) {
      browserSecret = crypto.randomBytes(32).toString("base64url");
      const claimed = await DesktopGoogleAuth.updateOne({ ...filter, browserHash: { $exists: false } }, { $set: { browserHash: desktopAuth.hash(browserSecret) } });
      if (!claimed.modifiedCount) return browserRedirect(res, false);
    }
    browserHeaders(res);
    res.cookie(stateCookie(state), browserSecret, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: desktopAuth.TTL_MS, path: "/api/auth/google" });
    return passport.authenticate("google", { scope: ["profile", "email"], session: false, state })(req, res, next);
  } catch (error) { return next(error); }
});

router.post("/google/desktop/poll", desktopPolls, async (req, res) => {
  try {
    const filter = desktopAuth.redeemFilter(req.body?.flowId, req.body?.verifier);
    if (!filter) return res.status(400).json({ message: "Invalid sign-in request." });
    res.set("Cache-Control", "no-store");
    const completed = await DesktopGoogleAuth.findOneAndUpdate({ ...filter, status: "complete" }, { $set: { status: "consumed" } }, { new: true });
    if (completed) {
      const user = await userModel.findById(completed.user);
      if (!user) return res.status(400).json({ message: "This account is no longer available." });
      const token = jwt.sign({ id: user._id, email: user.email, name: user.name }, process.env.JWT_KEY, { expiresIn: "30d" });
      return res.json({ status: "complete", token });
    }
    const current = await DesktopGoogleAuth.findOne(filter).select("status").lean();
    if (!current || current.status === "consumed") return res.status(400).json({ message: "Sign-in expired or was already used. Please try again." });
    if (current.status === "failed") return res.status(400).json({ message: "Google sign-in was cancelled or failed. Please try again." });
    return res.json({ status: "pending" });
  } catch { return res.status(503).json({ message: "Google sign-in is temporarily unavailable." }); }
});

router.get("/google", (_req, res) => browserRedirect(res, false, "web"));
router.get("/google/callback", async (req, res, next) => {
  const state = req.query.state;
  if (typeof state === "string" && state.startsWith(desktopAuth.PREFIX)) {
    const browserSecret = req.cookies?.[stateCookie(state)];
    if (!desktopAuth.FLOW_RE.test(state) || typeof browserSecret !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(browserSecret)) return browserRedirect(res, false);
    const filter = { flowHash: desktopAuth.hash(state), browserHash: desktopAuth.hash(browserSecret), status: "pending", expiresAt: { $gt: new Date() } };
    try {
      const flow = await DesktopGoogleAuth.findOne(filter).select("client returnOrigin").lean();
      if (!flow) return browserRedirect(res, false);
      const client = flow.client === "web" ? "web" : "desktop";
      res.clearCookie(stateCookie(state), { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/api/auth/google" });
      if (req.query.error) {
        await DesktopGoogleAuth.updateOne(filter, { $set: { status: "failed" } });
        return browserRedirect(res, false, client, flow.returnOrigin);
      }
      return passport.authenticate("google", { session: false }, async (error, user) => {
        try {
          if (error || !user) {
            await DesktopGoogleAuth.updateOne(filter, { $set: { status: "failed" } });
            return browserRedirect(res, false, client, flow.returnOrigin);
          }
          const result = await DesktopGoogleAuth.updateOne(filter, { $set: { status: "complete", user: user._id } });
          return browserRedirect(res, Boolean(result.modifiedCount), client, flow.returnOrigin);
        } catch { return browserRedirect(res, false, client, flow.returnOrigin); }
      })(req, res, next);
    } catch { return browserRedirect(res, false); }
  }
  return browserRedirect(res, false);
});



router.get("/logout", function (req, res, next) {
  req.logout(function (err) {
    if (err) {
      return next(err);
    }
    res.redirect("/");
  });
});

module.exports = router;
