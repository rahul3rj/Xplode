const mongoose = require("mongoose");

const schema = new mongoose.Schema({
  creator: { type: mongoose.Schema.Types.ObjectId, ref: "Creator", required: true },
  streamKey: { type: String, required: true },
  user: { type: mongoose.Schema.Types.ObjectId, required: true },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
});
schema.index({ creator: 1, streamKey: 1, user: 1 }, { unique: true });

module.exports = mongoose.model("LiveStreamView", schema);
