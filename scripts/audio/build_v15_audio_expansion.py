#!/usr/bin/env python3
"""
v16.0 Audio Expansion Forge:
  - 4 Adaptive Symphonic-Rock Stems: World Tournament (162 BPM) & Hyperbolic Time Chamber (154 BPM)
  - 2 Seamless Stereo Zone Ambience Loops:
      * zone_tournament_ambience.ogg (warm stadium murmur + coastal Papaya Island breeze)
      * zone_time_chamber_ambience.ogg (ethereal low-harmonic infinite chamber wind)
  - 13 Mastered 44.1 kHz Combat, Hazard, Dragon Ball & Raid Boss SFX:
      * v15: sword_slash_wave, tag_switch_burst, ring_out_gong, timer_tick
      * v16: hazard_lava_geyser, hazard_rockslide, hazard_gravity_pulse,
             dragon_ball_pickup, shenron_surge, super_perception_parry,
             z_burst_flank, boss_phase_shift, boss_stagger_break
  - All character voices (all 6 fighters + announcer) are now unified in build_dbz_voices.py.
  - Updates assets/audio/manifest.json cleanly.
"""
import argparse
import json
import os
import subprocess
import sys
import tempfile
import numpy as np
from scipy import signal
import soundfile as sf

sys.path.insert(0, os.path.dirname(__file__))
import build_dbz_music as bm
import build_dbz_sfx as bs

SR = 44100
MANIFEST_PATH = os.path.join("assets", "audio", "manifest.json")
SFX_DIR = os.path.join("assets", "audio", "sfx")
MUSIC_DIR = os.path.join("assets", "audio", "music")


def write_ogg(out_path, sig, target_rms_db=-12.0, peak_limit=0.74, quality=5):
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    x = np.nan_to_num(np.asarray(sig, dtype=np.float64), nan=0.0, posinf=0.0, neginf=0.0)
    if x.ndim == 1:
        x = np.stack([x, x], axis=1)
    x = x - np.mean(x, axis=0, keepdims=True)
    rms = np.sqrt(np.mean(x ** 2) + 1e-12)
    target = 10.0 ** (target_rms_db / 20.0)
    x = x * min(8.0, target / max(rms, 1e-6))
    peak = np.max(np.abs(x))
    if peak > peak_limit:
        x = np.tanh((x / max(peak, 1e-6)) * 1.15) * (peak_limit / np.tanh(1.15))
    x = np.clip(x, -peak_limit, peak_limit).astype(np.float32)

    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
        wav_path = tf.name
    try:
        cur = x
        for _ in range(3):
            sf.write(wav_path, cur, SR, subtype="PCM_16")
            subprocess.run(
                ["ffmpeg", "-y", "-v", "error", "-i", wav_path, "-c:a", "libvorbis", "-q:a", str(quality), out_path],
                check=True,
            )
            dec, _ = sf.read(out_path, dtype="float64")
            dec_peak = float(np.max(np.abs(dec)))
            if dec_peak <= 0.96:
                break
            cur = (cur * (0.90 / dec_peak)).astype(np.float32)
    finally:
        if os.path.exists(wav_path):
            os.remove(wav_path)
    return out_path


def build_tournament_stems():
    """162 BPM 8-bar World Martial Arts Tournament Heroic Brass & Stadium Rock Loop."""
    bpm = 162.0
    spb = 60.0 / bpm
    bars = 8
    total_beats = bars * 4
    n = int(round(total_beats * spb * SR))
    rhy = np.zeros((n, 2))
    lead = np.zeros((n, 2))
    rng = np.random.default_rng(701)

    roots = [45, 45, 48, 50, 52, 50, 48, 47]  # A Dorian heroic tournament progression
    mel = [69, 72, 74, 76, 79, 76, 74, 72, 71, 74, 76, 79, 81, 79, 76, 74]
    for bar in range(bars):
        rt = roots[bar]
        for b in range(4):
            pos = int(round((bar * 4 + b) * spb * SR))
            bm.place(rhy, bm.synth_kick(0.22), pos, 0.78)
            if b in (1, 3):
                bm.place(rhy, bm.synth_snare(0.18, rng), pos, 0.62)
            bm.place(rhy, bm.synth_hihat(0.08, rng), pos, 0.28)
            bm.place(rhy, bm.synth_hihat(0.07, rng), pos + int(0.5 * spb * SR), 0.22)
            bm.place(rhy, bm.synth_power_chord_guitar(rt, spb * 0.88, palm_mute=(b % 2 == 1)), pos, 0.44)
            bm.place(rhy, bm.synth_rock_bass_note(rt - 12, spb * 0.92), pos, 0.62)
            if b == 0:
                bm.place(rhy, bm.synth_crash(1.1, rng), pos, 0.34)
        for s in range(2):
            idx = (bar * 2 + s) % len(mel)
            pos = int(round((bar * 4 + s * 2) * spb * SR))
            note = mel[idx]
            bm.place(lead, bm.synth_brass_note(note, spb * 1.65, bright=1.25), pos, 0.44)
            bm.place(lead, bm.synth_brass_note(note - 5, spb * 1.55, bright=0.95), pos, 0.28)
            bm.place(lead, bm.synth_lead_guitar_note(note + 12, spb * 1.45, vibrato=True), pos + int(0.5 * spb * SR), 0.38)
    return bm.add_stereo_reverb(rhy, 0.16), bm.add_stereo_delay(bm.add_stereo_reverb(lead, 0.24), bpm, 0.75, 0.24, 0.20)


