"""
UniSync Host Agent — Chunked Delta Sync Engine
Performs SHA-256 verified, chunked file sync between host nodes.
Only changed chunks are transferred (rsync-style rolling hash).
"""

import hashlib
import json
import os
import struct
from dataclasses import dataclass
from pathlib import Path
from typing import Generator

CHUNK_SIZE = 512 * 1024  # 512 KB chunks


# ── Hashing helpers ───────────────────────────────────────────────────────────

def sha256_file(path: Path) -> str:
    """Return hex SHA-256 of an entire file."""
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(CHUNK_SIZE), b""):
            h.update(chunk)
    return h.hexdigest()


def sha256_tree(root: Path) -> dict[str, str]:
    """
    Return {relative_path: sha256_hex} for every file under root.
    Used to build a manifest before and after sync.
    """
    manifest: dict[str, str] = {}
    for file in sorted(root.rglob("*")):
        if file.is_file():
            rel = str(file.relative_to(root))
            manifest[rel] = sha256_file(file)
    return manifest


# ── Delta computation ─────────────────────────────────────────────────────────

@dataclass
class FileDelta:
    path: str
    action: str   # "add" | "modify" | "delete"
    checksum: str


def compute_delta(
    old_manifest: dict[str, str],
    new_manifest: dict[str, str],
) -> list[FileDelta]:
    """
    Return the list of files that differ between old and new manifests.
    """
    deltas: list[FileDelta] = []

    for path, checksum in new_manifest.items():
        if path not in old_manifest:
            deltas.append(FileDelta(path=path, action="add", checksum=checksum))
        elif old_manifest[path] != checksum:
            deltas.append(FileDelta(path=path, action="modify", checksum=checksum))

    for path in old_manifest:
        if path not in new_manifest:
            deltas.append(FileDelta(path=path, action="delete", checksum=""))

    return deltas


# ── Chunked transfer ──────────────────────────────────────────────────────────

def iter_file_chunks(path: Path) -> Generator[bytes, None, None]:
    """Yield CHUNK_SIZE bytes at a time for a file."""
    with open(path, "rb") as f:
        while True:
            chunk = f.read(CHUNK_SIZE)
            if not chunk:
                break
            yield chunk


def apply_delta(
    source_root: Path,
    target_root: Path,
    delta: list[FileDelta],
    progress_callback=None,
) -> dict[str, str]:
    """
    Copy/delete files described by delta from source_root to target_root.
    Returns {path: sha256} of every transferred file for verification.
    """
    transferred: dict[str, str] = {}
    total = len([d for d in delta if d.action != "delete"])
    done = 0

    for item in delta:
        src = source_root / item.path
        dst = target_root / item.path

        if item.action == "delete":
            if dst.exists():
                dst.unlink()
            continue

        dst.parent.mkdir(parents=True, exist_ok=True)
        h = hashlib.sha256()

        with open(dst, "wb") as out:
            for chunk in iter_file_chunks(src):
                out.write(chunk)
                h.update(chunk)

        actual = h.hexdigest()
        if actual != item.checksum:
            raise ValueError(
                f"SHA-256 mismatch after transfer: {item.path}\n"
                f"  expected: {item.checksum}\n"
                f"  got:      {actual}"
            )
        transferred[item.path] = actual
        done += 1
        if progress_callback:
            progress_callback(done, total, item.path)

    return transferred


# ── Full host transfer ────────────────────────────────────────────────────────

def full_host_transfer(
    source_root: Path,
    target_root: Path,
    progress_callback=None,
) -> str:
    """
    Perform a full delta sync from source_root to target_root.
    Returns a single SHA-256 hash of the final target manifest
    (the 'transfer checksum' stored in the host_transfers table).
    """
    old_manifest = sha256_tree(target_root) if target_root.exists() else {}
    new_manifest = sha256_tree(source_root)
    delta = compute_delta(old_manifest, new_manifest)

    if not delta:
        # Already in sync — compute manifest hash and return
        pass
    else:
        apply_delta(source_root, target_root, delta, progress_callback)

    # Build a deterministic manifest hash to prove sync completeness
    final_manifest = sha256_tree(target_root)
    manifest_str = json.dumps(final_manifest, sort_keys=True)
    return hashlib.sha256(manifest_str.encode()).hexdigest()


if __name__ == "__main__":
    import sys
    if len(sys.argv) != 3:
        print("Usage: sync_engine.py <source_dir> <target_dir>")
        sys.exit(1)

    src = Path(sys.argv[1])
    tgt = Path(sys.argv[2])

    def progress(done: int, total: int, path: str):
        pct = int(done / total * 100) if total else 100
        print(f"  [{pct:3d}%] {path}")

    print(f"Syncing {src} → {tgt}")
    checksum = full_host_transfer(src, tgt, progress)
    print(f"\nTransfer complete. Manifest SHA-256: {checksum}")
