"""
UniSync Host Agent — WebRTC Screen Streamer
Captures the host screen (or a specific application window) and streams
it to connected viewers via WebRTC using aiortc. Implements turn-taking
cursor control: only the holder of the cursor token can send mouse/keyboard
input back to the host.

Requirements: aiortc, mss, pyautogui, Pillow, aiohttp
"""

import asyncio
import base64
import json
import logging
import time
from dataclasses import dataclass, field
from typing import Optional

logger = logging.getLogger(__name__)

try:
    import mss
    import pyautogui
    from PIL import Image
    from aiortc import RTCPeerConnection, RTCSessionDescription, VideoStreamTrack
    from aiortc.contrib.media import MediaBlackhole
    from av import VideoFrame
    HAS_WEBRTC_DEPS = True
except ImportError:
    HAS_WEBRTC_DEPS = False
    logger.warning(
        "WebRTC deps not installed. Run: pip install aiortc mss pyautogui Pillow"
    )


# ── Cursor-lock token ─────────────────────────────────────────────────────────

@dataclass
class CursorLock:
    holder_id: Optional[str] = None
    acquired_at: float = 0.0
    timeout_seconds: float = 300.0  # 5-minute auto-release

    def acquire(self, user_id: str) -> bool:
        """Attempt to acquire the cursor lock. Returns True if granted."""
        if self.holder_id is None or self._is_expired():
            self.holder_id = user_id
            self.acquired_at = time.monotonic()
            logger.info("Cursor lock acquired by %s", user_id)
            return True
        return False

    def release(self, user_id: str) -> bool:
        """Release the lock. Only the holder or an admin may release."""
        if self.holder_id == user_id or self._is_expired():
            self.holder_id = None
            self.acquired_at = 0.0
            logger.info("Cursor lock released by %s", user_id)
            return True
        return False

    def _is_expired(self) -> bool:
        return (
            self.holder_id is not None
            and (time.monotonic() - self.acquired_at) > self.timeout_seconds
        )

    @property
    def status(self) -> dict:
        return {
            "holder": self.holder_id,
            "locked": self.holder_id is not None and not self._is_expired(),
            "expires_in": max(
                0.0,
                self.timeout_seconds - (time.monotonic() - self.acquired_at)
            ) if self.holder_id else None,
        }


# ── Screen capture track ──────────────────────────────────────────────────────

if HAS_WEBRTC_DEPS:
    class ScreenCaptureTrack(VideoStreamTrack):
        """
        aiortc VideoStreamTrack that captures the host screen at ~15 fps
        and yields VideoFrames for WebRTC encoding.
        """

        kind = "video"

        def __init__(self, fps: int = 15):
            super().__init__()
            self._fps = fps
            self._sct = mss.mss()
            self._monitor = self._sct.monitors[1]  # primary monitor

        async def recv(self):
            pts, time_base = await self.next_timestamp()

            # Capture
            screenshot = self._sct.grab(self._monitor)
            img = Image.frombytes("RGB", screenshot.size, screenshot.bgra, "raw", "BGRX")
            # Resize to 1280×720 for bandwidth efficiency
            img = img.resize((1280, 720), Image.LANCZOS)

            frame = VideoFrame.from_image(img)
            frame.pts = pts
            frame.time_base = time_base
            return frame


# ── Peer connection manager ───────────────────────────────────────────────────

class StreamingSession:
    """Manages one WebRTC peer connection for a viewer."""

    def __init__(self, viewer_id: str, cursor_lock: CursorLock):
        self.viewer_id = viewer_id
        self.cursor_lock = cursor_lock
        self.pc: Optional["RTCPeerConnection"] = None

    async def handle_offer(self, sdp: str, sdp_type: str) -> dict:
        if not HAS_WEBRTC_DEPS:
            return {"error": "WebRTC dependencies not installed on host"}

        self.pc = RTCPeerConnection()
        self.pc.addTrack(ScreenCaptureTrack())

        offer = RTCSessionDescription(sdp=sdp, type=sdp_type)
        await self.pc.setRemoteDescription(offer)
        answer = await self.pc.createAnswer()
        await self.pc.setLocalDescription(answer)

        return {
            "sdp": self.pc.localDescription.sdp,
            "type": self.pc.localDescription.type,
        }

    async def close(self):
        if self.pc:
            await self.pc.close()
            self.pc = None
        self.cursor_lock.release(self.viewer_id)


# ── Input relay (cursor control) ─────────────────────────────────────────────

def relay_input_event(event: dict, user_id: str, cursor_lock: CursorLock) -> bool:
    """
    Apply a mouse/keyboard event from a remote viewer IFF they hold the
    cursor lock. Returns True if the event was applied.
    """
    if cursor_lock.holder_id != user_id:
        logger.warning("Input event rejected — %s does not hold cursor lock", user_id)
        return False

    if not HAS_WEBRTC_DEPS:
        return False

    kind = event.get("kind")
    try:
        if kind == "mousemove":
            pyautogui.moveTo(event["x"], event["y"], duration=0)
        elif kind == "mousedown":
            pyautogui.mouseDown(button=event.get("button", "left"))
        elif kind == "mouseup":
            pyautogui.mouseUp(button=event.get("button", "left"))
        elif kind == "click":
            pyautogui.click(x=event["x"], y=event["y"], button=event.get("button", "left"))
        elif kind == "keydown":
            pyautogui.keyDown(event["key"])
        elif kind == "keyup":
            pyautogui.keyUp(event["key"])
        elif kind == "scroll":
            pyautogui.scroll(event.get("delta", 1))
        else:
            logger.warning("Unknown input event kind: %s", kind)
            return False
    except Exception as exc:
        logger.error("Error relaying input event %s: %s", kind, exc)
        return False

    return True


# ── Entry point for testing ───────────────────────────────────────────────────

if __name__ == "__main__":
    lock = CursorLock()
    print("Cursor lock status:", lock.status)
    print("Acquire by user1:", lock.acquire("user1"))
    print("Acquire by user2:", lock.acquire("user2"))  # should fail
    print("Release by user1:", lock.release("user1"))
    print("Status after release:", lock.status)
    print("WebRTC deps available:", HAS_WEBRTC_DEPS)