def build_time_chamber_stems():
    """154 BPM 8-bar Hyperbolic Time Chamber Ethereal Choir & Progressive Rock Loop."""
    bpm = 154.0
    spb = 60.0 / bpm
    bars = 8
    n = int(round(bars * 4 * spb * SR))
    rhy = np.zeros((n, 2))
    lead = np.zeros((n, 2))
    rng = np.random.default_rng(808)

    roots = [40, 43, 45, 47, 48, 45, 43, 42]  # E Aeolian / Ethereal soaring progression
    chords = [[64, 67, 71], [67, 71, 74], [69, 72, 76], [71, 74, 78]]
    for bar in range(bars):
        rt = roots[bar]
        ch = chords[bar % len(chords)]
        bar_pos = int(round(bar * 4 * spb * SR))
        bm.place(rhy, bm.synth_choir_pad(ch, 3.8 * spb), bar_pos, 0.42)
        for b in range(4):
            pos = int(round((bar * 4 + b) * spb * SR))
            bm.place(rhy, bm.synth_kick(0.24), pos, 0.70)
            if b == 2:
                bm.place(rhy, bm.synth_snare(0.20, rng), pos, 0.54)
            bm.place(rhy, bm.synth_rock_bass_note(rt - 12, spb * 0.92), pos, 0.56)
            bm.place(rhy, bm.synth_power_chord_guitar(rt, spb * 0.85, palm_mute=True), pos, 0.34)
        for k in range(4):
            pos = int(round((bar * 4 + k) * spb * SR))
            n_midi = ch[k % len(ch)] + 12
            bm.place(lead, bm.synth_lead_guitar_note(n_midi, spb * 0.88, vibrato=(k == 3)), pos, 0.40)
            if k in (0, 2):
                bm.place(lead, bm.synth_brass_note(ch[0], spb * 1.5, bright=1.05), pos, 0.30)
    return bm.add_stereo_reverb(rhy, 0.28), bm.add_stereo_delay(bm.add_stereo_reverb(lead, 0.32), bpm, 0.75, 0.30, 0.24)


# ---------------------------------------------------------------------------
# v16.0 Seamless Zone Ambience Loops
# ---------------------------------------------------------------------------
def synth_zone_tournament_ambience(seed=951):
    """8.0s seamless World Martial Arts Tournament stadium crowd murmur + warm coastal sea breeze."""
    rng = np.random.default_rng(seed)
    dur = 8.10
    t = bs.t_vec(dur)
    n = len(t)

    # Warm stadium crowd formant bed (human chatter clusters around 320-1650 Hz, zero harsh hiss)
    crowd_l_raw = bs.pink_noise(n, rng)
    crowd_r_raw = bs.pink_noise(n, rng)
    swell_l = 0.76 + 0.16 * np.sin(2.0 * np.pi * 0.25 * t) + 0.08 * np.sin(2.0 * np.pi * 0.625 * t + 0.7)
    swell_r = 0.76 + 0.16 * np.sin(2.0 * np.pi * 0.25 * t + 1.4) + 0.08 * np.cos(2.0 * np.pi * 0.5 * t)

    chatter_l = (
        bs.butter_filt(crowd_l_raw, [220.0, 720.0], "band", 2) * 0.62
        + bs.butter_filt(crowd_l_raw, [780.0, 1850.0], "band", 2) * 0.34
        + bs.butter_filt(bs.brown_noise(n, rng), 180.0, "low", 2) * 0.26
    ) * swell_l
    chatter_r = (
        bs.butter_filt(crowd_r_raw, [240.0, 760.0], "band", 2) * 0.62
        + bs.butter_filt(crowd_r_raw, [820.0, 1920.0], "band", 2) * 0.34
        + bs.butter_filt(bs.brown_noise(n, rng), 180.0, "low", 2) * 0.26
    ) * swell_r

    # Subtle distant crowd excitement swells
    f_cheer_l = 520.0 + 110.0 * np.sin(2.0 * np.pi * 0.375 * t)
    f_cheer_r = 560.0 + 110.0 * np.cos(2.0 * np.pi * 0.375 * t + 0.8)
    cheer_l = bs.time_varying_svf(bs.pink_noise(n, rng), f_cheer_l, q=3.2, mode="bp") * 0.18
    cheer_r = bs.time_varying_svf(bs.pink_noise(n, rng), f_cheer_r, q=3.2, mode="bp") * 0.18

    # Papaya Island coastal sea breeze (airy soft sweep)
    breeze_env = 0.55 + 0.45 * np.sin(2.0 * np.pi * 0.25 * t + 2.1)
    breeze_l = bs.butter_filt(bs.pink_noise(n, rng), [1400.0, 3600.0], "band", 2) * breeze_env * 0.10
    breeze_r = bs.butter_filt(bs.pink_noise(n, rng), [1500.0, 3800.0], "band", 2) * (1.0 - 0.35 * breeze_env) * 0.10

    st = np.stack([chatter_l + cheer_l + breeze_l, chatter_r + cheer_r + breeze_r], axis=1)
    return bs.seamless_loop_wrap(st, 0.10)


