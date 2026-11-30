const express = require("express");
const mongoose = require("mongoose");
const router = express.Router();
const Conversation = require("../models/Conversation");
const Message = require("../models/Message");
const { userModel } = require("../models/user");
const verifyToken = require("../middlewares/verifyToken");
const multer = require("multer");
const groupUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024 } });

router.use(verifyToken);

// coturn's shared-secret mechanism keeps long-lived credentials off the client.
router.get("/ice", (req, res) => {
  const iceServers = [{ urls: "stun:stun.l.google.com:19302" }];
  const urls = (process.env.VOICE_TURN_URLS || "").split(",").map((url) => url.trim()).filter((url) => /^turns?:/i.test(url));
  if (urls.length && process.env.VOICE_TURN_SECRET) {
    const username = `${Math.floor(Date.now() / 1000) + 3600}:${req.user.id}`;
    const credential = require("node:crypto").createHmac("sha1", process.env.VOICE_TURN_SECRET).update(username).digest("base64");
    iceServers.push({ urls, username, credential });
  }
  res.set("Cache-Control", "no-store").json({ iceServers });
});

const populateGroup = async (id) => {
  const group = await Conversation.findById(id).populate("participants", "name username profilePic status lastSeen").lean();
  if (!group) return null;
  group.groupIcon = group.groupIcon?.data ? { data: group.groupIcon.data.toString("base64"), contentType: group.groupIcon.contentType } : null;
  group.participants = group.participants.filter(Boolean).map((p) => ({
    ...p, profilePic: p.profilePic?.data ? { data: p.profilePic.data.toString("base64"), contentType: p.profilePic.contentType } : null,
  }));
  return group;
};

const publishGroup = (req, group) => {
  const io = req.app.get("io");
  if (!io || !group) return;
  try { group.participants.forEach((member) => io.to(String(member._id || member)).emit("groupUpdated", group)); }
  catch (error) { console.error("Group notification error:", error.message); }
};

router.post("/groups", async (req, res) => {
  const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
  const ids = Array.isArray(req.body.members) ? [...new Set(req.body.members.map(String))] : [];
  if (!name || name.length > 60 || !ids.length || ids.length > 50 || ids.some((id) => !mongoose.isValidObjectId(id) || id === req.user.id)) {
    return res.status(400).json({ message: "Enter a group name and select up to 50 friends." });
  }
  try {
    const user = await userModel.findById(req.user.id).select("friends").lean();
    const friends = new Set((user?.friends || []).map(String));
    if (!ids.every((id) => friends.has(id))) return res.status(403).json({ message: "You can only add your friends." });
    const group = await Conversation.create({ kind: "group", groupName: name, participants: [req.user.id, ...ids], admins: [req.user.id] });
    const populated = await populateGroup(group._id);
    const io = req.app.get("io");
    if (io) {
      try { group.participants.forEach((id) => io.in(String(id)).socketsJoin(`conv:${group._id}`)); }
      catch (error) { console.error("Group socket join error:", error.message); }
    }
    publishGroup(req, populated);
    res.status(201).json(populated);
  } catch (error) {
    console.error("Create group error:", error.message);
    res.status(500).json({ message: "Failed to create group." });
  }
});

router.patch("/groups/:groupId", (req, res, next) => {
  groupUpload.single("icon")(req, res, (error) => error ? res.status(400).json({ message: error.code === "LIMIT_FILE_SIZE" ? "Group icon must be smaller than 2 MB." : "Could not upload the group icon." }) : next());
}, async (req, res) => {
  const { groupId } = req.params;
  if (!mongoose.isValidObjectId(groupId)) return res.status(400).json({ message: "Invalid group." });
  const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
  if (!name || name.length > 60) return res.status(400).json({ message: "Enter a group name of up to 60 characters." });
  const file = req.file;
  if (file) {
    const data = file.buffer;
    const png = data.length > 8 && data.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
    const jpeg = data.length > 3 && data[0] === 255 && data[1] === 216 && data[2] === 255;
    const webp = data.length > 12 && data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP";
    if (!png && !jpeg && !webp) return res.status(400).json({ message: "Choose a PNG, JPEG, or WebP image." });
    file.detectedType = png ? "image/png" : jpeg ? "image/jpeg" : "image/webp";
  }
  try {
    const update = { groupName: name };
    if (file) update.groupIcon = { data: file.buffer, contentType: file.detectedType };
    else if (req.body.removeIcon === "true") update.groupIcon = null;
    const updated = await Conversation.findOneAndUpdate({ _id: groupId, kind: "group", participants: req.user.id, admins: req.user.id }, { $set: update }, { new: true });
    if (!updated) return res.status(403).json({ message: "Only group admins can edit group details." });
    const populated = await populateGroup(groupId);
    publishGroup(req, populated);
    res.json(populated);
  } catch (error) { console.error("Update group error:", error.message); res.status(500).json({ message: "Could not update the group." }); }
});

