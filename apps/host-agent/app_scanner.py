"""
UniSync Host Agent — Application Scanner
Scans the Windows registry and common install paths to detect which
Tier-1 GUI applications (AutoCAD, SolidWorks, MATLAB, KiCad, etc.)
are installed on this machine and reports them back to the API.
"""

import json
import os
import winreg
from dataclasses import asdict, dataclass
from typing import Optional


# ── Well-known software registry paths ───────────────────────────────────────
REGISTRY_PATHS = [
    r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
    r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall",
]

# Map display-name substrings → canonical UniSync software name
KNOWN_SOFTWARE: dict[str, str] = {
    "autocad":          "AutoCAD",
    "civil 3d":         "AutoCAD Civil 3D",
    "autocad electrical": "AutoCAD Electrical",
    "matlab":           "MATLAB",
    "simulink":         "MATLAB/Simulink",
    "solidworks":       "SolidWorks",
    "ansys":            "ANSYS",
    "autodesk inventor": "Autodesk Inventor",
    "revit":            "Revit",
    "primavera":        "Primavera P6",
    "archicad":         "ArchiCAD",
    "sketchup":         "SketchUp",
    "lumion":           "Lumion",
    "kicad":            "KiCad",
    "easyeda":          "EasyEDA",
    "proteus":          "Proteus",
    "multisim":         "Multisim",
    "labview":          "LabVIEW",
    "arduino":          "Arduino IDE",
    "blender":          "Blender",
    "adobe photoshop":  "Adobe Photoshop",
    "adobe illustrator": "Adobe Illustrator",
    "adobe indesign":   "Adobe InDesign",
    "premiere pro":     "Premiere Pro",
    "after effects":    "After Effects",
    "clo 3d":           "CLO 3D",
    "optitex":          "Optitex",
    "gerber":           "Gerber AccuMark",
    "coreldraw":        "CorelDRAW",
    "davinci resolve":  "DaVinci Resolve",
    "fl studio":        "FL Studio",
    "opera pms":        "Opera PMS",
    "tallyp":           "TallyPrime",
    "quickbooks":       "QuickBooks",
    "sage":             "Sage 50",
    "power bi":         "Power BI",
    "eviews":           "EViews",
    "spss":             "SPSS",
    "stata":            "Stata",
    "minitab":          "Minitab",
    "chemdraw":         "ChemDraw",
    "qgis":             "QGIS",
    "r for windows":    "R/RStudio",
    "rstudio":          "R/RStudio",
    "docker desktop":   "Docker",
    "visual studio code": "VS Code",
    "pycharm":          "PyCharm",
    "android studio":   "Android Studio",
    "intellij":         "IntelliJ IDEA",
}


@dataclass
class DetectedApp:
    canonical_name: str
    display_name: str
    install_location: Optional[str]
    executable_path: Optional[str]
    version: Optional[str]


def _scan_registry_key(hive: int, path: str) -> list[DetectedApp]:
    """Walk one registry uninstall key and return matched apps."""
    detected: list[DetectedApp] = []
    try:
        key = winreg.OpenKey(hive, path)
    except FileNotFoundError:
        return detected

    index = 0
    while True:
        try:
            subkey_name = winreg.EnumKey(key, index)
            index += 1
        except OSError:
            break

        try:
            subkey = winreg.OpenKey(key, subkey_name)
            try:
                display_name, _ = winreg.QueryValueEx(subkey, "DisplayName")
            except FileNotFoundError:
                continue

            lower = display_name.lower()
            for fragment, canonical in KNOWN_SOFTWARE.items():
                if fragment in lower:
                    try:
                        install_loc, _ = winreg.QueryValueEx(subkey, "InstallLocation")
                    except FileNotFoundError:
                        install_loc = None
                    try:
                        version, _ = winreg.QueryValueEx(subkey, "DisplayVersion")
                    except FileNotFoundError:
                        version = None

                    executable_path = _find_executable(install_loc, canonical)
                    detected.append(DetectedApp(
                        canonical_name=canonical,
                        display_name=display_name,
                        install_location=install_loc,
                        executable_path=executable_path,
                        version=version,
                    ))
                    break  # one match per key is enough
        except OSError:
            pass

    return detected


def _find_executable(install_location: Optional[str], canonical_name: str) -> Optional[str]:
    if not install_location or not os.path.isdir(install_location):
        return None
    candidates: list[str] = []
    for root, dirs, files in os.walk(install_location):
        dirs[:] = [d for d in dirs if d.lower() not in {"windows", "win32", "x64"}]
        for name in files:
            if name.lower().endswith(".exe"):
                candidates.append(os.path.join(root, name))
        if root.count(os.sep) - install_location.count(os.sep) >= 2:
            dirs[:] = []
    if not candidates:
        return None
    preferred = canonical_name.lower().split()[0]
    for candidate in candidates:
        if preferred in os.path.basename(candidate).lower():
            return candidate
    return candidates[0]


def scan_installed_software() -> list[DetectedApp]:
    """
    Scan HKLM and HKCU uninstall keys and deduplicate by canonical name.
    Returns a list of DetectedApp for every recognised Tier-1 application.
    """
    seen: set[str] = set()
    results: list[DetectedApp] = []

    for path in REGISTRY_PATHS:
        for hive in (winreg.HKEY_LOCAL_MACHINE, winreg.HKEY_CURRENT_USER):
            for app in _scan_registry_key(hive, path):
                if app.canonical_name not in seen:
                    seen.add(app.canonical_name)
                    results.append(app)

    return sorted(results, key=lambda a: a.canonical_name)


def scan_to_json() -> str:
    """Return JSON string of detected software (for IPC with the tray app)."""
    apps = scan_installed_software()
    return json.dumps([asdict(a) for a in apps], indent=2)


if __name__ == "__main__":
    print(scan_to_json())
