#!/usr/bin/env python3
"""
Automated Audio Signal Integrity, 4-Tier Music Sync, Acoustic Voice Naturalness & Manifest Verifier
for Dragon Ball Z: Sparking Horizon (v18.0 Qwen3-TTS VoiceDesign & Arena PA Overhaul).

Verifies 100% of manifest .ogg assets decode cleanly, have zero NaN/Inf/clipping
samples, meet RMS loudness targets, stay within total footprint limits, have exact
matched durations across all 4 beat-synced vertical battle stems (neutral/exchange/
sparking/climax) across all 6 arenas, verify all 8 speakers (7 fighters including
Perfect Cell with sparking_mode & transform_tier2 + Boxing-Arena PA Announcer),
AND enforces the Acoustic Voice Naturalness Gate on every character & announcer voice cue:
  - avgRMS in [-21.5, -14.0] dBFS
  - spectralCentroid <= 1900 Hz (Piccolo <= 1450 Hz)
  - peak <= -1.5 dBFS
  - zero NaNs / digital silence
"""

import json
import os
import sys
import numpy as np
import soundfile as sf

MANIFEST_PATH = os.path.join("assets", "audio", "manifest.json")
MAX_TOTAL_MB = 14.0

VOICE_MIN_RMS_DB = -21.5
VOICE_MAX_RMS_DB = -14.0
VOICE_MAX_PEAK_DB = -1.5
VOICE_MAX_CENTROID_HZ = 1900.0
PICCOLO_MAX_CENTROID_HZ = 1450.0

REQUIRED_SPEAKERS = ("goku", "vegeta", "piccolo", "frieza", "trunks", "gohan", "cell", "announcer")
EFFORT_CUE_KEYS = {
    "kiai_1", "kiai_2", "kiai_3", "kiai_4",
    "hit_1", "hit_2", "hit_3",
    "heavy_smash", "vanish", "sway", "deflect", "ukemi", "pursuit", "throw",
}
REQUIRED_ARENAS = ("wasteland", "namek", "tournament", "time_chamber", "cell_games", "west_city")
REQUIRED_TIERS = ("neutral", "exchange", "sparking", "climax")
REQUIRED_V17_SFX = (
    "sparking_ignite",
    "transform_tier2",
    "revenge_counter_burst",
    "dramatic_finish_boom",
    "beam_charge_cell",
    "cell_solar_kamehameha",
    "shenron_summon_thunder",
    "tile_shatter_marble",
    "building_debris_crash",
    "ui_manga_slash",
    "ui_manga_confirm",
    "ui_manga_back",
    "ui_faceoff_clash",
    "zone_wasteland_ambience",
    "zone_namek_ambience",
    "zone_tournament_ambience",
    "zone_time_chamber_ambience",
    "zone_cell_games_ambience",
    "zone_west_city_ambience",
)


def resolve_rel(rel_path):
    return os.path.normpath(rel_path.lstrip("./"))


def compute_spectral_centroid_hz(data, sr):
    """Active-speech RMS-energy-weighted STFT spectral centroid in Hz."""
    mono = np.mean(data, axis=1) if data.ndim > 1 else data
    n_fft = 2048
    hop = 512
    if len(mono) < n_fft:
        mono = np.pad(mono, (0, n_fft - len(mono)))
    win = np.hanning(n_fft)
    freqs = np.fft.rfftfreq(n_fft, 1.0 / float(sr))
    n_frames = 1 + (len(mono) - n_fft) // hop
    cents = np.empty(n_frames, dtype=np.float64)
    weights = np.empty(n_frames, dtype=np.float64)
    for i in range(n_frames):
        frame = mono[i * hop : i * hop + n_fft]
        rms_sq = float(np.mean(frame ** 2))
        mag = np.abs(np.fft.rfft(frame * win))
        cents[i] = float(np.sum(freqs * mag) / (np.sum(mag) + 1e-12))
        weights[i] = rms_sq
    max_w = float(np.max(weights)) if n_frames > 0 else 0.0
    mask = weights >= max_w * 0.015
    if np.any(mask):
        return float(np.sum(cents[mask] * weights[mask]) / (np.sum(weights[mask]) + 1e-12))
    return float(np.mean(cents)) if n_frames > 0 else 0.0


