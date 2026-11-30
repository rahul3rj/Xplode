const mongoose = require("mongoose");

const HomeGameSchema = new mongoose.Schema({
  steam_appid: { type: Number, required: true },
  name: { type: String, required: true },

  // Steam Details
  description: { type: String, default: "No description available" },
  release_date: { type: String, default: "Unknown" },
  release_coming_soon: { type: Boolean, default: false },
  price: { type: String, default: "Free" },
  steam_base_price: String,
  steam_storage_required: String,
  steam_details_checked_at: Date,
  platforms: { type: Object, default: {} },
  genres: { type: [String], default: ["No genre"] },
  categories: { type: Array, default: [] },
  header_image: { type: String, default: "/default-game-cover.jpg" },
  background: { type: String, default: "/default-game-cover.jpg" },
  background_raw: { type: String, default: "/default-game-cover.jpg" },
  capsule_image: { type: String, default: "/default-game-cover.jpg" },
  supported_languages: { type: String, default: "Unknown" },
  website: { type: String, default: "No website available" },
  about_the_game: { type: String, default: "No details available" },

  // SteamGrid Image
  portrait_image: [{
      url: { type: String },
      thumb: { type: String },
    },],
  hero_image: [
    {
      url: { type: String },
      thumb: { type: String },
    },
  ],
  screenshots: [
    {
      id: { type: String },
      path_thumbnail: { type: String },
    },
  ],

  // Misc
  category: {
    type: String,
    enum: [
      "special",
      "sliders",
      "popular",
      "new",
      "coming",
      "trending",
      "top_games",
      "top_records",
      "New_Releases",
      "Try_these_also",
      "RPG_Games",
      "Online_Multiplayer_Games"

    ],
    required: true,
  },
  lastUpdated: { type: Date, default: Date.now },
});

module.exports = mongoose.model("HomeGame", HomeGameSchema);
