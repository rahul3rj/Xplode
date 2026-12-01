import { useEffect, useRef, useState, useCallback } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { ArrowLeft, Check, CheckCheck, ImagePlus, Phone, Plus, Search, Send, Users, X, XCircle } from "lucide-react";
import { useSocket } from "../contexts/SocketContext";
import { useVoiceCall, VoiceCallPanel } from "../contexts/VoiceCallContext";
import axios from "../utils/axios";
import LoadingIndicator from "../components/LoadingIndicator";
import { DEFAULT_PROFILE_AVATAR, profileImageSrc } from "../utils/profileArtwork";
import { usePreferences } from "../utils/preferences";
import { recentChatItems } from "../utils/chatHome";
import "./community.css";
import "./chat.css";

let chatCache = null;
function currentChatCache() {
  const token = localStorage.getItem("token");
  if (!token) { chatCache = null; return null; }
  if (!chatCache || chatCache.token !== token || Date.now() - chatCache.updatedAt > 5 * 60 * 1000) {
    chatCache = { token, updatedAt: Date.now(), friends: null, conversations: null, messages: new Map() };
  }
  return chatCache;
}

function chatParticipant(participant) {
  if (!participant?.avatarPath) return participant;
  return { ...participant, profilePic: `${axios.defaults.baseURL.replace(/\/$/, "")}${participant.avatarPath}` };
}

function chatConversation(conversation) {
  return { ...conversation, participants: (conversation.participants || []).map(chatParticipant) };
}

function ChatAvatar({ participant, isGroup, group }) {
  const pic = profileImageSrc(participant?.profilePic);
  const [loaded, setLoaded] = useState(null);
  const [failed, setFailed] = useState(null);

  if (isGroup) {
    const icon = group?.groupIcon?.data ? profileImageSrc(group.groupIcon) : null;
    return <span className="chat-demo-avatar chat-demo-avatar--group" aria-hidden="true">{icon ? <img src={icon} alt="" /> : <Users size={19} />}</span>;
  }

  return (
    <span className="chat-demo-avatar chat-demo-avatar--person" aria-hidden="true">
      <img src={DEFAULT_PROFILE_AVATAR} alt="" />
      {pic !== DEFAULT_PROFILE_AVATAR && failed !== pic && <img src={pic} alt="" loading="lazy" style={{ opacity: loaded === pic ? 1 : 0 }} onLoad={() => setLoaded(pic)} onError={() => setFailed(pic)} />}
    </span>
  );
}

function FriendRequestPanel({ onAccepted }) {
  const [requests, setRequests] = useState({ received: [], sent: [] });
  const [loading, setLoading] = useState(true);

  const fetchRequests = useCallback(async () => {
    try {
      const { data } = await axios.get("/friends/requests");
      setRequests(data);
    } catch { /* ignore */ }
    setLoading(false);
  }, []);

  useEffect(() => { fetchRequests(); }, [fetchRequests]);

  const accept = async (userId) => {
    try {
      await axios.post(`/friends/accept/${userId}`);
      fetchRequests();
      onAccepted?.();
    } catch { /* ignore */ }
  };

  const reject = async (userId) => {
    try {
      await axios.post(`/friends/reject/${userId}`);
      fetchRequests();
    } catch { /* ignore */ }
  };

  if (loading) return null;
  if (!requests.received.length) return null;

  return (
    <div className="chat-requests">
      <span className="chat-requests-label">Friend requests</span>
      {requests.received.map((user) => (
        <div key={user._id} className="chat-request-row">
          <ChatAvatar participant={user} />
          <span className="chat-request-info">
            <strong>{user.name}</strong>
            {user.username && <small>@{user.username}</small>}
          </span>
          <button type="button" className="chat-request-accept" onClick={() => accept(user._id)} aria-label="Accept"><Check size={16} /></button>
          <button type="button" className="chat-request-reject" onClick={() => reject(user._id)} aria-label="Reject"><XCircle size={16} /></button>
        </div>
      ))}
    </div>
  );
}