def synth_zone_time_chamber_ambience(seed=952):
    """8.0s seamless Hyperbolic Time Chamber ethereal low-harmonic chamber wind & infinite void hum."""
    rng = np.random.default_rng(seed)
    dur = 8.10
    t = bs.t_vec(dur)
    n = len(t)

    # Smooth infinite-void chamber wind
    f_l = 210.0 + 75.0 * np.sin(2.0 * np.pi * 0.25 * t)
    f_r = 240.0 + 80.0 * np.cos(2.0 * np.pi * 0.25 * t + 0.9)
    wind_l = bs.time_varying_svf(bs.pink_noise(n, rng), f_l, q=2.8, mode="bp") * 0.52
    wind_r = bs.time_varying_svf(bs.pink_noise(n, rng), f_r, q=2.8, mode="bp") * 0.52
    sub_void = bs.butter_filt(bs.brown_noise(n, rng), 115.0, "low", 2) * 0.36

    # Ethereal low-harmonic resonant chamber shimmer (E2 / B2 / E3 / F#3 open fifth + ninth)
    mod_a = 0.65 + 0.35 * np.sin(2.0 * np.pi * 0.25 * t)
    mod_b = 0.65 + 0.35 * np.cos(2.0 * np.pi * 0.375 * t)
    harm_l = (
        0.22 * np.sin(2.0 * np.pi * 82.41 * t)
        + 0.16 * np.sin(2.0 * np.pi * 123.47 * t) * mod_a
        + 0.12 * np.sin(2.0 * np.pi * 164.81 * t) * mod_b
        + 0.07 * np.sin(2.0 * np.pi * 369.99 * t) * mod_a
    )
    harm_r = (
        0.22 * np.sin(2.0 * np.pi * 82.41 * t + 0.4)
        + 0.16 * np.sin(2.0 * np.pi * 123.47 * t + 0.9) * mod_b
        + 0.12 * np.sin(2.0 * np.pi * 164.81 * t + 1.3) * mod_a
        + 0.07 * np.sin(2.0 * np.pi * 369.99 * t + 0.7) * mod_b
    )

    st = np.stack([wind_l + sub_void + harm_l * 0.48, wind_r + sub_void + harm_r * 0.48], axis=1)
    return bs.seamless_loop_wrap(st, 0.10)


# ---------------------------------------------------------------------------
# v16.0 Interactive Stage Hazard, Dragon Ball, Counter & Raid Boss SFX
# ---------------------------------------------------------------------------
def synth_hazard_lava_geyser(seed=961):
    """Volcanic Namek magma geyser eruption: tectonic sub-boom + pressurized steam/lava plume."""
    rng = np.random.default_rng(seed)
    dur = 1.15
    t = bs.t_vec(dur)
    n = len(t)
    # 1. Tectonic magma eruption thump
    sub = bs.tape_sat(bs.pitch_sweep_osc(t, 108.0, 28.0, "sine"), 2.4) * bs.env_ad(n, 0.015, 1.7)
    # 2. Pressurized lava/steam column sweep
    f_col = np.concatenate([
        np.geomspace(180.0, 2400.0, int(0.18 * SR)),
        np.geomspace(2400.0, 320.0, n - int(0.18 * SR)),
    ])
    plume_l = bs.time_varying_svf(bs.pink_noise(n, rng), f_col, q=1.5, mode="bp") * bs.env_adsr(n, 0.04, 0.25, 0.86, 1.8)
    plume_r = bs.time_varying_svf(bs.pink_noise(n, rng), f_col * 1.05, q=1.5, mode="bp") * bs.env_adsr(n, 0.04, 0.25, 0.86, 1.8)
    # 3. Molten crackle pops
    crackle = np.zeros(n)
    for k in range(18):
        idx = int(rng.uniform(0.05, 0.88) * SR)
        ln = min(n - idx, int(0.025 * SR))
        if ln > 4:
            tk = np.arange(ln) / SR
            crackle[idx : idx + ln] += np.sin(2.0 * np.pi * rng.uniform(520, 1450) * tk) * np.exp(-tk * 140) * rng.uniform(0.25, 0.6)
    st = np.stack([sub * 1.15 + plume_l * 0.95 + crackle * 0.45, sub * 1.15 + plume_r * 0.95 + np.roll(crackle, 90) * 0.45], axis=1)
    return bs.canyon_slapback(bs.tape_sat(st, 1.75), (44, 102), (0.22, 0.11))