router.post("/groups/:groupId/members", async (req, res) => {
  const { groupId } = req.params;
  const ids = Array.isArray(req.body.members) ? [...new Set(req.body.members.map(String))] : [];
  if (!mongoose.isValidObjectId(groupId) || !ids.length || ids.length > 50 || ids.some((id) => !mongoose.isValidObjectId(id))) return res.status(400).json({ message: "Choose friends to add." });
  try {
    const group = await Conversation.findOne({ _id: groupId, kind: "group", participants: req.user.id, admins: req.user.id }).lean();
    if (!group) return res.status(403).json({ message: "Only admins can add members." });
    const user = await userModel.findById(req.user.id).select("friends").lean();
    const friends = new Set((user?.friends || []).map(String));
    if (!ids.every((id) => friends.has(id))) return res.status(403).json({ message: "You can only add your friends." });
    const newIds = ids.filter((id) => !group.participants.some((member) => String(member) === id));
    if (group.participants.length + newIds.length > 51) return res.status(400).json({ message: "Groups can have up to 51 members." });
    const updated = await Conversation.findOneAndUpdate({ _id: groupId, admins: req.user.id }, { $addToSet: { participants: { $each: newIds } } }, { new: true });
    if (!updated) return res.status(403).json({ message: "Only admins can add members." });
    const populated = await populateGroup(groupId);
    const io = req.app.get("io");
    if (io) { try { newIds.forEach((id) => io.in(id).socketsJoin(`conv:${groupId}`)); } catch (error) { console.error("Group socket join error:", error.message); } }
    publishGroup(req, populated);
    res.json(populated);
  } catch (error) { console.error("Add group members error:", error.message); res.status(500).json({ message: "Could not add members." }); }
});

router.delete("/groups/:groupId/members/:memberId", async (req, res) => {
  const { groupId, memberId } = req.params;
  if (!mongoose.isValidObjectId(groupId) || !mongoose.isValidObjectId(memberId)) return res.status(400).json({ message: "Invalid group member." });
  try {
    const group = await Conversation.findOne({ _id: groupId, kind: "group", participants: req.user.id }).lean();
    if (!group) return res.status(404).json({ message: "Group not found." });
    if (memberId !== req.user.id && !group.admins.some((id) => String(id) === req.user.id)) return res.status(403).json({ message: "Only admins can remove members." });
    const filter = { _id: groupId, participants: { $all: [req.user.id, memberId] }, "participants.1": { $exists: true } };
    if (memberId !== req.user.id) filter.admins = req.user.id;
    filter.$or = [{ admins: { $ne: memberId } }, { "admins.1": { $exists: true } }];
    const updated = await Conversation.findOneAndUpdate(filter, { $pull: { participants: memberId, admins: memberId } }, { new: true });
    if (!updated) return res.status(400).json({ message: "The group must keep at least one admin and one other member." });
    const io = req.app.get("io");
    if (io) { try { io.voiceCalls?.removeMember(groupId, memberId); io.to(memberId).emit("groupRemoved", { groupId }); io.in(memberId).socketsLeave(`conv:${groupId}`); } catch (error) { console.error("Group socket leave error:", error.message); } }
    const populated = await populateGroup(groupId);
    publishGroup(req, populated);
    res.json({ group: populated });
  } catch (error) { console.error("Remove group member error:", error.message); res.status(500).json({ message: "Could not remove member." }); }
});

