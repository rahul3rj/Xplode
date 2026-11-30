const express = require("express");
const mongoose = require("mongoose");
const verifyToken = require("../middlewares/verifyToken");
const Notification = require("../models/notification");

const router = express.Router();
router.use(verifyToken);

router.get("/", async (req, res) => {
  try {
    const allowedTypes = ["creator_live", "chat_message", "voice_call"];
    const requested = req.query?.types === undefined ? allowedTypes : String(req.query.types).split(",").filter((type) => allowedTypes.includes(type));
    const filter = { recipient: req.user.id, type: { $in: requested } };
    const [items, unreadCount] = await Promise.all([
      Notification.find(filter).sort({ createdAt: -1 }).limit(50).select("type title body targetId readAt createdAt").lean(),
      Notification.countDocuments({ ...filter, readAt: null }),
    ]);
    res.json({ items, unreadCount });
  } catch {
    res.status(500).json({ message: "Could not load notifications." });
  }
});

router.post("/:id/read", async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: "Invalid notification." });
  try {
    const item = await Notification.findOneAndUpdate(
      { _id: req.params.id, recipient: req.user.id, type: { $in: ["creator_live", "chat_message", "voice_call"] } },
      [{ $set: { readAt: { $ifNull: ["$readAt", "$$NOW"] } } }],
      { new: true }
    ).select("_id readAt").lean();
    if (!item) return res.status(404).json({ message: "Notification not found." });
    res.json({ item });
  } catch {
    res.status(500).json({ message: "Could not update notification." });
  }
});

module.exports = router;
