const { randomUUID } = require("node:crypto");
const mongoose = require("mongoose");
const Conversation = require("../models/Conversation");
const { createNotification } = require("./notifications");

// Small peer-to-peer calls. A shared call service/SFU is needed for multi-node
// deployments and larger rooms.
module.exports = function createVoiceCalls(io, { maxParticipants = 8, ringMs = 45000 } = {}) {
  const calls = new Map();
  const busy = new Map();
  const recentStarts = new Map();
  const room = (id) => `voice:${id}`;
  const respond = (callback, result) => { if (typeof callback === "function") callback(result); };
  const publicCall = (call) => ({ callId: call.id, conversationId: call.conversationId, name: call.name, callerName: call.callerName, kind: call.kind });
  const end = (call, reason) => {
    if (!calls.has(call.conversationId)) return;
    clearTimeout(call.timer);
    calls.delete(call.conversationId);
    for (const [socketId, userId] of call.members) {
      if (busy.get(userId) === call.id) busy.delete(userId);
      io.to(socketId).emit("voice:ended", { ...publicCall(call), reason });
      io.sockets.sockets.get(socketId)?.leave(room(call.id));
    }
    for (const id of call.recipients) io.to(id).emit("voice:ended", { ...publicCall(call), reason });
    io.to(room(call.id)).emit("voice:ended", { ...publicCall(call), reason });
  };
  const leave = (socket, call) => {
    if (!call || !call.members.has(socket.id)) return;
    call.members.delete(socket.id);
    if (busy.get(socket.userId) === call.id) busy.delete(socket.userId);
    socket.leave(room(call.id));
    io.to(room(call.id)).emit("voice:peer-left", { callId: call.id, peerId: socket.id });
    if (!call.members.size || (call.kind === "dm" && call.connected && call.members.size < 2)) end(call, "ended");
  };
  const find = (data) => {
    if (!data || typeof data.conversationId !== "string" || typeof data.callId !== "string") return null;
    const call = calls.get(data.conversationId);
    return call?.id === data.callId ? call : null;
  };
  const isMember = (conversation, id) => conversation?.participants?.some((member) => String(member._id || member) === String(id));

  function registerVoiceHandlers(socket) {
    socket.on("voice:status", async (data, callback) => {
      try {
        if (typeof data?.conversationId !== "string" || !mongoose.isValidObjectId(data.conversationId)) return respond(callback, { error: "Invalid conversation." });
        const conversation = await Conversation.findById(data.conversationId).select("participants").lean();
        if (!isMember(conversation, socket.userId)) return respond(callback, { error: "Conversation unavailable." });
        const call = calls.get(data.conversationId);
        respond(callback, { call: call ? publicCall(call) : null });
      } catch { respond(callback, { error: "Could not check the call." }); }
    });
    socket.on("voice:start", async (data, callback) => {
      try {
        const conversationId = data?.conversationId;
        if (typeof conversationId !== "string" || !mongoose.isValidObjectId(conversationId)) return respond(callback, { error: "Invalid conversation." });
        const conversation = await Conversation.findById(conversationId).select("participants kind groupName").lean();
        if (!socket.connected) return;
        if (!isMember(conversation, socket.userId)) return respond(callback, { error: "Conversation unavailable." });
        if (busy.has(socket.userId)) return respond(callback, { error: "You are already in a call." });
        if (calls.has(conversationId)) return respond(callback, { error: "A call is already active in this chat." });
        const now = Date.now();
        const attempts = (recentStarts.get(socket.userId) || []).filter((time) => now - time < 60000);
        if (attempts.length >= 6) return respond(callback, { error: "Too many calls. Please wait a minute." });
        attempts.push(now);
        recentStarts.set(socket.userId, attempts);
        const timer = setTimeout(() => { if (recentStarts.get(socket.userId) === attempts) recentStarts.delete(socket.userId); }, 60000);
        timer.unref?.();
        const recipients = conversation.participants.map(String);
        if (recipients.length < 2) return respond(callback, { error: "There is no one to call." });
        const call = { id: randomUUID(), conversationId, kind: conversation.kind, name: conversation.kind === "group" ? conversation.groupName : "", callerName: String(socket.userName || "A friend").slice(0, 80), recipients, members: new Map([[socket.id, socket.userId]]), connected: false };
        calls.set(conversationId, call);
        busy.set(socket.userId, call.id);
        socket.join(room(call.id));
        call.timer = setTimeout(() => {
          if (call.members.size === 1 && !call.connected) end(call, "unanswered");
          else for (const id of call.recipients) io.to(id).emit("voice:ring-ended", publicCall(call));
        }, ringMs);
        call.timer.unref?.();
        respond(callback, { call: publicCall(call), peers: [] });
        for (const id of recipients) {
          if (id === socket.userId) continue;
          io.to(id).emit("voice:incoming", publicCall(call));
          createNotification({ recipient: id, type: "voice_call", eventKey: call.id, title: `${call.callerName} called you`, body: call.name ? `Voice call in ${call.name}` : "Voice call", targetId: conversationId })
            .then(() => io.to(id).emit("notification:new"))
            .catch((error) => console.error("Call notification error:", error.message));
        }
      } catch (error) { console.error("Start call error:", error.message); respond(callback, { error: "Could not start the call." }); }
    });

    socket.on("voice:join", async (data, callback) => {
      try {
        const call = find(data);
        if (!call) return respond(callback, { error: "This call has ended." });
        const conversation = await Conversation.findById(call.conversationId).select("participants").lean();
        if (!socket.connected) return;
        if (!isMember(conversation, socket.userId) || !calls.has(call.conversationId)) return respond(callback, { error: "Conversation unavailable." });
        if (busy.has(socket.userId)) return respond(callback, { error: "You are already in a call." });
        if (call.members.size >= maxParticipants) return respond(callback, { error: `This call is limited to ${maxParticipants} participants.` });
        const peers = [...call.members.keys()];
        call.members.set(socket.id, socket.userId);
        busy.set(socket.userId, call.id);
        call.connected = true;
        socket.join(room(call.id));
        respond(callback, { call: publicCall(call), peers });
        io.to(socket.userId).emit("voice:ring-ended", publicCall(call));
        io.to(room(call.id)).emit("voice:participants", { callId: call.id, count: call.members.size });
      } catch (error) { console.error("Join call error:", error.message); respond(callback, { error: "Could not join the call." }); }
    });

    socket.on("voice:decline", (data) => {
      const call = find(data);
      if (!call || !call.recipients.includes(socket.userId) || call.members.has(socket.id)) return;
      io.to(socket.userId).emit("voice:ring-ended", publicCall(call));
      if (call.kind === "dm" && call.members.size === 1) end(call, "declined");
    });
    socket.on("voice:leave", (data) => leave(socket, find(data)));
    socket.on("voice:signal", async (data) => {
      const call = find(data);
      if (!call || !call.members.has(socket.id) || !call.members.has(data?.peerId) || socket.id === data.peerId) return;
      const signal = data.signal;
      if (!signal || typeof signal !== "object" || (!signal.description && !signal.candidate)) return;
      if (signal.description && (!["offer", "answer"].includes(signal.description.type) || typeof signal.description.sdp !== "string")) return;
      if (signal.candidate && typeof signal.candidate.candidate !== "string") return;
      try {
        if (JSON.stringify(signal).length > 20000) return;
        const conversation = await Conversation.findById(call.conversationId).select("participants").lean();
        if (!isMember(conversation, socket.userId) || !isMember(conversation, call.members.get(data.peerId)) || find(data) !== call || !call.members.has(socket.id) || !call.members.has(data.peerId)) return;
        io.to(data.peerId).emit("voice:signal", { ...publicCall(call), peerId: socket.id, peerUserId: socket.userId, peerName: String(socket.userName || "Participant").slice(0, 80), signal });
      } catch { /* Invalid signaling data or conversation unavailable. */ }
    });
    socket.on("disconnect", () => {
      for (const call of calls.values()) if (call.members.has(socket.id)) leave(socket, call);
    });
  }
  registerVoiceHandlers.removeMember = (conversationId, userId) => {
    const call = calls.get(String(conversationId));
    if (!call) return;
    for (const [socketId, memberId] of call.members) {
      if (memberId !== String(userId)) continue;
      const member = io.sockets.sockets.get(socketId);
      if (member) { io.to(socketId).emit("voice:ended", { ...publicCall(call), reason: "removed" }); leave(member, call); }
    }
    call.recipients = call.recipients.filter((id) => id !== String(userId));
    io.to(String(userId)).emit("voice:ring-ended", publicCall(call));
  };
  return registerVoiceHandlers;
};
