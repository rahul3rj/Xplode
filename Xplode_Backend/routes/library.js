const express = require("express");
const router = express.Router();
const verifyToken = require("../middlewares/verifyToken");
const librarys = require("../models/librarys");
const LauncherInstalls = require("../models/launcherInstalls");
const { userModel } = require("../models/user");

router.get("/", verifyToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const libraryGames = await librarys.find({ user: userId }).sort({ addedAt: -1 });
    res.status(200).json(libraryGames);
  } catch (err) {
    console.error("Error fetching library games:", err.message);
    res.status(500).json({ message: "Failed to fetch library games", error: err.message });
  }
});

router.put("/installations/:device", verifyToken, async (req, res) => {
  const { device } = req.params;
  const { installed, reported } = req.body || {};
  const validIds = (ids) => Array.isArray(ids) && ids.length <= 10000 &&
    ids.every(id => Number.isSafeInteger(id) && id > 0 && id <= 9999999999);
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(device) || !validIds(installed) || !validIds(reported)) {
    return res.status(400).json({ message: "Invalid launcher installation data." });
  }
  try {
    const result = await LauncherInstalls.updateOne({ user: req.user.id, device }, {
      $set: { installed: [...new Set(installed)] },
      $addToSet: { reported: { $each: [...new Set([...reported, ...installed])] } },
    }, { upsert: true });
    if (result.modifiedCount || result.upsertedCount) {
      req.app.get("io")?.to(String(req.user.id)).emit("libraryInstallationsChanged");
    }
    res.sendStatus(204);
  } catch {
    res.status(500).json({ message: "Could not sync installed games." });
  }
});

router.get("/installations", verifyToken, async (req, res) => {
  try {
    const devices = await LauncherInstalls.find({ user: req.user.id }).select("installed reported -_id").lean();
    res.set("Cache-Control", "no-store").json({
      installed: [...new Set(devices.flatMap(device => device.installed))],
      reported: [...new Set(devices.flatMap(device => device.reported))],
    });
  } catch {
    res.status(500).json({ message: "Could not load installed games." });
  }
});

router.post("/add", verifyToken, async (req, res) => {

  try {
    const userId = req.user.id;
    const { steam_appid, name, portrait_image, hero_image, developers, publishers, categories, movies } = req.body;

    // Check if game already exists in user's library
    const existingGame = await librarys.findOne({ user: userId, steam_appid });
    if (existingGame) {
      return res.status(400).json({ message: "Game already exists in your library" });
    }

    // Create new library entry
    const newLibraryGame = new librarys({
      steam_appid,
      name,
      portrait_image: portrait_image || "/default-game-cover.jpg",
      hero_image,
      developers,
      publishers,
      categories,
      movies,
      user: userId
    });

    await newLibraryGame.save();
    res.status(201).json({ message: "Game added to library", game: newLibraryGame });
  } catch (err) {
    console.error("Error adding game to library:", err.message);
    if (err.code === 11000) {
      return res.status(400).json({ message: "Game already exists in your library" });
    }
    res.status(500).json({ message: "Failed to add game to library", error: err.message });
  }
});

router.post("/remove/:steamAppId", verifyToken, async (req, res) => {



  try {
    const userId = req.user.id;
    const { steamAppId } = req.params;

    // Delete the game
    const result = await librarys.findOneAndDelete({ 
      steam_appid: steamAppId, 
      user: userId 
    });
    
    if (!result) {
      return res.status(404).json({ message: "Game not found" });
    }

    // Explicitly JSON response bhejo
    res.status(200).json({ message: "Game removed from library", success: true });
  } catch (err) {
    console.error("Error removing game:", err.message);
    // Error mein bhi JSON response bhejo
    res.status(500).json({ message: "Failed to remove game", error: err.message });
  }
});

// Verify game route - POST method
router.post("/verify/:steamAppId", verifyToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const { steamAppId } = req.params;



    // Update verified status to true
    const updatedGame = await librarys.findOneAndUpdate(
      { steam_appid: steamAppId, user: userId },
      { verified: true },
      { new: true }
    );

    if (!updatedGame) {
      return res.status(404).json({ 
        success: false,
        message: "Game not found in your library" 
      });
    }

    
    res.status(200).json({ 
      message: "Game verified successfully", 
      game: updatedGame,
      success: true
    });
  } catch (err) {
    console.error("Error verifying game:", err.message);
    res.status(500).json({ 
      message: "Failed to verify game", 
      error: err.message,
      success: false
    });
  }
});