def synth_hazard_rockslide(seed=962):
    """Wasteland canyon rockslide: staggered heavy boulder crunches + cascading shale rumble."""
    rng = np.random.default_rng(seed)
    dur = 1.25
    t = bs.t_vec(dur)
    n = len(t)
    rumble = bs.butter_filt(bs.brown_noise(n, rng), 155.0, "low", 2) * bs.env_adsr(n, 0.06, 0.45, 0.74, 1.7)
    shale_l = bs.butter_filt(bs.pink_noise(n, rng), [320.0, 2600.0], "band", 2) * bs.env_adsr(n, 0.04, 0.35, 0.86, 1.9)
    shale_r = bs.butter_filt(bs.pink_noise(n, rng), [360.0, 2900.0], "band", 2) * bs.env_adsr(n, 0.05, 0.35, 0.85, 1.9)
    boulders_l = np.zeros(n)
    boulders_r = np.zeros(n)
    for off, pan, f_hi in [(0.02, 0.35, 165), (0.14, 0.68, 132), (0.28, 0.42, 118), (0.45, 0.75, 148), (0.64, 0.28, 110), (0.82, 0.55, 125)]:
        idx = int(off * SR)
        ln = min(n - idx, int(0.22 * SR))
        if ln > 8:
            tk = np.arange(ln) / SR
            hit = (
                bs.pitch_sweep_osc(tk, f_hi, 34.0, "sine") * 0.85
                + bs.butter_filt(bs.white_noise(ln, rng), [750.0, 3400.0], "band", 2) * bs.env_ad(ln, 0.002, 4.5) * 0.65
            ) * bs.env_ad(ln, 0.003, 2.5)
            boulders_l[idx : idx + ln] += hit * (1.0 - pan * 0.4)
            boulders_r[idx : idx + ln] += hit * (0.6 + pan * 0.4)
    st = np.stack([rumble * 0.9 + shale_l * 0.55 + boulders_l * 1.1, rumble * 0.9 + shale_r * 0.55 + boulders_r * 1.1], axis=1)
    return bs.canyon_slapback(bs.tape_sat(st, 1.8), (38, 88), (0.20, 0.10))


def synth_hazard_gravity_pulse(seed=963):
    """Hyperbolic Time Chamber gravity surge: heavy downward sub-pressurization + harmonic warp."""
    rng = np.random.default_rng(seed)
    dur = 1.05
    t = bs.t_vec(dur)
    n = len(t)
    # Massive downward gravitational press
    sub = bs.tape_sat(bs.pitch_sweep_osc(t, 155.0, 30.0, "sine"), 2.2) * bs.env_adsr(n, 0.02, 0.22, 0.81, 1.6)
    # Pulsating harmonic field warping downward
    wobble = 0.72 + 0.28 * np.sin(2.0 * np.pi * 11.5 * t)
    warp = (
        bs.pitch_sweep_osc(t, 440.0, 110.0, "tri") * 0.42
        + bs.pitch_sweep_osc(t, 660.0, 165.0, "sine") * 0.28
        + bs.pitch_sweep_osc(t, 880.0, 220.0, "sine") * 0.16
    ) * wobble * bs.env_adsr(n, 0.03, 0.18, 0.84, 1.9)
    air = bs.time_varying_svf(bs.pink_noise(n, rng), np.geomspace(1800.0, 140.0, n), q=2.6, mode="bp") * bs.env_ad(n, 0.025, 1.8)
    mono = bs.tape_sat(sub * 1.2 + warp * 0.75 + air * 0.65, 1.65)
    return bs.stereo_widen(mono, delay_ms=8.5)


