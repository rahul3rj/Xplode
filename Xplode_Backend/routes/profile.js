const express = require("express");
const mongoose = require("mongoose");
const { userModel } = require("../models/user");
const upload = require("../config/multerConfig");
const jwt = require("jsonwebtoken");
const verifyToken = require("../middlewares/verifyToken");
const router = express.Router();

router.use(verifyToken);

// Directory submissions replace the former reviewer-based signup flow. Existing
// account data is retained, but new requests and reviews are no longer accepted.
router.post("/creator/request", (_req, res) => res.status(410).json({ message: "Creator requests have moved to the creator directory." }));
router.post("/creator/requests/:userId/review", (_req, res) => res.status(410).json({ message: "Creator approvals are no longer required." }));

const isCreatorReviewer = (id) => (process.env.CREATOR_REVIEWER_IDS || "").split(",").map((value) => value.trim()).filter(Boolean).includes(String(id));
const creatorDetails = (user) => ({ accountType: user.accountType || "user", creatorRequest: user.creatorRequest || { status: "none" } });

router.get("/", async (req, res) => {
  const token = req.headers.authorization?.split(" ")[1];

  if (!token) {
    return res.status(401).json({ message: "Unauthorized" });
  }
  try {
    const decoded = jwt.verify(token, process.env.JWT_KEY);
    const user = await userModel.findById(decoded.id).select("-password");
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    res.status(200).json({
      _id: user._id,
      name: user.name,
      email: user.email,
      bannerPic: user.bannerPic?.data 
    ? {
        data: user.bannerPic.data.toString("base64"),
        contentType: user.bannerPic.contentType,
      }
    : null,
      username: user.username,

      profilePic: user.profilePic?.data
        ? {
            data: user.profilePic.data.toString("base64"),
            contentType: user.profilePic.contentType,
          }
        : null,
      about: user.about,
      allowFriendRequests: user.allowFriendRequests !== false,
      favHomies: user.favHomies || [],
      friendsCount: user.friends?.length || 0,
      ...creatorDetails(user),
      canReviewCreatorRequests: isCreatorReviewer(user._id),
    });
  } catch (err) {
    res.status(401).json({ message: "Invalid token" });
  }
});

router.patch("/friend-request-privacy", async (req, res) => {
  if (typeof req.body?.allowFriendRequests !== "boolean") return res.status(400).json({ message: "Invalid privacy setting." });
  try {
    const user = await userModel.findByIdAndUpdate(req.user.id, { $set: { allowFriendRequests: req.body.allowFriendRequests } }, { new: true }).select("allowFriendRequests");
    if (!user) return res.status(404).json({ message: "User not found." });
    res.json({ allowFriendRequests: user.allowFriendRequests });
  } catch { res.status(500).json({ message: "Could not update privacy settings." }); }
});

router.post("/creator/request", async (req, res) => {
  const platform = String(req.body.platform || "").toLowerCase();
  const channel = String(req.body.channel || "").trim().replace(/^@/, "").toLowerCase();
  if (!["youtube", "twitch", "kick"].includes(platform) || !/^[a-z0-9_.-]{3,50}$/.test(channel)) return res.status(400).json({ message: "Choose a platform and enter a valid channel handle, not a URL." });
  try {
    const user = await userModel.findOneAndUpdate({ _id: req.user.id, accountType: { $ne: "creator" }, "creatorRequest.status": { $ne: "pending" } }, { $set: { creatorRequest: { status: "pending", platform, channel, requestedAt: new Date() } } }, { new: true });
    if (!user) return res.status(409).json({ message: "You already have a pending request or a creator profile." });
    res.json(creatorDetails(user));
  } catch (error) { console.error("Creator request error:", error.message); res.status(500).json({ message: "Could not submit the creator request." }); }
});

router.get("/creator/requests", async (req, res) => {
  if (!isCreatorReviewer(req.user.id)) return res.status(403).json({ message: "Not authorized to review creator requests." });
  try {
    const users = await userModel.find({ "creatorRequest.status": "pending" }).select("name username creatorRequest").sort({ "creatorRequest.requestedAt": 1 }).lean();
    res.json(users);
  } catch { res.status(500).json({ message: "Could not load creator requests." }); }
});

router.post("/creator/requests/:userId/review", async (req, res) => {
  if (!isCreatorReviewer(req.user.id)) return res.status(403).json({ message: "Not authorized to review creator requests." });
  if (!mongoose.isValidObjectId(req.params.userId) || !["approve", "reject"].includes(req.body.decision)) return res.status(400).json({ message: "Invalid review." });
  try {
    const user = await userModel.findOne({ _id: req.params.userId, "creatorRequest.status": "pending" });
    if (!user) return res.status(404).json({ message: "Pending request not found." });
    const approve = req.body.decision === "approve";
    const update = { "creatorRequest.status": approve ? "approved" : "rejected", "creatorRequest.reviewedAt": new Date(), accountType: approve ? "creator" : "user" };
    if (approve) update.creatorChannelKey = `${user.creatorRequest.platform}:${user.creatorRequest.channel}`;
    const updated = await userModel.findOneAndUpdate({ _id: user._id, "creatorRequest.status": "pending", "creatorRequest.platform": user.creatorRequest.platform, "creatorRequest.channel": user.creatorRequest.channel }, { $set: update }, { new: true });
    if (!updated) return res.status(409).json({ message: "This request has already been reviewed." });
    res.json({ success: true });
  } catch (error) { if (error.code === 11000) return res.status(409).json({ message: "This channel is already linked to another creator." }); res.status(500).json({ message: "Could not review the creator request." }); }
});

