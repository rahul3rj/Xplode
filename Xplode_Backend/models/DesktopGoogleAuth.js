const mongoose = require("mongoose");

// An expiring, single-use rendezvous between the system browser and launcher.
const schema = new mongoose.Schema({
  flowHash: { type: String, required: true, unique: true },
  challenge: { type: String, required: true },
  browserHash: { type: String },
  client: { type: String, enum: ["desktop", "web"], default: "desktop" },
  returnOrigin: { type: String },
  status: { type: String, enum: ["pending", "complete", "failed", "consumed"], default: "pending" },
  user: { type: mongoose.Schema.Types.ObjectId, ref: "user" },
  expiresAt: { type: Date, required: true, expires: 0 },
}, { versionKey: false });

module.exports = mongoose.models.DesktopGoogleAuth || mongoose.model("DesktopGoogleAuth", schema);
