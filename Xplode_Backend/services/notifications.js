const Notification = require("../models/notification");

// Call only from trusted live-stream and messaging event handlers.
async function createNotification({ recipient, type, eventKey, title, body = "", targetId }) {
  if (!["creator_live", "chat_message", "voice_call"].includes(type)) throw new Error("Unsupported notification type");
  if (!recipient || !eventKey || !title || !targetId) throw new Error("Missing notification details");
  return Notification.findOneAndUpdate(
    { recipient, type, eventKey },
    { $setOnInsert: { recipient, type, eventKey, title, body, targetId } },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
  );
}

module.exports = { createNotification };