router.get("/creator/lookup", async (req, res) => {
  const platform = String(req.query.platform || "").toLowerCase();
  const channel = String(req.query.channel || "").trim().replace(/^@/, "").toLowerCase();
  if (!["youtube", "twitch", "kick"].includes(platform) || !/^[a-z0-9_.-]{3,50}$/.test(channel)) return res.status(400).json({ message: "Invalid channel." });
  try {
    const user = await userModel.findOne({ accountType: "creator", "creatorRequest.status": "approved", creatorChannelKey: `${platform}:${channel}` }).select("_id").lean();
    res.json({ creatorId: user?._id || null });
  } catch { res.status(500).json({ message: "Could not find creator." }); }
});

// ——— Get current user's favorite homies ———
router.get("/homies", async (req, res) => {
  try {
    const user = await userModel.findById(req.user.id).select("favHomies");
    if (!user) return res.status(404).json({ message: "User not found" });
    res.status(200).json(user.favHomies || []);
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch homies", error: err.message });
  }
});

// ——— Toggle favorite homie for authenticated user ———
router.post("/homies/toggle", async (req, res) => {
  try {
    const { id, creator, platform, avatarUrl, channel, videoId, game, title } = req.body;
    if (!id || !creator) {
      return res.status(400).json({ message: "id and creator are required" });
    }

    const userId = req.user.id;
    const user = await userModel.findById(userId).select("favHomies");
    if (!user) return res.status(404).json({ message: "User not found" });

    const exists = (user.favHomies || []).some((h) => h.id === id);

    let updatedUser;
    let isFavorite = false;

    if (exists) {
      // Atomically remove from MongoDB
      updatedUser = await userModel.findByIdAndUpdate(
        userId,
        { $pull: { favHomies: { id } } },
        { new: true }
      ).select("favHomies");
      isFavorite = false;
    } else {
      // Atomically add to MongoDB
      const newHomie = {
        id,
        creator,
        platform: platform || "youtube",
        avatarUrl: avatarUrl || "",
        channel: channel || "",
        videoId: videoId || "",
        game: game || "",
        title: title || "",
        addedAt: new Date(),
      };
      updatedUser = await userModel.findByIdAndUpdate(
        userId,
        { $push: { favHomies: newHomie } },
        { new: true }
      ).select("favHomies");
      isFavorite = true;
    }

    res.status(200).json({
      success: true,
      isFavorite,
      favHomies: updatedUser?.favHomies || [],
    });
  } catch (err) {
    console.error("Toggle fav homie error:", err.message);
    res.status(500).json({ message: "Failed to toggle favorite homie", error: err.message });
  }
});

// ——— View another user's public profile ———
router.get("/user/:userId", async (req, res) => {
  try {
    const { userId } = req.params;
    let targetUser;

    if (mongoose.Types.ObjectId.isValid(userId)) {
      targetUser = await userModel.findById(userId).select("-password");
    } else {
      targetUser = await userModel.findOne({ username: userId }).select("-password");
    }

    if (!targetUser) {
      return res.status(404).json({ message: "User not found" });
    }

    res.status(200).json({
      _id: targetUser._id,
      name: targetUser.name,
      username: targetUser.username,
      about: targetUser.about,
      profilePic: targetUser.profilePic?.data
        ? {
            data: targetUser.profilePic.data.toString("base64"),
            contentType: targetUser.profilePic.contentType,
          }
        : null,
      bannerPic: targetUser.bannerPic?.data
        ? {
            data: targetUser.bannerPic.data.toString("base64"),
            contentType: targetUser.bannerPic.contentType,
          }
        : null,
      favHomies: targetUser.favHomies || [],
      friendsCount: targetUser.friends?.length || 0,
      accountType: targetUser.accountType || "user",
      creatorChannel: targetUser.accountType === "creator" && targetUser.creatorRequest?.status === "approved" ? { platform: targetUser.creatorRequest.platform, channel: targetUser.creatorRequest.channel } : null,
      isSelf: req.user?.id === targetUser._id.toString(),
    });
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch user profile", error: err.message });
  }
});

router.post(
  "/edit",
  upload.fields([{ name: "profilePic" }, { name: "bannerPic" }]),
  async (req, res) => {
    try {
      const { name, username, about } = req.body;
      const update = { $set: { name, username, about } };
      const removedImages = {};

      for (const [field, resetFlag] of [["profilePic", "removeProfilePic"], ["bannerPic", "removeBannerPic"]]) {
        const file = req.files?.[field]?.[0];
        if (file) update.$set[field] = { data: file.buffer, contentType: file.mimetype };
        else if (req.body[resetFlag] === "true") removedImages[field] = "";
        if (field === "profilePic" && (file || req.body[resetFlag] === "true")) removedImages.profilePicThumbnail = "";
      }
      if (Object.keys(removedImages).length) update.$unset = removedImages;

      const updatedUser = await userModel.findByIdAndUpdate(
        req.user.id,
        update,
        { new: true }
      );

      if (!updatedUser) {
        return res.status(404).json({ message: "User not found" });
      }

      res.status(200).json({
        success: true,
        user: updatedUser,
      });
    } catch (err) {
      res.status(500).json({
        success: false,
        message: "Profile update failed",
        error: err.message,
      });
    }
  }
);
module.exports = router;
