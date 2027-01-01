"""
UniSync Host Agent — Windows System Tray Application
Provides a tray icon that lets the user toggle ON/OFF as the Active Host,
view free disk space, see who is connected, and respond to host-transfer
toast prompts.

Requirements: pystray, Pillow, psutil, requests
"""

import os
import platform
import shutil
import subprocess
import threading
import time
import json
from pathlib import Path
from typing import Optional

import psutil
import requests

try:
    import pystray
    from PIL import Image, ImageDraw, ImageFont
    HAS_TRAY = True
except ImportError:
    HAS_TRAY = False
    print("[UniSync] Tray deps missing. Run: pip install pystray Pillow psutil")


# ── Config ────────────────────────────────────────────────────────────────────

API_BASE = os.environ.get("UNISYNC_API_URL", "http://localhost:4000")
AUTH_TOKEN = os.environ.get("UNISYNC_TOKEN", "")
PROJECT_ROOT = Path(os.environ.get("UNISYNC_PROJECT_ROOT", Path.home() / "UniSync_Projects"))
GROUP_ID = os.environ.get("UNISYNC_GROUP_ID", "")
TAILSCALE_IP = os.environ.get("UNISYNC_TAILSCALE_IP", "")
RDP_ENABLED = os.environ.get("UNISYNC_RDP_ENABLED", "false").lower() == "true"
HOST_AGENT_VERSION = os.environ.get("UNISYNC_HOST_AGENT_VERSION", "1.0.0")
SMB_SHARE_URI = os.environ.get("UNISYNC_SMB_SHARE_URI", "")
SFTP_HOST = os.environ.get("UNISYNC_SFTP_HOST", "")
SFTP_PORT = int(os.environ.get("UNISYNC_SFTP_PORT", "22"))
SFTP_USERNAME = os.environ.get("UNISYNC_SFTP_USERNAME", "")
CLOUD_SYNC_ENABLED = os.environ.get("UNISYNC_CLOUD_SYNC_ENABLED", "false").lower() == "true"
AUTO_START = os.environ.get("UNISYNC_AUTO_START", "false").lower() == "true"


# ── Tray icon drawing ─────────────────────────────────────────────────────────

def _make_icon(active: bool) -> "Image.Image":
    """Draw a 64×64 tray icon. Green = reporting; grey = idle."""
    img = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    color = "#00f2fe" if active else "#7a7a9a"
    draw.ellipse([8, 8, 56, 56], fill=color)
    draw.text((22, 20), "U", fill="#090617")
    return img


# ── API helpers ───────────────────────────────────────────────────────────────

def _headers() -> dict[str, str]:
    return {"Authorization": f"Bearer {AUTH_TOKEN}", "Content-Type": "application/json"}


def _report_host_software(group_id: str) -> None:
    """Report this assigned host's installed software to the API."""
    from app_scanner import scan_installed_software

    detected = scan_installed_software()
    software = [
        {
            "name": app.canonical_name,
            **({"version": app.version} if app.version else {}),
        }
        for app in detected
    ]
    executable_paths = {
        app.canonical_name: app.executable_path
        for app in detected
        if app.executable_path
    }
    report = {
        "installedSoftware": software,
        "rdpEnabled": RDP_ENABLED,
        "hostAgentVersion": HOST_AGENT_VERSION,
        "executablePaths": executable_paths,
    }
    if TAILSCALE_IP:
        report["tailscaleIp"] = TAILSCALE_IP
    response = requests.post(
        f"{API_BASE}/groups/{group_id}/host-report",
        json=report,
        headers=_headers(),
        timeout=30,
    )
    response.raise_for_status()

    for app in detected:
        capability = {
            "softwareName": app.canonical_name,
            "tailscaleIp": TAILSCALE_IP,
            "rdpEnabled": RDP_ENABLED,
            "smbShareUri": SMB_SHARE_URI,
            "sftpHost": SFTP_HOST,
            "sftpPort": SFTP_PORT,
            "sftpUsername": SFTP_USERNAME,
            "cloudSyncEnabled": CLOUD_SYNC_ENABLED,
            "projectRootPath": str(PROJECT_ROOT),
        }
        if app.executable_path:
            capability["executablePath"] = app.executable_path
        requests.post(
            f"{API_BASE}/groups/{group_id}/host-capability",
            json=capability,
            headers=_headers(),
            timeout=30,
        ).raise_for_status()

    requests.post(
        f"{API_BASE}/groups/{group_id}/project-host",
        json={"projectRootPath": str(PROJECT_ROOT)},
        headers=_headers(),
        timeout=30,
    ).raise_for_status()