export default function Chat() {
  const { enterToSend } = usePreferences();
  const voice = useVoiceCall();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const requestedConversation = searchParams.get("conversation");
  const requestedFriend = searchParams.get("friend");
  const openedFromLink = useRef(null);
  const [cache] = useState(currentChatCache);
  const {
    socket,
    socketConnected,
    onlineUsers,
    unreadByConversation,
    setActiveConversationId,
    markConversationAsRead,
  } = useSocket() || {};

  const [friends, setFriends] = useState(() => cache?.friends || []);
  const [sessionValid, setSessionValid] = useState(true);
  const [conversations, setConversations] = useState(() => cache?.conversations || []);
  const [conversationsReady, setConversationsReady] = useState(() => Boolean(cache?.conversations));
  const [conversationsError, setConversationsError] = useState("");
  const [activeConversation, setActiveConversation] = useState(null);
  const [availableCall, setAvailableCall] = useState(null);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const [attachment, setAttachment] = useState(null);
  const [loadingFriends, setLoadingFriends] = useState(() => !cache?.friends);
  const [friendsError, setFriendsError] = useState("");
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [chatError, setChatError] = useState("");
  const [typingUser, setTypingUser] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [groupDialog, setGroupDialog] = useState(null);
  const [groupName, setGroupName] = useState("");
  const [groupMembers, setGroupMembers] = useState([]);
  const [groupError, setGroupError] = useState("");
  const [groupBusy, setGroupBusy] = useState(false);
  const [editingGroupName, setEditingGroupName] = useState("");
  const [groupIcon, setGroupIcon] = useState(null);
  const [removeGroupIcon, setRemoveGroupIcon] = useState(false);
  const [membersToAdd, setMembersToAdd] = useState([]);
  const messagesRef = useRef(null);
  const mediaInput = useRef(null);
  const objectUrls = useRef([]);
  const typingTimeout = useRef(null);
  const selection = useRef({ sequence: 0, conversationId: null, received: [] });

  useEffect(() => {
    if (!cache || localStorage.getItem("token") !== cache.token) return;
    if (!loadingFriends && !friendsError) cache.friends = friends;
    if (conversationsReady) cache.conversations = conversations;
    cache.updatedAt = Date.now();
  }, [cache, friends, conversations, conversationsReady, friendsError, loadingFriends]);

  useEffect(() => {
    if (!cache || !activeConversation?._id || loadingMessages || chatError || localStorage.getItem("token") !== cache.token) return;
    cache.messages.set(activeConversation._id, messages.filter((message) => !message.media?.url?.startsWith("blob:")).slice(-50));
    while (cache.messages.size > 20) cache.messages.delete(cache.messages.keys().next().value);
    cache.updatedAt = Date.now();
  }, [cache, activeConversation?._id, messages, loadingMessages, chatError]);

  useEffect(() => () => { selection.current.sequence += 1; }, []);

  useEffect(() => {
    const handleSessionChange = (event) => {
      if (event.key !== "token" || localStorage.getItem("token") === cache?.token) return;
      selection.current.sequence += 1;
      selection.current.conversationId = null;
      cache?.messages.clear();
      chatCache = null;
      setSessionValid(false);
      setFriends([]);
      setConversations([]);
      setActiveConversation(null);
      setMessages([]);
      setLoadingFriends(false);
      setLoadingMessages(false);
      setConversationsReady(false);
      setConversationsError("");
      setFriendsError("Your session changed. Sign in again to load chats.");
    };
    window.addEventListener("storage", handleSessionChange);
    return () => window.removeEventListener("storage", handleSessionChange);
  }, [cache]);

  // Sync active conversation with socket context
  useEffect(() => {
    setActiveConversationId?.(activeConversation?._id || null);
    return () => {
      setActiveConversationId?.(null);
    };
  }, [activeConversation, setActiveConversationId]);

  // Fetch friends list
  const fetchFriends = useCallback(async () => {
    try {
      const { data } = await axios.get("/friends", { params: { compact: 1 } });
      if (localStorage.getItem("token") === cache?.token && Array.isArray(data)) { setFriends(data.map(chatParticipant)); setFriendsError(""); }
    } catch { if (localStorage.getItem("token") === cache?.token) setFriendsError("Could not refresh friends. Please try again."); }
    setLoadingFriends(false);
  }, [cache]);

  // Fetch conversations
  const fetchConversations = useCallback(async () => {
    try {
      const { data } = await axios.get("/chat/conversations", { params: { compact: 1 } });
      if (!Array.isArray(data)) throw new Error("Invalid conversations response");
      if (localStorage.getItem("token") === cache?.token) { setConversations(data.map(chatConversation)); setConversationsReady(true); setConversationsError(""); }
    } catch {
      if (localStorage.getItem("token") === cache?.token) { setConversationsReady(true); setConversationsError("Could not refresh your conversations."); }
    }
  }, [cache]);

  useEffect(() => {
    fetchFriends();
    fetchConversations();
  }, [fetchFriends, fetchConversations]);

  // Get the "other" participant in a DM
  const getOtherParticipant = useCallback((conversation) => {
    let myId = null;
    try {
      const t = localStorage.getItem("token");
      if (t) myId = JSON.parse(atob(t.split(".")[1])).id;
    } catch { /* ignore */ }
    return conversation.participants?.find((p) => (p._id || p) !== myId) || conversation.participants?.[0];
  }, []);

  const loadConversation = useCallback(async (conversation, sequence) => {
    if (selection.current.sequence !== sequence) return;
    const conversationId = conversation._id;
    selection.current.conversationId = conversationId;
    selection.current.received = [];
    selection.current.loading = true;
    const cachedMessages = cache?.messages.get(conversationId);
    setActiveConversation(conversation);
    setActiveConversationId?.(conversationId);
    setMessages(cachedMessages || []);
    setLoadingMessages(!cachedMessages);
    socket?.emit("joinConversation", { conversationId });

    try {
      const { data } = await axios.get(`/chat/messages/${conversationId}`);
      if (selection.current.sequence !== sequence || localStorage.getItem("token") !== cache?.token) return;
      if (!Array.isArray(data)) throw new Error("Invalid messages response");
      const received = selection.current.received;
      setMessages((previous) => {
        const previousById = new Map(previous.map((message) => [String(message._id), message]));
        const messages = data.map((message) => {
          const prior = previousById.get(String(message._id));
          const readBy = [...(message.readBy || [])];
          for (const id of prior?.readBy || []) {
            if (!readBy.some((entry) => String(entry._id || entry) === String(id._id || id))) readBy.push(id);
          }
          return { ...message, readBy };
        });
        const ids = new Set(messages.map((message) => String(message._id)));
        for (const message of received) {
          if (!ids.has(String(message._id))) { messages.push(message); ids.add(String(message._id)); }
        }
        return messages;
      });
      markConversationAsRead?.(conversationId);
      socket?.emit("markRead", { conversationId });
      setConversations((prev) => prev.map((item) => item._id === conversationId ? { ...item, unreadCount: 0 } : item));
    } catch (err) {
      if (selection.current.sequence !== sequence) return;
      if ([403, 404].includes(err.response?.status)) {
        cache?.messages.delete(conversationId);
        setMessages([]);
        setActiveConversation(null);
        setChatError("This conversation is no longer available.");
        fetchConversations();
      } else {
        setChatError(cachedMessages ? "Could not refresh messages. Showing your recent messages." : "Could not load messages. Please try again.");
      }
      console.error("Failed to load messages:", err);
    } finally {
      if (selection.current.sequence === sequence) {
        selection.current.loading = false;
        selection.current.received = [];
        setLoadingMessages(false);
      }
    }
  }, [cache, fetchConversations, markConversationAsRead, setActiveConversationId, socket]);

  // Open or create a conversation with a friend
  const openChat = useCallback(async (friendId) => {
    const sequence = selection.current.sequence + 1;
    selection.current = { sequence, conversationId: null, received: [] };
    setChatError("");
    setDraft("");
    setAttachment(null);
    const existing = conversations.find((conversation) =>
      conversation.kind === "dm" && conversation.participants?.some((participant) => String(participant._id || participant) === String(friendId))
    );
    if (existing) return loadConversation(existing, sequence);
    setActiveConversation(null);
    setLoadingMessages(true);
    try {
      const { data } = await axios.post(`/chat/conversation/${friendId}`, null, { params: { compact: 1 } });
      if (selection.current.sequence !== sequence) return;
      const conversation = chatConversation(data);
      setConversations((previous) => [conversation, ...previous.filter((item) => item._id !== conversation._id)]);
      await loadConversation(conversation, sequence);
    } catch (err) {
      if (selection.current.sequence !== sequence) return;
      setChatError("Could not open this chat. Please try again.");
      setLoadingMessages(false);
      console.error("Failed to open chat:", err);
    }
  }, [conversations, loadConversation]);

  const openGroup = useCallback(async (group) => {
    const sequence = selection.current.sequence + 1;
    selection.current = { sequence, conversationId: null, received: [] };
    setChatError("");
    setDraft("");
    setAttachment(null);
    await loadConversation(group, sequence);
  }, [loadConversation]);

  useEffect(() => {
    if (!requestedConversation) { if (!requestedFriend) openedFromLink.current = null; return; }
    const navigationKey = `${location.key}:${requestedConversation}`;
    if (!conversationsReady || openedFromLink.current === navigationKey) return;
    const conversation = conversations.find((item) => String(item._id) === requestedConversation);
    if (!conversation) return;
    openedFromLink.current = navigationKey;
    openGroup(conversation);
  }, [requestedConversation, requestedFriend, conversationsReady, conversations, openGroup, location.key]);

  useEffect(() => {
    if (requestedConversation || !/^[a-f\d]{24}$/i.test(requestedFriend || "") || !conversationsReady || !sessionValid) return;
    const navigationKey = `${location.key}:friend:${requestedFriend}`;
    if (openedFromLink.current === navigationKey) return;
    openedFromLink.current = navigationKey;
    openChat(requestedFriend);
  }, [requestedConversation, requestedFriend, conversationsReady, sessionValid, openChat, location.key]);

  useEffect(() => {
    const conversationId = activeConversation?._id;
    if (!conversationId || !socketConnected) { setAvailableCall(null); return; }
    let active = true;
    const check = () => socket.timeout(5000).emit("voice:status", { conversationId }, (error, result) => { if (active && !error) setAvailableCall(result?.call || null); });
    const onChange = (call) => { if (call?.conversationId === conversationId) check(); };
    check();
    const timer = setInterval(check, 15000);
    socket.on("voice:incoming", onChange); socket.on("voice:ended", onChange);
    return () => { active = false; clearInterval(timer); socket.off("voice:incoming", onChange); socket.off("voice:ended", onChange); };
  }, [activeConversation?._id, socket, socketConnected]);

  const createGroup = async (event) => {
    event.preventDefault();
    setGroupBusy(true); setGroupError("");
    try {
      const { data } = await axios.post("/chat/groups", { name: groupName, members: groupMembers });
      setConversations((prev) => [data, ...prev.filter((c) => c._id !== data._id)]);
      setGroupDialog(null); setGroupName(""); setGroupMembers([]);
      await openGroup(data);
    } catch (err) { setGroupError(err.response?.data?.message || (err.response?.status === 404 ? "Group service not found. Restart the backend and try again." : !err.response ? "Could not reach the server. Check that the backend is running." : "Could not create the group. Please try again.")); }
    finally { setGroupBusy(false); }
  };

  const changeAdmin = async (memberId, isAdmin) => {
    setGroupBusy(true); setGroupError("");
    try {
      const { data } = await axios.patch(`/chat/groups/${activeConversation._id}/admins/${memberId}`, { isAdmin });
      setActiveConversation(data);
      setConversations((prev) => prev.map((c) => c._id === data._id ? { ...c, ...data } : c));
    } catch (err) { setGroupError(err.response?.data?.message || "Could not update the admin role."); }
    finally { setGroupBusy(false); }
  };

  const saveGroupDetails = async (event) => {
    event.preventDefault(); setGroupBusy(true); setGroupError("");
    try {
      const form = new FormData();
      form.append("name", editingGroupName.trim());
      if (groupIcon) form.append("icon", groupIcon);
      else if (removeGroupIcon) form.append("removeIcon", "true");
      const { data } = await axios.patch(`/chat/groups/${activeConversation._id}`, form);
      setActiveConversation(data); setGroupIcon(null); setRemoveGroupIcon(false);
      setConversations((prev) => prev.map((c) => c._id === data._id ? { ...c, ...data } : c));
    } catch (err) { setGroupError(err.response?.data?.message || "Could not save group details. Check your connection and try again."); }
    finally { setGroupBusy(false); }
  };

  const addGroupMembers = async () => {
    setGroupBusy(true); setGroupError("");
    try {
      const { data } = await axios.post(`/chat/groups/${activeConversation._id}/members`, { members: membersToAdd });
      setActiveConversation(data); setMembersToAdd([]); setGroupDialog("members");
      setConversations((prev) => prev.map((c) => c._id === data._id ? { ...c, ...data } : c));
    } catch (err) { setGroupError(err.response?.data?.message || "Could not add members."); }
    finally { setGroupBusy(false); }
  };

  const removeGroupMember = async (id) => {
    const self = String(id) === String(currentUserId);
    if (!window.confirm(self ? "Leave this group?" : "Remove this member from the group?")) return;
    setGroupBusy(true); setGroupError("");
    try {
      const { data } = await axios.delete(`/chat/groups/${activeConversation._id}/members/${id}`);
      if (self) { selection.current.sequence += 1; cache?.messages.delete(activeConversation._id); setConversations((prev) => prev.filter((c) => c._id !== activeConversation._id)); setActiveConversation(null); setGroupDialog(null); }
      else { setActiveConversation(data.group); setConversations((prev) => prev.map((c) => c._id === data.group._id ? { ...c, ...data.group } : c)); }
    } catch (err) { setGroupError(err.response?.data?.message || "Could not remove the member."); }
    finally { setGroupBusy(false); }
  };

  // Scroll to bottom on new messages
  useEffect(() => {
    const container = messagesRef.current;
    if (container) container.scrollTop = container.scrollHeight;
  }, [messages]);

  // Cleanup object URLs
  useEffect(() => {
    const urls = objectUrls.current;
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  // ——— Socket event listeners ———
  useEffect(() => {
    if (!socket) return;

    const handleNewMessage = (message) => {
      if (localStorage.getItem("token") !== cache?.token) return;
      const isActive = message.conversation === activeConversation?._id;
      if (selection.current.loading && selection.current.conversationId === message.conversation) selection.current.received.push(message);
      const cachedMessages = cache?.messages.get(message.conversation);
      if (!isActive && cachedMessages && !cachedMessages.some((item) => item._id === message._id) && !message.media?.url?.startsWith("blob:")) {
        cache.messages.set(message.conversation, [...cachedMessages, message]);
      }

      setMessages((prev) => {
        if (isActive) {
          if (prev.some((m) => m._id === message._id)) return prev;
          return [...prev, message];
        }
        return prev;
      });

      // Update conversation list (move to top, update preview and unread count)
      setConversations((prev) => {
        const updated = prev.map((conv) => {
          if (conv._id === message.conversation) {
            return {
              ...conv,
              unreadCount: isActive ? 0 : (conv.unreadCount || 0) + 1,
              lastMessage: {
                text: message.text,
                sender: message.sender?._id || message.sender,
                timestamp: message.createdAt,
              },
              updatedAt: message.createdAt,
            };
          }
          return conv;
        });
        return updated.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
      });

      // Mark as read if currently open
      if (isActive) {
        socket.emit("markRead", { conversationId: message.conversation });
        markConversationAsRead?.(message.conversation);
      }
    };

    const handleMessagesRead = ({ conversationId, userId }) => {
      if (localStorage.getItem("token") !== cache?.token) return;
      // If the other user read messages in our active conversation
      if (activeConversation?._id === conversationId) {
        setMessages((prev) =>
          prev.map((m) => {
            const readBy = m.readBy || [];
            if (!readBy.some((id) => (id._id || id) === userId)) {
              return { ...m, readBy: [...readBy, userId] };
            }
            return m;
          })
        );
      }
    };

    const handleTyping = ({ conversationId, userName }) => {
      if (localStorage.getItem("token") !== cache?.token) return;
      if (conversationId === activeConversation?._id) {
        setTypingUser(userName);
        clearTimeout(typingTimeout.current);
        typingTimeout.current = setTimeout(() => setTypingUser(null), 2500);
      }
    };

    const handleStopTyping = ({ conversationId }) => {
      if (localStorage.getItem("token") !== cache?.token) return;
      if (conversationId === activeConversation?._id) {
        setTypingUser(null);
      }
    };

    const handleFriendAccepted = () => {
      if (localStorage.getItem("token") !== cache?.token) return;
      fetchFriends();
      fetchConversations();
    };

    const handleGroupUpdated = (group) => {
      if (localStorage.getItem("token") !== cache?.token) return;
      setConversations((prev) => {
        const old = prev.find((c) => c._id === group._id);
        return old ? prev.map((c) => c._id === group._id ? { ...c, ...group } : c) : [group, ...prev];
      });
      setActiveConversation((prev) => prev?._id === group._id ? { ...prev, ...group } : prev);
    };
    const handleGroupRemoved = ({ groupId }) => {
      if (localStorage.getItem("token") !== cache?.token) return;
      cache?.messages.delete(groupId);
      if (selection.current.conversationId === groupId) {
        selection.current.sequence += 1;
        selection.current.conversationId = null;
      }
      setConversations((prev) => prev.filter((c) => c._id !== groupId));
      setActiveConversation((prev) => prev?._id === groupId ? null : prev);
      setGroupDialog(null);
    };

    socket.on("newMessage", handleNewMessage);
    socket.on("messagesRead", handleMessagesRead);
    socket.on("userTyping", handleTyping);
    socket.on("userStopTyping", handleStopTyping);
    socket.on("friendAccepted", handleFriendAccepted);
    socket.on("friendRequest", handleFriendAccepted);
    socket.on("groupUpdated", handleGroupUpdated);
    socket.on("groupRemoved", handleGroupRemoved);

    return () => {
      socket.off("newMessage", handleNewMessage);
      socket.off("messagesRead", handleMessagesRead);
      socket.off("userTyping", handleTyping);
      socket.off("userStopTyping", handleStopTyping);
      socket.off("friendAccepted", handleFriendAccepted);
      socket.off("friendRequest", handleFriendAccepted);
      socket.off("groupUpdated", handleGroupUpdated);
      socket.off("groupRemoved", handleGroupRemoved);
    };
  }, [cache, socket, activeConversation, fetchFriends, fetchConversations, markConversationAsRead]);

  // Send message
  const sendMessage = async (event) => {
    event.preventDefault();
    const text = draft.trim();
    if (!activeConversation || (!text && !attachment)) return;

    const media = attachment
      ? { url: URL.createObjectURL(attachment), type: attachment.type, name: attachment.name }
      : null;
    if (media) objectUrls.current.push(media.url);

    // Send via socket (primary) with REST fallback
    if (socket?.connected) {
      socket.emit("sendMessage", {
        conversationId: activeConversation._id,
        text,
        media,
      }, (response) => {
        if (response?.error) {
          console.error("Socket send failed:", response.error);
        }
      });
    } else {
      // REST fallback
      try {
        const { data: sent } = await axios.post("/chat/messages", {
          conversationId: activeConversation._id,
          text,
          media,
        });
        if (selection.current.conversationId === sent.conversation) {
          if (selection.current.loading) selection.current.received.push(sent);
          setMessages((prev) => prev.some((message) => message._id === sent._id) ? prev : [...prev, sent]);
        }
      } catch (err) {
        console.error("Failed to send message:", err);
      }
    }

    socket?.emit("stopTyping", { conversationId: activeConversation._id });

    setDraft("");
    setAttachment(null);
  };

  // Handle typing indicator
  const handleDraftChange = (event) => {
    setDraft(event.target.value);
    if (activeConversation && socket) {
      socket.emit("typing", { conversationId: activeConversation._id });
      clearTimeout(typingTimeout.current);
      typingTimeout.current = setTimeout(() => {
        socket.emit("stopTyping", { conversationId: activeConversation._id });
      }, 1500);
    }
  };

  // Filter friends by search
  const filteredFriends = friends.filter((f) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (f.name || "").toLowerCase().includes(q) || (f.username || "").toLowerCase().includes(q);
  });

  // Find conversation for a friend
  const getConversationForFriend = (friendId) => {
    return conversations.find((conv) =>
      conv.kind === "dm" && conv.participants?.some((p) => (p._id || p) === friendId)
    );
  };

  const isOnline = (friendId) => onlineUsers?.has(friendId) || false;
  const isGroup = activeConversation?.kind === "group";
  const activeFriend = activeConversation ? (isGroup ? { name: activeConversation.groupName } : getOtherParticipant(activeConversation)) : null;
  const callExpanded = Boolean(activeConversation && voice?.call?.conversationId === String(activeConversation._id) && !voice.collapsed);
  let currentUserId = null;
  try { currentUserId = JSON.parse(atob(localStorage.getItem("token").split(".")[1])).id; } catch { /* No signed-in user. */ }
  const canManageGroup = isGroup && activeConversation.admins?.some((id) => String(id._id || id) === String(currentUserId));
  const filteredGroups = conversations.filter((c) => c.kind === "group" && (c.groupName || "").toLowerCase().includes(searchQuery.trim().toLowerCase()));
  const recentChats = recentChatItems(conversations, currentUserId);
  const activeCallConversation = voice?.call && conversations.find((conversation) => String(conversation._id) === String(voice.call.conversationId));

  return (
    <main className="chat-page">
      <div className={`chat-layout${activeConversation ? " has-conversation" : ""}`}>
        {/* ——— Sidebar ——— */}
        <aside className="chat-list" aria-label="Conversations">
          <div className="chat-list-heading"><h1>Chats</h1><button type="button" className="chat-create-group" aria-label="Create group" title="Create group" onClick={() => { setGroupError(""); setGroupDialog("create"); }}><Plus size={19} /></button></div>
          {/* Search friends */}
          <div className="chat-search-box">
            <Search size={14} />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search chats..."
              aria-label="Search chats"
            />
          </div>

          {/* Friend requests */}
          {sessionValid && <FriendRequestPanel onAccepted={fetchFriends} />}
          {friendsError && <p className="chat-load-error" role="alert">{friendsError}</p>}

          {filteredGroups.length > 0 && <div className="chat-demo-list">{filteredGroups.map((group) => {
            const isActive = activeConversation?._id === group._id;
            const unread = unreadByConversation?.[group._id] ?? group.unreadCount ?? 0;
            return <button key={group._id} type="button" className={`chat-demo-row${isActive ? " is-active" : ""}`} onClick={() => openGroup(group)} aria-pressed={isActive}><ChatAvatar isGroup group={group} /><span className="chat-demo-row-copy"><strong>{group.groupName}</strong><small>{group.lastMessage?.text || `${group.participants?.length || 0} members`}</small></span>{unread > 0 && !isActive && <span className="chat-unread-badge">{unread > 9 ? "9+" : unread}</span>}</button>;
          })}</div>}

          {/* Friends list */}
          {loadingFriends ? (
            <div className="chat-loading"><LoadingIndicator small label="Loading friends" /></div>
          ) : filteredFriends.length ? (
            <div className="chat-demo-list">
              {filteredFriends.map((friend) => {
                const conv = getConversationForFriend(friend._id);
                const online = isOnline(friend._id);
                const isActive = activeConversation?.kind === "dm" && activeConversation?.participants?.some(
                  (p) => (p._id || p) === friend._id
                );

                const unread = conv ? (unreadByConversation?.[conv._id] ?? conv.unreadCount ?? 0) : 0;
                const isUnread = unread > 0 && !isActive;

                return (
                  <button
                    key={friend._id}
                    type="button"
                    className={`chat-demo-row${isActive ? " is-active" : ""}`}
                    onClick={() => openChat(friend._id)}
                    aria-pressed={isActive}
                  >
                    <span style={{ position: "relative" }}>
                      <ChatAvatar participant={friend} />
                      <span className={`chat-online-dot${online ? " is-online" : ""}`} />
                    </span>
                    <span className="chat-demo-row-copy">
                      <strong className={isUnread ? "chat-row-unread" : ""}>{friend.name}</strong>
                      <small className={isUnread ? "chat-row-unread-preview" : ""}>
                        {conv?.lastMessage?.text
                          ? conv.lastMessage.text.slice(0, 40)
                          : friend.username
                            ? `@${friend.username}`
                            : online ? "Online" : "Offline"}
                      </small>
                    </span>
                    {isUnread && (
                      <span className="chat-unread-badge">
                        {unread > 9 ? "9+" : unread}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : !filteredGroups.length && !friendsError ? (
            <div className="chat-empty-friends">
              <Users size={20} />
              <p>{searchQuery ? "No friends match your search" : "Your friends will appear here."}</p>
            </div>
          ) : null}
        </aside>

        {/* ——— Chat area ——— */}
        <section className={`community-chat-preview${callExpanded ? " has-expanded-call" : ""}`} aria-label="Conversation">
          {activeConversation && activeFriend ? (
            <>
              <div className="community-chat-header">
                <button className="chat-mobile-back" type="button" onClick={() => { selection.current.sequence += 1; selection.current.conversationId = null; setActiveConversation(null); }} aria-label="Back to chats"><ArrowLeft size={19} /></button>
                {isGroup ? <button type="button" className="chat-profile-link chat-group-header" onClick={() => { setGroupError(""); setEditingGroupName(activeConversation.groupName || ""); setGroupIcon(null); setRemoveGroupIcon(false); setGroupDialog("members"); }} aria-label="View group details">
                  <ChatAvatar isGroup group={activeConversation} /><div><h2>{activeFriend.name}</h2><p>{typingUser ? `${typingUser} is typing...` : `${activeConversation.participants?.length || 0} members · View group`}</p></div>
                </button> : <Link className="chat-profile-link" to={`/profile/${encodeURIComponent(activeFriend._id || activeFriend)}`} aria-label={`View ${activeFriend.name || "friend"}'s profile`}>
                  <ChatAvatar participant={activeFriend} />
                  <div>
                    <h2>{activeFriend.name}</h2>
                    <p>
                      {typingUser
                        ? `${typingUser} is typing...`
                        : isOnline(activeFriend._id || activeFriend)
                          ? "Online"
                          : "Offline"}
                    </p>
                  </div>
                </Link>}
                <button type="button" className="chat-call-button" onClick={() => availableCall ? voice?.join(availableCall) : voice?.start(activeConversation._id)} disabled={!socketConnected || voice?.working || Boolean(voice?.call)} aria-label={availableCall ? "Join voice call" : "Start voice call"} title={voice?.call ? "Already in a call" : availableCall ? "Join voice call" : "Start voice call"}><Phone size={18} /></button>
              </div>

              {voice?.call?.conversationId === String(activeConversation._id) && <VoiceCallPanel participants={activeConversation.participants || []} currentUserId={currentUserId} conversationName={activeFriend.name} />}
              {voice?.error && !voice?.call && <p className="voice-chat-error" role="alert">{voice.error} <button type="button" onClick={voice.clearError} aria-label="Dismiss call message"><X size={14} /></button></p>}

              <div className="chat-demo-wallpaper">
                <div className="chat-demo-messages" ref={messagesRef} aria-label={`Messages with ${activeFriend.name}`}>
                  {chatError && <p className="chat-load-error" role="alert">{chatError}</p>}
                  {loadingMessages ? (
                    <div className="chat-demo-notice"><LoadingIndicator small label="Loading messages" /></div>
                  ) : (
                    <>
                      {(!chatError || messages.length > 0) && <div className="chat-demo-notice">
                        Start of your conversation with {activeFriend.name}
                      </div>}
                      {messages.map((message, index) => {
                        let myId = null;
                        try {
                          const t = localStorage.getItem("token");
                          if (t) myId = JSON.parse(atob(t.split(".")[1])).id;
                        } catch { /* ignore */ }

                        const isOwn = (message.sender?._id || message.sender) === myId;
                        const next = messages[index + 1];
                        const timestamp = new Date(message.createdAt).getTime();
                        const nextTimestamp = next ? new Date(next.createdAt).getTime() : NaN;
                        const sameGroupAsNext = next && message.sender && next.sender
                          && String(message.sender?._id || message.sender) === String(next.sender?._id || next.sender)
                          && Number.isFinite(timestamp) && Number.isFinite(nextTimestamp)
                          && Math.floor(timestamp / 60000) === Math.floor(nextTimestamp / 60000);
                        const time = new Intl.DateTimeFormat(undefined, {
                          hour: "numeric",
                          minute: "2-digit",
                        }).format(new Date(message.createdAt));

                        // Read receipt check
                        const otherId = activeFriend?._id || activeFriend;
                        const isRead = isOwn && (isGroup
                          ? activeConversation.participants.filter((p) => String(p._id || p) !== String(myId)).every((p) => (message.readBy || []).some((id) => String(id._id || id) === String(p._id || p)))
                          : (message.readBy || []).some((id) => (id._id || id) === otherId));

                        return (
                          <div
                            key={message._id || index}
                            className={`chat-demo-message${isOwn ? " chat-demo-message--own" : ""}${sameGroupAsNext ? " chat-demo-message--grouped" : ""}`}
                          >
                            {isGroup && !isOwn && <span className="chat-demo-sender">{message.sender?.name || "Member"}</span>}
                            {message.media?.url && (
                              message.media.type?.startsWith("video/") ? (
                                <video className="chat-demo-media" src={message.media.url} controls aria-label={message.media.name} />
                              ) : message.media.type?.startsWith("image/") ? (
                                <img className="chat-demo-media" src={message.media.url} alt={message.media.name} />
                              ) : null
                            )}
                            {message.text && <p>{message.text}</p>}
                            {!sameGroupAsNext && <div className="chat-message-meta">
                              <time>{time}</time>
                              {isOwn && (
                                <span
                                  className={`chat-read-receipt${isRead ? " chat-read-receipt--read" : " chat-read-receipt--sent"}`}
                                  title={isRead ? "Read" : "Sent"}
                                >
                                  {isRead ? <CheckCheck size={14} /> : <Check size={14} />}
                                </span>
                              )}
                            </div>}
                          </div>
                        );
                      })}
                    </>
                  )}
                </div>
              </div>

              {attachment && (
                <div className="chat-demo-attachment">
                  <ImagePlus size={15} />
                  <span>{attachment.name}</span>
                  <button type="button" onClick={() => setAttachment(null)} aria-label="Remove attachment">
                    <X size={15} />
                  </button>
                </div>
              )}

              <form className="chat-demo-input" onSubmit={sendMessage}>
                <input
                  value={draft}
                  onChange={handleDraftChange}
                  onKeyDown={(event) => { if (event.key === "Enter" && !enterToSend) event.preventDefault(); }}
                  placeholder="Write a message..."
                  aria-label="Message"
                />
                <input
                  ref={mediaInput}
                  type="file"
                  accept="image/*,video/*"
                  hidden
                  onChange={(event) => {
                    setAttachment(event.target.files?.[0] || null);
                    event.target.value = "";
                  }}
                />
                <button
                  className="chat-demo-media-button"
                  type="button"
                  onClick={() => mediaInput.current?.click()}
                  aria-label="Attach image or video"
                  title="Attach image or video"
                >
                  <ImagePlus size={18} />
                </button>
                <button type="submit" disabled={!draft.trim() && !attachment} aria-label="Send message">
                  <Send size={17} />
                </button>
              </form>
            </>
          ) : loadingMessages ? (
            <div className="community-chat-empty"><LoadingIndicator label="Opening chat" /></div>
          ) : (
            <div className="community-chat-empty chat-home">
              <div className="chat-empty-mascot"><img src="/chat-mascot-illustrated.png" alt="" /></div>
              {chatError && <p className="chat-load-error" role="alert">{chatError}</p>}
              <h3>{recentChats.length ? "Pick up where you left off" : "Ready to chat?"}</h3>
              {activeCallConversation && <button type="button" className="chat-home-call" onClick={() => openGroup(activeCallConversation)}><Phone size={16} /><span><strong>Return to call</strong><small>{voice.call.name || "Voice chat"}</small></span></button>}
              {!sessionValid ? <p>Your session changed. Sign in again to load chats.</p> : !conversationsReady ? <div className="chat-home-loading"><LoadingIndicator small label="Loading conversations" /></div> : conversationsError && !recentChats.length ? <p role="alert">{conversationsError}</p> : recentChats.length ? <div className="chat-home-recent" aria-label="Recent conversations">{recentChats.map(({ conversation, friend, group, name, preview }) => <button type="button" className="chat-home-card" key={conversation._id} onClick={() => openGroup(conversation)}><ChatAvatar participant={friend} isGroup={group} group={conversation} /><span className="chat-home-card-copy"><strong>{name}</strong><small>{preview}</small></span></button>)}</div> : <p>{friends.length ? "Choose a friend from your chats to start a conversation." : "Add friends and bring your conversations together."}</p>}
              {conversationsError && recentChats.length > 0 && <p className="chat-home-refresh-error" role="status">{conversationsError} Showing your recent chats.</p>}
              <div className="chat-home-actions"><button type="button" onClick={() => { setGroupError(""); setGroupDialog("create"); }} disabled={!sessionValid}><Plus size={17} aria-hidden="true" />Create group</button>{conversationsReady && !recentChats.length && !friends.length && !loadingFriends && !conversationsError && sessionValid && <Link to="/community/home">Find friends</Link>}</div>
            </div>
          )}
        </section>
      </div>
      {groupDialog && <div className="chat-modal-backdrop" onClick={() => !groupBusy && setGroupDialog(null)}><section className="chat-group-modal" role="dialog" aria-modal="true" aria-labelledby="chat-group-title" onClick={(event) => event.stopPropagation()}>
        <div className="chat-group-modal-heading"><div><h2 id="chat-group-title">{groupDialog === "create" ? "Create group" : groupDialog === "add" ? "Add friends" : "Group details"}</h2><p>{groupDialog === "create" ? "Bring your homies together." : activeConversation?.groupName}</p></div><button type="button" aria-label="Close" onClick={() => setGroupDialog(null)}><X size={19} /></button></div>
        {groupDialog === "create" ? <form onSubmit={createGroup}>
          <label className="chat-group-label" htmlFor="chat-group-name">Group name</label><input id="chat-group-name" className="chat-group-input" value={groupName} maxLength={60} onChange={(event) => setGroupName(event.target.value)} placeholder="Name your group" required />
          <span className="chat-group-label">Choose friends</span><div className="chat-group-members">{friends.length ? friends.map((friend) => <label className="chat-group-member" key={friend._id}><ChatAvatar participant={friend} /><span>{friend.name}</span><input type="checkbox" checked={groupMembers.includes(friend._id)} onChange={() => setGroupMembers((prev) => prev.includes(friend._id) ? prev.filter((id) => id !== friend._id) : [...prev, friend._id])} /></label>) : <p>Add friends to create a group.</p>}</div>
          {groupError && <p className="chat-group-error" role="alert">{groupError}</p>}<button className="chat-group-submit" type="submit" disabled={groupBusy || !groupName.trim() || !groupMembers.length}>{groupBusy ? "Creating..." : "Create group"}</button>
        </form> : groupDialog === "add" ? <>
          <div className="chat-group-members">{friends.filter((f) => !activeConversation?.participants?.some((p) => String(p._id || p) === String(f._id))).map((friend) => <label className="chat-group-member" key={friend._id}><ChatAvatar participant={friend} /><span>{friend.name}</span><input type="checkbox" checked={membersToAdd.includes(friend._id)} onChange={() => setMembersToAdd((prev) => prev.includes(friend._id) ? prev.filter((id) => id !== friend._id) : [...prev, friend._id])} /></label>)}</div>
          {!friends.some((f) => !activeConversation?.participants?.some((p) => String(p._id || p) === String(f._id))) && <p className="chat-group-hint">No more friends to add.</p>}
          {groupError && <p className="chat-group-error" role="alert">{groupError}</p>}<button className="chat-group-submit" type="button" disabled={groupBusy || !membersToAdd.length} onClick={addGroupMembers}>{groupBusy ? "Adding..." : "Add friends"}</button><button className="chat-group-back" type="button" onClick={() => { setGroupError(""); setGroupDialog("members"); }}>Back to group</button>
        </> : <>
          <div className="chat-group-detail-icon"><ChatAvatar isGroup group={removeGroupIcon ? null : activeConversation} /></div>
          {canManageGroup && <form onSubmit={saveGroupDetails} className="chat-group-edit"><label className="chat-group-label" htmlFor="chat-edit-group-name">Group name</label><input id="chat-edit-group-name" className="chat-group-input" value={editingGroupName} maxLength={60} onChange={(event) => setEditingGroupName(event.target.value)} required /><label className="chat-group-upload">{groupIcon ? groupIcon.name : "Choose group icon"}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => { setGroupIcon(event.target.files?.[0] || null); setRemoveGroupIcon(false); }} /></label><span className="chat-group-hint">PNG, JPEG or WebP · up to 2 MB</span>{activeConversation?.groupIcon && <button className="chat-group-back" type="button" onClick={() => { setGroupIcon(null); setRemoveGroupIcon(true); }}>Remove icon</button>}{removeGroupIcon && <span className="chat-group-hint">Icon will be removed when you save.</span>}<button className="chat-group-submit" type="submit" disabled={groupBusy || !editingGroupName.trim()}>Save group details</button></form>}
          <div className="chat-group-members-heading"><span className="chat-group-label">Members · {activeConversation?.participants?.length || 0}</span>{canManageGroup && <button type="button" onClick={() => { setMembersToAdd([]); setGroupError(""); setGroupDialog("add"); }}>Add friends</button>}</div>
          <div className="chat-group-members">{activeConversation?.participants?.map((member) => { const id = String(member._id || member); const admin = activeConversation.admins?.some((a) => String(a._id || a) === id); const self = id === String(currentUserId); return <div className="chat-group-member" key={id}><ChatAvatar participant={member} /><span>{member.name || "Member"}{self && " (you)"}{admin && <small>Admin</small>}</span>{canManageGroup && !self && <><button type="button" disabled={groupBusy || (admin && activeConversation.admins.length === 1)} onClick={() => changeAdmin(id, !admin)}>{admin ? "Remove admin" : "Make admin"}</button><button type="button" disabled={groupBusy} onClick={() => removeGroupMember(id)} aria-label={`Remove ${member.name || "member"}`}><X size={15} /></button></>}</div>; })}</div>
          <button className="chat-group-leave" type="button" disabled={groupBusy} onClick={() => removeGroupMember(currentUserId)}>Leave group</button>{groupError && <p className="chat-group-error" role="alert">{groupError}</p>}
        </>}
      </section></div>}
    </main>
  );
}
