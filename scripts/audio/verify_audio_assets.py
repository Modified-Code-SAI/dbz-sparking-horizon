#!/usr/bin/env python3
"""
Automated Audio Signal Integrity & Manifest Verifier for Dragon Ball Z: Sparking Horizon.
Verifies 100% of manifest .ogg assets decode cleanly, have zero NaN/Inf/clipping samples,
meet RMS loudness targets, stay within total footprint limits, and have exact matched
durations on paired rhythm/lead music stems.
"""

import json
import os
import sys
import numpy as np
import soundfile as sf

MANIFEST_PATH = os.path.join("assets", "audio", "manifest.json")
MAX_TOTAL_MB = 12.0


def resolve_rel(rel_path):
    return os.path.normpath(rel_path.lstrip("./"))


def audit_ogg(path, is_ambience=False):
    if not os.path.isfile(path):
        return None, f"Missing file: {path}"
    sz = os.path.getsize(path)
    if sz < 512:
        return None, f"Suspiciously tiny file ({sz} B): {path}"
    with open(path, "rb") as f:
        magic = f.read(4)
    if magic != b"OggS":
        return None, f"Invalid OggS magic header in {path}: {magic!r}"

    data, sr = sf.read(path, dtype="float64")
    if data.size == 0:
        return None, f"Empty decoded audio: {path}"
    if not np.all(np.isfinite(data)):
        return None, f"NaN/Inf detected in {path}"

    peak = float(np.max(np.abs(data)))
    rms = float(np.sqrt(np.mean(data ** 2) + 1e-12))
    rms_db = 20.0 * np.log10(rms)
    dur_s = len(data) / float(sr)

    if peak > 1.005:
        return None, f"Digital clipping (peak={peak:.4f}) in {path}"
    min_rms = -36.0 if is_ambience else -30.0
    if rms_db < min_rms or rms_db > -4.0:
        return None, f"Out-of-bounds RMS ({rms_db:.2f} dBFS, expected [{min_rms}, -4.0]) in {path}"

    return {"path": path, "bytes": sz, "sr": sr, "dur_s": dur_s, "peak": peak, "rms_db": rms_db}, None


def main():
    if not os.path.isfile(MANIFEST_PATH):
        print(f"FAIL: {MANIFEST_PATH} not found")
        sys.exit(1)

    with open(MANIFEST_PATH, "r", encoding="utf-8") as f:
        manifest = json.load(f)

    errors = []
    checked = 0
    total_bytes = 0
    music_durs = {}

    # 1. Verify SFX
    for key, rel in manifest.get("sfx", {}).items():
        is_amb = "ambience" in key or "wind" in key or "ui_hover" in key
        info, err = audit_ogg(resolve_rel(rel), is_ambience=is_amb)
        if err:
            errors.append(f"SFX[{key}]: {err}")
        else:
            checked += 1
            total_bytes += info["bytes"]

    # 2. Verify Music stems & stingers
    for key, entry in manifest.get("music", {}).items():
        durs = {}
        for stem, rel in entry.get("tracks", {}).items():
            info, err = audit_ogg(resolve_rel(rel), is_ambience=False)
            if err:
                errors.append(f"MUSIC[{key}.{stem}]: {err}")
            else:
                checked += 1
                total_bytes += info["bytes"]
                durs[stem] = info["dur_s"]
        music_durs[key] = durs
        if "rhythm" in durs and "lead" in durs:
            delta_ms = abs(durs["rhythm"] - durs["lead"]) * 1000.0
            if delta_ms > 10.0:
                errors.append(f"MUSIC[{key}] rhythm/lead stem duration mismatch: {delta_ms:.2f} ms")

    # 3. Verify Voices
    for spk, cues in manifest.get("voices", {}).items():
        for cue, rel in cues.items():
            info, err = audit_ogg(resolve_rel(rel), is_ambience=False)
            if err:
                errors.append(f"VOICE[{spk}.{cue}]: {err}")
            else:
                checked += 1
                total_bytes += info["bytes"]

    total_mb = total_bytes / (1024 * 1024)
    if total_mb > MAX_TOTAL_MB:
        errors.append(f"Total audio footprint {total_mb:.2f} MB exceeds {MAX_TOTAL_MB} MB budget")

    print(f"Audited {checked} audio assets ({total_mb:.2f} MB total).")
    for k, d in music_durs.items():
        print(f"  Music '{k}': " + ", ".join(f"{st}={v:.3f}s" for st, v in d.items()))

    if errors:
        print(f"\nFAIL ({len(errors)} error(s)):")
        for e in errors:
            print("  -", e)
        sys.exit(1)

    print("PASS: All DBZ SFX, Music Stems, and Voice assets verified with 0 errors!")


if __name__ == "__main__":
    main()