def synth_dragon_ball_pickup(seed=964):
    """Radiant Dragon Ball pickup: sparkling crystalline golden pentatonic chime + warm aura pop."""
    rng = np.random.default_rng(seed)
    dur = 0.78
    t = bs.t_vec(dur)
    n = len(t)
    sig_l = np.zeros(n)
    sig_r = np.zeros(n)
    # Rising radiant C major 9 crystalline bell notes
    notes = [(0.00, 783.99, 0.42), (0.055, 1046.50, 0.52), (0.11, 1318.51, 0.56), (0.17, 1567.98, 0.62), (0.23, 2093.00, 0.58)]
    for idx_n, (off, hz, amp) in enumerate(notes):
        s0 = int(off * SR)
        ln = n - s0
        tk = np.arange(ln) / SR
        bell = (
            np.sin(2.0 * np.pi * hz * tk) * np.exp(-tk * 5.2)
            + 0.42 * np.sin(2.0 * np.pi * hz * 2.0 * tk) * np.exp(-tk * 8.5)
            + 0.18 * np.sin(2.0 * np.pi * hz * 3.0 * tk) * np.exp(-tk * 12.0)
        ) * bs.env_ad(ln, 0.003, 1.0) * amp
        pan = 0.32 + 0.09 * idx_n
        sig_l[s0:] += bell * (1.0 - pan * 0.35)
        sig_r[s0:] += bell * (0.65 + pan * 0.35)
    # Warm golden energy collect bloom
    bloom = bs.pitch_sweep_osc(t, 260.0, 523.25, "sine") * bs.env_ad(n, 0.01, 2.6) * 0.35
    sparkle = bs.butter_filt(bs.pink_noise(n, rng), [2400.0, 6800.0], "band", 2) * bs.env_ad(n, 0.012, 3.0) * 0.18
    return np.stack([sig_l + bloom + sparkle, sig_r + bloom + np.roll(sparkle, 120)], axis=1)


def synth_shenron_surge(seed=965):
    """3-Dragon-Ball Shenron Surge activation: sky-splitting golden thunder + mystical dragon chord."""
    rng = np.random.default_rng(seed)
    dur = 1.65
    t = bs.t_vec(dur)
    n = len(t)
    # 1. Sky-darkening thunder boom
    thunder = bs.tape_sat(bs.pitch_sweep_osc(t, 125.0, 29.0, "sine"), 2.4) * bs.env_ad(n, 0.015, 1.5)
    # 2. Soaring mystical golden chord (D4-A4-D5-E5-F#5-A5)
    chord_l = np.zeros(n)
    chord_r = np.zeros(n)
    for idx_f, hz in enumerate([146.83, 293.66, 440.00, 587.33, 659.25, 880.00, 1174.66]):
        vib = 1.0 + 0.006 * np.sin(2.0 * np.pi * (4.5 + idx_f * 0.3) * t)
        ph = 2.0 * np.pi * np.cumsum(hz * vib) / SR
        tone = (np.sin(ph) + 0.25 * np.sin(ph * 2.0)) * (0.28 / (1.0 + idx_f * 0.18))
        chord_l += tone * (1.0 if idx_f % 2 == 0 else 0.78)
        chord_r += tone * (0.78 if idx_f % 2 == 0 else 1.0)
    chord_env = bs.env_adsr(n, 0.08, 0.45, 1.12, 1.9)
    # 3. Sweeping golden ki dragon wind
    f_wind = np.geomspace(260.0, 3200.0, n) * (1.0 - 0.35 * (t / dur) ** 2)
    wind_l = bs.time_varying_svf(bs.pink_noise(n, rng), f_wind, q=2.2, mode="bp") * bs.env_adsr(n, 0.05, 0.35, 1.25, 1.8)
    wind_r = bs.time_varying_svf(bs.pink_noise(n, rng), f_wind * 1.06, q=2.2, mode="bp") * bs.env_adsr(n, 0.05, 0.35, 1.25, 1.8)
    st = np.stack([
        thunder * 1.15 + chord_l * chord_env * 0.95 + wind_l * 0.70,
        thunder * 1.15 + chord_r * chord_env * 0.95 + wind_r * 0.70,
    ], axis=1)
    return bs.canyon_slapback(bs.tape_sat(st, 1.65), (48, 118), (0.24, 0.12))