router.patch("/groups/:groupId/admins/:memberId", async (req, res) => {
  const { groupId, memberId } = req.params;
  const { isAdmin } = req.body;
  if (!mongoose.isValidObjectId(groupId) || !mongoose.isValidObjectId(memberId) || typeof isAdmin !== "boolean") return res.status(400).json({ message: "Invalid admin change." });
  try {
    const group = await Conversation.findOne({ _id: groupId, kind: "group", participants: req.user.id });
    if (!group) return res.status(404).json({ message: "Group not found." });
    if (!group.admins.some((id) => String(id) === req.user.id)) return res.status(403).json({ message: "Only admins can manage admins." });
    if (!group.participants.some((id) => String(id) === memberId)) return res.status(400).json({ message: "That user is not a group member." });
    const filter = { _id: groupId, kind: "group", participants: memberId, admins: req.user.id };
    if (!isAdmin) filter["admins.1"] = { $exists: true };
    const updated = await Conversation.findOneAndUpdate(filter, isAdmin ? { $addToSet: { admins: memberId } } : { $pull: { admins: memberId } }, { new: true });
    if (!updated) return res.status(400).json({ message: "A group must have at least one admin, and only admins can change roles." });
    const populated = await populateGroup(groupId);
    const io = req.app.get("io");
    if (io) updated.participants.forEach((id) => io.to(String(id)).emit("groupUpdated", populated));
    res.json(populated);
  } catch (error) {
    console.error("Update group admin error:", error.message);
    res.status(500).json({ message: "Failed to update admin." });
  }
});

// ——— Get unread message counts across all conversations ———
router.get("/unread-count", async (req, res) => {
  try {
    const userId = req.user.id;
    const conversations = await Conversation.find({ participants: userId }).select("_id").lean();
    const convIds = conversations.map((c) => c._id);

    const unreadAgg = await Message.aggregate([
      {
        $match: {
          conversation: { $in: convIds },
          readBy: { $ne: new mongoose.Types.ObjectId(userId) },
        },
      },
      {
        $group: {
          _id: "$conversation",
          count: { $sum: 1 },
        },
      },
    ]);

    const byConversation = {};
    let totalUnreadMessages = 0;
    unreadAgg.forEach((item) => {
      byConversation[item._id.toString()] = item.count;
      totalUnreadMessages += item.count;
    });

    res.json({
      unreadConversationsCount: unreadAgg.length,
      totalUnreadMessages,
      byConversation,
    });
  } catch (err) {
    console.error("Get unread-count error:", err.message);
    res.status(500).json({ message: "Failed to get unread count" });
  }
});

// ——— Get or create a DM conversation with a user ———
router.post("/conversation/:userId", async (req, res) => {
  const myId = req.user.id;
  const { userId } = req.params;
  const compact = req.query.compact === "1";

  try {
    // Check if conversation already exists
    let conversation = await Conversation.findOne({
      kind: "dm",
      participants: { $all: [myId, userId], $size: 2 },
    });

    if (!conversation) {
      // Verify the other user exists and is a friend
      const me = await userModel.findById(myId).lean();
      if (!me.friends?.some((id) => id.toString() === userId)) {
        return res.status(403).json({ message: "You can only chat with friends" });
      }

      conversation = new Conversation({
        participants: [myId, userId],
        kind: "dm",
      });
      await conversation.save();
    }

    // Populate participant info
    const populated = await Conversation.findById(conversation._id)
      .populate("participants", compact ? "name username status lastSeen" : "name username profilePic status lastSeen")
      .lean();

    // Map participant profilePics
    populated.participants = populated.participants.map((p) => ({
      ...p,
      ...(compact ? { avatarPath: `/community/feed/avatar/${p._id}` } : {}),
      profilePic: p.profilePic?.data
        ? { data: p.profilePic.data.toString("base64"), contentType: p.profilePic.contentType }
        : null,
    }));

    res.json(populated);
  } catch (err) {
    console.error("Get/create conversation error:", err.message);
    res.status(500).json({ message: "Failed to get conversation" });
  }
});

