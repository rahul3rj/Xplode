const mongoose = require("mongoose");

const notificationSchema = new mongoose.Schema({
  recipient: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true, index: true },
  type: { type: String, enum: ["creator_live", "chat_message", "voice_call"], required: true },
  eventKey: { type: String, required: true },
  title: { type: String, required: true, maxlength: 120 },
  body: { type: String, default: "", maxlength: 240 },
  targetId: { type: String, required: true, maxlength: 160 },
  readAt: { type: Date, default: null },
}, { timestamps: true });

notificationSchema.index({ recipient: 1, type: 1, eventKey: 1 }, { unique: true });
notificationSchema.index({ recipient: 1, createdAt: -1 });
module.exports = mongoose.model("notification", notificationSchema);