def synth_super_perception_parry(seed=966):
    """Sparking! ZERO Just-Guard / Super Perception: razor-sharp crystalline deflect + vacuum snap."""
    rng = np.random.default_rng(seed)
    dur = 0.48
    t = bs.t_vec(dur)
    n = len(t)
    # 1. Crisp metallic-crystal guard deflect ring (sparkling harmonic cluster)
    ring = (
        0.55 * np.sin(2.0 * np.pi * 1568.0 * t) * np.exp(-t * 11.0)
        + 0.45 * np.sin(2.0 * np.pi * 2637.0 * t) * np.exp(-t * 14.0)
        + 0.35 * np.sin(2.0 * np.pi * 3951.0 * t) * np.exp(-t * 19.0)
        + 0.22 * np.sin(2.0 * np.pi * 5274.0 * t) * np.exp(-t * 26.0)
    ) * bs.env_ad(n, 0.0015, 1.0)
    # 2. Time-snap reverse-pressure punch + upward deflect zip
    punch = bs.tape_sat(bs.pitch_sweep_osc(t, 280.0, 52.0, "sine"), 2.4) * bs.env_ad(n, 0.0015, 3.4)
    zip_up = bs.pitch_sweep_osc(t, 420.0, 2100.0, "tri") * bs.env_ad(n, 0.002, 5.2) * 0.45
    snap = bs.butter_filt(bs.white_noise(n, rng), [1900.0, 6400.0], "band", 3) * bs.env_ad(n, 0.001, 7.0)
    mono = bs.tape_sat(ring * 0.85 + punch * 1.15 + zip_up + snap * 0.72, 1.7)
    return bs.stereo_widen(mono, delay_ms=4.5)


def synth_z_burst_flank(seed=967):
    """Z-Burst Dash flank maneuver: supersonic snap + curved Doppler air-tear + teleport shimmer."""
    rng = np.random.default_rng(seed)
    dur = 0.55
    t = bs.t_vec(dur)
    n = len(t)
    # 1. Sonic-boom launch impulse
    boom = bs.tape_sat(bs.pitch_sweep_osc(t, 220.0, 44.0, "sine"), 2.5) * bs.env_ad(n, 0.002, 3.2)
    # 2. Curved Doppler air-cleave (sweeps up into flank apex, then whips down past target)
    apex = int(0.18 * SR)
    f_l = np.concatenate([np.geomspace(360.0, 2800.0, apex), np.geomspace(2800.0, 320.0, n - apex)])
    f_r = np.concatenate([np.geomspace(410.0, 3100.0, apex), np.geomspace(3100.0, 290.0, n - apex)])
    whoosh_l = bs.time_varying_svf(bs.pink_noise(n, rng), f_l, q=2.4, mode="bp") * bs.env_adsr(n, 0.015, 0.14, 0.395, 2.2)
    whoosh_r = bs.time_varying_svf(bs.pink_noise(n, rng), f_r, q=2.4, mode="bp") * bs.env_adsr(n, 0.015, 0.14, 0.395, 2.2)
    # 3. High-speed Ki shimmer ping at flank arrival
    shimmer = bs.pitch_sweep_osc(t, 1480.0, 740.0, "sine") * bs.env_ad(n, 0.004, 3.6) * 0.36
    st = np.stack([boom * 1.05 + whoosh_l * 1.05 + shimmer, boom * 1.05 + whoosh_r * 1.05 + np.roll(shimmer, 180)], axis=1)
    return bs.tape_sat(st, 1.75)


def synth_boss_phase_shift(seed=968):
    """Raid Boss phase transition shockwave: dread sub-drop + dark metallic brass + aura blast."""
    rng = np.random.default_rng(seed)
    dur = 1.45
    t = bs.t_vec(dur)
    n = len(t)
    # 1. Colossal armor shockwave sub-drop
    sub = bs.tape_sat(bs.pitch_sweep_osc(t, 165.0, 26.0, "sine"), 2.7) * bs.env_ad(n, 0.004, 1.65)
    # 2. Dark tritone power-surge dread horn (C2 + F#2 + C3)
    dread = (
        0.48 * signal.sawtooth(2.0 * np.pi * 65.41 * t)
        + 0.42 * signal.sawtooth(2.0 * np.pi * 92.50 * t)
        + 0.30 * np.sin(2.0 * np.pi * 130.81 * t)
    )
    dread = bs.butter_filt(dread, 1100.0, "low", 3) * bs.env_adsr(n, 0.03, 0.35, 1.07, 1.8)
    # 3. Roaring Ki pressure wave
    f_wave = np.geomspace(2600.0, 190.0, n)
    wave_l = bs.time_varying_svf(bs.pink_noise(n, rng), f_wave, q=1.6, mode="lp") * bs.env_ad(n, 0.008, 1.7)
    wave_r = bs.time_varying_svf(bs.pink_noise(n, rng), f_wave * 1.05, q=1.6, mode="lp") * bs.env_ad(n, 0.008, 1.7)
    # 4. Metallic armor pulse ring
    clang = (np.sin(2.0 * np.pi * 540.0 * t) * 0.4 + np.sin(2.0 * np.pi * 815.0 * t) * 0.28) * np.exp(-t * 4.2)
    st = np.stack([
        sub * 1.25 + dread * 0.65 + wave_l * 0.85 + clang * 0.42,
        sub * 1.25 + dread * 0.65 + wave_r * 0.85 + np.roll(clang, 140) * 0.42,
    ], axis=1)
    return bs.canyon_slapback(bs.tape_sat(st, 1.85), (46, 112), (0.25, 0.13))