// ——— Get all conversations for the current user ———
router.get("/conversations", async (req, res) => {
  try {
    const userId = req.user.id;
    const compact = req.query.compact === "1";
    const conversations = await Conversation.find({
      participants: userId,
    })
      .populate("participants", compact ? "name username status lastSeen" : "name username profilePic status lastSeen")
      .sort({ updatedAt: -1 })
      .lean();

    const convIds = conversations.map((c) => c._id);

    // Get unread counts per conversation in one aggregation
    const unreadAgg = await Message.aggregate([
      {
        $match: {
          conversation: { $in: convIds },
          readBy: { $ne: new mongoose.Types.ObjectId(userId) },
        },
      },
      {
        $group: {
          _id: "$conversation",
          count: { $sum: 1 },
        },
      },
    ]);

    const unreadMap = new Map(unreadAgg.map((u) => [u._id.toString(), u.count]));

    // Map profilePics and unreadCount for each participant
    const mapped = conversations.map((conv) => ({
      ...conv,
      groupIcon: conv.groupIcon?.data ? { data: conv.groupIcon.data.toString("base64"), contentType: conv.groupIcon.contentType } : null,
      unreadCount: unreadMap.get(conv._id.toString()) || 0,
      participants: conv.participants.map((p) => ({
        ...p,
        ...(compact ? { avatarPath: `/community/feed/avatar/${p._id}` } : {}),
        profilePic: p.profilePic?.data
          ? { data: p.profilePic.data.toString("base64"), contentType: p.profilePic.contentType }
          : null,
      })),
    }));

    res.json(mapped);
  } catch (err) {
    console.error("Get conversations error:", err.message);
    res.status(500).json({ message: "Failed to get conversations" });
  }
});

// ——— Get messages for a conversation ———
router.get("/messages/:conversationId", async (req, res) => {
  const { conversationId } = req.params;
  const limit = parseInt(req.query.limit) || 50;
  const before = req.query.before; // cursor-based pagination

  try {
    // Verify user is part of this conversation
    const conversation = await Conversation.findById(conversationId).lean();
    if (!conversation) return res.status(404).json({ message: "Conversation not found" });
    if (!conversation.participants.some((id) => id.toString() === req.user.id)) {
      return res.status(403).json({ message: "Not a participant" });
    }

    const query = { conversation: conversationId };
    if (before) query.createdAt = { $lt: new Date(before) };

    const messages = await Message.find(query)
      .sort({ createdAt: -1 })
      .limit(limit)
      .populate("sender", "name username")
      .lean();

    // Mark messages as read
    const unreadIds = messages
      .filter((m) => !m.readBy?.some((id) => id.toString() === req.user.id))
      .map((m) => m._id);

    if (unreadIds.length) {
      await Message.updateMany(
        { _id: { $in: unreadIds } },
        { $addToSet: { readBy: req.user.id } }
      );
      const io = req.app.get("io");
      if (io) {
        io.to(`conv:${conversationId}`).emit("messagesRead", {
          conversationId,
          userId: req.user.id,
        });
      }
    }

    res.json(messages.reverse()); // return in chronological order
  } catch (err) {
    console.error("Get messages error:", err.message);
    res.status(500).json({ message: "Failed to get messages" });
  }
});

// ——— Send a message (REST fallback — primary path is Socket.IO) ———
router.post("/messages", async (req, res) => {
  const { conversationId, text, media } = req.body;
  const senderId = req.user.id;

  if (!conversationId || (!text?.trim() && !media)) {
    return res.status(400).json({ message: "conversationId and text or media required" });
  }

  try {
    const conversation = await Conversation.findById(conversationId);
    if (!conversation) return res.status(404).json({ message: "Conversation not found" });
    if (!conversation.participants.some((id) => id.toString() === senderId)) {
      return res.status(403).json({ message: "Not a participant" });
    }

    const message = new Message({
      conversation: conversationId,
      sender: senderId,
      text: text?.trim() || "",
      media: media || {},
      readBy: [senderId],
    });
    await message.save();

    // Update last message on conversation
    conversation.lastMessage = {
      text: message.text || (media ? "Media" : ""),
      sender: senderId,
      timestamp: message.createdAt,
    };
    await conversation.save();

    // Populate sender info
    const populated = await Message.findById(message._id)
      .populate("sender", "name username")
      .lean();

    // Emit to all participants via socket
    const io = req.app.get("io");
    if (io) {
      conversation.participants.forEach((pid) => {
        if (pid.toString() !== senderId) {
          io.to(pid.toString()).emit("newMessage", populated);
        }
      });
    }

    res.status(201).json(populated);
  } catch (err) {
    console.error("Send message error:", err.message);
    res.status(500).json({ message: "Failed to send message" });
  }
});

module.exports = router;
