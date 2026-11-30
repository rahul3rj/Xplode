import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { AudioLines, ChevronDown, ChevronUp, Mic, MicOff, Phone, PhoneOff, Volume2 } from "lucide-react";
import { useSocket } from "./SocketContext";
import axios from "../utils/axios";
import { DEFAULT_PROFILE_AVATAR, profileImageSrc } from "../utils/profileArtwork";
import "../pages/voice-call.css";

const VoiceCallContext = createContext(null);
export const useVoiceCall = () => useContext(VoiceCallContext);
const defaultIce = [{ urls: "stun:stun.l.google.com:19302" }];

function RemoteAudio({ stream }) {
  const element = useRef(null);
  const [blocked, setBlocked] = useState(false);
  const play = useCallback(() => element.current?.play().then(() => setBlocked(false)).catch(() => setBlocked(true)), []);
  useEffect(() => {
    const audio = element.current;
    if (!audio) return;
    audio.srcObject = stream;
    play();
    return () => { audio.srcObject = null; };
  }, [stream, play]);
  return <><audio ref={element} autoPlay playsInline />{blocked && <button type="button" className="voice-enable-audio" onClick={play}><Volume2 size={15} /> Enable call audio</button>}</>;
}

export function VoiceCallProvider({ children }) {
  const { socket, activeConversationId } = useSocket() || {};
  const location = useLocation();
  const navigate = useNavigate();
  const [call, setCall] = useState(null);
  const [incoming, setIncoming] = useState(null);
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const [muted, setMuted] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [remote, setRemote] = useState([]);
  const [participantCount, setParticipantCount] = useState(1);
  const callRef = useRef(null);
  const incomingRef = useRef(null);
  const streamRef = useRef(null);
  const peersRef = useRef(new Map());
  const iceRef = useRef(defaultIce);
  const sequenceRef = useRef(0);
  const pendingRef = useRef(false);

  const cleanup = useCallback(() => {
    sequenceRef.current += 1;
    for (const peer of peersRef.current.values()) peer.pc.close();
    peersRef.current.clear();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    callRef.current = null;
    pendingRef.current = false;
    setCall(null); setRemote([]); setMuted(false); setCollapsed(false); setWorking(false); setParticipantCount(1);
  }, []);

  const request = useCallback((event, data) => new Promise((resolve, reject) => {
    if (!socket?.connected) return reject(new Error("Connect to chat before starting a call."));
    socket.timeout(12000).emit(event, data, (err, response) => {
      if (err) reject(new Error("The call server did not respond. Please try again."));
      else if (response?.error) reject(new Error(response.error));
      else resolve(response);
    });
  }), [socket]);

  const sendSignal = useCallback((peerId, signal) => {
    const current = callRef.current;
    if (current && socket?.connected) socket.emit("voice:signal", { callId: current.callId, conversationId: current.conversationId, peerId, signal });
  }, [socket]);

  const makePeer = useCallback((peerId, peerName = "Participant", userId = null) => {
    if (peersRef.current.has(peerId)) {
      const existing = peersRef.current.get(peerId);
      if (peerName !== "Participant") existing.name = peerName;
      if (userId) existing.userId = userId;
      return existing;
    }
    const pc = new RTCPeerConnection({ iceServers: iceRef.current });
    const peer = { pc, name: peerName, userId, candidates: [], chain: Promise.resolve() };
    peersRef.current.set(peerId, peer);
    for (const track of streamRef.current?.getTracks() || []) pc.addTrack(track, streamRef.current);
    pc.onicecandidate = ({ candidate }) => { if (candidate) sendSignal(peerId, { candidate: candidate.toJSON() }); };
    pc.ontrack = ({ streams }) => {
      if (!streams[0]) return;
      setRemote((items) => [...items.filter((item) => item.id !== peerId), { id: peerId, name: peer.name, userId: peer.userId, stream: streams[0] }]);
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed") setError("A voice connection failed. Check your network or rejoin the call.");
    };
    return peer;
  }, [sendSignal]);

  const prepareAudio = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === "undefined") throw new Error("Voice calls need a supported browser and HTTPS (or localhost).");
    const [{ data }, audio] = await Promise.all([
      axios.get("/chat/ice", { timeout: 5000 }).catch(() => ({ data: { iceServers: defaultIce } })),
      navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false }),
    ]);
    iceRef.current = Array.isArray(data?.iceServers) && data.iceServers.length ? data.iceServers : defaultIce;
    return audio;
  }, []);

  const begin = useCallback(async (conversationId, invitation) => {
    if (pendingRef.current || callRef.current) { setError("You are already in a call."); return false; }
    pendingRef.current = true;
    setWorking(true); setError("");
    const sequence = ++sequenceRef.current;
    let audio;
    try {
      audio = await prepareAudio();
      if (sequence !== sequenceRef.current) { audio.getTracks().forEach((track) => track.stop()); return false; }
      streamRef.current = audio;
      const result = await request(invitation ? "voice:join" : "voice:start", invitation || { conversationId });
      if (sequence !== sequenceRef.current) {
        socket?.emit("voice:leave", result.call);
        audio.getTracks().forEach((track) => track.stop());
        return false;
      }
      callRef.current = result.call;
      setCall(result.call); setParticipantCount((result.peers?.length || 0) + 1); incomingRef.current = null; setIncoming(null);
      for (const peerId of result.peers || []) {
        const { pc } = makePeer(peerId);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sendSignal(peerId, { description: pc.localDescription.toJSON() });
      }
      return true;
    } catch (err) {
      if (callRef.current) socket?.emit("voice:leave", callRef.current);
      else audio?.getTracks().forEach((track) => track.stop());
      cleanup();
      setError(err.name === "NotAllowedError" ? "Allow microphone access to use voice chat." : err.message || "Could not connect to the call.");
      return false;
    } finally { pendingRef.current = false; setWorking(false); }
  }, [cleanup, makePeer, prepareAudio, request, sendSignal, socket]);

  const leave = useCallback(() => {
    if (callRef.current) socket?.emit("voice:leave", callRef.current);
    cleanup(); setError("");
  }, [socket, cleanup]);
  const decline = useCallback(() => {
    if (incoming) socket?.emit("voice:decline", incoming);
    incomingRef.current = null;
    setIncoming(null); setError("");
  }, [incoming, socket]);
  const accept = useCallback(async () => {
    if (!incoming) return;
    const invitation = incoming;
    if (await begin(invitation.conversationId, invitation)) navigate(`/chat?conversation=${encodeURIComponent(invitation.conversationId)}`);
  }, [begin, incoming, navigate]);
  const toggleMute = useCallback(() => {
    const track = streamRef.current?.getAudioTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled; setMuted(!track.enabled);
  }, []);

  useEffect(() => {
    if (!socket) return;
    const onIncoming = (invitation) => {
      if (callRef.current || pendingRef.current || incomingRef.current) { socket.emit("voice:decline", invitation); return; }
      incomingRef.current = invitation;
      setIncoming(invitation); setError("");
    };
    const onRingEnded = (data) => {
      if (incomingRef.current?.callId === data.callId) incomingRef.current = null;
      setIncoming((current) => current?.callId === data.callId ? null : current);
    };
    const onEnded = (data) => {
      onRingEnded(data);
      if (callRef.current?.callId === data.callId) { cleanup(); setError(data.reason === "declined" ? "Call declined." : data.reason === "unanswered" ? "No answer." : "Call ended."); }
    };
    const onPeerLeft = ({ callId, peerId }) => {
      if (callRef.current?.callId !== callId) return;
      peersRef.current.get(peerId)?.pc.close(); peersRef.current.delete(peerId);
      setRemote((items) => items.filter((item) => item.id !== peerId));
      setParticipantCount((count) => Math.max(1, count - 1));
    };
    const onParticipants = ({ callId, count }) => { if (callRef.current?.callId === callId) setParticipantCount(count); };
    const onSignal = ({ callId, peerId, peerName, peerUserId, signal }) => {
      if (callRef.current?.callId !== callId || !streamRef.current) return;
      const peer = makePeer(peerId, peerName, peerUserId);
      peer.chain = peer.chain.then(async () => {
        if (signal.description) {
          await peer.pc.setRemoteDescription(signal.description);
          for (const candidate of peer.candidates.splice(0)) await peer.pc.addIceCandidate(candidate);
          if (signal.description.type === "offer") {
            const answer = await peer.pc.createAnswer();
            await peer.pc.setLocalDescription(answer);
            sendSignal(peerId, { description: peer.pc.localDescription.toJSON() });
          }
        } else if (signal.candidate) {
          if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(signal.candidate);
          else peer.candidates.push(signal.candidate);
        }
      }).catch(() => setError("Could not connect a participant to voice chat."));
    };
    const onDisconnect = () => { incomingRef.current = null; setIncoming(null); if (callRef.current || pendingRef.current) { cleanup(); setError("Call disconnected. Please reconnect and try again."); } };
    socket.on("voice:incoming", onIncoming); socket.on("voice:ring-ended", onRingEnded); socket.on("voice:ended", onEnded);
    socket.on("voice:peer-left", onPeerLeft); socket.on("voice:participants", onParticipants); socket.on("voice:signal", onSignal); socket.on("disconnect", onDisconnect);
    return () => {
      socket.off("voice:incoming", onIncoming); socket.off("voice:ring-ended", onRingEnded); socket.off("voice:ended", onEnded);
      socket.off("voice:peer-left", onPeerLeft); socket.off("voice:participants", onParticipants); socket.off("voice:signal", onSignal); socket.off("disconnect", onDisconnect);
      if (callRef.current) socket.emit("voice:leave", callRef.current);
      cleanup();
    };
  }, [socket, cleanup, makePeer, sendSignal]);

  const value = { call, error, working, muted, collapsed, remote, participantCount, start: (id) => begin(id), join: (invitation) => begin(invitation.conversationId, invitation), getStatus: (conversationId) => request("voice:status", { conversationId }), leave, toggleMute, setCollapsed, clearError: () => setError("") };
  return <VoiceCallContext.Provider value={value}>
    {children}
    {remote.map((item) => <RemoteAudio key={item.id} stream={item.stream} />)}
    {incoming && <div className="voice-incoming-backdrop"><section className="voice-incoming" role="dialog" aria-modal="true" aria-label="Incoming voice call"><span className="voice-incoming-icon"><Phone size={24} /></span><p>Incoming voice call</p><h2>{incoming.callerName}</h2>{incoming.name && <span>in {incoming.name}</span>}{error && <p className="voice-error" role="alert">{error}</p>}<div><button type="button" onClick={decline} disabled={working} className="voice-decline"><PhoneOff size={17} /> Decline</button><button type="button" onClick={accept} disabled={working} className="voice-accept"><Phone size={17} /> {working ? "Connecting…" : "Accept"}</button></div></section></div>}
    {call && !(location.pathname === "/chat" && String(activeConversationId) === String(call.conversationId)) && <div className="voice-floating"><span><strong>{participantCount > 1 ? "Voice chat" : "Calling…"}</strong><small>{call.name || "Voice call"} · {participantCount} in call</small></span><button type="button" onClick={() => navigate(`/chat?conversation=${encodeURIComponent(call.conversationId)}`)}>Open chat</button><button type="button" onClick={toggleMute} aria-label={muted ? "Unmute microphone" : "Mute microphone"}>{muted ? <MicOff size={17} /> : <Mic size={17} />}</button><button type="button" onClick={leave} aria-label="Leave call"><PhoneOff size={17} /></button></div>}
  </VoiceCallContext.Provider>;
}