def _launch_command(command: str) -> None:
    executable = shutil.which(command)
    if executable:
        subprocess.Popen([executable], shell=False)
        return
    if os.path.exists(command):
        subprocess.Popen([command], shell=False)
        return
    os.startfile(command)


def _poll_host_commands(group_id: str) -> None:
    while True:
        time.sleep(5)
        try:
            response = requests.get(
                f"{API_BASE}/groups/{group_id}/host-command",
                headers=_headers(),
                timeout=15,
            )
            response.raise_for_status()
            command = response.json().get("command")
            if not command:
                continue
            try:
                command_type = command.get("commandType")
                command_text = command["command"]
                if command_type == "launch":
                    _launch_command(command_text)
                elif command_type == "sync_root":
                    sync_data = json.loads(command_text)
                    if sync_data.get("mechanism") == "smb":
                        from sync_engine import full_host_transfer
                        full_host_transfer(Path(sync_data["source"]), Path(sync_data["destination"]))
                    elif sync_data.get("mechanism") == "sftp":
                        _sync_sftp(sync_data)
                    elif sync_data.get("mechanism") == "cloud":
                        _sync_cloud(sync_data)
                    else:
                        raise ValueError("Unsupported sync mechanism")
                elif command_type == "open_project":
                    os.startfile(command_text)
                else:
                    raise ValueError("Unsupported command type")
                requests.post(
                    f"{API_BASE}/groups/{group_id}/host-command-complete",
                    json={"commandId": command["commandId"], "status": "completed"},
                    headers=_headers(),
                    timeout=15,
                ).raise_for_status()
            except Exception as exc:
                requests.post(
                    f"{API_BASE}/groups/{group_id}/host-command-complete",
                    json={
                        "commandId": command["commandId"],
                        "status": "failed",
                        "error": str(exc)[:500],
                    },
                    headers=_headers(),
                    timeout=15,
                ).raise_for_status()
        except requests.RequestException as exc:
            print(f"[UniSync] Host command poll failed: {exc}")


def _sync_sftp(data: dict) -> None:
    import paramiko
    client = paramiko.Transport((data["host"], int(data.get("port", 22))))
    client.connect(username=data["username"], password=data.get("password", ""))
    sftp = paramiko.SFTPClient.from_transport(client)
    local_root = Path(data["source"])
    remote_root = data["destination"]
    for path in local_root.rglob("*"):
        if path.is_file():
            rel = path.relative_to(local_root).as_posix()
            remote = f"{remote_root.rstrip('/')}/{rel}"
            parent = remote.rsplit("/", 1)[0]
            try:
                sftp.mkdir(parent)
            except OSError:
                pass
            sftp.put(str(path), remote)
    sftp.close()
    client.close()


def _sync_cloud(data: dict) -> None:
    base = data["supabaseUrl"].rstrip("/")
    key = data["serviceKey"]
    bucket = data["bucket"]
    prefix = data["prefix"].strip("/")
    local_root = Path(data["source"])
    for path in local_root.rglob("*"):
        if path.is_file():
            rel = path.relative_to(local_root).as_posix()
            object_path = f"{prefix}/{rel}" if prefix else rel
            requests.post(
                f"{base}/storage/v1/object/{bucket}/{object_path}",
                headers={"Authorization": f"Bearer {key}", "Content-Type": "application/octet-stream"},
                data=path.read_bytes(),
                timeout=30,
            ).raise_for_status()


# ── Disk space ────────────────────────────────────────────────────────────────

def _free_gb(path: Path = PROJECT_ROOT) -> float:
    path.mkdir(parents=True, exist_ok=True)
    usage = shutil.disk_usage(path)
    return round(usage.free / (1024 ** 3), 1)


