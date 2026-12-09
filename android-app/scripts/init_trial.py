#!/usr/bin/env python3
"""Generate a disposable Bubblewrap TWA project for the Preview #24 APK."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pexpect


ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / "android-app" / "generated"
HOST = "deploy-preview-24--englishmates-ratangarh.netlify.app"
PREVIEW = f"https://{HOST}"
PACKAGE_ID = "com.englishmates.app"
ICON = "https://englishmates-ratangarh.netlify.app/assets/app-icon-512.png"


def run_bubblewrap_init() -> None:
    if OUTPUT.exists():
        shutil.rmtree(OUTPUT)
    OUTPUT.mkdir(parents=True)

    child = pexpect.spawn(
        "bubblewrap",
        ["init", "--manifest", f"{PREVIEW}/manifest.webmanifest", "--directory", str(OUTPUT)],
        cwd=str(ROOT),
        encoding="utf-8",
        timeout=900,
        echo=False,
    )

    # Keep the trial wrapper tied to Preview #24. The app identity is the
    # permanent package ID already reserved in the app configuration.
    inputs = [
        ("Domain:", HOST),
        ("URL path:", "/?emPlay=1"),
        ("Application name:", "Englishmates - Speak with Confidence"),
        ("Short name:", "Englishmates"),
        ("Application ID:", PACKAGE_ID),
        ("Starting version code for the new app version:", "1"),
        ("Display mode:", ""),
        ("Orientation:", ""),
        ("Status bar color:", "#070b17"),
        ("Splash screen color:", "#070b17"),
        ("Icon URL:", ICON),
        ("Maskable icon URL:", ICON),
    ]

    try:
        for prompt, answer in inputs:
            child.expect_exact(prompt)
            child.sendline(answer)

        # Preserve the preview manifest's shortcuts, leave its optional
        # monochrome icon empty, and enable Play Billing for app testing.
        shortcut_or_icon = child.expect_exact(
            ["Include app shortcuts?", "Monochrome icon URL:"]
        )
        if shortcut_or_icon == 0:
            child.sendline("")
            child.expect_exact("Monochrome icon URL:")
        child.sendline("")
        child.expect_exact("Include support for Play Billing?")
        child.sendline("y")
        child.expect_exact("Request geolocation permission?")
        child.sendline("n")
        child.expect_exact("Key store location:")
        child.sendline("")
        child.expect_exact("Key name:")
        child.sendline("englishmates-upload")
        child.expect_exact("Do you want to create one now?")
        child.sendline("n")
        child.expect(pexpect.EOF)
        child.close()
        if child.exitstatus != 0:
            raise RuntimeError(f"bubblewrap init failed with exit code {child.exitstatus}")
    except (pexpect.TIMEOUT, pexpect.EOF) as exc:
        child.close(force=True)
        tail = child.before[-1200:] if child.before else ""
        raise RuntimeError(f"Bubblewrap prompt sequence changed or init failed. Output: {tail}") from exc


def configure_trial_manifest() -> None:
    manifest_path = OUTPUT / "twa-manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    manifest.update(
        {
            "host": HOST,
            "startUrl": "/?emPlay=1",
            "packageId": PACKAGE_ID,
            "name": "Englishmates - Speak with Confidence",
            "launcherName": "Englishmates",
            "webManifestUrl": f"{PREVIEW}/manifest.webmanifest",
            "iconUrl": ICON,
            "maskableIconUrl": ICON,
            "appVersionCode": 1,
            "appVersion": "1.0.0",
            "appVersionName": "1.0.0",
            "enableNotifications": True,
            "alphaDependencies": {"enabled": True},
        }
    )
    features = manifest.setdefault("features", {})
    features["playBilling"] = {"enabled": True}
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")


def regenerate_project() -> None:
    subprocess.run(
        ["bubblewrap", "update", "--skipVersionUpgrade", "--manifest", str(OUTPUT / "twa-manifest.json")],
        cwd=OUTPUT,
        check=True,
        env=os.environ.copy(),
    )


if __name__ == "__main__":
    run_bubblewrap_init()
    configure_trial_manifest()
    regenerate_project()