function VoiceParticipant({ participant, name, muted = false, self = false }) {
  const [imageFailed, setImageFailed] = useState(false);
  const image = imageFailed ? DEFAULT_PROFILE_AVATAR : profileImageSrc(participant?.profilePic);
  return <div className="voice-participant"><div className="voice-participant-art"><img src={image} alt="" onError={() => setImageFailed(true)} /></div><span className="voice-participant-label"><span>{name}{self && " (you)"}</span>{muted && <MicOff size={14} aria-label="Microphone muted" />}</span></div>;
}

export function VoiceCallPanel({ participants = [], currentUserId, conversationName }) {
  const voice = useVoiceCall();
  if (!voice?.call) return null;
  const self = participants.find((person) => String(person._id || person) === String(currentUserId));
  const findParticipant = (userId) => userId ? participants.find((person) => String(person._id || person) === String(userId)) : null;
  return <section className={`voice-panel${voice.collapsed ? " is-collapsed" : ""}`} aria-label="Voice call">
    <div className="voice-panel-header"><div className="voice-panel-heading"><span className="voice-status-dot" aria-hidden="true" /><strong>Voice chat</strong><span>{voice.participantCount > 1 ? `${voice.participantCount} in call` : "Waiting for others"}</span></div><button type="button" className="voice-collapse" onClick={() => voice.setCollapsed(!voice.collapsed)} aria-label={voice.collapsed ? "Expand call" : "Collapse call"} aria-expanded={!voice.collapsed} title={voice.collapsed ? "Expand call" : "Collapse call"}>{voice.collapsed ? <ChevronDown size={18} /> : <ChevronUp size={18} />}</button></div>
    {!voice.collapsed && <><div className="voice-stage"><div className="voice-stage-content"><span className="voice-stage-icon"><AudioLines size={27} strokeWidth={1.5} /></span><strong>{voice.remote.length ? "You're in voice chat" : "Waiting for your homies"}</strong><p>{conversationName || "Voice call"}</p></div></div><div className="voice-participants" aria-label="Call participants"><VoiceParticipant participant={self} name={self?.name || "You"} self muted={voice.muted} />{voice.remote.map((peer) => <VoiceParticipant key={peer.id} participant={findParticipant(peer.userId)} name={findParticipant(peer.userId)?.name || peer.name} />)}{Array.from({ length: Math.max(0, voice.participantCount - voice.remote.length - 1) }, (_, index) => <div className="voice-participant voice-participant--waiting" key={`connecting-${index}`}><span>Connecting…</span></div>)}</div></>}
    <div className="voice-controls"><button type="button" onClick={voice.toggleMute} aria-label={voice.muted ? "Unmute microphone" : "Mute microphone"} aria-pressed={voice.muted} title={voice.muted ? "Unmute microphone" : "Mute microphone"}>{voice.muted ? <MicOff size={18} /> : <Mic size={18} />}</button><button type="button" className="voice-hangup" onClick={voice.leave} aria-label="Leave call" title="Leave call"><PhoneOff size={18} /></button>{!voice.collapsed && <button type="button" onClick={() => voice.setCollapsed(true)} aria-label="Collapse call and show chat" title="Collapse call"><ChevronUp size={18} /></button>}</div>
    {voice.error && <p className="voice-error" role="alert">{voice.error}</p>}
  </section>;
}