def _total_project_gb(path: Path = PROJECT_ROOT) -> float:
    if not path.exists():
        return 0.0
    total = sum(f.stat().st_size for f in path.rglob("*") if f.is_file())
    return round(total / (1024 ** 3), 2)


# ── Tray application ──────────────────────────────────────────────────────────

class UniSyncTray:
    def __init__(self):
        self.is_hosting = False
        self.group_id: Optional[str] = None
        self._icon: Optional["pystray.Icon"] = None
        self._poll_thread: Optional[threading.Thread] = None

    def _build_menu(self) -> "pystray.Menu":
        status = "Inventory reporting" if self.is_hosting else "Idle"
        free = _free_gb()
        project_size = _total_project_gb()

        items = [
            pystray.MenuItem(f"UniSync — {status}", None, enabled=False),
            pystray.MenuItem(f"Free: {free} GB  |  Project: {project_size} GB", None, enabled=False),
            pystray.Menu.SEPARATOR,
        ]

        if self.is_hosting:
            items.append(pystray.MenuItem("Stop inventory reporting", self._stop_hosting))
        else:
            items.append(pystray.MenuItem("Start inventory reporting", self._start_hosting))

        items += [
            pystray.Menu.SEPARATOR,
            pystray.MenuItem("Open project folder", self._open_project_folder),
            pystray.MenuItem("Quit", self._quit),
        ]
        return pystray.Menu(*items)

    def _start_hosting(self):
        if not AUTH_TOKEN or not self.group_id:
            print("[UniSync] Set UNISYNC_TOKEN and provide a group ID before starting the host agent.")
            return
        try:
            _report_host_software(self.group_id)
        except (ImportError, OSError, requests.RequestException) as exc:
            print(f"[UniSync] Could not verify host registration: {exc}")
            return
        self.is_hosting = True
        self._update_icon()
        print("[UniSync] Host agent connected and software inventory reported.")

    def _stop_hosting(self):
        self.is_hosting = False
        self._update_icon()
        print("[UniSync] Stopped inventory reporting")

    def _open_project_folder(self):
        PROJECT_ROOT.mkdir(parents=True, exist_ok=True)
        os.startfile(str(PROJECT_ROOT))

    def _quit(self):
        if self._icon:
            self._icon.stop()

    def _update_icon(self):
        if self._icon:
            self._icon.icon = _make_icon(self.is_hosting)
            self._icon.menu = self._build_menu()

    def _report_while_hosting(self):
        """Refresh the host inventory so availability scans can expire stale agents."""
        while True:
            time.sleep(60)
            if not self.is_hosting or not AUTH_TOKEN or not self.group_id:
                continue
            try:
                _report_host_software(self.group_id)
            except (ImportError, OSError, requests.RequestException) as exc:
                self.is_hosting = False
                self._update_icon()
                print(f"[UniSync] Host connection lost; stopped reporting: {exc}")

    def run(self):
        if not HAS_TRAY:
            print("[UniSync] Cannot start tray — pystray not installed.")
            return

        self._icon = pystray.Icon(
            name="UniSync",
            icon=_make_icon(self.is_hosting),
            title="UniSync Host Agent",
            menu=self._build_menu(),
        )

        self._poll_thread = threading.Thread(
            target=self._report_while_hosting,
            daemon=True,
        )
        self._poll_thread.start()
        if self.group_id and AUTH_TOKEN:
            threading.Thread(
                target=_poll_host_commands,
                args=(self.group_id,),
                daemon=True,
            ).start()

        if AUTO_START and self.group_id and AUTH_TOKEN:
            self._start_hosting()

        print(f"[UniSync] Tray agent started. Project root: {PROJECT_ROOT}")
        print(f"[UniSync] Free disk: {_free_gb()} GB")
        self._icon.run()


# ── Entry point ───────────────────────────────────────────────────────────────

if __name__ == "__main__":
    if platform.system() != "Windows":
        print("UniSync Host Agent is Windows-only.")
        exit(1)

    tray = UniSyncTray()
    # Read group-id from environment or CLI arg
    import sys
    if len(sys.argv) > 1:
        tray.group_id = sys.argv[1]
    elif GROUP_ID:
        tray.group_id = GROUP_ID
    tray.run()
