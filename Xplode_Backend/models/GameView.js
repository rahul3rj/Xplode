const mongoose = require("mongoose");

const gameViewSchema = new mongoose.Schema({
  steam_appid: { type: Number, required: true, unique: true },
  views: { type: Number, required: true, default: 0, min: 0 },
}, { timestamps: true });

module.exports = mongoose.model("GameView", gameViewSchema);
