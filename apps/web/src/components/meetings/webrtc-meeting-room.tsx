"use client";

/**
 * WebRTC Voice/Video Meeting Room
 * Uses the browser's getUserMedia API for local AV capture and
 * the UniSync WebSocket /ws endpoint for SDP offer/answer signalling.
 *
 * Peer connections are managed with the native RTCPeerConnection API —
 * no additional library required (simple-peer / mediasoup optional upgrade).
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, MicOff, Monitor, Phone, Video, VideoOff, Users } from "lucide-react";

interface Participant {
  userId: string;
  name: string;
  stream?: MediaStream;
  muted: boolean;
  videoOff: boolean;
}

interface WebRtcMeetingRoomProps {
  groupId: string;
  userId: string;
  userName: string;
  onLeave?: () => void;
}

const ICE_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
];

export function WebRtcMeetingRoom({
  groupId,
  userId,
  userName,
  onLeave,
}: WebRtcMeetingRoomProps) {
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [status, setStatus] = useState<"connecting" | "connected" | "failed">("connecting");

  const wsRef = useRef<WebSocket | null>(null);
  const pcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const localVideoRef = useRef<HTMLVideoElement>(null);

  // ── Media setup ───────────────────────────────────────────────────────────────
  useEffect(() => {
    navigator.mediaDevices
      .getUserMedia({ audio: true, video: { width: 1280, height: 720, facingMode: "user" } })
      .then((stream) => {
        setLocalStream(stream);
        if (localVideoRef.current) localVideoRef.current.srcObject = stream;
        setStatus("connected");
      })
      .catch((err) => {
        console.error("Camera/mic access denied:", err);
        setStatus("failed");
      });

    return () => {
      localStream?.getTracks().forEach((t) => t.stop());
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── WebSocket signalling ───────────────────────────────────────────────────────
  useEffect(() => {
    const wsUrl = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000")
      .replace(/^http/, "ws") + `/ws?userId=${userId}&groupId=${groupId}`;

    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: "meeting_join", groupId, userId, userName }));
    };

    ws.onmessage = async (event) => {
      const msg = JSON.parse(event.data as string) as Record<string, unknown>;

      if (msg.type === "meeting_peer_joined") {
        // Initiate offer to new peer
        await handleNewPeer(msg.peerId as string, true);
      } else if (msg.type === "meeting_offer") {
        await handleOffer(msg.from as string, msg.sdp as string);
      } else if (msg.type === "meeting_answer") {
        const pc = pcsRef.current.get(msg.from as string);
        if (pc) await pc.setRemoteDescription({ type: "answer", sdp: msg.sdp as string });
      } else if (msg.type === "meeting_ice") {
        const pc = pcsRef.current.get(msg.from as string);
        if (pc && msg.candidate) {
          await pc.addIceCandidate(msg.candidate as RTCIceCandidateInit);
        }
      } else if (msg.type === "meeting_peer_left") {
        removePeer(msg.peerId as string);
      }
    };

    return () => ws.close();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId, userId, userName]);

  // ── Peer connection helpers ────────────────────────────────────────────────────
  const createPc = useCallback((peerId: string): RTCPeerConnection => {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    pcsRef.current.set(peerId, pc);

    // Add local tracks
    localStream?.getTracks().forEach((track) => {
      pc.addTrack(track, localStream);
    });

    pc.ontrack = (event) => {
      const [remoteStream] = event.streams;
      setParticipants((prev) => {
        const existing = prev.find((p) => p.userId === peerId);
        if (existing) {
          return prev.map((p) => p.userId === peerId ? { ...p, stream: remoteStream } : p);
        }
        return [...prev, { userId: peerId, name: peerId, stream: remoteStream, muted: false, videoOff: false }];
      });
    };

    pc.onicecandidate = (event) => {
      if (event.candidate && wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({
          type: "meeting_ice",
          to: peerId,
          from: userId,
          candidate: event.candidate,
        }));
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "closed") {
        removePeer(peerId);
      }
    };

    return pc;
  }, [localStream, userId]);

  const handleNewPeer = useCallback(async (peerId: string, initiator: boolean) => {
    const pc = createPc(peerId);
    if (initiator) {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      wsRef.current?.send(JSON.stringify({ type: "meeting_offer", to: peerId, from: userId, sdp: offer.sdp }));
    }
  }, [createPc, userId]);

  const handleOffer = useCallback(async (peerId: string, sdp: string) => {
    const pc = createPc(peerId);
    await pc.setRemoteDescription({ type: "offer", sdp });
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    wsRef.current?.send(JSON.stringify({ type: "meeting_answer", to: peerId, from: userId, sdp: answer.sdp }));
  }, [createPc, userId]);

  const removePeer = useCallback((peerId: string) => {
    pcsRef.current.get(peerId)?.close();
    pcsRef.current.delete(peerId);
    setParticipants((prev) => prev.filter((p) => p.userId !== peerId));
  }, []);

  // ── Controls ──────────────────────────────────────────────────────────────────
  const toggleMute = () => {
    localStream?.getAudioTracks().forEach((t) => { t.enabled = isMuted; });
    setIsMuted(!isMuted);
  };

  const toggleVideo = () => {
    localStream?.getVideoTracks().forEach((t) => { t.enabled = isVideoOff; });
    setIsVideoOff(!isVideoOff);
  };

  const toggleScreenShare = async () => {
    if (isScreenSharing) {
      localStream?.getVideoTracks().forEach((t) => t.stop());
      setIsScreenSharing(false);
    } else {
      try {
        const screen = await navigator.mediaDevices.getDisplayMedia({ video: true });
        const videoTrack = screen.getVideoTracks()[0];
        pcsRef.current.forEach((pc) => {
          const sender = pc.getSenders().find((s) => s.track?.kind === "video");
          sender?.replaceTrack(videoTrack);
        });
        setIsScreenSharing(true);
        videoTrack.onended = () => setIsScreenSharing(false);
      } catch {
        // User cancelled screen share
      }
    }
  };

  const leaveMeeting = () => {
    wsRef.current?.send(JSON.stringify({ type: "meeting_leave", groupId, userId }));
    wsRef.current?.close();
    pcsRef.current.forEach((pc) => pc.close());
    localStream?.getTracks().forEach((t) => t.stop());
    onLeave?.();
  };

  // ── Render ────────────────────────────────────────────────────────────────────
  return (
    <div
      style={{
        background: "rgba(13,11,30,.95)",
        border: "1px solid var(--border)",
        borderRadius: 18,
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        gap: 0,
      }}
    >
      {/* Header */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          padding: "12px 18px",
          borderBottom: "1px solid var(--border)",
        }}
      >
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: "50%",
              background: status === "connected" ? "var(--success)" : status === "failed" ? "var(--danger)" : "#ffd15a",
              display: "inline-block",
            }}
          />
          <strong style={{ fontSize: ".9rem" }}>
            Group Meeting — {status === "connecting" ? "Connecting…" : status === "failed" ? "Failed" : "Live"}
          </strong>
        </div>
        <div style={{ display: "flex", gap: 6, alignItems: "center", color: "var(--muted)", fontSize: ".8rem" }}>
          <Users size={14} />
          <span>{participants.length + 1} participants</span>
        </div>
      </div>

      {/* Video grid */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: `repeat(${Math.min(participants.length + 1, 3)}, 1fr)`,
          gap: 8,
          padding: 12,
          minHeight: 240,
        }}
      >
        {/* Local video */}
        <div style={{ position: "relative", borderRadius: 12, overflow: "hidden", background: "#0a0820", aspectRatio: "16/9" }}>
          <video
            ref={localVideoRef}
            autoPlay
            muted
            playsInline
            style={{ width: "100%", height: "100%", objectFit: "cover", transform: "scaleX(-1)" }}
          />
          <div
            style={{
              position: "absolute",
              bottom: 8,
              left: 8,
              padding: "3px 8px",
              borderRadius: 999,
              background: "rgba(0,0,0,.55)",
              fontSize: ".72rem",
              color: "white",
              backdropFilter: "blur(4px)",
            }}
          >
            {userName} (you)
          </div>
          {isVideoOff && (
            <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", background: "#0a0820" }}>
              <div
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: "50%",
                  background: "linear-gradient(135deg,var(--cyan),var(--violet))",
                  display: "grid",
                  placeItems: "center",
                  fontWeight: 800,
                  color: "#090617",
                  fontSize: "1.1rem",
                }}
              >
                {userName[0]}
              </div>
            </div>
          )}
        </div>

        {/* Remote participants */}
        {participants.map((p) => (
          <div key={p.userId} style={{ position: "relative", borderRadius: 12, overflow: "hidden", background: "#0a0820", aspectRatio: "16/9" }}>
            <video
              autoPlay
              playsInline
              ref={(el) => { if (el && p.stream) el.srcObject = p.stream; }}
              style={{ width: "100%", height: "100%", objectFit: "cover" }}
            />
            <div
              style={{
                position: "absolute",
                bottom: 8,
                left: 8,
                padding: "3px 8px",
                borderRadius: 999,
                background: "rgba(0,0,0,.55)",
                fontSize: ".72rem",
                color: "white",
                backdropFilter: "blur(4px)",
              }}
            >
              {p.name}
              {p.muted && <MicOff size={10} style={{ marginLeft: 4, verticalAlign: "-1px" }} />}
            </div>
          </div>
        ))}
      </div>

      {/* Controls bar */}
      <div
        style={{
          display: "flex",
          justifyContent: "center",
          gap: 10,
          padding: "14px 18px",
          borderTop: "1px solid var(--border)",
        }}
      >
        <button
          onClick={toggleMute}
          title={isMuted ? "Unmute" : "Mute"}
          style={{
            width: 44, height: 44, borderRadius: "50%", border: "none",
            background: isMuted ? "var(--danger)" : "rgba(255,255,255,.1)",
            color: "white", display: "grid", placeItems: "center", cursor: "pointer",
          }}
        >
          {isMuted ? <MicOff size={18} /> : <Mic size={18} />}
        </button>

        <button
          onClick={toggleVideo}
          title={isVideoOff ? "Turn on camera" : "Turn off camera"}
          style={{
            width: 44, height: 44, borderRadius: "50%", border: "none",
            background: isVideoOff ? "var(--danger)" : "rgba(255,255,255,.1)",
            color: "white", display: "grid", placeItems: "center", cursor: "pointer",
          }}
        >
          {isVideoOff ? <VideoOff size={18} /> : <Video size={18} />}
        </button>

        <button
          onClick={toggleScreenShare}
          title={isScreenSharing ? "Stop sharing" : "Share screen"}
          style={{
            width: 44, height: 44, borderRadius: "50%", border: "none",
            background: isScreenSharing ? "var(--cyan)" : "rgba(255,255,255,.1)",
            color: isScreenSharing ? "#090617" : "white",
            display: "grid", placeItems: "center", cursor: "pointer",
          }}
        >
          <Monitor size={18} />
        </button>

        <button
          onClick={leaveMeeting}
          title="Leave meeting"
          style={{
            height: 44, padding: "0 20px", borderRadius: 999, border: "none",
            background: "var(--danger)", color: "white",
            display: "flex", alignItems: "center", gap: 7,
            fontWeight: 700, cursor: "pointer",
          }}
        >
          <Phone size={16} style={{ transform: "rotate(135deg)" }} />
          Leave
        </button>
      </div>
    </div>
  );
}