def synth_boss_stagger_break(seed=969):
    """Raid Boss Stagger-Break armor shatter: crystalline crack cascade + heavy visceral break boom."""
    rng = np.random.default_rng(seed)
    dur = 0.95
    t = bs.t_vec(dur)
    n = len(t)
    # 1. Visceral shatter sub-impact
    boom = bs.tape_sat(bs.pitch_sweep_osc(t, 195.0, 32.0, "sine"), 2.8) * bs.env_ad(n, 0.002, 2.0)
    # 2. Crystalline armor shard cascade
    shards_l = np.zeros(n)
    shards_r = np.zeros(n)
    for k in range(14):
        idx = int(rng.uniform(0.0, 0.28) * SR)
        ln = min(n - idx, int(0.16 * SR))
        if ln > 8:
            tk = np.arange(ln) / SR
            f0 = rng.uniform(1450.0, 4400.0)
            sh = (np.sin(2.0 * np.pi * f0 * tk) + 0.5 * np.sin(2.0 * np.pi * f0 * 1.414 * tk)) * np.exp(-tk * rng.uniform(18.0, 38.0))
            if k % 2 == 0:
                shards_l[idx : idx + ln] += sh * 0.34
                shards_r[idx : idx + ln] += sh * 0.18
            else:
                shards_l[idx : idx + ln] += sh * 0.18
                shards_r[idx : idx + ln] += sh * 0.34
    # 3. Triumphant resonant break ring + crisp crack burst
    crack = bs.butter_filt(bs.white_noise(n, rng), [2000.0, 6800.0], "band", 3) * bs.env_ad(n, 0.001, 6.2)
    ring = (np.sin(2.0 * np.pi * 880.0 * t) * 0.45 + np.sin(2.0 * np.pi * 1318.5 * t) * 0.32) * np.exp(-t * 5.0)
    st = np.stack([
        boom * 1.2 + crack * 0.8 + shards_l + ring * 0.45,
        boom * 1.2 + crack * 0.8 + shards_r + np.roll(ring, 110) * 0.45,
    ], axis=1)
    return bs.canyon_slapback(bs.tape_sat(st, 1.8), (36, 84), (0.22, 0.10))


