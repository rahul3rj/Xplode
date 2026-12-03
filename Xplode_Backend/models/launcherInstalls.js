const mongoose = require("mongoose");

const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "user", required: true },
  device: { type: String, required: true },
  installed: [Number],
  // A removed launch option also supersedes the old library-wide verified flag.
  reported: [Number],
});
schema.index({ user: 1, device: 1 }, { unique: true });

module.exports = mongoose.model("LauncherInstalls", schema);
