export function recentChatItems(conversations, userId, limit = 3) {
  if (!Array.isArray(conversations)) return [];
  return conversations.flatMap((conversation) => {
    if (!conversation?._id) return [];
    const group = conversation.kind === "group";
    const members = Array.isArray(conversation.participants) ? conversation.participants : [];
    const friend = group || !userId ? null : members.find((member) => member && String(member._id || member) !== String(userId));
    if (!group && (!friend || typeof friend !== "object")) return [];
    const name = group ? conversation.groupName || "Group chat" : friend.name || friend.username || "Friend";
    const preview = typeof conversation.lastMessage?.text === "string" && conversation.lastMessage.text.trim()
      ? conversation.lastMessage.text.trim()
      : group ? `${members.length} ${members.length === 1 ? "member" : "members"}` : friend.username ? `@${friend.username}` : "Start a conversation";
    const timestamp = Date.parse(conversation.updatedAt || "") || Date.parse(conversation.lastMessage?.timestamp || "") || 0;
    return [{ conversation, friend, group, name, preview, timestamp }];
  }).sort((a, b) => b.timestamp - a.timestamp).slice(0, limit);
}
