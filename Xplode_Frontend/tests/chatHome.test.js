import test from "node:test";
import assert from "node:assert/strict";
import { recentChatItems } from "../src/utils/chatHome.js";

test("chat home picks the three most recent real conversations without mutating the list", () => {
  const me = { _id: "me", name: "Me" };
  const friend = { _id: "friend", name: "Friend", username: "friend1" };
  const conversations = [
    { _id: "old", kind: "dm", participants: [me, friend], updatedAt: "2026-01-01", lastMessage: { text: "old" } },
    { _id: "group", kind: "group", groupName: "Squad", participants: [me, friend], updatedAt: "2026-04-01", lastMessage: { text: "Ready?" } },
    { _id: "new", kind: "dm", participants: [me, friend], updatedAt: "2026-03-01" },
    { _id: "middle", kind: "dm", participants: [me, friend], updatedAt: "2026-02-01", lastMessage: { text: "Hi" } },
  ];
  const result = recentChatItems(conversations, "me");
  assert.deepEqual(result.map((item) => item.conversation._id), ["group", "new", "middle"]);
  assert.equal(result[0].preview, "Ready?");
  assert.equal(result[1].preview, "@friend1");
  assert.deepEqual(conversations.map((item) => item._id), ["old", "group", "new", "middle"]);
});

test("chat home skips invalid DMs and gives empty groups a real member count", () => {
  const result = recentChatItems([
    { _id: "broken", kind: "dm", participants: [{ _id: "me" }] },
    { _id: "group", kind: "group", groupName: "Friends", participants: [{ _id: "me" }, { _id: "other" }] },
  ], "me");
  assert.equal(result.length, 1);
  assert.equal(result[0].preview, "2 members");
  assert.deepEqual(recentChatItems([], "me"), []);
});
