import { forwardRef, useEffect, useId, useState } from "react";
import { Bell, MessageCircle, Phone, Radio, X } from "lucide-react";
import { Link } from "react-router-dom";
import { useSocket } from "../contexts/SocketContext";
import axios from "../utils/axios";
import { usePreferences } from "../utils/preferences";
import "./notification.css";

function formatTime(date) {
  const value = new Date(date);
  if (Number.isNaN(value.getTime())) return "";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(value);
}

const Notification = forwardRef(function Notification({ onClose, onRead, items: providedItems, loading: providedLoading, error: providedError }, ref) {
  const headingId = useId();
  const { notifyCreators, notifyMessages } = usePreferences();
  const { unreadConversationsCount: unreadMessages = 0 } = useSocket() || {};
  const unreadConversationsCount = notifyMessages ? unreadMessages : 0;
  const [ownItems, setOwnItems] = useState([]);
  const [ownLoading, setOwnLoading] = useState(false);
  const [ownError, setOwnError] = useState("");
  useEffect(() => {
    if (providedItems || !localStorage.getItem("token")) return;
    let active = true;
    setOwnLoading(true);
    const types = [notifyCreators && "creator_live", notifyMessages && "chat_message", "voice_call"].filter(Boolean).join(",");
    axios.get("/notifications", { params: { types } }).then(({ data }) => { if (active) setOwnItems(Array.isArray(data.items) ? data.items : []); }).catch(() => { if (active) setOwnError("Notifications are unavailable right now."); }).finally(() => { if (active) setOwnLoading(false); });
    return () => { active = false; };
  }, [providedItems, notifyCreators, notifyMessages]);
  const items = (providedItems || ownItems).filter((item) => (item.type !== "creator_live" || notifyCreators) && (item.type !== "chat_message" || notifyMessages));
  const loading = providedItems ? providedLoading : ownLoading;
  const error = providedItems ? providedError : ownError;
  const markRead = onRead || ((id) => axios.post(`/notifications/${encodeURIComponent(id)}/read`).then(({ data }) => setOwnItems((current) => current.map((item) => item._id === id ? { ...item, readAt: data.item.readAt } : item))).catch(() => setOwnError("Could not mark the notification as read.")));
  return <div ref={ref} className="notification-panel" role="region" aria-labelledby={headingId}>
    <div className="notification-panel-header"><h2 id={headingId}>Notifications</h2>{onClose && <button type="button" className="notification-close" onClick={onClose} aria-label="Close notifications"><X size={17} aria-hidden="true" /></button>}</div>
    <div className="notification-panel-body">{loading && !items.length && !unreadConversationsCount ? <div className="notification-state" role="status">Loading notifications...</div> : error && !unreadConversationsCount ? <div className="notification-state" role="alert">{error}</div> : items.length || unreadConversationsCount ? <div className="notification-list">{unreadConversationsCount > 0 && <Link to="/chat" className="notification-item is-unread" onClick={onClose}><span className="notification-icon"><MessageCircle size={18} /></span><span className="notification-copy"><strong>Unread messages</strong><span>{unreadConversationsCount} {unreadConversationsCount === 1 ? "conversation" : "conversations"} with new messages</span></span><span className="notification-unread" aria-label="Unread" /></Link>}{items.map((item) => {
      const target = item.type === "creator_live" ? `/community/live/${encodeURIComponent(item.targetId)}` : item.type === "voice_call" ? `/chat?conversation=${encodeURIComponent(item.targetId)}` : "/chat";
      return <Link to={target} className={`notification-item${item.readAt ? "" : " is-unread"}`} key={item._id} onClick={() => { if (!item.readAt) markRead(item._id); onClose?.(); }}><span className="notification-icon">{item.type === "creator_live" ? <Radio size={18} /> : item.type === "voice_call" ? <Phone size={18} /> : <MessageCircle size={18} />}</span><span className="notification-copy"><strong>{item.title}</strong>{item.body && <span>{item.body}</span>}<small>{formatTime(item.createdAt)}</small></span>{!item.readAt && <span className="notification-unread" aria-label="Unread" />}</Link>;
    })}</div> : <div className="notification-empty"><Bell size={21} aria-hidden="true" /><strong>You're all caught up</strong><p>Notifications from your favorite creators and chats will appear here.</p></div>}</div>
  </div>;
});

export default Notification;