// Record play action
router.post("/play/:steamAppId", verifyToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const { steamAppId } = req.params;
    const numericAppId = Number(steamAppId);
    const now = new Date();
    const requestedEnd = req.body?.finished === true ? new Date(req.body?.finishedAt) : null;
    const playedAt = requestedEnd && Number.isFinite(requestedEnd.getTime()) && requestedEnd <= now && now - requestedEnd <= 30 * 24 * 60 * 60 * 1000 ? requestedEnd : now;
    const { name, portrait_image, hero_image, developers, publishers, categories, movies } = req.body || {};

    // Find and update the game in user's library
    let updatedGame = await librarys.findOneAndUpdate(
      {
        user: userId,
        $or: [{ steam_appid: numericAppId }, { steam_appid: steamAppId }],
      },
      req.body?.finished === true
        ? { $set: { verified: true }, $max: { lastPlayed: playedAt, lastSelfLaunchAt: playedAt } }
        : { $set: { verified: true, lastPlayed: now, lastSelfLaunchAt: now } },
      { new: true }
    );

    // If game is not in library yet, create an entry
    if (!updatedGame) {
      updatedGame = new librarys({
        steam_appid: numericAppId || steamAppId,
        name: name || "Game",
        portrait_image: portrait_image || [],
        hero_image: hero_image || {},
        developers: developers || [],
        publishers: publishers || [],
        categories: categories || [],
        movies: movies || [],
        user: userId,
        verified: true,
        lastPlayed: playedAt,
        lastSelfLaunchAt: playedAt,
      });
      await updatedGame.save();
    }

    // Also update user's lastSeen & status
    if (req.body?.finished !== true) await userModel
      .findByIdAndUpdate(
        userId,
        {
          lastSeen: now,
          status: "in-game",
        },
        { new: true }
      );

    // Broadcast via socket so friends' clients update in real time
    const io = req.app.get("io");
    if (io) {
      io.emit("gamePlayed", {
        userId,
        steam_appid: numericAppId || steamAppId,
        lastPlayed: updatedGame.lastPlayed,
      });
    }

    res.status(200).json({
      success: true,
      message: "Game played successfully",
      lastPlayed: updatedGame.lastPlayed,
      game: updatedGame,
    });
  } catch (err) {
    console.error("Error updating play status:", err.message);
    res.status(500).json({
      success: false,
      message: "Failed to record play status",
      error: err.message,
    });
  }
});

// Get friends who play this game
router.get("/friends-who-play/:steamAppId", verifyToken, async (req, res) => {
  try {
    const userId = req.user.id;
    const { steamAppId } = req.params;
    if (!/^[1-9]\d{0,9}$/.test(steamAppId)) return res.status(400).json({ message: "Invalid game ID" });
    const numericAppId = Number(steamAppId);

    // Fetch the user's populated friends
    const currentUser = await userModel
      .findById(userId)
      .populate("friends", "name username profilePic status lastSeen createdAt")
      .lean();

    const friendsList = (currentUser?.friends || []).filter(Boolean);
    if (!friendsList.length) return res.status(200).json([]);

    // Query library records for these friends for this steam_appid
    const friendIds = friendsList.map((f) => f._id);
    const friendLibraries = await librarys
      .find({
        user: { $in: friendIds },
        steam_appid: numericAppId,
        lastSelfLaunchAt: { $ne: null },
      })
      .lean();

    const libMap = new Map();
    friendLibraries.forEach((entry) => {
      if (entry.lastSelfLaunchAt && Number.isFinite(new Date(entry.lastSelfLaunchAt).getTime())) libMap.set(String(entry.user), entry.lastSelfLaunchAt);
    });

    // Map each friend to their played data
    const friendsWhoPlay = friendsList.filter((friend) => libMap.has(String(friend._id))).map((f) => {
      return {
        _id: f._id,
        name: f.name || f.username,
        username: f.username || f.name,
        status: f.status || "offline",
        lastSeen: f.lastSeen,
        profilePic: f.profilePic?.data
          ? {
              data: f.profilePic.data.toString("base64"),
              contentType: f.profilePic.contentType,
            }
          : f.profilePic || null,
        lastPlayed: libMap.get(String(f._id)),
      };
    });

    friendsWhoPlay.sort((a, b) => new Date(b.lastPlayed) - new Date(a.lastPlayed));

    res.status(200).json(friendsWhoPlay);
  } catch (err) {
    console.error("Error fetching friends who play:", err.message);
    res.status(500).json({
      success: false,
      message: "Failed to fetch friends who play",
      error: err.message,
    });
  }
});

module.exports = router;