def audit_ogg(path, is_ambience=False, is_voice=False, speaker=None):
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
    peak_db = 20.0 * np.log10(peak + 1e-12)
    rms = float(np.sqrt(np.mean(data ** 2) + 1e-12))
    rms_db = 20.0 * np.log10(rms)
    dur_s = len(data) / float(sr)

    if peak > 1.005:
        return None, f"Digital clipping (peak={peak:.4f}) in {path}"
    if peak < 1e-3 or dur_s < 0.04:
        return None, f"Silent or truncated audio (peak={peak:.5f}, dur={dur_s:.3f}s) in {path}"

    centroid_hz = None
    if is_voice:
        if rms_db < VOICE_MIN_RMS_DB or rms_db > VOICE_MAX_RMS_DB:
            return None, (
                f"Voice RMS out of natural bounds ({rms_db:.2f} dBFS, "
                f"expected [{VOICE_MIN_RMS_DB}, {VOICE_MAX_RMS_DB}]) in {path}"
            )
        if peak_db > VOICE_MAX_PEAK_DB:
            return None, (
                f"Voice peak too hot ({peak_db:.2f} dBFS, expected <= {VOICE_MAX_PEAK_DB} dBFS) in {path}"
            )
        centroid_hz = compute_spectral_centroid_hz(data, sr)
        max_cent = PICCOLO_MAX_CENTROID_HZ if speaker == "piccolo" else VOICE_MAX_CENTROID_HZ
        if centroid_hz > max_cent:
            return None, (
                f"Voice spectral centroid too shrill ({centroid_hz:.1f} Hz > {max_cent:.1f} Hz) in {path}"
            )
    else:
        min_rms = -36.0 if is_ambience else -30.0
        if rms_db < min_rms or rms_db > -4.0:
            return None, f"Out-of-bounds RMS ({rms_db:.2f} dBFS, expected [{min_rms}, -4.0]) in {path}"

    return {
        "path": path,
        "bytes": sz,
        "sr": sr,
        "dur_s": dur_s,
        "peak": peak,
        "peak_db": peak_db,
        "rms_db": rms_db,
        "centroid_hz": centroid_hz,
    }, None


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
    voice_stats = {}

    sfx_map = manifest.get("sfx", {})
    for req_sfx in REQUIRED_V17_SFX:
        if req_sfx not in sfx_map:
            errors.append(f"Missing required v17 SFX/ambience key in manifest: {req_sfx}")

    # 1. Verify SFX & Ambience
    for key, rel in sfx_map.items():
        is_amb = "ambience" in key or "wind" in key or "ui_hover" in key
        info, err = audit_ogg(resolve_rel(rel), is_ambience=is_amb)
        if err:
            errors.append(f"SFX[{key}]: {err}")
        else:
            checked += 1
            total_bytes += info["bytes"]

    # 2. Verify Music stems & stingers (including all 6 arenas x 4 beat-synced vertical tiers)
    music_map = manifest.get("music", {})
    for arena in REQUIRED_ARENAS:
        if arena not in music_map:
            errors.append(f"Missing required battle arena music suite: {arena}")
            continue
        tracks = music_map[arena].get("tracks", {})
        for tier in REQUIRED_TIERS:
            if tier not in tracks:
                errors.append(f"MUSIC[{arena}] missing required 4-tier stem: {tier}")

    for key, entry in music_map.items():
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
        if len(durs) > 1:
            vals = list(durs.values())
            spread_ms = (max(vals) - min(vals)) * 1000.0
            if spread_ms > 10.0:
                errors.append(f"MUSIC[{key}] multi-tier stem duration mismatch: {spread_ms:.2f} ms")

    # 3. Verify Voices (all 8 speakers including Perfect Cell) + Acoustic Voice Naturalness Gate
    voices_map = manifest.get("voices", {})
    for spk in REQUIRED_SPEAKERS:
        if spk not in voices_map or len(voices_map[spk]) == 0:
            errors.append(f"Missing required voice speaker bank: {spk}")
    if "cell" in voices_map:
        if len(voices_map["cell"]) < 32:
            errors.append(f"VOICE[cell] has only {len(voices_map['cell'])} cues (expected >= 32 incl. sparking_mode & transform_tier2)")
        for req_cell_cue in ("sparking_mode", "transform_tier2"):
            if req_cell_cue not in voices_map["cell"]:
                errors.append(f"VOICE[cell] missing required v18 cue: {req_cell_cue}")

    for spk, cues in voices_map.items():
        rmss, peaks, cents, effort_durs = [], [], [], []
        for cue, rel in cues.items():
            info, err = audit_ogg(resolve_rel(rel), is_voice=True, speaker=spk)
            if err:
                errors.append(f"VOICE[{spk}.{cue}]: {err}")
            else:
                checked += 1
                total_bytes += info["bytes"]
                rmss.append(info["rms_db"])
                peaks.append(info["peak_db"])
                cents.append(info["centroid_hz"])
                if spk != "announcer" and cue in EFFORT_CUE_KEYS:
                    effort_durs.append(info["dur_s"])
                    if info["dur_s"] > 0.62:
                        errors.append(
                            f"VOICE[{spk}.{cue}] effort burst too long ({info['dur_s']:.3f}s > 0.62s; expected crisp 0.22-0.55s effort)"
                        )
        if rmss:
            voice_stats[spk] = {
                "count": len(rmss),
                "avg_rms_db": float(np.mean(rmss)),
                "min_rms_db": float(np.min(rmss)),
                "max_rms_db": float(np.max(rmss)),
                "max_peak_db": float(np.max(peaks)),
                "avg_centroid_hz": float(np.mean(cents)),
                "max_centroid_hz": float(np.max(cents)),
                "effort_avg_s": float(np.mean(effort_durs)) if effort_durs else 0.0,
                "effort_max_s": float(np.max(effort_durs)) if effort_durs else 0.0,
            }

    total_mb = total_bytes / (1024 * 1024)
    if total_mb > MAX_TOTAL_MB:
        errors.append(f"Total audio footprint {total_mb:.2f} MB exceeds {MAX_TOTAL_MB} MB budget")

    print(f"Audited {checked} audio assets ({total_mb:.2f} MB total).")
    for k, d in music_durs.items():
        print(f"  Music '{k}': " + ", ".join(f"{st}={v:.3f}s" for st, v in d.items()))

    if voice_stats:
        print("Voice Acoustic Naturalness Summary:")
        for spk, st in voice_stats.items():
            limit = PICCOLO_MAX_CENTROID_HZ if spk == "piccolo" else VOICE_MAX_CENTROID_HZ
            eff_str = (
                f" | effortDur={st['effort_avg_s']:.2f}s (max={st['effort_max_s']:.2f}s)"
                if st["effort_max_s"] > 0
                else ""
            )
            print(
                f"  {spk:10s} (n={st['count']:2d}): avgRMS={st['avg_rms_db']:6.2f} dBFS "
                f"[{st['min_rms_db']:6.2f}, {st['max_rms_db']:6.2f}] | maxPeak={st['max_peak_db']:6.2f} dBFS | "
                f"avgCent={st['avg_centroid_hz']:6.1f} Hz (max={st['max_centroid_hz']:6.1f} <= {limit:.0f} Hz){eff_str}"
            )

    if errors:
        print(f"\nFAIL ({len(errors)} error(s)):")
        for e in errors:
            print("  -", e)
        sys.exit(1)

    print("PASS: All DBZ v18.0 SFX, 6-Arena 4-Tier Music Stems, and 8-Speaker Qwen3-TTS Voice assets verified with 0 errors!")


if __name__ == "__main__":
    main()
