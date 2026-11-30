const express = require("express");
const rateLimit = require("express-rate-limit");
const mongoose = require("mongoose");
const Creator = require("../models/Creator");
const verifyToken = require("../middlewares/verifyToken");
const { creatorFromUrl } = require("../services/creatorDirectory");
const { getLiveCreators } = require("../services/creatorLive");
const { getTwitchCreatorStatuses } = require("../services/twitchCreatorStatus");
const { getKickCreatorStatuses } = require("../services/kickCreatorStatus");
const LiveStreamView = require("../models/LiveStreamView");

const router = express.Router();
router.use(verifyToken);
const submissions = rateLimit({ windowMs: 60 * 1000, max: 6, standardHeaders: true, legacyHeaders: false, message: { message: "Too many submissions. Please wait a moment and try again." } });

router.get("/search", async (req, res) => {
  const q = String(req.query.q || "").trim().slice(0, 80);
  if (q.length < 2) return res.json([]);
  const safe = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  try { res.json(await Creator.find({ $or: [{ name: { $regex: safe, $options: "i" } }, { handle: { $regex: safe, $options: "i" } }] }).select("name handle platform avatarUrl").limit(10).lean()); }
  catch { res.status(500).json({ message: "Could not search creators." }); }
});

router.get("/lookup", async (req, res) => {
  const platform = String(req.query.platform || "").toLowerCase();
  const channel = String(req.query.channel || "").replace(/^@/, "").toLowerCase();
  if (!["youtube", "twitch", "kick"].includes(platform) || !/^[a-z0-9_.-]{3,50}$/.test(channel)) return res.status(400).json({ message: "Invalid channel." });
  try { const creator = await Creator.findOne({ platform, handleKey: channel }).select("_id").lean(); res.json({ creatorId: creator?._id || null }); }
  catch { res.status(500).json({ message: "Could not find creator." }); }
});

router.get("/live", async (req, res) => {
  try { res.json(await getLiveCreators()); }
  catch { res.status(503).json({ message: "Live creators are temporarily unavailable." }); }
});

router.post("/:id/live-view", rateLimit({ windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false }), async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id) || !mongoose.isValidObjectId(req.user?.id)) return res.sendStatus(400);
  try {
    const stream = (await getLiveCreators()).find((item) => item.creatorId === req.params.id);
    if (!stream?.streamKey) return res.sendStatus(204);
    await LiveStreamView.updateOne({ creator: req.params.id, streamKey: stream.streamKey, user: req.user.id }, { $setOnInsert: { expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) } }, { upsert: true });
    res.sendStatus(204);
  } catch (error) {
    if (error.code === 11000) return res.sendStatus(204);
    res.sendStatus(503);
  }
});

router.get("/status", async (req, res) => {
  const ids = [...new Set(String(req.query.ids || "").split(",").filter(Boolean))];
  if (ids.length > 100 || ids.some((id) => !mongoose.isValidObjectId(id))) return res.status(400).json({ message: "Invalid creator IDs." });
  if (!ids.length) return res.json({});
  try {
    const creators = await Creator.find({ _id: { $in: ids } }).select("platform handle handleKey name avatarUrl").lean();
    const [twitch, kick] = await Promise.all([getTwitchCreatorStatuses(creators), getKickCreatorStatuses(creators)]);
    res.json({ ...twitch, ...kick });
  } catch { res.status(503).json({ message: "Creator status is temporarily unavailable." }); }
});

router.get("/:id", async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "Creator not found." });
  try {
    const creator = await Creator.findById(req.params.id).select("-submittedBy -__v").lean();
    if (!creator) return res.status(404).json({ message: "Creator not found." });
    if (creator.platform === "twitch" || creator.platform === "kick") {
      const statuses = await (creator.platform === "twitch" ? getTwitchCreatorStatuses([creator]) : getKickCreatorStatuses([creator]));
      const details = statuses[String(creator._id)];
      if (details) { creator.liveStatus = details.status; creator.name = details.name || creator.name; creator.avatarUrl = details.avatarUrl || creator.avatarUrl; }
    }
    res.json(creator);
  }
  catch { res.status(500).json({ message: "Could not load creator." }); }
});

router.post("/", submissions, async (req, res) => {
  try {
    const details = creatorFromUrl(req.body.url);
    const query = { platform: details.platform, $or: [{ platformId: details.platformId }, { handleKey: details.handleKey }] };
    const existing = await Creator.findOne(query).lean();
    if (existing) return res.json({ creator: existing, existing: true });
    const creator = await Creator.findOneAndUpdate({ platform: details.platform, platformId: details.platformId }, { $setOnInsert: { ...details, submittedBy: req.user.id } }, { upsert: true, new: true, setDefaultsOnInsert: true }).lean();
    res.status(201).json({ creator, existing: false });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: "This creator was just added. Search for their profile." });
    res.status(error.status || 500).json({ message: error.status ? error.message : "Could not add this creator right now." });
  }
});

module.exports = router;
