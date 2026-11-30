const mongoose = require("mongoose");

const creatorSchema = new mongoose.Schema({
  platform: { type: String, enum: ["youtube", "twitch", "kick"], required: true },
  platformId: { type: String, required: true },
  handle: { type: String, required: true },
  handleKey: { type: String, required: true, index: true },
  name: { type: String, required: true },
  avatarUrl: { type: String, default: "" },
  description: { type: String, default: "" },
  profileUrl: { type: String, required: true },
  submittedBy: { type: mongoose.Schema.Types.ObjectId, ref: "user" },
}, { timestamps: true });
creatorSchema.index({ platform: 1, platformId: 1 }, { unique: true });
module.exports = mongoose.model("Creator", creatorSchema);
