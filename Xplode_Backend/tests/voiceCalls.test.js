const test = require("node:test");
const assert = require("node:assert/strict");
const Conversation = require("../models/Conversation");
const Notification = require("../models/notification");
const createVoiceCalls = require("../services/voiceCalls");
const chatRouter = require("../routes/chat");

test("voice calls require membership and relay only between joined participants", async (t) => {
  const alice = "111111111111111111111111";
  const bob = "222222222222222222222222";
  const stranger = "333333333333333333333333";
  const charlie = "444444444444444444444444";
  const conversationId = "aaaaaaaaaaaaaaaaaaaaaaaa";
  const events = [];
  const sockets = new Map();
  const io = { sockets: { sockets }, to(target) { return { emit(event, payload) { events.push({ target, event, payload }); } }; } };
  const conversation = { kind: "group", groupName: "Squad", participants: [alice, bob, charlie] };
  t.mock.method(Conversation, "findById", () => ({ select() { return this; }, async lean() { return conversation; } }));
  t.mock.method(Notification, "findOneAndUpdate", async () => ({}));
  const register = createVoiceCalls(io, { maxParticipants: 2 });
  const makeSocket = (id, userId) => {
    const handlers = {};
    const socket = { id, userId, userName: id, connected: true, on(event, callback) { handlers[event] = callback; }, join() {}, leave() {}, handlers };
    sockets.set(id, socket); register(socket); return socket;
  };
  const a = makeSocket("alice-socket", alice);
  const b = makeSocket("bob-socket", bob);
  const c = makeSocket("stranger-socket", stranger);
  const d = makeSocket("charlie-socket", charlie);
  const request = async (socket, event, data) => { let response; await socket.handlers[event](data, (value) => { response = value; }); return response; };

  assert.match((await request(c, "voice:start", { conversationId })).error, /unavailable/i);
  const started = await request(a, "voice:start", { conversationId });
  const call = started.call;
  assert.ok(call.callId);
  assert.ok(events.some((event) => event.target === bob && event.event === "voice:incoming"));
  assert.match((await request(c, "voice:join", call)).error, /unavailable/i);
  assert.match((await request(a, "voice:start", { conversationId })).error, /already/i);
  const joined = await request(b, "voice:join", call);
  assert.deepEqual(joined.peers, [a.id]);
  assert.match((await request(d, "voice:join", call)).error, /limited to 2/);

  await c.handlers["voice:signal"]({ ...call, peerId: a.id, signal: { description: { type: "offer", sdp: "v=0" } } });
  assert.equal(events.filter((event) => event.event === "voice:signal").length, 0);
  await b.handlers["voice:signal"]({ ...call, peerId: a.id, signal: { description: { type: "offer", sdp: "v=0" } } });
  assert.equal(events.filter((event) => event.event === "voice:signal").length, 1);
  assert.equal(events.find((event) => event.event === "voice:signal").payload.peerUserId, bob);
  register.removeMember(conversationId, bob);
  assert.ok(events.some((event) => event.target === b.id && event.event === "voice:ended" && event.payload.reason === "removed"));
  await b.handlers["voice:signal"]({ ...call, peerId: a.id, signal: { description: { type: "offer", sdp: "v=0" } } });
  assert.equal(events.filter((event) => event.event === "voice:signal").length, 1);
  a.handlers["voice:leave"](call);
  assert.equal((await request(a, "voice:status", { conversationId })).call, null);
  await new Promise((resolve) => setImmediate(resolve));
});

test("ICE credentials are temporary and never expose the TURN shared secret", async (t) => {
  t.mock.method(Date, "now", () => 1000000);
  const oldUrls = process.env.VOICE_TURN_URLS;
  const oldSecret = process.env.VOICE_TURN_SECRET;
  process.env.VOICE_TURN_URLS = "turn:relay.example:3478,turns:relay.example:5349";
  process.env.VOICE_TURN_SECRET = "private-test-secret";
  t.after(() => {
    if (oldUrls === undefined) delete process.env.VOICE_TURN_URLS; else process.env.VOICE_TURN_URLS = oldUrls;
    if (oldSecret === undefined) delete process.env.VOICE_TURN_SECRET; else process.env.VOICE_TURN_SECRET = oldSecret;
  });
  const handler = chatRouter.stack.find((layer) => layer.route?.path === "/ice").route.stack[0].handle;
  const response = { set(name, value) { this.headers = { [name]: value }; return this; }, json(value) { this.body = value; return this; } };
  handler({ user: { id: "111111111111111111111111" } }, response);
  const turn = response.body.iceServers[1];
  assert.deepEqual(turn.urls, ["turn:relay.example:3478", "turns:relay.example:5349"]);
  assert.equal(turn.username, "4600:111111111111111111111111");
  assert.notEqual(turn.credential, process.env.VOICE_TURN_SECRET);
  assert.equal(response.headers["Cache-Control"], "no-store");
});
