"""One-time loopback bootstrap for starting the Windows Host Agent from UniSync."""

import base64
import json
import os
import re
import secrets
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from ipaddress import ip_address, ip_network
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

API_URL = "https://uni-sync-lkuf.onrender.com"
WEB_ORIGIN = "https://uni-sync-1.onrender.com"
HOST = "127.0.0.1"
PORT = 8765
MAX_BODY_BYTES = 8_192
GROUP_ID_PATTERN = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$",
    re.IGNORECASE,
)
TAILSCALE_NETWORK = ip_network("100.64.0.0/10")
NONCE = secrets.token_urlsafe(32)
AGENT_DIR = Path(__file__).resolve().parent


def _decode_subject(token: str) -> str:
    parts = token.split(".")
    if len(parts) != 3:
        raise ValueError("Invalid UniSync session token")
    payload = parts[1] + "=" * (-len(parts[1]) % 4)
    claims = json.loads(base64.urlsafe_b64decode(payload))
    subject = claims.get("sub")
    if not isinstance(subject, str) or not subject:
        raise ValueError("Session token has no user identity")
    return subject


def _validate_group(token: str, group_id: str, subject: str) -> None:
    request = Request(
        f"{API_URL}/groups/{group_id}",
        headers={"Authorization": f"Bearer {token}", "Accept": "application/json"},
    )
    try:
        with urlopen(request, timeout=15) as response:
            group = json.loads(response.read())
    except HTTPError as error:
        raise ValueError(f"UniSync rejected this host session ({error.code})") from error
    except URLError as error:
        raise ValueError("Could not reach the UniSync API") from error
    if group.get("activeHostId") != subject:
        raise ValueError("This user is not the assigned active host for the workspace")


def _tailscale_ip() -> str:
    candidates = (
        Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Tailscale" / "tailscale.exe",
        Path(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")) / "Tailscale" / "tailscale.exe",
    )
    executable = next((path for path in candidates if path.is_file()), None)
    if executable is None:
        raise ValueError("Tailscale is not installed")
    result = subprocess.run(
        [str(executable), "ip", "-4"],
        capture_output=True,
        check=True,
        text=True,
        timeout=10,
    )
    for candidate in result.stdout.split():
        address = ip_address(candidate)
        if address in TAILSCALE_NETWORK:
            return str(address)
    raise ValueError("Tailscale has no connected IPv4 address")


class BootstrapHandler(BaseHTTPRequestHandler):
    server_version = "UniSyncHostBootstrap/1"

    def log_message(self, _format: str, *_args: object) -> None:
        return

    def _headers(self, status: int) -> None:
        self.send_response(status)
        self.send_header("Access-Control-Allow-Origin", WEB_ORIGIN)
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
        self.send_header(
            "Access-Control-Allow-Headers",
            "Content-Type, X-UniSync-Bootstrap-Nonce",
        )
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Vary", "Origin")
        self.send_header("Content-Type", "application/json")
        self.end_headers()

    def _allowed_origin(self) -> bool:
        return (
            self.headers.get("Origin") == WEB_ORIGIN
            and self.headers.get("Host") == f"{HOST}:{PORT}"
        )

    def do_OPTIONS(self) -> None:
        if not self._allowed_origin():
            self._headers(403)
            return
        self._headers(204)

    def do_POST(self) -> None:
        if self.path != "/bootstrap" or not self._allowed_origin():
            self._headers(403)
            self.wfile.write(b'{"error":"Origin or route is not allowed"}')
            return
        if not secrets.compare_digest(
            self.headers.get("X-UniSync-Bootstrap-Nonce", ""), NONCE
        ):
            self._headers(401)
            self.wfile.write(b'{"error":"Bootstrap authorization expired"}')
            threading.Thread(target=self.server.shutdown, daemon=True).start()
            return
        if self.headers.get_content_type() != "application/json":
            self._headers(415)
            self.wfile.write(b'{"error":"Expected application/json"}')
            return
        length = int(self.headers.get("Content-Length", "0"))
        if length < 1 or length > MAX_BODY_BYTES:
            self._headers(413)
            self.wfile.write(b'{"error":"Invalid bootstrap request size"}')
            return

        try:
            body = json.loads(self.rfile.read(length))
            token = body.get("token")
            group_id = body.get("groupId")
            if not isinstance(token, str) or len(token) > 8_192:
                raise ValueError("Invalid session token")
            if not isinstance(group_id, str) or not GROUP_ID_PATTERN.fullmatch(group_id):
                raise ValueError("Invalid workspace identifier")

            subject = _decode_subject(token)
            _validate_group(token, group_id, subject)
            tailscale_ip = _tailscale_ip()
            environment = os.environ.copy()
            environment.update(
                {
                    "UNISYNC_API_URL": API_URL,
                    "UNISYNC_TOKEN": token,
                    "UNISYNC_GROUP_ID": group_id,
                    "UNISYNC_TAILSCALE_IP": tailscale_ip,
                    "UNISYNC_RDP_ENABLED": "true",
                    "UNISYNC_AUTO_START": "true",
                    "UNISYNC_PROJECT_ROOT": str(Path.home() / "UniSync_Projects"),
                }
            )
            subprocess.Popen(
                [sys.executable, str(AGENT_DIR / "tray_ui.py"), group_id],
                cwd=AGENT_DIR,
                env=environment,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                close_fds=True,
            )
        except (ValueError, OSError, subprocess.SubprocessError, json.JSONDecodeError) as error:
            self._headers(400)
            self.wfile.write(json.dumps({"error": str(error)}).encode("utf-8"))
            threading.Thread(target=self.server.shutdown, daemon=True).start()
            return

        self._headers(202)
        self.wfile.write(b'{"started":true}')
        threading.Thread(target=self.server.shutdown, daemon=True).start()


def main() -> None:
    server = HTTPServer((HOST, PORT), BootstrapHandler)
    server.timeout = 1
    expires_at = time.monotonic() + 180
    print(f"UniSync one-time host bootstrap nonce: {NONCE}", flush=True)
    print(f"Waiting on http://{HOST}:{PORT} for up to 180 seconds.", flush=True)
    while time.monotonic() < expires_at:
        server.handle_request()
    server.server_close()


if __name__ == "__main__":
    main()