def build_new_sfx():
    rng = np.random.default_rng(915)
    sfx_specs = []

    # --- Existing v15 SFX ---
    # 1. sword_slash_wave: crisp steel ring + swept bandpass air cleave!
    t = np.arange(int(0.42 * SR)) / SR
    env = np.exp(-t * 9.5) * np.minimum(1.0, t / 0.008)
    steel = (np.sin(2 * np.pi * 2450 * t) * 0.42 + np.sin(2 * np.pi * 3880 * t) * 0.32 + np.sin(2 * np.pi * 5320 * t) * 0.20) * np.exp(-t * 7.0)
    noise = rng.standard_normal(len(t))
    sos = signal.butter(4, [900 / (SR * 0.5), 6200 / (SR * 0.5)], btype="band", output="sos")
    whoosh = signal.sosfilt(sos, noise) * env
    sfx_specs.append(("sword_slash_wave", steel * 0.55 + whoosh * 0.85, -10.5, 0.74, 5))

    # 2. tag_switch_burst: energetic rising whoosh + bright Ki pop
    t2 = np.arange(int(0.36 * SR)) / SR
    f_sw = 260 + 1650 * (t2 / 0.36) ** 1.4
    ph = 2 * np.pi * np.cumsum(f_sw) / SR
    sfx_specs.append((
        "tag_switch_burst",
        (np.sin(ph) * 0.55 + np.sin(ph * 2.0) * 0.25 + rng.standard_normal(len(t2)) * 0.18) * np.exp(-((t2 - 0.14) ** 2) / 0.009),
        -10.5, 0.74, 5,
    ))

    # 3. ring_out_gong: dramatic Tenkaichi Budokai brass bell gong!
    t3 = np.arange(int(1.65 * SR)) / SR
    gong = np.zeros_like(t3)
    for freq, amp, dec in [(196, 0.65, 1.8), (294, 0.42, 2.3), (442, 0.35, 3.1), (618, 0.28, 3.8), (890, 0.22, 4.6)]:
        gong += np.sin(2 * np.pi * freq * t3) * amp * np.exp(-t3 * dec)
    sfx_specs.append(("ring_out_gong", gong * np.minimum(1.0, t3 / 0.012), -10.5, 0.74, 5))

    # 4. timer_tick: sharp crystalline countdown beep
    t4 = np.arange(int(0.14 * SR)) / SR
    sfx_specs.append((
        "timer_tick",
        (np.sin(2 * np.pi * 1046.5 * t4) * 0.65 + np.sin(2 * np.pi * 2093.0 * t4) * 0.25) * np.exp(-t4 * 26.0),
        -11.0, 0.72, 5,
    ))

    # --- New v16 Zone Ambience Loops ---
    sfx_specs.append(("zone_tournament_ambience", synth_zone_tournament_ambience(951), -23.5, 0.42, 4))
    sfx_specs.append(("zone_time_chamber_ambience", synth_zone_time_chamber_ambience(952), -24.0, 0.42, 4))

    # --- New v16 Hazard, Dragon Ball, Counter & Boss SFX ---
    sfx_specs.append(("hazard_lava_geyser", synth_hazard_lava_geyser(961), -11.0, 0.72, 5))
    sfx_specs.append(("hazard_rockslide", synth_hazard_rockslide(962), -11.5, 0.72, 5))
    sfx_specs.append(("hazard_gravity_pulse", synth_hazard_gravity_pulse(963), -11.0, 0.72, 5))
    sfx_specs.append(("dragon_ball_pickup", synth_dragon_ball_pickup(964), -12.0, 0.70, 5))
    sfx_specs.append(("shenron_surge", synth_shenron_surge(965), -10.2, 0.72, 5))
    sfx_specs.append(("super_perception_parry", synth_super_perception_parry(966), -10.5, 0.72, 5))
    sfx_specs.append(("z_burst_flank", synth_z_burst_flank(967), -11.0, 0.72, 5))
    sfx_specs.append(("boss_phase_shift", synth_boss_phase_shift(968), -10.0, 0.72, 5))
    sfx_specs.append(("boss_stagger_break", synth_boss_stagger_break(969), -10.2, 0.72, 5))

    keys = []
    for k, sig, db, pk, q in sfx_specs:
        out_path = os.path.join(SFX_DIR, f"{k}.ogg")
        write_ogg(out_path, sig, target_rms_db=db, peak_limit=pk, quality=q)
        sz_kb = os.path.getsize(out_path) / 1024.0
        print(f"  [SFX] {k}.ogg ({sz_kb:.1f} KB)")
        keys.append(k)
    return keys


def update_manifest(new_sfx_keys):
    with open(MANIFEST_PATH, "r", encoding="utf-8") as f:
        m = json.load(f)
    for k in new_sfx_keys:
        m["sfx"][k] = f"./assets/audio/sfx/{k}.ogg"
    m["sfx"] = dict(sorted(m["sfx"].items()))
    m["music"]["tournament"] = {
        "bpm": 162,
        "loop": True,
        "tracks": {
            "rhythm": "./assets/audio/music/tournament_rhythm.ogg",
            "lead": "./assets/audio/music/tournament_lead.ogg",
        },
    }
    m["music"]["time_chamber"] = {
        "bpm": 154,
        "loop": True,
        "tracks": {
            "rhythm": "./assets/audio/music/time_chamber_rhythm.ogg",
            "lead": "./assets/audio/music/time_chamber_lead.ogg",
        },
    }
    with open(MANIFEST_PATH, "w", encoding="utf-8") as f:
        json.dump(m, f, indent=2)
    print(f"UPDATED {MANIFEST_PATH} ({len(m['sfx'])} SFX, {len(m['music'])} music suites)!")


def main():
    parser = argparse.ArgumentParser(description="Build v16.0 DBZ ambience, combat SFX, and expansion music stems")
    parser.add_argument("--skip-music", action="store_true", help="Skip rebuilding existing tournament/time_chamber music stems")
    args = parser.parse_args()

    if not args.skip_music:
        t_rhy, t_lead = build_tournament_stems()
        c_rhy, c_lead = build_time_chamber_stems()
        for name, sig, db in [
            ("tournament_rhythm", t_rhy, -11.5),
            ("tournament_lead", t_lead, -12.0),
            ("time_chamber_rhythm", c_rhy, -12.0),
            ("time_chamber_lead", c_lead, -12.2),
        ]:
            write_ogg(os.path.join(MUSIC_DIR, f"{name}.ogg"), sig, target_rms_db=db, peak_limit=0.76, quality=5)
            print(f"  [MUSIC] {name}.ogg")

    new_sfx = build_new_sfx()
    update_manifest(new_sfx)


if __name__ == "__main__":
    main()
