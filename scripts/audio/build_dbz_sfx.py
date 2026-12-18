#!/usr/bin/env python3
"""
Dragon Ball Z: Sparking Horizon — Offline High-Definition DBZ SFX Forge.

Synthesizes 93 multi-layered 44.1 kHz mastered .ogg sound effects & seamless loops
modeled on Hidenori Arai (Fizz Sound Creation), Budokai Tenkaichi 3 Type-B Classic,
Dragon Ball: Sparking! ZERO, and Dragon Ball FighterZ impact/negative-space sound design.
"""

import argparse
import os
import subprocess
import tempfile
import numpy as np
from scipy import signal
import soundfile as sf

SR = 44100
OUT_DIR = os.path.join("assets", "audio", "sfx")
os.makedirs(OUT_DIR, exist_ok=True)


# ---------------------------------------------------------------------------
# Core DSP & Mastering Primitives
# ---------------------------------------------------------------------------
def t_vec(dur):
    return np.arange(int(round(dur * SR)), dtype=np.float64) / SR


def white_noise(n, rng):
    return rng.standard_normal(n)


def pink_noise(n, rng):
    w = rng.standard_normal(n)
    # Voss-McCartney / Kellet IIR approximation
    b = [0.049922035, -0.095993537, 0.050612699, -0.004408786]
    a = [1.0, -2.494956002, 2.017265875, -0.522189400]
    p = signal.lfilter(b, a, w)
    return p / (np.max(np.abs(p)) + 1e-9)


def brown_noise(n, rng):
    w = rng.standard_normal(n)
    b, a = signal.butter(2, 160 / (SR * 0.5), btype="low")
    br = signal.lfilter(b, a, w)
    return br / (np.max(np.abs(br)) + 1e-9)


def butter_filt(x, cutoff, btype="low", order=4):
    nyq = SR * 0.5
    if isinstance(cutoff, (list, tuple)):
        wn = [max(20.0, min(nyq * 0.96, c)) / nyq for c in cutoff]
        if wn[0] >= wn[1]:
            wn[1] = min(0.98, wn[0] + 0.02)
    else:
        wn = max(20.0, min(nyq * 0.96, cutoff)) / nyq
    sos = signal.butter(order, wn, btype=btype, output="sos")
    return signal.sosfilt(sos, x)


def time_varying_svf(x, f_arr, q=2.0, mode="bp"):
    """Sample-by-sample Chamberlin State Variable Filter for lush resonant sweeps."""
    n = len(x)
    out = np.zeros(n, dtype=np.float64)
    low = 0.0
    band = 0.0
    damp = 1.0 / max(0.55, q)
    # Vectorized chunked approximation (block=16 samples) -> 16x faster & click-free
    blk = 16
    for i in range(0, n, blk):
        end = min(n, i + blk)
        fc = min(SR * 0.34, max(35.0, float(f_arr[i])))
        f = 2.0 * np.sin(np.pi * fc / SR)
        for j in range(i, end):
            low = low + f * band
            high = x[j] - low - damp * band
            band = f * high + band
            if mode == "bp":
                out[j] = band
            elif mode == "lp":
                out[j] = low
            elif mode == "hp":
                out[j] = high
            else:
                out[j] = low + high
    return out


def tape_sat(x, drive=2.2, asym=0.0):
    if asym != 0.0:
        y = np.tanh((x + asym) * drive) - np.tanh(asym * drive)
    else:
        y = np.tanh(x * drive)
    return y / (np.tanh(drive) + 1e-9)


def env_ad(n, attack_s, decay_pow=2.2):
    a_n = max(1, int(round(attack_s * SR)))
    env = np.ones(n, dtype=np.float64)
    if a_n < n:
        env[:a_n] = np.linspace(0.0, 1.0, a_n)
        d = np.linspace(1.0, 0.0, n - a_n)
        env[a_n:] = d ** decay_pow
    return env


def env_adsr(n, a_s, h_s, r_s, r_pow=1.8):
    a_n = min(n, max(1, int(round(a_s * SR))))
    h_n = min(n - a_n, max(0, int(round(h_s * SR))))
    r_n = max(1, n - a_n - h_n)
    e = np.ones(n, dtype=np.float64)
    e[:a_n] = np.linspace(0.0, 1.0, a_n)
    e[a_n + h_n :] = np.linspace(1.0, 0.0, r_n) ** r_pow
    return e


def pitch_sweep_osc(t, f0, f1, wave="sine", exp_curve=True):
    dur = max(1e-5, t[-1] if len(t) > 1 else 0.01)
    if exp_curve and f0 > 0 and f1 > 0:
        ratio = f1 / f0
        if abs(ratio - 1.0) < 1e-5:
            phase = 2.0 * np.pi * f0 * t
        else:
            k = np.log(ratio) / dur
            phase = 2.0 * np.pi * f0 * (np.exp(k * t) - 1.0) / k
    else:
        phase = 2.0 * np.pi * (f0 * t + 0.5 * (f1 - f0) / dur * t * t)
    if wave == "sine":
        return np.sin(phase)
    if wave == "tri":
        return signal.sawtooth(phase, width=0.5)
    if wave == "saw":
        return signal.sawtooth(phase)
    if wave == "sq":
        return np.sign(np.sin(phase))
    return np.sin(phase)


def canyon_slapback(sig, delays_ms=(38, 86, 152), gains=(0.24, 0.14, 0.07)):
    """Short outdoor canyon/cliff reflection tail that gives anime impacts epic scale."""
    is_stereo = sig.ndim == 2
    out = sig.copy()
    for idx, (d_ms, g) in enumerate(zip(delays_ms, gains)):
        d_samp = int(round(d_ms * 0.001 * SR))
        if d_samp >= len(sig):
            continue
        if is_stereo:
            delayed = np.zeros_like(sig)
            delayed[d_samp:] = sig[:-d_samp] * g
            # Alternate stereo bounce
            if idx % 2 == 0:
                delayed[:, 0] *= 1.15
                delayed[:, 1] *= 0.85
            else:
                delayed[:, 0] *= 0.85
                delayed[:, 1] *= 1.15
            delayed[:, 0] = butter_filt(delayed[:, 0], 2600 - idx * 500, "low", 2)
            delayed[:, 1] = butter_filt(delayed[:, 1], 2600 - idx * 500, "low", 2)
            out += delayed
        else:
            delayed = np.zeros_like(sig)
            delayed[d_samp:] = butter_filt(sig[:-d_samp], 2600 - idx * 500, "low", 2) * g
            out += delayed
    return out


def stereo_widen(mono, delay_ms=11.0, rng=None, noise_decorr=0.0):
    d = int(round(delay_ms * 0.001 * SR))
    left = mono.copy()
    right = np.roll(mono, d)
    if d > 0:
        right[:d] = 0.0
    if noise_decorr > 0 and rng is not None:
        left += rng.standard_normal(len(mono)) * noise_decorr
        right += rng.standard_normal(len(mono)) * noise_decorr
    return np.stack([left, right], axis=1)


def seamless_loop_wrap(sig, crossfade_sec=0.045):
    """Creates a 100% click-free cyclic loop via equal-power overlap-add wrap."""
    xf = int(round(crossfade_sec * SR))
    n = len(sig)
    if xf <= 0 or xf * 3 >= n:
        return sig
    keep = n - xf
    out = sig[:keep].copy()
    fade_in = np.sin(np.linspace(0.0, np.pi * 0.5, xf))
    fade_out = np.cos(np.linspace(0.0, np.pi * 0.5, xf))
    if sig.ndim == 2:
        fade_in = fade_in[:, None]
        fade_out = fade_out[:, None]
    out[:xf] = out[:xf] * fade_in + sig[keep:] * fade_out
    return out


def master_and_save_ogg(name, sig, target_peak_db=-1.4, target_rms_db=None, quality=5):
    sig = np.nan_to_num(sig, nan=0.0, posinf=0.0, neginf=0.0)
    # Remove DC offset
    if sig.ndim == 2:
        sig = sig - np.mean(sig, axis=0, keepdims=True)
    else:
        sig = sig - np.mean(sig)
    # Optional RMS push through soft limiter for massive arcade punch
    if target_rms_db is not None:
        cur_rms = np.sqrt(np.mean(sig ** 2) + 1e-12)
        desired_rms = 10.0 ** (target_rms_db / 20.0)
        gain = min(8.0, desired_rms / cur_rms)
        sig = np.tanh(sig * gain * 1.1) / np.tanh(1.1)
    peak = np.max(np.abs(sig)) + 1e-12
    # Leave >= 3.8 dB true-peak headroom so Vorbis MDCT reconstruction never clips > 0 dBFS!
    safe_peak_db = min(target_peak_db - 2.4, -3.8)
    target_peak = 10.0 ** (safe_peak_db / 20.0)
    sig = sig * (target_peak / peak)
    sig = np.clip(sig, -0.68, 0.68).astype(np.float32)

    out_path = os.path.join(OUT_DIR, f"{name}.ogg")
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
        tmp_wav = tf.name
    try:
        cur_sig = sig
        for _ in range(3):
            sf.write(tmp_wav, cur_sig, SR, subtype="PCM_16")
            cmd = [
                "ffmpeg", "-y", "-loglevel", "error",
                "-i", tmp_wav,
                "-c:a", "libvorbis", "-q:a", str(quality),
                out_path,
            ]
            subprocess.run(cmd, check=True)
            dec, _ = sf.read(out_path, dtype="float64")
            dec_peak = float(np.max(np.abs(dec)))
            if dec_peak <= 0.96:
                break
            cur_sig = (cur_sig * (0.90 / dec_peak)).astype(np.float32)
    finally:
        if os.path.exists(tmp_wav):
            os.remove(tmp_wav)
    return out_path


# ---------------------------------------------------------------------------
# 1. Martial-Arts Whiffs, Rush Hits, Heavy Smash & Guard Crush (Arai / BT3)
# ---------------------------------------------------------------------------
def synth_melee_whiff(heavy=False, seed=10):
    rng = np.random.default_rng(seed)
    dur = 0.23 if heavy else 0.145
    t = t_vec(dur)
    n = len(t)
    # Layer 1: Formant-swept gi-cloth whip & fast air slice
    pn = pink_noise(n, rng)
    f_arr = np.geomspace(240.0 if heavy else 460.0, 1450.0 if heavy else 2250.0, n)
    whoosh = time_varying_svf(pn, f_arr, q=2.6 if heavy else 3.0, mode="bp") * env_ad(n, 0.022 if heavy else 0.012, 2.0)
    # Layer 2: Crisp cloth-snap transient near apex
    snap_idx = int(0.032 * SR) if heavy else int(0.018 * SR)
    snap = np.zeros(n)
    sn_len = min(n - snap_idx, int(0.035 * SR))
    if sn_len > 0:
        snap[snap_idx : snap_idx + sn_len] = butter_filt(white_noise(sn_len, rng), [1800, 5600], "band", 3) * env_ad(sn_len, 0.002, 2.8)
    # Layer 3: Low air displacement thump
    air_low = pitch_sweep_osc(t, 155 if heavy else 210, 48 if heavy else 72) * env_ad(n, 0.008, 2.4)
    mix = whoosh * 1.1 + snap * (0.65 if heavy else 0.45) + air_low * (0.48 if heavy else 0.28)
    return tape_sat(mix, 1.5)


def synth_melee_hit_variant(pitch_top, pitch_bot, dur, body_hz, heavy_tail=False, seed=20):
    """Hidenori Arai / BT3 Type-B layered martial-arts impact."""
    rng = np.random.default_rng(seed)
    t = t_vec(dur)
    n = len(t)
    # Layer 1 (0-6ms): Compressed leather/flesh whip-crack transient
    crack = butter_filt(white_noise(n, rng), [2100, 7200], "band", 3) * env_ad(n, 0.0012, 6.5)
    # Layer 2 (2-14ms): Dry woodblock / bone modal snap
    bone = (
        0.55 * np.sin(2 * np.pi * 690 * t) * np.exp(-t * 140)
        + 0.45 * np.sin(2 * np.pi * 1390 * t) * np.exp(-t * 190)
        + 0.35 * np.sin(2 * np.pi * 2520 * t) * np.exp(-t * 260)
    )
    # Layer 3 (4-40ms): Hot-rodded 909 analog pitch-punch (Arai signature!)
    punch = tape_sat(pitch_sweep_osc(t, pitch_top, pitch_bot, "sine"), 2.8, 0.12) * env_ad(n, 0.0015, 3.2)
    # Layer 4 (10-130ms): Warm chest-cavity resonance thud
    chest = pitch_sweep_osc(t, body_hz * 1.35, body_hz * 0.65, "sine") * env_ad(n, 0.004, 2.4)
    # Layer 5: Mid-range punch air puff
    air = butter_filt(pink_noise(n, rng), [280, 1450], "band", 2) * env_ad(n, 0.003, 3.4)

    mix = crack * 0.95 + bone * 0.55 + punch * 1.25 + chest * 0.85 + air * 0.55
    if heavy_tail:
        # Supersonic Mach-cone air-tear + deep sub-bass drop + canyon slapback!
        sub = tape_sat(pitch_sweep_osc(t, 118.0, 29.0, "sine"), 2.4) * env_ad(n, 0.003, 1.9)
        f_tear = np.geomspace(3100.0, 185.0, n)
        tear_l = time_varying_svf(pink_noise(n, rng), f_tear, q=1.5, mode="lp") * env_ad(n, 0.005, 1.8)
        tear_r = time_varying_svf(pink_noise(n, rng), f_tear * 1.04, q=1.5, mode="lp") * env_ad(n, 0.005, 1.8)
        # Double whip-crack 14ms apart for cannonball launch feel!
        crack2 = np.roll(crack, int(0.014 * SR)) * 0.72
        mono_core = tape_sat(mix + crack2 + sub * 1.15, 2.1, 0.08)
        stereo = np.stack([mono_core + tear_l * 0.65, mono_core + tear_r * 0.65], axis=1)
        return canyon_slapback(stereo, (42, 96, 168), (0.26, 0.14, 0.07))
    return canyon_slapback(tape_sat(mix, 1.9, 0.06), (26, 62), (0.14, 0.06))


def synth_melee_hit_flurry(seed=24):
    """3-tap rapid Knee Barrage impact matching Rush_4_KneeBarrage."""
    dur = 0.29
    n = int(round(dur * SR))
    out = np.zeros(n, dtype=np.float64)
    offsets = [0.0, 0.062, 0.124]
    tops = [460.0, 520.0, 620.0]
    for i, (off, pt) in enumerate(zip(offsets, tops)):
        hit = synth_melee_hit_variant(pt, 70.0 - i * 8, 0.135, 125.0 - i * 8, False, seed + i * 7)
        s = int(round(off * SR))
        e = min(n, s + len(hit))
        out[s:e] += hit[: e - s] * (0.82 + i * 0.15)
    return tape_sat(out, 1.6)


def synth_heavy_charge_coil(seed=26):
    rng = np.random.default_rng(seed)
    dur = 0.48
    t = t_vec(dur)
    n = len(t)
    # Taut rising metallic/Ki tension coil
    f_arr = np.geomspace(175.0, 1020.0, n)
    saw = pitch_sweep_osc(t, 140.0, 520.0, "saw")
    tri = pitch_sweep_osc(t, 210.0, 780.0, "tri")
    coil = time_varying_svf(saw * 0.6 + tri * 0.5 + pink_noise(n, rng) * 0.45, f_arr, q=4.2, mode="bp")
    lfo = 0.72 + 0.28 * np.sin(2 * np.pi * (14 + 18 * t / dur) * t)
    sub = pitch_sweep_osc(t, 64.0, 108.0, "sine") * 0.55
    env = np.linspace(0.12, 1.0, n) ** 1.3 * env_adsr(n, 0.02, dur - 0.08, 0.06, 1.5)
    return tape_sat((coil * lfo * 1.15 + sub) * env, 1.5)


def synth_heavy_charge_glint(seed=27):
    dur = 0.28
    t = t_vec(dur)
    n = len(t)
    # Classic golden anime "SHING!" full-charge glint
    chime = (
        0.50 * np.sin(2 * np.pi * 1760.0 * t) * np.exp(-t * 14)
        + 0.42 * np.sin(2 * np.pi * 2637.0 * t) * np.exp(-t * 16)
        + 0.35 * np.sin(2 * np.pi * 3520.0 * t) * np.exp(-t * 19)
        + 0.25 * np.sin(2 * np.pi * 5274.0 * t) * np.exp(-t * 24)
    )
    ring = pitch_sweep_osc(t, 2200.0, 4400.0, "sine") * np.exp(-t * 28) * 0.35
    return stereo_widen((chime + ring) * env_ad(n, 0.003, 1.3), delay_ms=6.5)


def synth_guard_block(seed=28):
    rng = np.random.default_rng(seed)
    dur = 0.17
    t = t_vec(dur)
    n = len(t)
    thud = tape_sat(pitch_sweep_osc(t, 245.0, 82.0, "sine"), 2.2) * env_ad(n, 0.0015, 3.4)
    parry = (
        0.45 * np.sin(2 * np.pi * 1160.0 * t) * np.exp(-t * 36)
        + 0.38 * np.sin(2 * np.pi * 1785.0 * t) * np.exp(-t * 42)
        + 0.22 * np.sin(2 * np.pi * 2890.0 * t) * np.exp(-t * 54)
    )
    slap = butter_filt(white_noise(n, rng), [1400, 4800], "band", 3) * env_ad(n, 0.001, 5.5)
    return tape_sat(thud * 1.1 + parry * 0.65 + slap * 0.55, 1.7)


def synth_guard_crush(seed=29):
    """Explosive crystalline barrier shatter + heavy cannonball impact!"""
    rng = np.random.default_rng(seed)
    dur = 0.62
    t = t_vec(dur)
    n = len(t)
    # 12 staggered inharmonic glass/crystal barrier shards
    shards = np.zeros((n, 2), dtype=np.float64)
    for k in range(12):
        off = int(round((k * 0.016 + rng.uniform(0, 0.014)) * SR))
        if off >= n - 200:
            continue
        rem = n - off
        tk = np.arange(rem) / SR
        f1 = rng.uniform(1950, 6200)
        f2 = f1 * rng.uniform(1.31, 1.67)
        s = (np.sin(2 * np.pi * f1 * tk) + 0.65 * np.sin(2 * np.pi * f2 * tk)) * np.exp(-tk * rng.uniform(14, 28))
        pan = rng.uniform(0.15, 0.85)
        shards[off:, 0] += s * (1.0 - pan) * 0.28
        shards[off:, 1] += s * pan * 0.28
    # Metallic gong shatter + seismic sub slam
    gong = (
        0.5 * np.sin(2 * np.pi * 540 * t) * np.exp(-t * 8)
        + 0.45 * np.sin(2 * np.pi * 835 * t) * np.exp(-t * 11)
        + 0.35 * np.sin(2 * np.pi * 1340 * t) * np.exp(-t * 14)
    )
    sub = tape_sat(pitch_sweep_osc(t, 138.0, 29.0, "sine"), 2.8) * env_ad(n, 0.002, 2.0)
    blast = butter_filt(white_noise(n, rng), [800, 6800], "band", 2) * env_ad(n, 0.002, 3.2)
    core = tape_sat(sub * 1.2 + gong * 0.65 + blast * 0.85, 2.0)
    stereo = np.stack([core, core], axis=1) + shards * 1.3
    return canyon_slapback(stereo, (35, 88), (0.24, 0.12))


# ---------------------------------------------------------------------------
# 2. Teleport (Shunkan Ido), Flight, Dragon Dash & Water
# ---------------------------------------------------------------------------
def synth_z_vanish(seed=30):
    """Iconic Hidenori Arai Shunkan-Ido two-stage comb-FM spatial snap."""
    rng = np.random.default_rng(seed)
    dur = 0.195
    t = t_vec(dur)
    n = len(t)
    # Stage 1 (0..68ms): Rapid FM phase implosion (disappear)
    s1_n = int(0.068 * SR)
    t1 = t[:s1_n]
    mod1 = np.sin(2 * np.pi * 720 * t1) * (950 * np.exp(-t1 * 28))
    f1 = np.geomspace(3100.0, 440.0, s1_n) + mod1
    ph1 = 2 * np.pi * np.cumsum(np.maximum(80.0, f1)) / SR
    part1 = np.sin(ph1) * env_adsr(s1_n, 0.003, 0.032, 0.033, 2.0)

    # Stage 2 (58..195ms): High-Q crystalline spatial snap & airy flutter (reappear!)
    s2_off = int(0.056 * SR)
    s2_n = n - s2_off
    t2 = np.arange(s2_n) / SR
    mod2 = np.sin(2 * np.pi * 540 * t2) * (680 * np.exp(-t2 * 24))
    f2 = np.geomspace(3680.0, 760.0, s2_n) + mod2
    ph2 = 2 * np.pi * np.cumsum(np.maximum(100.0, f2)) / SR
    part2 = np.sin(ph2) * env_ad(s2_n, 0.0025, 2.2)

    out = np.zeros(n)
    out[:s1_n] += part1 * 0.9
    out[s2_off:] += part2 * 1.05
    # Spectral air-vacuum zip
    f_air = np.geomspace(4200.0, 820.0, n)
    air = time_varying_svf(white_noise(n, rng), f_air, q=4.5, mode="bp") * env_ad(n, 0.004, 2.4)
    # Short metallic comb delay (1.4ms) gives unmistakable anime space-tear timbre
    comb_d = int(0.0014 * SR)
    mix = out + air * 0.55
    mix = mix + np.roll(mix, comb_d) * 0.35
    return stereo_widen(tape_sat(mix, 1.5), delay_ms=4.5)


def synth_z_step(seed=31):
    rng = np.random.default_rng(seed)
    dur = 0.21
    t = t_vec(dur)
    n = len(t)
    thump = pitch_sweep_osc(t, 195.0, 56.0, "sine") * env_ad(n, 0.004, 2.8)
    f_arr = np.geomspace(360.0, 2200.0, n)
    jet = time_varying_svf(pink_noise(n, rng), f_arr, q=1.8, mode="bp") * env_ad(n, 0.012, 2.2)
    return stereo_widen(tape_sat(thump * 0.85 + jet * 1.15, 1.6), delay_ms=6.0)


def synth_jump_launch(seed=32):
    rng = np.random.default_rng(seed)
    dur = 0.25
    t = t_vec(dur)
    n = len(t)
    push = tape_sat(pitch_sweep_osc(t, 165.0, 44.0, "sine"), 2.1) * env_ad(n, 0.003, 2.6)
    f_arr = np.geomspace(220.0, 1550.0, n)
    air = time_varying_svf(pink_noise(n, rng), f_arr, q=1.5, mode="bp") * env_ad(n, 0.018, 2.0)
    gravel = butter_filt(white_noise(n, rng), [700, 2400], "band", 2) * env_ad(n, 0.004, 4.8) * 0.28
    return tape_sat(push * 0.95 + air * 0.85 + gravel, 1.5)


def synth_dragon_dash_start(seed=33):
    rng = np.random.default_rng(seed)
    dur = 0.44
    t = t_vec(dur)
    n = len(t)
    # Mach-cone sonic boom + plasma jet ignition!
    boom = tape_sat(pitch_sweep_osc(t, 145.0, 32.0, "sine"), 2.6) * env_ad(n, 0.003, 2.1)
    crack = butter_filt(white_noise(n, rng), [1600, 6200], "band", 3) * env_ad(n, 0.002, 5.0)
    f_jet = np.geomspace(280.0, 2900.0, n)
    jet_l = time_varying_svf(pink_noise(n, rng), f_jet, q=1.6, mode="bp") * env_ad(n, 0.016, 1.6)
    jet_r = time_varying_svf(pink_noise(n, rng), f_jet * 1.07, q=1.6, mode="bp") * env_ad(n, 0.016, 1.6)
    core = boom * 1.15 + crack * 0.72
    stereo = np.stack([core + jet_l * 0.95, core + jet_r * 0.95], axis=1)
    return canyon_slapback(tape_sat(stereo, 1.7), (45, 105), (0.22, 0.10))


def synth_dragon_dash_loop(seed=34):
    rng = np.random.default_rng(seed)
    dur = 2.46
    t = t_vec(dur)
    n = len(t)
    # Roaring supersonic plasma jet stream + subtle turbulent turbine
    lfo_l = 880.0 + 340.0 * np.sin(2 * np.pi * 1.25 * t)
    lfo_r = 920.0 + 340.0 * np.cos(2 * np.pi * 1.25 * t)
    jet_l = time_varying_svf(pink_noise(n, rng), lfo_l, q=1.2, mode="bp")
    jet_r = time_varying_svf(pink_noise(n, rng), lfo_r, q=1.2, mode="bp")
    sub = np.sin(2 * np.pi * 76.0 * t) * (0.75 + 0.25 * np.sin(2 * np.pi * 10.5 * t))
    air_hi = butter_filt(white_noise(n, rng), [1800, 5200], "band", 2) * 0.22
    st = np.stack([jet_l * 0.85 + sub * 0.35 + air_hi, jet_r * 0.85 + sub * 0.35 + np.roll(air_hi, 300)], axis=1)
    return seamless_loop_wrap(tape_sat(st, 1.35), 0.06)


def synth_flight_wind_loop(seed=35):
    rng = np.random.default_rng(seed)
    dur = 3.26
    t = t_vec(dur)
    n = len(t)
    f_l = 420.0 + 180.0 * np.sin(2 * np.pi * 0.625 * t)
    f_r = 460.0 + 180.0 * np.sin(2 * np.pi * 0.625 * t + 1.4)
    w_l = time_varying_svf(pink_noise(n, rng), f_l, q=1.0, mode="bp") + butter_filt(brown_noise(n, rng), 240, "low", 2) * 0.35
    w_r = time_varying_svf(pink_noise(n, rng), f_r, q=1.0, mode="bp") + butter_filt(brown_noise(n, rng), 240, "low", 2) * 0.35
    return seamless_loop_wrap(np.stack([w_l, w_r], axis=1), 0.06)


def synth_water_skim(seed=36):
    rng = np.random.default_rng(seed)
    dur = 0.42
    t = t_vec(dur)
    n = len(t)
    # Smooth frothy hydro-planing spray (no clicking!)
    f_spray = np.geomspace(950.0, 3200.0, n)
    sp_l = time_varying_svf(pink_noise(n, rng), f_spray, q=0.95, mode="bp")
    sp_r = time_varying_svf(pink_noise(n, rng), f_spray * 1.08, q=0.95, mode="bp")
    foam = butter_filt(white_noise(n, rng), [2400, 7500], "band", 2) * 0.35
    env = env_adsr(n, 0.055, 0.14, 0.225, 1.6)
    st = np.stack([(sp_l + foam) * env, (sp_r + np.roll(foam, 180)) * env], axis=1)
    return st


def synth_water_splash_heavy(seed=37):
    rng = np.random.default_rng(seed)
    dur = 0.72
    t = t_vec(dur)
    n = len(t)
    plunge = pitch_sweep_osc(t, 190.0, 52.0, "sine") * env_ad(n, 0.008, 2.8)
    f_sp = np.geomspace(3600.0, 620.0, n)
    spray_l = time_varying_svf(white_noise(n, rng), f_sp, q=0.9, mode="bp") * env_ad(n, 0.015, 1.7)
    spray_r = time_varying_svf(white_noise(n, rng), f_sp * 0.94, q=0.9, mode="bp") * env_ad(n, 0.015, 1.7)
    # Secondary water droplets
    drops = np.zeros((n, 2))
    for k in range(10):
        off = int((0.12 + k * 0.048 + rng.uniform(0, 0.02)) * SR)
        if off < n - 800:
            tk = np.arange(800) / SR
            f0 = rng.uniform(750, 1650)
            d = np.sin(2 * np.pi * (f0 + 900 * tk / 0.018) * tk) * np.exp(-tk * 85) * 0.18
            drops[off : off + 800, k % 2] += d
    st = np.stack([plunge * 0.8 + spray_l * 1.1, plunge * 0.8 + spray_r * 1.1], axis=1) + drops
    st[:, 0] = butter_filt(st[:, 0], 11000.0, "low", 2)
    st[:, 1] = butter_filt(st[:, 1], 11000.0, "low", 2)
    return tape_sat(st, 1.8)


# ---------------------------------------------------------------------------
# 3. Hidenori Arai Fetal-Heartbeat Ki Auras & Super Saiyan Awakening
# ---------------------------------------------------------------------------
def synth_aura_loop(is_ssj=False, seed=40):
    """
    Hidenori Arai's famous ultrasound fetal-heartbeat pulsing aura:
    Asymmetric lub-dub pressure cadence + stereo phaser blowtorch gale + SSJ bio-electricity!
    """
    rng = np.random.default_rng(seed)
    dur = 3.06
    t = t_vec(dur)
    n = len(t)
    bpm_cycles = 9.333 if is_ssj else 8.0  # exact integer cycles in 3.00s!
    # Asymmetric lub-dub double heartbeat pulse
    ph = (t * bpm_cycles) % 1.0
    lub = np.exp(-((ph - 0.18) / 0.11) ** 2)
    dub = 0.68 * np.exp(-((ph - 0.48) / 0.13) ** 2)
    hb_env = 0.28 + 0.72 * (lub + dub)

    # Layer 1: Primal ultrasound heartbeat core (62-155 Hz warm filtered pulse)
    sub_core = (
        0.65 * np.sin(2 * np.pi * (68.0 if is_ssj else 60.0) * t)
        + 0.35 * np.sin(2 * np.pi * (136.0 if is_ssj else 120.0) * t)
    ) * hb_env
    # Layer 2: Stereo-decorrelated swirling phaser flame-gale (blowtorch roar!)
    f_l = (680.0 if is_ssj else 520.0) + 340.0 * np.sin(2 * np.pi * (1.6667 if is_ssj else 1.3333) * t)
    f_r = (710.0 if is_ssj else 540.0) + 340.0 * np.cos(2 * np.pi * (1.6667 if is_ssj else 1.3333) * t)
    flame_l = time_varying_svf(pink_noise(n, rng), f_l, q=1.55, mode="bp") * (0.65 + 0.35 * hb_env)
    flame_r = time_varying_svf(pink_noise(n, rng), f_r, q=1.55, mode="bp") * (0.65 + 0.35 * hb_env)
    gale_hi_l = butter_filt(white_noise(n, rng), [1400, 4800], "band", 2) * (0.14 + 0.12 * hb_env)
    gale_hi_r = butter_filt(white_noise(n, rng), [1400, 4800], "band", 2) * (0.14 + 0.12 * hb_env)

    left = sub_core * 0.78 + flame_l * 1.15 + gale_hi_l
    right = sub_core * 0.78 + flame_r * 1.15 + gale_hi_r

    if is_ssj:
        # Layer 3 (SSJ): Shimmering golden harmonic chord bed + micro bio-electricity crackles
        shimmer = (
            0.22 * np.sin(2 * np.pi * 146.83 * t)
            + 0.18 * np.sin(2 * np.pi * 220.0 * t)
            + 0.14 * np.sin(2 * np.pi * 293.66 * t)
        ) * (0.55 + 0.45 * np.sin(2 * np.pi * 2.0 * t))
        left += shimmer * 0.42
        right += shimmer * 0.42
        for k in range(11):
            off = int(rng.uniform(0.08, 2.85) * SR)
            z_n = int(rng.uniform(0.025, 0.055) * SR)
            if off + z_n < n:
                zap = butter_filt(white_noise(z_n, rng), [2600, 8200], "band", 3) * env_ad(z_n, 0.001, 3.8)
                if k % 2 == 0:
                    left[off : off + z_n] += zap * 0.55
                else:
                    right[off : off + z_n] += zap * 0.55

    st = tape_sat(np.stack([left, right], axis=1), 1.45)
    return seamless_loop_wrap(st, 0.06)


def synth_electric_zappu(dur=0.11, seed=42):
    rng = np.random.default_rng(seed)
    t = t_vec(dur)
    n = len(t)
    # Razor-sharp jagged bio-lightning snap
    arc = butter_filt(white_noise(n, rng), [2400, 9200], "band", 3) * env_ad(n, 0.0012, 3.6)
    bz = signal.sawtooth(2 * np.pi * (120 + 60 * np.sin(2 * np.pi * 85 * t)) * t)
    bz = butter_filt(bz, [1800, 6500], "band", 2) * env_ad(n, 0.0015, 2.8)
    # Micro double-crack
    arc2 = np.roll(arc, int(0.022 * SR)) * 0.65
    return stereo_widen(tape_sat(arc * 1.1 + arc2 + bz * 0.55, 2.0), delay_ms=3.5)


def synth_sparking_overdrive(seed=44):
    rng = np.random.default_rng(seed)
    dur = 0.76
    t = t_vec(dur)
    n = len(t)
    sub = tape_sat(pitch_sweep_osc(t, 125.0, 34.0, "sine"), 2.4) * env_ad(n, 0.004, 1.9)
    # Iconic crystalline Sparking! power-up triad lift
    chord = np.zeros(n)
    for hz in [440.0, 659.25, 880.0, 1318.5, 1760.0]:
        chord += np.sin(2 * np.pi * hz * (1.0 + 0.06 * t / dur) * t) * np.exp(-t * 3.8)
    chord = chord * 0.25 * env_adsr(n, 0.015, 0.18, dur - 0.195, 1.6)
    gale = time_varying_svf(pink_noise(n, rng), np.geomspace(2400.0, 380.0, n), q=1.2, mode="bp") * env_ad(n, 0.008, 1.6)
    st = stereo_widen(sub * 1.1 + chord * 0.95 + gale * 0.85, delay_ms=8.0)
    return canyon_slapback(tape_sat(st, 1.5), (50, 115), (0.22, 0.11))


def synth_super_saiyan_transform(seed=45):
    rng = np.random.default_rng(seed)
    dur = 1.28
    t = t_vec(dur)
    n = len(t)
    # 1. Earth-shaking 28Hz seismic shockwave
    sub = tape_sat(pitch_sweep_osc(t, 118.0, 26.0, "sine"), 2.8) * env_ad(n, 0.005, 1.55)
    # 2. Thunderclap lightning bolt crackle
    thunder_l = butter_filt(pink_noise(n, rng), [120, 3400], "band", 2) * env_ad(n, 0.004, 1.45)
    thunder_r = butter_filt(pink_noise(n, rng), [120, 3400], "band", 2) * env_ad(n, 0.004, 1.45)
    # 3. Shimmering golden harmonic awakening chord (D4-A4-D5-F#5-A5 rising shimmer)
    chord = np.zeros(n)
    for hz in [293.66, 440.0, 587.33, 739.99, 880.0]:
        ph = 2 * np.pi * hz * (t + 0.04 * t * t)
        chord += (0.6 * np.sin(ph) + 0.4 * signal.sawtooth(ph)) * 0.18
    chord = time_varying_svf(chord, np.geomspace(650.0, 4200.0, n), q=1.5, mode="lp") * env_adsr(n, 0.04, 0.35, dur - 0.39, 1.7)
    # 4. 4 Jagged lightning arcs crackling through the eruption
    arcs = np.zeros((n, 2))
    for k, off_s in enumerate([0.04, 0.18, 0.36, 0.58]):
        z = synth_electric_zappu(0.11, seed + 10 + k)
        o = int(off_s * SR)
        e = min(n, o + len(z))
        arcs[o:e] += z[: e - o] * 0.72
    st = np.stack([sub * 1.2 + thunder_l * 0.95 + chord * 0.85, sub * 1.2 + thunder_r * 0.95 + np.roll(chord, 220) * 0.85], axis=1) + arcs
    return canyon_slapback(tape_sat(st, 1.7), (55, 130, 220), (0.28, 0.15, 0.08))


# ---------------------------------------------------------------------------
# 4. Character Ki, Signature Specials, Super Beams & Beam Clash
# ---------------------------------------------------------------------------
def synth_ki_blast_fire(seed=50):
    rng = np.random.default_rng(seed)
    dur = 0.21
    t = t_vec(dur)
    n = len(t)
    # Compressed plasma mortar pop + whistling streak
    pop = tape_sat(pitch_sweep_osc(t, 210.0, 58.0, "sine"), 2.4) * env_ad(n, 0.002, 3.2)
    whistle = time_varying_svf(pitch_sweep_osc(t, 1180.0, 240.0, "saw"), np.geomspace(2200.0, 520.0, n), q=2.4, mode="bp") * env_ad(n, 0.003, 2.2)
    sizzle = butter_filt(white_noise(n, rng), [1900, 6200], "band", 2) * env_ad(n, 0.002, 3.0)
    return tape_sat(pop * 0.95 + whistle * 1.05 + sizzle * 0.45, 1.75)


def synth_ki_deflect(seed=51):
    rng = np.random.default_rng(seed)
    dur = 0.27
    t = t_vec(dur)
    n = len(t)
    # Tempered steel/crystal slap-ping + Doppler ricochet whistle away!
    ping = (
        0.55 * np.sin(2 * np.pi * 2140.0 * t) * np.exp(-t * 24)
        + 0.45 * np.sin(2 * np.pi * 3290.0 * t) * np.exp(-t * 29)
        + 0.28 * np.sin(2 * np.pi * 4880.0 * t) * np.exp(-t * 38)
    )
    ricochet = pitch_sweep_osc(t, 2850.0, 580.0, "sine") * env_adsr(n, 0.014, 0.04, dur - 0.054, 2.2)
    slap = butter_filt(white_noise(n, rng), [1800, 6000], "band", 3) * env_ad(n, 0.001, 6.0)
    return stereo_widen(tape_sat(ping * 1.1 + ricochet * 0.72 + slap * 0.65, 1.5), delay_ms=5.0)


def synth_ki_hit_explode(seed=52):
    rng = np.random.default_rng(seed)
    dur = 0.34
    t = t_vec(dur)
    n = len(t)
    sub = tape_sat(pitch_sweep_osc(t, 145.0, 38.0, "sine"), 2.6) * env_ad(n, 0.002, 2.5)
    crunch = time_varying_svf(pink_noise(n, rng), np.geomspace(2800.0, 260.0, n), q=1.3, mode="lp") * env_ad(n, 0.003, 2.2)
    sizzle = butter_filt(white_noise(n, rng), [2200, 7400], "band", 2) * env_ad(n, 0.002, 3.6)
    return canyon_slapback(stereo_widen(tape_sat(sub * 1.15 + crunch * 0.95 + sizzle * 0.52, 1.85), delay_ms=6.5), (36, 82), (0.2, 0.1))


def synth_death_beam_fire(seed=53):
    rng = np.random.default_rng(seed)
    dur = 0.23
    t = t_vec(dur)
    n = len(t)
    # Razor-thin ring-modulated high-voltage fingertip laser whip!
    c1 = pitch_sweep_osc(t, 2850.0, 620.0, "saw")
    c2 = pitch_sweep_osc(t, 4120.0, 910.0, "sq")
    ring_mod = np.sin(2 * np.pi * 68.0 * t)
    laser = time_varying_svf((c1 * 0.6 + c2 * 0.4) * (0.55 + 0.45 * ring_mod), np.geomspace(3400.0, 820.0, n), q=2.6, mode="bp")
    zap = butter_filt(white_noise(n, rng), [3200, 9500], "band", 3) * env_ad(n, 0.001, 4.8)
    return stereo_widen(tape_sat(laser * env_ad(n, 0.0015, 2.1) * 1.2 + zap * 0.65, 2.0), delay_ms=3.8)


def synth_special_spirit_sphere(seed=54):
    rng = np.random.default_rng(seed)
    dur = 0.54
    t = t_vec(dur)
    n = len(t)
    swirl = time_varying_svf(pink_noise(n, rng), np.geomspace(320.0, 2600.0, n), q=2.6, mode="bp") * env_adsr(n, 0.03, 0.14, dur - 0.17, 1.8)
    harm = (
        0.5 * pitch_sweep_osc(t, 220.0, 520.0, "tri")
        + 0.35 * pitch_sweep_osc(t, 330.0, 780.0, "sine")
        + 0.25 * pitch_sweep_osc(t, 440.0, 1040.0, "sine")
    ) * (0.72 + 0.28 * np.sin(2 * np.pi * 22.0 * t)) * env_adsr(n, 0.02, 0.12, dur - 0.14, 1.9)
    sub = pitch_sweep_osc(t, 130.0, 48.0, "sine") * env_ad(n, 0.006, 2.3)
    return stereo_widen(tape_sat(swirl * 1.0 + harm * 0.85 + sub * 0.85, 1.6), delay_ms=8.0)


def synth_special_big_bang(seed=55):
    rng = np.random.default_rng(seed)
    dur = 0.62
    t = t_vec(dur)
    n = len(t)
    # Metallic arm-lock chime -> colossal cobalt plasma cannon launch
    lock = (np.sin(2 * np.pi * 1580 * t) + 0.7 * np.sin(2 * np.pi * 2370 * t)) * np.exp(-t * 28) * 0.65
    launch_off = int(0.055 * SR)
    tl = np.arange(n - launch_off) / SR
    boom = np.zeros(n)
    boom[launch_off:] = tape_sat(pitch_sweep_osc(tl, 165.0, 34.0, "sine"), 2.7) * env_ad(len(tl), 0.004, 1.8)
    roar = np.zeros(n)
    roar[launch_off:] = time_varying_svf(pink_noise(len(tl), rng), np.geomspace(2600.0, 360.0, len(tl)), q=1.4, mode="bp") * env_ad(len(tl), 0.008, 1.6)
    return canyon_slapback(stereo_widen(tape_sat(lock + boom * 1.2 + roar * 0.95, 1.8), delay_ms=7.5), (44, 102), (0.22, 0.1))


def synth_special_hellzone_scatter(seed=56):
    rng = np.random.default_rng(seed)
    dur = 0.56
    n = int(round(dur * SR))
    out = np.zeros((n, 2), dtype=np.float64)
    # 5 rapid ascending emerald orb lock-on chimes + plasma scatters
    for k in range(5):
        off = int(k * 0.068 * SR)
        seg_n = min(n - off, int(0.24 * SR))
        tk = np.arange(seg_n) / SR
        f0 = 760.0 * (1.14 ** k)
        orb = (pitch_sweep_osc(tk, f0, f0 * 0.45, "saw") * 0.45 + np.sin(2 * np.pi * f0 * 1.5 * tk) * 0.55) * env_ad(seg_n, 0.003, 2.4)
        whoosh = butter_filt(pink_noise(seg_n, rng), [600, 2600], "band", 2) * env_ad(seg_n, 0.005, 2.6) * 0.4
        pan = 0.15 + 0.7 * (k / 4.0)
        out[off : off + seg_n, 0] += (orb + whoosh) * (1.0 - pan)
        out[off : off + seg_n, 1] += (orb + whoosh) * pan
    return tape_sat(out, 1.5)


def synth_special_hellzone_converge(seed=57):
    rng = np.random.default_rng(seed)
    dur = 0.44
    t = t_vec(dur)
    n = len(t)
    # Sharp snap-lock + converging multi-orb plasma dive!
    snap = (np.sin(2 * np.pi * 1950 * t) + np.sin(2 * np.pi * 2920 * t)) * np.exp(-t * 32) * 0.7
    dive = pitch_sweep_osc(t, 1680.0, 240.0, "saw") * (0.7 + 0.3 * np.sin(2 * np.pi * 34 * t))
    dive = time_varying_svf(dive, np.geomspace(2800.0, 480.0, n), q=2.2, mode="bp") * env_ad(n, 0.008, 1.8)
    air = time_varying_svf(pink_noise(n, rng), np.geomspace(2400.0, 380.0, n), q=1.4, mode="bp") * env_ad(n, 0.01, 1.8)
    return stereo_widen(tape_sat(snap + dive * 0.95 + air * 0.75, 1.7), delay_ms=6.5)


def synth_special_death_ball(seed=58):
    rng = np.random.default_rng(seed)
    dur = 0.74
    t = t_vec(dur)
    n = len(t)
    # Sinister dark-matter gravitational sub-pulse + crimson plasma surge
    grav = tape_sat(pitch_sweep_osc(t, 58.0, 34.0, "sine") * (0.65 + 0.35 * np.sin(2 * np.pi * 14 * t)), 2.8) * env_adsr(n, 0.02, 0.25, dur - 0.27, 1.6)
    eerie = (
        0.4 * pitch_sweep_osc(t, 311.13, 277.18, "saw")
        + 0.35 * pitch_sweep_osc(t, 440.0, 392.0, "saw")
    ) * (0.6 + 0.4 * np.sin(2 * np.pi * 42 * t))
    eerie = time_varying_svf(eerie, np.geomspace(1800.0, 540.0, n), q=2.8, mode="bp") * env_adsr(n, 0.02, 0.2, dur - 0.22, 1.7)
    crackle = butter_filt(white_noise(n, rng), [2000, 7500], "band", 2) * env_ad(n, 0.01, 2.2) * 0.42
    return canyon_slapback(stereo_widen(tape_sat(grav * 1.2 + eerie * 0.9 + crackle, 1.8), delay_ms=9.5), (50, 120), (0.24, 0.12))


def synth_beam_charge(style="kamehameha", seed=60):
    rng = np.random.default_rng(seed)
    dur = 0.54
    t = t_vec(dur)
    n = len(t)
    prog = t / dur
    env = (0.15 + 0.85 * (prog ** 1.15)) * env_adsr(n, 0.02, dur - 0.06, 0.04, 1.5)

    if style == "makankosappo":
        # Piccolo's unmistakable rapidly spinning forehead mechanical drill whine!
        drill_rate = 34.0 + 30.0 * prog
        drill_lfo = 0.55 + 0.45 * np.sin(2 * np.pi * np.cumsum(drill_rate) / SR)
        carrier = pitch_sweep_osc(t, 880.0, 2680.0, "saw") * 0.65 + pitch_sweep_osc(t, 1320.0, 4020.0, "tri") * 0.45
        sig = time_varying_svf(carrier * drill_lfo, np.geomspace(1200.0, 4800.0, n), q=3.8, mode="bp")
        zing = np.sin(2 * np.pi * np.cumsum(np.geomspace(1800.0, 5200.0, n)) / SR) * 0.35 * drill_lfo
        suction = time_varying_svf(white_noise(n, rng), np.geomspace(900.0, 4600.0, n), q=2.4, mode="bp") * 0.35
        return stereo_widen(tape_sat((sig * 1.15 + zing + suction) * env, 1.75), delay_ms=4.5)

    if style == "galick":
        # Vegeta's gritty high-voltage electric arc coil build!
        car = pitch_sweep_osc(t, 185.0, 920.0, "saw") + 0.5 * pitch_sweep_osc(t, 277.0, 1380.0, "sq")
        warble = 0.6 + 0.4 * np.sin(2 * np.pi * (18 + 26 * prog) * t)
        sig = time_varying_svf(car * warble, np.geomspace(450.0, 3400.0, n), q=3.2, mode="bp")
        arcs = np.zeros(n)
        for k in range(5):
            off = int((0.05 + k * 0.09) * SR)
            zn = min(n - off, int(0.04 * SR))
            if zn > 0:
                arcs[off : off + zn] += butter_filt(white_noise(zn, rng), [2600, 8200], "band", 3) * env_ad(zn, 0.001, 3.2) * 0.75
        sub = pitch_sweep_osc(t, 64.0, 118.0, "sine") * 0.65
        return stereo_widen(tape_sat((sig * 1.05 + sub + arcs) * env, 1.9), delay_ms=6.5)

    if style == "deathwave":
        # Frieza's cold sinister alien ring-mod capacitor shriek
        car = pitch_sweep_osc(t, 620.0, 2350.0, "saw")
        rm = np.sin(2 * np.pi * (55.0 + 45.0 * prog) * t)
        sig = time_varying_svf(car * (0.5 + 0.5 * rm), np.geomspace(850.0, 4200.0, n), q=3.6, mode="bp")
        sub = pitch_sweep_osc(t, 52.0, 94.0, "sine") * 0.75
        return stereo_widen(tape_sat((sig * 1.1 + sub) * env, 1.85), delay_ms=5.5)

    # Default: Goku's iconic Kamehameha cyclical resonant phase-warble ("vwoom-vwoom-vwoom-SHING!")
    warble_rate = 11.0 + 20.0 * prog
    warble_lfo = 0.52 + 0.48 * np.sin(2 * np.pi * np.cumsum(warble_rate) / SR)
    car = pitch_sweep_osc(t, 210.0, 1080.0, "saw") + 0.55 * pitch_sweep_osc(t, 315.0, 1620.0, "tri")
    turbine = time_varying_svf(car * warble_lfo, np.geomspace(380.0, 3400.0, n), q=3.5, mode="bp")
    suction = time_varying_svf(pink_noise(n, rng), np.geomspace(240.0, 3200.0, n), q=1.8, mode="bp") * (prog ** 1.4)
    sub = pitch_sweep_osc(t, 58.0, 96.0, "sine") * 0.65
    # Crystalline flash chime in the final 90ms right before fire!
    flash = np.zeros(n)
    fl_off = int((dur - 0.11) * SR)
    fl_t = np.arange(n - fl_off) / SR
    flash[fl_off:] = (np.sin(2 * np.pi * 1760 * fl_t) + 0.7 * np.sin(2 * np.pi * 2637 * fl_t)) * env_ad(len(fl_t), 0.005, 1.8) * 0.45
    return stereo_widen(tape_sat((turbine * 1.15 + suction * 0.85 + sub) * env + flash, 1.65), delay_ms=7.0)


def synth_beam_fire(style="kamehameha", seed=65):
    """Sustained colossal plasma torrent (ignition boom + continuous roaring energy — no deflating balloon!)."""
    rng = np.random.default_rng(seed)
    dur = 1.18
    t = t_vec(dur)
    n = len(t)
    # 1. Ignition shockwave boom (first 380ms)
    boom = tape_sat(pitch_sweep_osc(t, 165.0, 30.0, "sine"), 2.8) * env_ad(n, 0.004, 2.2)
    # 2. Sustained plasma torrent envelope (stays hot until 0.88s, then cleanly releases)
    sust_env = env_adsr(n, 0.014, 0.84, dur - 0.854, 1.9)

    if style == "makankosappo":
        # Piercing helical drill laser scream!
        helix = np.sin(2 * np.pi * 34.0 * t) * 140.0
        p1 = np.sin(2 * np.pi * np.cumsum(460.0 + helix) / SR)
        p2 = signal.sawtooth(2 * np.pi * np.cumsum(920.0 + helix * 1.5) / SR)
        p3 = signal.sawtooth(2 * np.pi * np.cumsum(1840.0 + helix * 2.0) / SR)
        beam_l = time_varying_svf(p1 * 0.5 + p2 * 0.45 + p3 * 0.35, np.full(n, 3200.0) + 600 * np.sin(2 * np.pi * 12 * t), q=2.0, mode="lp")
        beam_r = np.roll(beam_l, int(0.006 * SR))
        jet_l = butter_filt(white_noise(n, rng), [1200, 6800], "band", 2) * 0.45
        jet_r = butter_filt(white_noise(n, rng), [1200, 6800], "band", 2) * 0.45
    elif style == "deathwave":
        # Razor crimson ring-modulated alien laser torrent
        rm = np.sin(2 * np.pi * 72.0 * t)
        p1 = signal.sawtooth(2 * np.pi * 380.0 * t)
        p2 = signal.sawtooth(2 * np.pi * 572.0 * t)
        beam_l = time_varying_svf((p1 + p2 * 0.8) * (0.55 + 0.45 * rm), np.full(n, 3600.0), q=1.8, mode="lp")
        beam_r = np.roll(beam_l, int(0.005 * SR))
        jet_l = butter_filt(pink_noise(n, rng), [800, 5800], "band", 2) * 0.55
        jet_r = butter_filt(pink_noise(n, rng), [800, 5800], "band", 2) * 0.55
    elif style == "galick":
        # Aggressive brassy overdriven Final Flash / Galick plasma roar + lightning arcs
        p1 = signal.sawtooth(2 * np.pi * (165.0 + 18 * np.sin(2 * np.pi * 9 * t)) * t)
        p2 = signal.sawtooth(2 * np.pi * (248.0 - 15 * np.sin(2 * np.pi * 11 * t)) * t)
        beam_l = time_varying_svf(p1 * 0.65 + p2 * 0.55, np.full(n, 2900.0), q=1.7, mode="lp")
        beam_r = np.roll(beam_l, int(0.008 * SR))
        jet_l = butter_filt(pink_noise(n, rng), [320, 4200], "band", 2) * 0.72
        jet_r = butter_filt(pink_noise(n, rng), [320, 4200], "band", 2) * 0.72
        for k in range(4):
            off = int((0.12 + k * 0.22) * SR)
            zn = min(n - off, int(0.045 * SR))
            if zn > 0:
                zap = butter_filt(white_noise(zn, rng), [2800, 8600], "band", 3) * env_ad(zn, 0.001, 3.0) * 0.55
                if k % 2 == 0:
                    jet_l[off : off + zn] += zap
                else:
                    jet_r[off : off + zn] += zap
    else:
        # Goku's roaring azure Kamehameha jet-plasma torrent!
        p1 = signal.sawtooth(2 * np.pi * (195.0 + 14 * np.sin(2 * np.pi * 7.5 * t)) * t)
        p2 = signal.sawtooth(2 * np.pi * (293.0 + 19 * np.cos(2 * np.pi * 8.5 * t)) * t)
        beam_l = time_varying_svf(p1 * 0.6 + p2 * 0.55, np.full(n, 2600.0) + 500 * np.sin(2 * np.pi * 6 * t), q=1.5, mode="lp")
        beam_r = np.roll(beam_l, int(0.009 * SR))
        jet_l = butter_filt(pink_noise(n, rng), [240, 3800], "band", 2) * 0.78
        jet_r = butter_filt(pink_noise(n, rng), [240, 3800], "band", 2) * 0.78

    left = boom * 1.15 + (beam_l * 0.85 + jet_l * 0.95) * sust_env
    right = boom * 1.15 + (beam_r * 0.85 + jet_r * 0.95) * sust_env
    return canyon_slapback(tape_sat(np.stack([left, right], axis=1), 1.85), (48, 118), (0.24, 0.12))


def synth_beam_clash_lock(seed=70):
    rng = np.random.default_rng(seed)
    dur = 0.66
    t = t_vec(dur)
    n = len(t)
    # Colossal dual-beam magnetic phase-collision shockwave + screeching lock!
    boom = tape_sat(pitch_sweep_osc(t, 155.0, 26.0, "sine"), 3.0) * env_ad(n, 0.003, 1.8)
    screech = (
        signal.sawtooth(2 * np.pi * np.cumsum(np.geomspace(1850.0, 620.0, n)) / SR)
        + signal.sawtooth(2 * np.pi * np.cumsum(np.geomspace(1920.0, 665.0, n)) / SR)
    )
    screech = time_varying_svf(screech, np.geomspace(3400.0, 1100.0, n), q=2.5, mode="bp") * env_ad(n, 0.008, 1.7)
    roar_l = butter_filt(pink_noise(n, rng), [220, 4800], "band", 2) * env_ad(n, 0.005, 1.6)
    roar_r = butter_filt(pink_noise(n, rng), [220, 4800], "band", 2) * env_ad(n, 0.005, 1.6)
    st = np.stack([boom * 1.2 + screech * 0.85 + roar_l * 0.9, boom * 1.2 + np.roll(screech, 200) * 0.85 + roar_r * 0.9], axis=1)
    return canyon_slapback(tape_sat(st, 1.9), (45, 110), (0.25, 0.12))


def synth_beam_clash_loop(seed=71):
    rng = np.random.default_rng(seed)
    dur = 2.46
    t = t_vec(dur)
    n = len(t)
    # Opposing detuned plasma torrents grinding against each other in stereo
    b1 = signal.sawtooth(2 * np.pi * (112.0 + 9 * np.sin(2 * np.pi * 2.5 * t)) * t)
    b2 = signal.sawtooth(2 * np.pi * (121.0 + 11 * np.cos(2 * np.pi * 3.0 * t)) * t)
    grind_l = time_varying_svf(b1 * 0.7 + b2 * 0.4 + pink_noise(n, rng) * 0.75, 920 + 360 * np.sin(2 * np.pi * 2.0 * t), q=2.0, mode="bp")
    grind_r = time_varying_svf(b2 * 0.7 + b1 * 0.4 + pink_noise(n, rng) * 0.75, 960 + 360 * np.cos(2 * np.pi * 2.0 * t), q=2.0, mode="bp")
    sub = np.sin(2 * np.pi * 56.0 * t) * (0.75 + 0.25 * np.sin(2 * np.pi * 12.0 * t))
    st = tape_sat(np.stack([grind_l * 0.95 + sub * 0.65, grind_r * 0.95 + sub * 0.65], axis=1), 1.85)
    return seamless_loop_wrap(st, 0.06)


def synth_beam_clash_mash(seed=72):
    rng = np.random.default_rng(seed)
    dur = 0.14
    t = t_vec(dur)
    n = len(t)
    pulse = tape_sat(pitch_sweep_osc(t, 280.0, 560.0, "tri"), 1.8) * env_ad(n, 0.003, 2.5)
    thump = pitch_sweep_osc(t, 160.0, 62.0, "sine") * env_ad(n, 0.002, 3.0)
    spark = butter_filt(white_noise(n, rng), [2200, 6800], "band", 2) * env_ad(n, 0.002, 4.0)
    return tape_sat(pulse * 0.75 + thump * 0.85 + spark * 0.45, 1.6)


def synth_beam_clash_surge(seed=73):
    rng = np.random.default_rng(seed)
    dur = 0.46
    t = t_vec(dur)
    n = len(t)
    turb = time_varying_svf(pitch_sweep_osc(t, 180.0, 780.0, "saw"), np.geomspace(480.0, 3600.0, n), q=2.4, mode="bp") * env_ad(n, 0.012, 1.8)
    boom = tape_sat(pitch_sweep_osc(t, 150.0, 42.0, "sine"), 2.5) * env_ad(n, 0.004, 2.2)
    roar = butter_filt(pink_noise(n, rng), [350, 3800], "band", 2) * env_ad(n, 0.01, 1.8)
    return stereo_widen(tape_sat(turb * 1.0 + boom * 1.05 + roar * 0.85, 1.75), delay_ms=7.0)


def synth_explosion(cataclysm=False, seed=74):
    rng = np.random.default_rng(seed)
    dur = 1.60 if cataclysm else 1.12
    t = t_vec(dur)
    n = len(t)
    # 1. Blinding ignition crack transient
    crack = butter_filt(white_noise(n, rng), [1400, 7800], "band", 2) * env_ad(n, 0.0015, 5.0)
    # 2. Earth-shattering waveshaped sub-bass shockwave
    sub = tape_sat(pitch_sweep_osc(t, 128.0 if cataclysm else 118.0, 22.0, "sine"), 3.0) * env_ad(n, 0.004, 1.55 if cataclysm else 1.75)
    # 3. Massive roaring fire & shockwave rumble
    f_l = np.geomspace(2800.0 if cataclysm else 2200.0, 120.0, n)
    f_r = np.geomspace(2650.0 if cataclysm else 2100.0, 115.0, n)
    roar_l = time_varying_svf(pink_noise(n, rng), f_l, q=1.0, mode="lp") * env_ad(n, 0.008, 1.45 if cataclysm else 1.65)
    roar_r = time_varying_svf(pink_noise(n, rng), f_r, q=1.0, mode="lp") * env_ad(n, 0.008, 1.45 if cataclysm else 1.65)
    st = np.stack([crack * 0.9 + sub * 1.25 + roar_l * 1.1, crack * 0.9 + sub * 1.25 + roar_r * 1.1], axis=1)
    if cataclysm:
        # Secondary pressure detonation 135ms later for multi-stage nuclear Ki blast feel!
        off = int(0.135 * SR)
        st[off:] += st[:-off] * 0.48
    return canyon_slapback(tape_sat(st, 1.85), (65, 155, 280), (0.30, 0.17, 0.09))


# ---------------------------------------------------------------------------
# 5. Destruction, Zone Ambience, Scouter/Capsule UI & K.O. Finish
# ---------------------------------------------------------------------------
def synth_rock_chip(seed=80):
    rng = np.random.default_rng(seed)
    dur = 0.24
    t = t_vec(dur)
    n = len(t)
    # Dry sandstone crack + tumbling gravel chips
    hit = butter_filt(white_noise(n, rng), [750, 3200], "band", 2) * env_ad(n, 0.0015, 5.2)
    thud = pitch_sweep_osc(t, 240.0, 78.0, "sine") * env_ad(n, 0.002, 3.6)
    out = hit * 0.95 + thud * 0.65
    for k in range(4):
        off = int((0.032 + k * 0.038 + rng.uniform(0, 0.01)) * SR)
        zn = min(n - off, int(0.035 * SR))
        if zn > 0:
            out[off : off + zn] += butter_filt(white_noise(zn, rng), [1100 + k * 240, 4200], "band", 2) * env_ad(zn, 0.002, 4.0) * (0.35 - k * 0.05)
    return tape_sat(out, 1.55)


def synth_rock_shatter(seed=81):
    rng = np.random.default_rng(seed)
    dur = 1.10
    t = t_vec(dur)
    n = len(t)
    # Tectonic fracture + booming collapse + 8 cascading stereo boulders!
    crack = butter_filt(white_noise(n, rng), [600, 3800], "band", 2) * env_ad(n, 0.002, 3.8)
    boom = tape_sat(pitch_sweep_osc(t, 115.0, 26.0, "sine"), 2.7) * env_ad(n, 0.004, 1.8)
    rumble_l = butter_filt(pink_noise(n, rng), [80, 950], "band", 2) * env_ad(n, 0.012, 1.65)
    rumble_r = butter_filt(pink_noise(n, rng), [80, 950], "band", 2) * env_ad(n, 0.012, 1.65)
    debris = np.zeros((n, 2))
    for k in range(9):
        off = int((0.04 + k * 0.088 + rng.uniform(0, 0.035)) * SR)
        zn = min(n - off, int(0.11 * SR))
        if zn > 0:
            tk = np.arange(zn) / SR
            boulder = (
                butter_filt(white_noise(zn, rng), [480 + k * 140, 2600 + k * 120], "band", 2) * env_ad(zn, 0.003, 3.2)
                + np.sin(2 * np.pi * (150 + k * 18) * tk) * np.exp(-tk * 38) * 0.4
            )
            pan = rng.uniform(0.1, 0.9)
            amp = max(0.18, 0.62 - k * 0.045)
            debris[off : off + zn, 0] += boulder * (1.0 - pan) * amp
            debris[off : off + zn, 1] += boulder * pan * amp
    st = np.stack([crack * 0.85 + boom * 1.15 + rumble_l * 0.9, crack * 0.85 + boom * 1.15 + rumble_r * 0.9], axis=1) + debris
    return canyon_slapback(tape_sat(st, 1.75), (52, 128), (0.25, 0.12))


def synth_ground_bounce(seed=82):
    rng = np.random.default_rng(seed)
    dur = 0.62
    t = t_vec(dur)
    n = len(t)
    slam = tape_sat(pitch_sweep_osc(t, 125.0, 27.0, "sine"), 2.9) * env_ad(n, 0.002, 1.95)
    crater = time_varying_svf(pink_noise(n, rng), np.geomspace(1900.0, 180.0, n), q=1.2, mode="lp") * env_ad(n, 0.003, 1.85)
    debris = synth_rock_chip(seed + 3)
    out = slam * 1.2 + crater * 0.95
    out[: len(debris)] += debris * 0.72
    return canyon_slapback(stereo_widen(tape_sat(out, 1.85), delay_ms=6.5), (40, 95), (0.22, 0.11))


def synth_zone_wasteland_ambience(seed=83):
    rng = np.random.default_rng(seed)
    dur = 8.10
    t = t_vec(dur)
    n = len(t)
    # Desert canyon wind whistling softly across sandstone arches
    f_l = 290.0 + 135.0 * np.sin(2 * np.pi * 0.25 * t) + 45.0 * np.sin(2 * np.pi * 0.625 * t)
    f_r = 320.0 + 145.0 * np.sin(2 * np.pi * 0.25 * t + 1.8) + 40.0 * np.cos(2 * np.pi * 0.5 * t)
    w_l = time_varying_svf(pink_noise(n, rng), f_l, q=2.2, mode="bp") * 0.65 + butter_filt(brown_noise(n, rng), 140, "low", 2) * 0.35
    w_r = time_varying_svf(pink_noise(n, rng), f_r, q=2.2, mode="bp") * 0.65 + butter_filt(brown_noise(n, rng), 140, "low", 2) * 0.35
    # Subtle whistling canyon resonance
    wh_l = time_varying_svf(pink_noise(n, rng), 680.0 + 95.0 * np.sin(2 * np.pi * 0.375 * t), q=5.5, mode="bp") * 0.18
    wh_r = time_varying_svf(pink_noise(n, rng), 710.0 + 95.0 * np.cos(2 * np.pi * 0.375 * t), q=5.5, mode="bp") * 0.18
    return seamless_loop_wrap(np.stack([w_l + wh_l, w_r + wh_r], axis=1), 0.10)


def synth_zone_namek_ambience(seed=84):
    rng = np.random.default_rng(seed)
    dur = 8.10
    t = t_vec(dur)
    n = len(t)
    # Alien emerald ocean surf + ethereal dual-sun crystalline sky pad
    surf_env_l = 0.52 + 0.48 * np.sin(2 * np.pi * 0.25 * t)
    surf_env_r = 0.52 + 0.48 * np.sin(2 * np.pi * 0.25 * t + 1.2)
    surf_l = butter_filt(pink_noise(n, rng), [140, 1450], "band", 2) * surf_env_l * 0.75
    surf_r = butter_filt(pink_noise(n, rng), [140, 1450], "band", 2) * surf_env_r * 0.75
    # Ethereal Namek sky shimmer (F minor / mysterious fifths)
    pad = (
        0.16 * np.sin(2 * np.pi * 174.61 * t)
        + 0.14 * np.sin(2 * np.pi * 261.63 * t)
        + 0.10 * np.sin(2 * np.pi * 311.13 * t)
        + 0.08 * np.sin(2 * np.pi * 523.25 * t)
    ) * (0.65 + 0.35 * np.sin(2 * np.pi * 0.375 * t))
    return seamless_loop_wrap(np.stack([surf_l + pad * 0.35, surf_r + np.roll(pad, 350) * 0.35], axis=1), 0.10)


def synth_ui_hover(seed=85):
    dur = 0.055
    t = t_vec(dur)
    n = len(t)
    # Crisp Scouter/Capsule micro-tick
    sig = (0.65 * np.sin(2 * np.pi * 1480 * t) + 0.35 * np.sin(2 * np.pi * 2960 * t)) * env_ad(n, 0.002, 2.8)
    return sig


def synth_ui_confirm(seed=86):
    dur = 0.16
    t = t_vec(dur)
    n = len(t)
    # Crisp metallic DBZ arena confirm lock (2-note upward fifth + chime)
    mid = int(0.045 * SR)
    sig = np.zeros(n)
    sig[:mid] = (np.sin(2 * np.pi * 587.33 * t[:mid]) + 0.4 * np.sin(2 * np.pi * 1174.66 * t[:mid])) * env_ad(mid, 0.002, 1.5)
    t2 = np.arange(n - mid) / SR
    sig[mid:] += (np.sin(2 * np.pi * 880.0 * t2) + 0.45 * np.sin(2 * np.pi * 1760.0 * t2) + 0.25 * np.sin(2 * np.pi * 2640.0 * t2)) * env_ad(len(t2), 0.002, 2.0)
    return stereo_widen(sig, delay_ms=4.0)


def synth_ui_back(seed=87):
    dur = 0.12
    t = t_vec(dur)
    n = len(t)
    return (pitch_sweep_osc(t, 660.0, 310.0, "tri") * 0.75 + pitch_sweep_osc(t, 990.0, 465.0, "sine") * 0.35) * env_ad(n, 0.002, 2.2)


def synth_ui_scouter_lock(seed=88):
    """Authentic DBZ Scouter target-acquire electronic triple-chirp!"""
    dur = 0.20
    n = int(round(dur * SR))
    sig = np.zeros(n)
    notes = [(0.0, 1680.0, 0.042), (0.048, 2240.0, 0.042), (0.096, 2980.0, 0.095)]
    for off_s, hz, d_s in notes:
        o = int(off_s * SR)
        ln = min(n - o, int(d_s * SR))
        tk = np.arange(ln) / SR
        sig[o : o + ln] += (0.7 * np.sin(2 * np.pi * hz * tk) + 0.3 * signal.sawtooth(2 * np.pi * hz * tk)) * env_ad(ln, 0.002, 2.0)
    return stereo_widen(butter_filt(sig, 5800, "low", 2), delay_ms=3.5)


def synth_ui_capsule_upgrade(seed=89):
    dur = 0.40
    n = int(round(dur * SR))
    sig = np.zeros(n)
    arp = [587.33, 739.99, 880.0, 1174.66]
    for i, hz in enumerate(arp):
        o = int(i * 0.055 * SR)
        ln = n - o
        tk = np.arange(ln) / SR
        sig[o:] += (0.55 * np.sin(2 * np.pi * hz * tk) + 0.35 * np.sin(2 * np.pi * hz * 2 * tk)) * np.exp(-tk * 8.5) * env_ad(ln, 0.003, 1.2)
    return stereo_widen(sig, delay_ms=6.0)


def synth_ui_awaken_ready(seed=90):
    dur = 0.38
    t = t_vec(dur)
    n = len(t)
    sig = (
        0.5 * np.sin(2 * np.pi * 880.0 * t) * np.exp(-t * 6.5)
        + 0.45 * np.sin(2 * np.pi * 1318.5 * t) * np.exp(-t * 7.5)
        + 0.35 * np.sin(2 * np.pi * 1760.0 * t) * np.exp(-t * 9.0)
    ) * (0.75 + 0.25 * np.sin(2 * np.pi * 24.0 * t))
    return stereo_widen(sig * env_ad(n, 0.006, 1.4), delay_ms=7.0)


def synth_ko_finish_impact(seed=91):
    """Dramatic slow-motion anime K.O. final-blow reverberant gong-boom + sub-drop!"""
    rng = np.random.default_rng(seed)
    dur = 1.35
    t = t_vec(dur)
    n = len(t)
    crack = butter_filt(white_noise(n, rng), [1200, 6800], "band", 2) * env_ad(n, 0.0015, 4.5)
    sub = tape_sat(pitch_sweep_osc(t, 132.0, 24.0, "sine"), 3.0) * env_ad(n, 0.004, 1.4)
    gong = (
        0.50 * np.sin(2 * np.pi * 110.0 * t) * np.exp(-t * 2.1)
        + 0.40 * np.sin(2 * np.pi * 165.0 * t) * np.exp(-t * 2.6)
        + 0.35 * np.sin(2 * np.pi * 293.66 * t) * np.exp(-t * 3.1)
        + 0.25 * np.sin(2 * np.pi * 466.16 * t) * np.exp(-t * 4.2)
    )
    air_l = time_varying_svf(pink_noise(n, rng), np.geomspace(2200.0, 140.0, n), q=1.1, mode="lp") * env_ad(n, 0.008, 1.5)
    air_r = time_varying_svf(pink_noise(n, rng), np.geomspace(2100.0, 130.0, n), q=1.1, mode="lp") * env_ad(n, 0.008, 1.5)
    st = np.stack([crack * 0.9 + sub * 1.2 + gong * 0.75 + air_l * 0.85, crack * 0.9 + sub * 1.2 + np.roll(gong, 320) * 0.75 + air_r * 0.85], axis=1)
    return canyon_slapback(tape_sat(st, 1.85), (75, 175, 310), (0.32, 0.19, 0.10))


# ---------------------------------------------------------------------------
# 6. Round-Robin Multi-Layer Variants & BT3 / Sparking! ZERO New Mechanics
# ---------------------------------------------------------------------------
def synth_melee_jab_rr(variant=1, seed=101):
    """3-layer round-robin jab: sharp whip-crack + mid martial punch + 48Hz waveshaped sub-drop."""
    rng = np.random.default_rng(seed + variant * 13)
    dur = 0.16 + variant * 0.012
    t = t_vec(dur)
    n = len(t)
    pitch_top = 460.0 + variant * 32.0
    crack_hi = 6400.0 + variant * 550.0
    crack = butter_filt(white_noise(n, rng), [2000.0 + variant * 180.0, crack_hi], "band", 3) * env_ad(n, 0.001, 6.8)
    bone = (
        0.55 * np.sin(2 * np.pi * (650 + variant * 48) * t) * np.exp(-t * 145)
        + 0.42 * np.sin(2 * np.pi * (1340 + variant * 95) * t) * np.exp(-t * 200)
        + 0.30 * np.sin(2 * np.pi * (2480 + variant * 140) * t) * np.exp(-t * 265)
    )
    mid_punch = tape_sat(pitch_sweep_osc(t, pitch_top, 78.0 - variant * 4.0, "sine"), 2.9, 0.10) * env_ad(n, 0.0014, 3.3)
    sub48 = tape_sat(pitch_sweep_osc(t, 92.0 + variant * 5.0, 48.0, "sine"), 2.6, 0.08) * env_ad(n, 0.002, 2.7)
    air = butter_filt(pink_noise(n, rng), [320, 1550], "band", 2) * env_ad(n, 0.0025, 3.6)
    mix = crack * 1.0 + bone * 0.52 + mid_punch * 1.2 + sub48 * 0.92 + air * 0.48
    return canyon_slapback(tape_sat(mix, 1.95, 0.06), (24 + variant * 2, 58 + variant * 4), (0.14, 0.06))


def synth_melee_heavy_rr(variant=1, seed=111):
    """3-layer round-robin heavy smash: double transient crack + chest punch + 48->28Hz waveshaped sub-drop."""
    rng = np.random.default_rng(seed + variant * 19)
    dur = 0.50 + variant * 0.03
    t = t_vec(dur)
    n = len(t)
    crack = butter_filt(white_noise(n, rng), [1900 + variant * 180, 7400 + variant * 320], "band", 3) * env_ad(n, 0.0012, 6.2)
    crack2 = np.roll(crack, int((0.012 + variant * 0.002) * SR)) * 0.74
    mid_punch = tape_sat(pitch_sweep_osc(t, 580.0 + variant * 42.0, 62.0, "sine"), 3.0, 0.14) * env_ad(n, 0.0015, 2.9)
    sub48 = tape_sat(pitch_sweep_osc(t, 114.0 + variant * 6.0, 48.0 * (0.62 + 0.03 * variant), "sine"), 2.8, 0.10) * env_ad(n, 0.0025, 1.85)
    f_tear = np.geomspace(3000.0 + variant * 220.0, 175.0, n)
    tear_l = time_varying_svf(pink_noise(n, rng), f_tear, q=1.55, mode="lp") * env_ad(n, 0.004, 1.85)
    tear_r = time_varying_svf(pink_noise(n, rng), f_tear * 1.045, q=1.55, mode="lp") * env_ad(n, 0.004, 1.85)
    core = tape_sat(crack * 0.95 + crack2 + mid_punch * 1.25 + sub48 * 1.20, 2.1, 0.08)
    st = np.stack([core + tear_l * 0.68, core + tear_r * 0.68], axis=1)
    return canyon_slapback(st, (40 + variant * 3, 94 + variant * 5, 165), (0.26, 0.14, 0.07))


def synth_ki_blast_fire_rr(variant=1, seed=121):
    """3-layer round-robin Ki blast mortar pop + plasma whistle + 48Hz sub-thump."""
    rng = np.random.default_rng(seed + variant * 17)
    dur = 0.20 + variant * 0.012
    t = t_vec(dur)
    n = len(t)
    crack = butter_filt(white_noise(n, rng), [2200 + variant * 200, 6800], "band", 3) * env_ad(n, 0.0015, 4.2)
    pop_mid = tape_sat(pitch_sweep_osc(t, 235.0 + variant * 22.0, 62.0, "sine"), 2.5) * env_ad(n, 0.002, 3.1)
    sub48 = tape_sat(pitch_sweep_osc(t, 96.0, 48.0, "sine"), 2.3) * env_ad(n, 0.002, 2.8)
    whistle = time_varying_svf(
        pitch_sweep_osc(t, 1080.0 + variant * 110.0, 230.0 + variant * 18.0, "saw"),
        np.geomspace(2150.0 + variant * 180.0, 480.0, n),
        q=2.45,
        mode="bp",
    ) * env_ad(n, 0.003, 2.2)
    return tape_sat(crack * 0.62 + pop_mid * 0.95 + sub48 * 0.72 + whistle * 1.08, 1.8)


def synth_explosion_large_rr(variant=1, seed=131):
    """3-layer round-robin anime Ki explosion: crack + concussion punch + waveshaped 48->22Hz sub-drop."""
    rng = np.random.default_rng(seed + variant * 23)
    dur = 1.04 + variant * 0.06
    t = t_vec(dur)
    n = len(t)
    crack = butter_filt(white_noise(n, rng), [1350 + variant * 160, 7800], "band", 2) * env_ad(n, 0.0015, 4.8)
    mid_punch = tape_sat(pitch_sweep_osc(t, 260.0 + variant * 24.0, 54.0, "sine"), 2.7) * env_ad(n, 0.002, 2.5)
    sub48 = tape_sat(pitch_sweep_osc(t, 118.0 + variant * 5.0, 23.0, "sine"), 3.0, 0.08) * env_ad(n, 0.0035, 1.72)
    f_l = np.geomspace(2150.0 + variant * 180.0, 118.0, n)
    f_r = np.geomspace(2050.0 + variant * 180.0, 112.0, n)
    roar_l = time_varying_svf(pink_noise(n, rng), f_l, q=1.05, mode="lp") * env_ad(n, 0.007, 1.65)
    roar_r = time_varying_svf(pink_noise(n, rng), f_r, q=1.05, mode="lp") * env_ad(n, 0.007, 1.65)
    st = np.stack(
        [crack * 0.92 + mid_punch * 0.78 + sub48 * 1.25 + roar_l * 1.08, crack * 0.92 + mid_punch * 0.78 + sub48 * 1.25 + roar_r * 1.08],
        axis=1,
    )
    return canyon_slapback(tape_sat(st, 1.85), (60 + variant * 6, 148 + variant * 8, 268), (0.28, 0.16, 0.08))


def synth_melee_clash_hit(variant=1, seed=141):
    """High-speed Dragon Rush fist-clash shock-crack + metallic forearm parry + 48Hz sub-drop."""
    rng = np.random.default_rng(seed + variant * 11)
    dur = 0.175 + variant * 0.01
    t = t_vec(dur)
    n = len(t)
    crack = butter_filt(white_noise(n, rng), [2400 + variant * 220, 8600], "band", 3) * env_ad(n, 0.001, 5.8)
    parry = (
        0.52 * np.sin(2 * np.pi * (1420 + variant * 130) * t) * np.exp(-t * 36)
        + 0.44 * np.sin(2 * np.pi * (2240 + variant * 180) * t) * np.exp(-t * 44)
        + 0.26 * np.sin(2 * np.pi * (3680 + variant * 240) * t) * np.exp(-t * 58)
    )
    mid_punch = tape_sat(pitch_sweep_osc(t, 520.0 + variant * 38.0, 68.0, "sine"), 2.9, 0.12) * env_ad(n, 0.0012, 3.0)
    sub48 = tape_sat(pitch_sweep_osc(t, 108.0, 48.0, "sine"), 2.8) * env_ad(n, 0.002, 2.5)
    mix = crack * 1.05 + parry * 0.72 + mid_punch * 1.15 + sub48 * 0.95
    return stereo_widen(tape_sat(mix, 1.95, 0.08), delay_ms=4.5)


def synth_dragon_pursuit_launch(seed=150):
    """High-speed Dragon Homing Pursuit torpedo burst + lock-on chirp + Mach air-rip."""
    rng = np.random.default_rng(seed)
    dur = 0.36
    t = t_vec(dur)
    n = len(t)
    chirp = pitch_sweep_osc(t, 920.0, 2950.0, "tri") * np.exp(-t * 32) * 0.58
    boom = tape_sat(pitch_sweep_osc(t, 168.0, 38.0, "sine"), 2.7) * env_ad(n, 0.002, 2.4)
    crack = butter_filt(white_noise(n, rng), [1900, 7400], "band", 3) * env_ad(n, 0.0015, 5.2)
    f_jet = np.geomspace(380.0, 3600.0, n)
    jet_l = time_varying_svf(pink_noise(n, rng), f_jet, q=2.0, mode="bp") * env_ad(n, 0.01, 1.8)
    jet_r = time_varying_svf(pink_noise(n, rng), f_jet * 1.08, q=2.0, mode="bp") * env_ad(n, 0.01, 1.8)
    core = chirp + boom * 1.12 + crack * 0.76
    return canyon_slapback(tape_sat(np.stack([core + jet_l * 0.95, core + jet_r * 0.95], axis=1), 1.8), (38, 88), (0.20, 0.09))


def synth_melee_clash_lock(seed=151):
    """Colossal twin-fist Dragon Rush Clash shockwave dome lock-in."""
    rng = np.random.default_rng(seed)
    dur = 0.58
    t = t_vec(dur)
    n = len(t)
    boom = tape_sat(pitch_sweep_osc(t, 152.0, 28.0, "sine"), 3.0) * env_ad(n, 0.0025, 1.9)
    crack = butter_filt(white_noise(n, rng), [1800, 8200], "band", 3) * env_ad(n, 0.0012, 5.0)
    ring = (
        0.52 * np.sin(2 * np.pi * 1240.0 * t) * np.exp(-t * 14)
        + 0.44 * np.sin(2 * np.pi * 1980.0 * t) * np.exp(-t * 18)
        + 0.34 * np.sin(2 * np.pi * 3160.0 * t) * np.exp(-t * 24)
    )
    grind = time_varying_svf(
        pitch_sweep_osc(t, 1280.0, 420.0, "saw") + pink_noise(n, rng) * 0.7,
        np.geomspace(3100.0, 760.0, n),
        q=2.4,
        mode="bp",
    ) * env_ad(n, 0.006, 1.75)
    st = stereo_widen(boom * 1.22 + crack * 0.92 + ring * 0.72 + grind * 0.88, delay_ms=6.0)
    return canyon_slapback(tape_sat(st, 1.9), (42, 98), (0.24, 0.11))


def synth_melee_clash_loop(seed=152):
    """Seamless cyclic stereo Dragon Rush flurry loop (rapid 14Hz shock-punches + pressure gale)."""
    rng = np.random.default_rng(seed)
    dur = 2.26
    t = t_vec(dur)
    n = len(t)
    # 30 exact flurry pulses in 2.20s (~13.6 Hz alternating left/right fist shock-cracks)
    rate = 13.63636
    ph = (t * rate) % 1.0
    pulse_l = np.exp(-((ph - 0.12) / 0.08) ** 2)
    pulse_r = np.exp(-((ph - 0.62) / 0.08) ** 2)
    crack_l = butter_filt(white_noise(n, rng), [1600, 6800], "band", 2) * pulse_l * 0.75
    crack_r = butter_filt(white_noise(n, rng), [1600, 6800], "band", 2) * pulse_r * 0.75
    thump = np.sin(2 * np.pi * 64.0 * t) * (0.45 + 0.55 * (pulse_l + pulse_r))
    gale_l = time_varying_svf(pink_noise(n, rng), 780.0 + 320.0 * np.sin(2 * np.pi * 2.2727 * t), q=1.7, mode="bp")
    gale_r = time_varying_svf(pink_noise(n, rng), 820.0 + 320.0 * np.cos(2 * np.pi * 2.2727 * t), q=1.7, mode="bp")
    st = np.stack([crack_l + thump * 0.72 + gale_l * 0.88, crack_r + thump * 0.72 + gale_r * 0.88], axis=1)
    return seamless_loop_wrap(tape_sat(st, 1.75), 0.06)


def synth_melee_clash_cataclysm(seed=153):
    """Victorious Melee Clash shock-break detonation + double whip-crack + 48->22Hz sub-drop."""
    rng = np.random.default_rng(seed)
    dur = 1.38
    t = t_vec(dur)
    n = len(t)
    crack = butter_filt(white_noise(n, rng), [1500, 8200], "band", 2) * env_ad(n, 0.0012, 4.8)
    crack2 = np.roll(crack, int(0.024 * SR)) * 0.78
    sub = tape_sat(pitch_sweep_osc(t, 142.0, 22.0, "sine"), 3.1) * env_ad(n, 0.003, 1.5)
    gong = (
        0.48 * np.sin(2 * np.pi * 245.0 * t) * np.exp(-t * 5.2)
        + 0.36 * np.sin(2 * np.pi * 490.0 * t) * np.exp(-t * 7.4)
        + 0.28 * np.sin(2 * np.pi * 1120.0 * t) * np.exp(-t * 11.5)
    )
    roar_l = time_varying_svf(pink_noise(n, rng), np.geomspace(3200.0, 140.0, n), q=1.1, mode="lp") * env_ad(n, 0.006, 1.55)
    roar_r = time_varying_svf(pink_noise(n, rng), np.geomspace(3000.0, 130.0, n), q=1.1, mode="lp") * env_ad(n, 0.006, 1.55)
    core = crack * 0.95 + crack2 + sub * 1.25 + gong * 0.62
    st = np.stack([core + roar_l * 1.05, core + roar_r * 1.05], axis=1)
    return canyon_slapback(tape_sat(st, 1.9), (58, 138, 245), (0.30, 0.17, 0.09))


def synth_sonic_sway_whoosh(seed=154):
    """Crisp Ultra-Instinct / BT3 Sonic Sway slip-weave whoosh + phase shimmer."""
    rng = np.random.default_rng(seed)
    dur = 0.24
    t = t_vec(dur)
    n = len(t)
    # Inverted crest air-slip + silky resonant shimmer
    f_arr = np.concatenate([np.geomspace(420.0, 2650.0, n // 2), np.geomspace(2650.0, 580.0, n - n // 2)])
    slip = time_varying_svf(pink_noise(n, rng), f_arr, q=3.4, mode="bp") * env_adsr(n, 0.025, 0.035, dur - 0.06, 1.9)
    shimmer = (
        0.42 * np.sin(2 * np.pi * np.cumsum(np.geomspace(1100.0, 2450.0, n)) / SR)
        + 0.26 * np.sin(2 * np.pi * np.cumsum(np.geomspace(1650.0, 3675.0, n)) / SR)
    ) * env_ad(n, 0.012, 2.4)
    snap = butter_filt(white_noise(n, rng), [2200, 6400], "band", 3) * env_ad(n, 0.002, 5.0) * 0.45
    return stereo_widen(tape_sat(slip * 1.2 + shimmer * 0.58 + snap, 1.5), delay_ms=5.5)


def synth_ki_reflect_ping(seed=155):
    """Iconic anime backhand Ki deflection: bright steel-crystal ping + upward Doppler ricochet."""
    rng = np.random.default_rng(seed)
    dur = 0.30
    t = t_vec(dur)
    n = len(t)
    ping = (
        0.58 * np.sin(2 * np.pi * 2460.0 * t) * np.exp(-t * 20)
        + 0.46 * np.sin(2 * np.pi * 3690.0 * t) * np.exp(-t * 26)
        + 0.32 * np.sin(2 * np.pi * 5520.0 * t) * np.exp(-t * 34)
    )
    slap = butter_filt(white_noise(n, rng), [2200, 7400], "band", 3) * env_ad(n, 0.001, 5.8)
    ricochet = pitch_sweep_osc(t, 1250.0, 3400.0, "sine") * env_adsr(n, 0.012, 0.03, dur - 0.042, 2.3)
    thump = pitch_sweep_osc(t, 220.0, 72.0, "sine") * env_ad(n, 0.002, 3.6)
    return stereo_widen(tape_sat(ping * 1.15 + slap * 0.65 + ricochet * 0.68 + thump * 0.55, 1.55), delay_ms=4.8)


def synth_grab_lock(seed=156):
    """Tactile collar/wrist grapple lock: compressed leather clamp + dry click + low thud."""
    rng = np.random.default_rng(seed)
    dur = 0.165
    t = t_vec(dur)
    n = len(t)
    clamp = butter_filt(white_noise(n, rng), [950, 4200], "band", 3) * env_ad(n, 0.0012, 5.4)
    thud = tape_sat(pitch_sweep_osc(t, 225.0, 66.0, "sine"), 2.4) * env_ad(n, 0.0015, 3.5)
    click = (0.5 * np.sin(2 * np.pi * 1560 * t) + 0.4 * np.sin(2 * np.pi * 2480 * t)) * np.exp(-t * 58)
    cloth = butter_filt(pink_noise(n, rng), [360, 1450], "band", 2) * env_ad(n, 0.004, 3.2) * 0.65
    return tape_sat(clamp * 0.9 + thud * 1.1 + click * 0.55 + cloth, 1.7)


def synth_piccolo_arm_stretch(seed=157):
    """Organic Namekian Demon-Arm elastic whip-stretch + rising sinew tension + snap."""
    rng = np.random.default_rng(seed)
    dur = 0.30
    t = t_vec(dur)
    n = len(t)
    # Rising resonant rubber/sinew stretch tone
    wobble = 1.0 + 0.08 * np.sin(2 * np.pi * 32.0 * t)
    f_el = np.geomspace(165.0, 640.0, n) * wobble
    elastic = signal.sawtooth(2 * np.pi * np.cumsum(f_el) / SR, width=0.35)
    elastic = time_varying_svf(elastic, np.geomspace(380.0, 1950.0, n), q=3.2, mode="bp") * env_adsr(n, 0.015, 0.10, dur - 0.115, 1.8)
    whip = time_varying_svf(pink_noise(n, rng), np.geomspace(450.0, 2600.0, n), q=2.2, mode="bp") * env_ad(n, 0.018, 2.2)
    snap_off = int(0.16 * SR)
    snap = np.zeros(n)
    sn = n - snap_off
    if sn > 0:
        snap[snap_off:] = butter_filt(white_noise(sn, rng), [1800, 6200], "band", 3) * env_ad(sn, 0.0015, 4.8) * 0.85
    return stereo_widen(tape_sat(elastic * 1.15 + whip * 0.85 + snap, 1.65), delay_ms=5.0)


def synth_throw_launch(seed=158):
    """Spinning throw windup whoosh -> explosive cannonball heave + Mach air-tear."""
    rng = np.random.default_rng(seed)
    dur = 0.44
    t = t_vec(dur)
    n = len(t)
    # 0..110ms spin whoosh, 100ms..end launch boom
    spin_n = int(0.14 * SR)
    spin = np.zeros(n)
    spin[:spin_n] = time_varying_svf(pink_noise(spin_n, rng), np.geomspace(260.0, 1850.0, spin_n), q=2.2, mode="bp") * env_adsr(spin_n, 0.03, 0.05, 0.06, 1.5)
    lo = int(0.095 * SR)
    ln = n - lo
    tl = np.arange(ln) / SR
    boom = np.zeros(n)
    boom[lo:] = tape_sat(pitch_sweep_osc(tl, 175.0, 36.0, "sine"), 2.7) * env_ad(ln, 0.003, 2.1)
    crack = np.zeros(n)
    crack[lo:] = butter_filt(white_noise(ln, rng), [1700, 6800], "band", 3) * env_ad(ln, 0.0015, 4.5)
    tear = np.zeros(n)
    tear[lo:] = time_varying_svf(pink_noise(ln, rng), np.geomspace(2600.0, 280.0, ln), q=1.4, mode="bp") * env_ad(ln, 0.005, 1.8)
    mix = spin * 0.9 + boom * 1.2 + crack * 0.78 + tear * 0.92
    return canyon_slapback(stereo_widen(tape_sat(mix, 1.8), delay_ms=6.5), (38, 92), (0.22, 0.10))


def synth_revenge_counter_burst(seed=159):
    """Explosive defensive Revenge Counter Kiai shock-burst: 35ms vacuum pull -> radial blast."""
    rng = np.random.default_rng(seed)
    dur = 0.56
    t = t_vec(dur)
    n = len(t)
    # Brief 38ms pre-burst inhale pull
    pre_n = int(0.038 * SR)
    pre = np.zeros(n)
    pre[:pre_n] = time_varying_svf(pink_noise(pre_n, rng), np.geomspace(1800.0, 260.0, pre_n), q=2.5, mode="bp") * np.linspace(0.1, 1.0, pre_n) ** 1.6
    bo = int(0.036 * SR)
    bn = n - bo
    tb = np.arange(bn) / SR
    sub = np.zeros(n)
    sub[bo:] = tape_sat(pitch_sweep_osc(tb, 148.0, 30.0, "sine"), 3.0) * env_ad(bn, 0.002, 1.85)
    crack = np.zeros(n)
    crack[bo:] = butter_filt(white_noise(bn, rng), [1800, 8200], "band", 2) * env_ad(bn, 0.0012, 4.6)
    chord = np.zeros(n)
    for hz in [329.63, 493.88, 659.25, 987.77]:
        chord[bo:] += np.sin(2 * np.pi * hz * (1.0 + 0.08 * tb) * tb) * np.exp(-tb * 7.5) * 0.28
    gale_l = np.zeros(n)
    gale_r = np.zeros(n)
    gale_l[bo:] = time_varying_svf(pink_noise(bn, rng), np.geomspace(2800.0, 220.0, bn), q=1.3, mode="lp") * env_ad(bn, 0.004, 1.7)
    gale_r[bo:] = time_varying_svf(pink_noise(bn, rng), np.geomspace(2650.0, 210.0, bn), q=1.3, mode="lp") * env_ad(bn, 0.004, 1.7)
    core = pre * 0.72 + sub * 1.22 + crack * 0.90 + chord
    st = np.stack([core + gale_l * 0.95, core + gale_r * 0.95], axis=1)
    return canyon_slapback(tape_sat(st, 1.85), (44, 104), (0.24, 0.12))


def synth_terrain_skid_loop(seed=160):
    """Seamless stereo grinding sandstone/gravel furrow slide loop."""
    rng = np.random.default_rng(seed)
    dur = 2.26
    t = t_vec(dur)
    n = len(t)
    # Granular sliding scrape + low seismic earth vibration + tumbling pebble ticks
    f_l = 950.0 + 280.0 * np.sin(2 * np.pi * 1.8181 * t)
    f_r = 1040.0 + 280.0 * np.cos(2 * np.pi * 1.8181 * t)
    scrape_l = time_varying_svf(pink_noise(n, rng), f_l, q=1.4, mode="bp")
    scrape_r = time_varying_svf(pink_noise(n, rng), f_r, q=1.4, mode="bp")
    grit_l = butter_filt(white_noise(n, rng), [2000, 5600], "band", 2) * (0.28 + 0.16 * np.sin(2 * np.pi * 11.3636 * t))
    grit_r = butter_filt(white_noise(n, rng), [2000, 5600], "band", 2) * (0.28 + 0.16 * np.cos(2 * np.pi * 11.3636 * t))
    rumble = butter_filt(brown_noise(n, rng), 155.0, "low", 2) * 0.65
    st = np.stack([scrape_l * 0.92 + grit_l + rumble, scrape_r * 0.92 + grit_r + rumble], axis=1)
    for k in range(18):
        off = int(rng.uniform(0.06, dur - 0.12) * SR)
        pn = int(rng.uniform(0.015, 0.032) * SR)
        peb = butter_filt(white_noise(pn, rng), [1400, 4800], "band", 2) * env_ad(pn, 0.0015, 4.2) * 0.42
        st[off : off + pn, k % 2] += peb
    return seamless_loop_wrap(tape_sat(st, 1.45), 0.06)


def synth_terrain_skid(seed=161):
    """One-shot initial ground-skid trench impact + screeching dirt/rock furrow scrape."""
    rng = np.random.default_rng(seed)
    dur = 0.46
    t = t_vec(dur)
    n = len(t)
    thud = tape_sat(pitch_sweep_osc(t, 138.0, 36.0, "sine"), 2.4) * env_ad(n, 0.003, 2.5)
    scrape_l = time_varying_svf(pink_noise(n, rng), np.geomspace(1950.0, 420.0, n), q=1.5, mode="bp") * env_ad(n, 0.008, 1.7)
    scrape_r = time_varying_svf(pink_noise(n, rng), np.geomspace(1800.0, 390.0, n), q=1.5, mode="bp") * env_ad(n, 0.008, 1.7)
    gravel = synth_rock_chip(seed + 5)
    st = np.stack([thud * 1.05 + scrape_l * 0.95, thud * 1.05 + scrape_r * 0.95], axis=1)
    g_n = min(n, len(gravel))
    st[:g_n, 0] += gravel[:g_n] * 0.65
    st[:g_n, 1] += gravel[:g_n] * 0.65
    return canyon_slapback(tape_sat(st, 1.65), (32, 74), (0.18, 0.09))


def synth_wall_slam_crater(seed=162):
    """Violent cliff-face wall-slam crater impact + brittle stone fracture + falling shale."""
    rng = np.random.default_rng(seed)
    dur = 0.84
    t = t_vec(dur)
    n = len(t)
    crack = butter_filt(white_noise(n, rng), [950, 5400], "band", 2) * env_ad(n, 0.0015, 4.2)
    slam = tape_sat(pitch_sweep_osc(t, 136.0, 25.0, "sine"), 3.0) * env_ad(n, 0.002, 1.8)
    crunch_l = time_varying_svf(pink_noise(n, rng), np.geomspace(2200.0, 190.0, n), q=1.3, mode="lp") * env_ad(n, 0.004, 1.7)
    crunch_r = time_varying_svf(pink_noise(n, rng), np.geomspace(2050.0, 180.0, n), q=1.3, mode="lp") * env_ad(n, 0.004, 1.7)
    shale = np.zeros((n, 2))
    for k in range(8):
        off = int((0.05 + k * 0.072 + rng.uniform(0, 0.025)) * SR)
        zn = min(n - off, int(0.085 * SR))
        if zn > 0:
            rock = butter_filt(white_noise(zn, rng), [680 + k * 190, 3200 + k * 150], "band", 2) * env_ad(zn, 0.002, 3.6)
            pan = rng.uniform(0.15, 0.85)
            shale[off : off + zn, 0] += rock * (1.0 - pan) * (0.58 - k * 0.04)
            shale[off : off + zn, 1] += rock * pan * (0.58 - k * 0.04)
    st = np.stack([crack * 0.95 + slam * 1.22 + crunch_l * 0.95, crack * 0.95 + slam * 1.22 + crunch_r * 0.95], axis=1) + shale
    return canyon_slapback(tape_sat(st, 1.85), (44, 108), (0.24, 0.12))


def synth_ukemi_snap(seed=163):
    """Crisp mid-air Ukemi backflip recovery snap + agile gi-whip + poise chime."""
    rng = np.random.default_rng(seed)
    dur = 0.21
    t = t_vec(dur)
    n = len(t)
    whip = time_varying_svf(pink_noise(n, rng), np.geomspace(420.0, 2850.0, n), q=2.6, mode="bp") * env_ad(n, 0.010, 2.3)
    snap = butter_filt(white_noise(n, rng), [2000, 6800], "band", 3) * env_ad(n, 0.0015, 5.2) * 0.72
    chime = (
        0.46 * np.sin(2 * np.pi * 1318.5 * t) * np.exp(-t * 24)
        + 0.36 * np.sin(2 * np.pi * 1975.5 * t) * np.exp(-t * 30)
    )
    pop = pitch_sweep_osc(t, 240.0, 92.0, "sine") * env_ad(n, 0.002, 3.8) * 0.55
    return stereo_widen(tape_sat(whip * 1.05 + snap + chime + pop, 1.5), delay_ms=4.2)


def synth_projectile_whizby_ki(seed=164):
    """3D Doppler Ki Orb pass-by: fast approaching plasma buzz -> apex -> sharp pitch drop."""
    rng = np.random.default_rng(seed)
    dur = 0.28
    t = t_vec(dur)
    n = len(t)
    apex = int(n * 0.42)
    f_tone = np.concatenate([np.geomspace(980.0, 1720.0, apex), np.geomspace(1720.0, 340.0, n - apex)])
    f_filt = np.concatenate([np.geomspace(1200.0, 3400.0, apex), np.geomspace(3400.0, 480.0, n - apex)])
    osc = signal.sawtooth(2 * np.pi * np.cumsum(f_tone) / SR)
    buzz = time_varying_svf(osc * 0.65 + pink_noise(n, rng) * 0.85, f_filt, q=2.8, mode="bp")
    env = env_adsr(n, 0.07, 0.03, dur - 0.10, 1.9)
    sig = tape_sat(buzz * env, 1.65)
    # Subtle stereo left->right Doppler sweep
    pan = np.linspace(0.25, 0.75, n)
    return np.stack([sig * (1.0 - pan) * 1.4, sig * pan * 1.4], axis=1)


def synth_projectile_whizby_beam(seed=165):
    """3D Doppler Super Beam graze pass-by: intense plasma jet Doppler roar + static corona."""
    rng = np.random.default_rng(seed)
    dur = 0.42
    t = t_vec(dur)
    n = len(t)
    apex = int(n * 0.38)
    f_tone = np.concatenate([np.geomspace(320.0, 680.0, apex), np.geomspace(680.0, 145.0, n - apex)])
    f_filt = np.concatenate([np.geomspace(950.0, 3600.0, apex), np.geomspace(3600.0, 290.0, n - apex)])
    tor = signal.sawtooth(2 * np.pi * np.cumsum(f_tone) / SR) + 0.55 * signal.sawtooth(2 * np.pi * np.cumsum(f_tone * 1.51) / SR)
    roar = time_varying_svf(tor * 0.65 + pink_noise(n, rng) * 0.95, f_filt, q=2.1, mode="bp")
    corona = butter_filt(white_noise(n, rng), [2400, 8200], "band", 2) * 0.38
    sub = pitch_sweep_osc(t, 110.0, 42.0, "sine") * 0.55
    env = env_adsr(n, 0.09, 0.07, dur - 0.16, 1.75)
    sig = tape_sat((roar * 1.15 + corona + sub) * env, 1.8)
    pan = np.linspace(0.22, 0.78, n)
    return np.stack([sig * (1.0 - pan) * 1.4, sig * pan * 1.4], axis=1)


def synth_negative_space_vacuum(seed=166):
    """Dragon Ball FighterZ pre-cataclysm negative-space vacuum suction drop."""
    rng = np.random.default_rng(seed)
    dur = 0.24
    t = t_vec(dur)
    n = len(t)
    # Inverted rising suction into sudden 48Hz pressure vacuum floor
    suck_env = (np.linspace(0.08, 1.0, n) ** 1.8) * env_adsr(n, 0.012, dur - 0.045, 0.033, 2.2)
    suck = time_varying_svf(pink_noise(n, rng), np.geomspace(2400.0, 140.0, n), q=2.4, mode="bp") * suck_env
    drop = tape_sat(pitch_sweep_osc(t, 145.0, 36.0, "sine"), 2.4) * suck_env
    shimmer = np.sin(2 * np.pi * np.cumsum(np.geomspace(1180.0, 260.0, n)) / SR) * suck_env * 0.28
    return stereo_widen(tape_sat(suck * 0.95 + drop * 1.15 + shimmer, 1.7), delay_ms=5.0)


# ---------------------------------------------------------------------------
# 7. v17.0 Cinema Impact Foley, Cell Games / West City Ambiences & Manga UI
# ---------------------------------------------------------------------------
def synth_sparking_ignite(seed=170):
    """Sparking! Overdrive Ignition: seismic sub-bass punch + rising plasma harmonic swell."""
    rng = np.random.default_rng(seed)
    dur = 0.96
    t = t_vec(dur)
    n = len(t)
    prog = t / dur
    sub = tape_sat(pitch_sweep_osc(t, 138.0, 28.0, "sine"), 2.9) * env_ad(n, 0.004, 1.65)
    swell_env = (0.18 + 0.82 * (prog ** 0.7)) * env_adsr(n, 0.02, 0.34, dur - 0.36, 1.8)
    harm = np.zeros(n)
    for hz in [293.66, 440.0, 587.33, 880.0, 1174.66, 1760.0]:
        ph = 2.0 * np.pi * hz * (t + 0.055 * t * t)
        harm += (0.65 * np.sin(ph) + 0.35 * signal.sawtooth(ph)) * 0.16
    plasma = time_varying_svf(harm + pink_noise(n, rng) * 0.55, np.geomspace(420.0, 4800.0, n), q=2.2, mode="bp") * swell_env
    crack = butter_filt(white_noise(n, rng), [2200.0, 8400.0], "band", 3) * env_ad(n, 0.0015, 4.2) * 0.85
    gale_l = time_varying_svf(pink_noise(n, rng), np.geomspace(2600.0, 320.0, n), q=1.3, mode="lp") * env_ad(n, 0.008, 1.6)
    gale_r = time_varying_svf(pink_noise(n, rng), np.geomspace(2450.0, 300.0, n), q=1.3, mode="lp") * env_ad(n, 0.008, 1.6)
    st = np.stack([sub * 1.25 + plasma * 1.05 + crack + gale_l * 0.8, sub * 1.25 + np.roll(plasma, 240) * 1.05 + crack + gale_r * 0.8], axis=1)
    return canyon_slapback(tape_sat(st, 1.75), (48, 116), (0.24, 0.12))


def synth_transform_tier2(seed=171):
    """Tier-2 Ascension (SSJ2 / Super Perfect Cell): super electric thunder surge + jagged arcs."""
    rng = np.random.default_rng(seed)
    dur = 1.55
    t = t_vec(dur)
    n = len(t)
    sub = tape_sat(pitch_sweep_osc(t, 128.0, 23.0, "sine"), 3.1) * env_ad(n, 0.004, 1.45)
    thunder_l = butter_filt(pink_noise(n, rng), [95.0, 3200.0], "band", 2) * env_ad(n, 0.004, 1.35)
    thunder_r = butter_filt(pink_noise(n, rng), [95.0, 3200.0], "band", 2) * env_ad(n, 0.004, 1.35)
    chord = np.zeros(n)
    for hz in [220.0, 329.63, 440.0, 659.25, 880.0, 1318.5]:
        ph = 2.0 * np.pi * hz * (t + 0.048 * t * t)
        chord += (0.55 * np.sin(ph) + 0.45 * signal.sawtooth(ph)) * 0.16
    chord = time_varying_svf(chord, np.geomspace(520.0, 5200.0, n), q=1.7, mode="lp") * env_adsr(n, 0.03, 0.48, dur - 0.51, 1.6)
    arcs = np.zeros((n, 2))
    for k, off_s in enumerate([0.02, 0.11, 0.24, 0.39, 0.58, 0.80, 1.04]):
        z = synth_electric_zappu(0.125, seed + 20 + k)
        o = int(off_s * SR)
        e = min(n, o + len(z))
        if e > o:
            arcs[o:e] += z[: e - o] * (0.85 if k < 4 else 0.62)
    st = np.stack([sub * 1.30 + thunder_l * 1.0 + chord * 0.90, sub * 1.30 + thunder_r * 1.0 + np.roll(chord, 280) * 0.90], axis=1) + arcs
    return canyon_slapback(tape_sat(st, 1.8), (58, 138, 240), (0.30, 0.16, 0.09))


def synth_dramatic_finish_boom(seed=172):
    """Deep cinematic Dramatic Finish sub-bass drop + twin whip-cracks + orchestral shock gong."""
    rng = np.random.default_rng(seed)
    dur = 1.95
    t = t_vec(dur)
    n = len(t)
    # 1. Massive waveshaped sub-drop 140 -> 21 Hz
    sub = tape_sat(pitch_sweep_osc(t, 140.0, 21.0, "sine"), 3.2) * env_ad(n, 0.003, 1.32)
    # 2. Twin supersonic whip-cracks 28ms apart
    crack = butter_filt(white_noise(n, rng), [1400.0, 8200.0], "band", 2) * env_ad(n, 0.0012, 4.6)
    crack2 = np.roll(crack, int(0.028 * SR)) * 0.82
    # 3. Colossal dramatic metallic gong / low-brass resonance
    gong = (
        0.55 * np.sin(2.0 * np.pi * 73.42 * t) * np.exp(-t * 1.5)
        + 0.44 * np.sin(2.0 * np.pi * 146.83 * t) * np.exp(-t * 2.0)
        + 0.34 * np.sin(2.0 * np.pi * 220.0 * t) * np.exp(-t * 2.6)
        + 0.24 * np.sin(2.0 * np.pi * 415.30 * t) * np.exp(-t * 3.8)
    )
    # 4. Sweeping planetary shockwave tail
    roar_l = time_varying_svf(pink_noise(n, rng), np.geomspace(3400.0, 110.0, n), q=1.05, mode="lp") * env_ad(n, 0.006, 1.35)
    roar_r = time_varying_svf(pink_noise(n, rng), np.geomspace(3150.0, 105.0, n), q=1.05, mode="lp") * env_ad(n, 0.006, 1.35)
    core = sub * 1.35 + crack * 0.95 + crack2 + gong * 0.78
    st = np.stack([core + roar_l * 1.05, core + roar_r * 1.05], axis=1)
    # Secondary detonation swell at 165ms
    off = int(0.165 * SR)
    st[off:] += st[:-off] * 0.42
    return canyon_slapback(tape_sat(st, 1.9), (72, 168, 310), (0.32, 0.18, 0.10))


def synth_beam_charge_cell(seed=173):
    """Perfect Cell Solar Kamehameha Charge: sinister bio-electric harmonic resonance coil."""
    rng = np.random.default_rng(seed)
    dur = 0.60
    t = t_vec(dur)
    n = len(t)
    prog = t / dur
    env = (0.14 + 0.86 * (prog ** 1.15)) * env_adsr(n, 0.02, dur - 0.06, 0.04, 1.5)
    rate = 14.0 + 24.0 * prog
    lfo = 0.55 + 0.45 * np.sin(2.0 * np.pi * np.cumsum(rate) / SR)
    # Dark emerald tritone-fifth harmonic stack
    c1 = pitch_sweep_osc(t, 185.0, 960.0, "saw")
    c2 = pitch_sweep_osc(t, 277.18, 1440.0, "tri")
    c3 = pitch_sweep_osc(t, 369.99, 1920.0, "sine")
    coil = time_varying_svf((c1 * 0.55 + c2 * 0.45 + c3 * 0.35) * lfo, np.geomspace(420.0, 3900.0, n), q=3.6, mode="bp")
    suction = time_varying_svf(pink_noise(n, rng), np.geomspace(280.0, 3600.0, n), q=2.0, mode="bp") * (prog ** 1.3)
    sub = pitch_sweep_osc(t, 54.0, 92.0, "sine") * 0.72
    arcs = np.zeros(n)
    for k in range(5):
        off = int((0.06 + k * 0.10) * SR)
        zn = min(n - off, int(0.038 * SR))
        if zn > 0:
            arcs[off : off + zn] += butter_filt(white_noise(zn, rng), [2800.0, 8800.0], "band", 3) * env_ad(zn, 0.001, 3.4) * 0.62
    return stereo_widen(tape_sat((coil * 1.15 + suction * 0.82 + sub + arcs) * env, 1.75), delay_ms=6.5)


def synth_cell_solar_kamehameha(seed=174):
    """Perfect Cell's Solar Kamehameha: resonant emerald-gold laser roar + bio-electric corona."""
    rng = np.random.default_rng(seed)
    dur = 1.38
    t = t_vec(dur)
    n = len(t)
    boom = tape_sat(pitch_sweep_osc(t, 168.0, 26.0, "sine"), 3.0) * env_ad(n, 0.003, 2.0)
    sust_env = env_adsr(n, 0.014, 0.96, dur - 0.974, 1.8)
    # Dual harmonic resonant emerald-gold laser oscillators + subtle sinister ring-mod
    rm = 0.72 + 0.28 * np.sin(2.0 * np.pi * 46.0 * t)
    p1 = signal.sawtooth(2.0 * np.pi * (174.61 + 16.0 * np.sin(2.0 * np.pi * 8.0 * t)) * t)
    p2 = signal.sawtooth(2.0 * np.pi * (261.63 + 22.0 * np.cos(2.0 * np.pi * 9.5 * t)) * t)
    p3 = signal.sawtooth(2.0 * np.pi * (523.25 + 28.0 * np.sin(2.0 * np.pi * 13.0 * t)) * t)
    beam_l = time_varying_svf((p1 * 0.62 + p2 * 0.52 + p3 * 0.34) * rm, np.full(n, 3100.0) + 650.0 * np.sin(2.0 * np.pi * 7.0 * t), q=1.7, mode="lp")
    beam_r = np.roll(beam_l, int(0.008 * SR))
    jet_l = butter_filt(pink_noise(n, rng), [260.0, 4600.0], "band", 2) * 0.82
    jet_r = butter_filt(pink_noise(n, rng), [260.0, 4600.0], "band", 2) * 0.82
    arcs = np.zeros((n, 2))
    for k in range(6):
        off = int((0.08 + k * 0.19) * SR)
        z = synth_electric_zappu(0.10, seed + 30 + k)
        e = min(n, off + len(z))
        if e > off:
            arcs[off:e] += z[: e - off] * 0.52
    left = boom * 1.25 + (beam_l * 0.90 + jet_l * 0.95) * sust_env
    right = boom * 1.25 + (beam_r * 0.90 + jet_r * 0.95) * sust_env
    return canyon_slapback(tape_sat(np.stack([left, right], axis=1) + arcs, 1.9), (52, 126), (0.26, 0.13))


def synth_shenron_summon_thunder(seed=175):
    """7-Dragon-Ball Shenron Summon: sky-blackening thunderclap + majestic mystical dragon resonance."""
    rng = np.random.default_rng(seed)
    dur = 1.85
    t = t_vec(dur)
    n = len(t)
    # 1. Sky-splitting lightning snap + rolling thunder rumble
    snap = butter_filt(white_noise(n, rng), [1800.0, 8800.0], "band", 3) * env_ad(n, 0.0015, 5.2)
    thunder_l = butter_filt(brown_noise(n, rng), 210.0, "low", 2) * env_adsr(n, 0.012, 0.55, dur - 0.562, 1.6)
    thunder_r = butter_filt(brown_noise(n, rng), 210.0, "low", 2) * env_adsr(n, 0.015, 0.55, dur - 0.565, 1.6)
    sub = tape_sat(pitch_sweep_osc(t, 118.0, 25.0, "sine"), 2.7) * env_ad(n, 0.006, 1.45)
    # 2. Majestic emerald Shenron pentatonic brass/bell shimmer (D3-A3-D4-E4-F#4-A4-D5)
    chord_l = np.zeros(n)
    chord_r = np.zeros(n)
    for idx, hz in enumerate([146.83, 220.0, 293.66, 329.63, 369.99, 440.0, 587.33]):
        vib = 1.0 + 0.005 * np.sin(2.0 * np.pi * (4.2 + idx * 0.3) * t)
        ph = 2.0 * np.pi * np.cumsum(hz * vib) / SR
        v = (0.72 * np.sin(ph) + 0.28 * signal.sawtooth(ph)) * (0.24 / (1.0 + idx * 0.14))
        chord_l += v * (1.0 if idx % 2 == 0 else 0.76)
        chord_r += v * (0.76 if idx % 2 == 0 else 1.0)
    c_env = env_adsr(n, 0.12, 0.65, dur - 0.77, 1.8)
    st = np.stack([
        snap * 0.85 + sub * 1.20 + thunder_l * 1.15 + chord_l * c_env * 0.92,
        snap * 0.85 + sub * 1.20 + thunder_r * 1.15 + chord_r * c_env * 0.92,
    ], axis=1)
    return canyon_slapback(tape_sat(st, 1.75), (64, 152, 275), (0.28, 0.16, 0.08))


def synth_tile_shatter_marble(seed=176):
    """Cell Games Ring marble slab shatter: crisp ceramic/marble crack + cascading dense stone slabs."""
    rng = np.random.default_rng(seed)
    dur = 0.86
    t = t_vec(dur)
    n = len(t)
    # Crisp marble fracture transient (higher Q resonant stone modes than canyon sandstone!)
    crack = butter_filt(white_noise(n, rng), [1400.0, 7400.0], "band", 3) * env_ad(n, 0.001, 4.8)
    slab_ring = (
        0.52 * np.sin(2.0 * np.pi * 880.0 * t) * np.exp(-t * 28.0)
        + 0.44 * np.sin(2.0 * np.pi * 1540.0 * t) * np.exp(-t * 36.0)
        + 0.34 * np.sin(2.0 * np.pi * 2460.0 * t) * np.exp(-t * 48.0)
    )
    thud = tape_sat(pitch_sweep_osc(t, 165.0, 42.0, "sine"), 2.4) * env_ad(n, 0.002, 2.5)
    tiles = np.zeros((n, 2))
    for k in range(14):
        off = int((0.025 + k * 0.048 + rng.uniform(0.0, 0.024)) * SR)
        zn = min(n - off, int(0.085 * SR))
        if zn > 16:
            tk = np.arange(zn) / SR
            f0 = rng.uniform(920.0, 3200.0)
            clack = (
                (np.sin(2.0 * np.pi * f0 * tk) + 0.55 * np.sin(2.0 * np.pi * f0 * 1.48 * tk)) * np.exp(-tk * rng.uniform(28.0, 52.0))
                + butter_filt(white_noise(zn, rng), [1600.0, 6200.0], "band", 2) * env_ad(zn, 0.001, 4.5) * 0.55
            )
            pan = rng.uniform(0.12, 0.88)
            amp = max(0.16, 0.55 - k * 0.028)
            tiles[off : off + zn, 0] += clack * (1.0 - pan) * amp
            tiles[off : off + zn, 1] += clack * pan * amp
    core = crack * 0.95 + slab_ring * 0.72 + thud * 1.05
    return canyon_slapback(tape_sat(np.stack([core, core], axis=1) + tiles, 1.7), (38, 92), (0.20, 0.10))


def synth_building_debris_crash(seed=177):
    """Ruined West City skyscraper concrete/rebar collapse: steel groan + heavy rubble cascade."""
    rng = np.random.default_rng(seed)
    dur = 1.32
    t = t_vec(dur)
    n = len(t)
    # 1. Groaning twisted steel beam shear
    steel = (
        0.42 * signal.sawtooth(2.0 * np.pi * np.cumsum(np.geomspace(520.0, 195.0, n)) / SR)
        + 0.34 * np.sin(2.0 * np.pi * np.cumsum(np.geomspace(1180.0, 410.0, n)) / SR)
    )
    steel = butter_filt(steel, [320.0, 2900.0], "band", 2) * env_adsr(n, 0.015, 0.22, dur - 0.235, 2.2)
    # 2. Colossal masonry impact thud + dust rumble
    slam = tape_sat(pitch_sweep_osc(t, 112.0, 24.0, "sine"), 2.9) * env_ad(n, 0.004, 1.65)
    rumble_l = butter_filt(brown_noise(n, rng), 185.0, "low", 2) * env_adsr(n, 0.02, 0.45, dur - 0.47, 1.6)
    rumble_r = butter_filt(brown_noise(n, rng), 185.0, "low", 2) * env_adsr(n, 0.02, 0.45, dur - 0.47, 1.6)
    # 3. Cascading concrete blocks & shattered glass
    rubble = np.zeros((n, 2))
    for k in range(12):
        off = int((0.03 + k * 0.082 + rng.uniform(0.0, 0.03)) * SR)
        zn = min(n - off, int(0.14 * SR))
        if zn > 16:
            tk = np.arange(zn) / SR
            chunk = (
                butter_filt(white_noise(zn, rng), [420.0 + k * 160.0, 3400.0 + k * 140.0], "band", 2) * env_ad(zn, 0.002, 3.0)
                + pitch_sweep_osc(tk, 175.0 - k * 5.0, 38.0, "sine") * env_ad(zn, 0.002, 2.8) * 0.65
            )
            pan = rng.uniform(0.10, 0.90)
            amp = max(0.18, 0.68 - k * 0.04)
            rubble[off : off + zn, 0] += chunk * (1.0 - pan) * amp
            rubble[off : off + zn, 1] += chunk * pan * amp
    st = np.stack([steel * 0.55 + slam * 1.20 + rumble_l * 0.95, np.roll(steel, 160) * 0.55 + slam * 1.20 + rumble_r * 0.95], axis=1) + rubble
    return canyon_slapback(tape_sat(st, 1.85), (50, 122), (0.24, 0.12))


def synth_ui_manga_slash(seed=178):
    """Crisp Manga-Panel UI diagonal slash transition: clean ink-brush air-slice + sharp steel snap."""
    rng = np.random.default_rng(seed)
    dur = 0.18
    t = t_vec(dur)
    n = len(t)
    whoosh = time_varying_svf(pink_noise(n, rng), np.geomspace(580.0, 4400.0, n), q=3.2, mode="bp") * env_ad(n, 0.008, 2.4)
    snap = butter_filt(white_noise(n, rng), [2600.0, 8200.0], "band", 3) * env_ad(n, 0.001, 6.2) * 0.72
    blade = (0.45 * np.sin(2.0 * np.pi * 2349.3 * t) + 0.30 * np.sin(2.0 * np.pi * 3520.0 * t)) * np.exp(-t * 34.0)
    return stereo_widen(tape_sat(whoosh * 1.05 + snap + blade * 0.65, 1.4), delay_ms=3.8)


def synth_ui_manga_confirm(seed=179):
    """Bold FighterZ / Persona-5 Manga-UI confirm strike: tactile snap + heroic bright upward chord."""
    rng = np.random.default_rng(seed)
    dur = 0.21
    t = t_vec(dur)
    n = len(t)
    snap = butter_filt(white_noise(n, rng), [2200.0, 7200.0], "band", 3) * env_ad(n, 0.001, 6.8) * 0.55
    punch = pitch_sweep_osc(t, 280.0, 95.0, "sine") * env_ad(n, 0.0015, 4.5) * 0.55
    mid = int(0.036 * SR)
    chime = np.zeros(n)
    chime[:mid] = (0.65 * np.sin(2.0 * np.pi * 587.33 * t[:mid]) + 0.35 * np.sin(2.0 * np.pi * 880.0 * t[:mid])) * env_ad(mid, 0.0015, 1.4)
    t2 = np.arange(n - mid) / SR
    chime[mid:] += (
        0.55 * np.sin(2.0 * np.pi * 880.0 * t2)
        + 0.45 * np.sin(2.0 * np.pi * 1174.66 * t2)
        + 0.32 * np.sin(2.0 * np.pi * 1760.0 * t2)
    ) * env_ad(len(t2), 0.002, 2.1)
    return stereo_widen(tape_sat(snap + punch + chime * 0.95, 1.35), delay_ms=4.2)


def synth_ui_manga_back(seed=180):
    """Snappy Manga-UI downward comic-panel swipe-back + dry woodblock click."""
    rng = np.random.default_rng(seed)
    dur = 0.14
    t = t_vec(dur)
    n = len(t)
    swipe = time_varying_svf(pink_noise(n, rng), np.geomspace(2600.0, 480.0, n), q=2.8, mode="bp") * env_ad(n, 0.004, 3.0)
    tone = (pitch_sweep_osc(t, 740.0, 320.0, "tri") * 0.72 + pitch_sweep_osc(t, 1110.0, 480.0, "sine") * 0.32) * env_ad(n, 0.002, 2.5)
    click = np.sin(2.0 * np.pi * 1240.0 * t) * np.exp(-t * 72.0) * 0.35
    return stereo_widen(tape_sat(swipe * 0.65 + tone + click, 1.3), delay_ms=3.2)


def synth_ui_faceoff_clash(seed=181):
    """Dramatic Dual 3D Face-Off Screen Clash: metallic anime clash ring + tight sub-thump + shimmer."""
    rng = np.random.default_rng(seed)
    dur = 0.44
    t = t_vec(dur)
    n = len(t)
    thump = tape_sat(pitch_sweep_osc(t, 190.0, 46.0, "sine"), 2.4) * env_ad(n, 0.002, 2.6)
    crack = butter_filt(white_noise(n, rng), [2400.0, 8600.0], "band", 3) * env_ad(n, 0.001, 5.5) * 0.82
    ring = (
        0.52 * np.sin(2.0 * np.pi * 1174.66 * t) * np.exp(-t * 10.5)
        + 0.44 * np.sin(2.0 * np.pi * 1760.0 * t) * np.exp(-t * 13.0)
        + 0.34 * np.sin(2.0 * np.pi * 2637.0 * t) * np.exp(-t * 17.0)
        + 0.24 * np.sin(2.0 * np.pi * 3520.0 * t) * np.exp(-t * 22.0)
    )
    sweep = time_varying_svf(pink_noise(n, rng), np.geomspace(3200.0, 480.0, n), q=2.2, mode="bp") * env_ad(n, 0.005, 2.2) * 0.68
    return stereo_widen(tape_sat(thump * 1.15 + crack + ring * 0.85 + sweep, 1.65), delay_ms=5.5)


def synth_zone_cell_games_ambience(seed=182):
    """8.0s seamless Cell Games Ring ambience: high-altitude sunlit mountain canyon wind + stone ring resonance."""
    rng = np.random.default_rng(seed)
    dur = 8.10
    t = t_vec(dur)
    n = len(t)
    # High-altitude mountain ridge breeze (crisper airy sweep than Wasteland floor)
    f_l = 360.0 + 150.0 * np.sin(2.0 * np.pi * 0.25 * t) + 55.0 * np.sin(2.0 * np.pi * 0.625 * t + 0.5)
    f_r = 395.0 + 155.0 * np.cos(2.0 * np.pi * 0.25 * t + 1.1) + 50.0 * np.sin(2.0 * np.pi * 0.5 * t)
    wind_l = time_varying_svf(pink_noise(n, rng), f_l, q=2.5, mode="bp") * 0.62 + butter_filt(brown_noise(n, rng), 130.0, "low", 2) * 0.28
    wind_r = time_varying_svf(pink_noise(n, rng), f_r, q=2.5, mode="bp") * 0.62 + butter_filt(brown_noise(n, rng), 130.0, "low", 2) * 0.28
    # Open stone-ring / valley spire harmonic air resonance (D3 + A3 + E4 subtle hollow stone whistle)
    mod = 0.58 + 0.42 * np.sin(2.0 * np.pi * 0.375 * t)
    stone_l = (
        0.14 * np.sin(2.0 * np.pi * 146.83 * t)
        + 0.11 * np.sin(2.0 * np.pi * 220.0 * t) * mod
        + time_varying_svf(pink_noise(n, rng), 820.0 + 120.0 * np.sin(2.0 * np.pi * 0.25 * t), q=6.0, mode="bp") * 0.18
    )
    stone_r = (
        0.14 * np.sin(2.0 * np.pi * 146.83 * t + 0.6)
        + 0.11 * np.sin(2.0 * np.pi * 220.0 * t + 1.1) * (1.16 - mod * 0.35)
        + time_varying_svf(pink_noise(n, rng), 860.0 + 120.0 * np.cos(2.0 * np.pi * 0.25 * t), q=6.0, mode="bp") * 0.18
    )
    return seamless_loop_wrap(np.stack([wind_l + stone_l * 0.42, wind_r + stone_r * 0.42], axis=1), 0.10)


def synth_zone_west_city_ambience(seed=183):
    """8.0s seamless Ruined West City ambience: distant storm thunder rumble + howling ruins + crackling embers."""
    rng = np.random.default_rng(seed)
    dur = 8.10
    t = t_vec(dur)
    n = len(t)
    # Distant storm rumble swells (exact periodic modulation over 8.0s)
    storm_env_l = 0.55 + 0.45 * np.sin(2.0 * np.pi * 0.25 * t) ** 2
    storm_env_r = 0.55 + 0.45 * np.sin(2.0 * np.pi * 0.25 * t + 1.3) ** 2
    rumble_l = butter_filt(brown_noise(n, rng), 135.0, "low", 2) * storm_env_l * 0.72
    rumble_r = butter_filt(brown_noise(n, rng), 135.0, "low", 2) * storm_env_r * 0.72
    # Hollow ruined-skyscraper wind howl
    f_l = 250.0 + 95.0 * np.sin(2.0 * np.pi * 0.375 * t)
    f_r = 285.0 + 100.0 * np.cos(2.0 * np.pi * 0.375 * t + 0.8)
    howl_l = time_varying_svf(pink_noise(n, rng), f_l, q=3.0, mode="bp") * 0.48
    howl_r = time_varying_svf(pink_noise(n, rng), f_r, q=3.0, mode="bp") * 0.48
    # Subtle warm crackling fire embers (gentle short filtered pops)
    embers = np.zeros((n, 2))
    for k in range(42):
        off = int(rng.uniform(0.12, dur - 0.18) * SR)
        zn = min(n - off, int(rng.uniform(0.008, 0.022) * SR))
        if zn > 12:
            pop = butter_filt(white_noise(zn, rng), [1900.0, 6400.0], "band", 2) * env_ad(zn, 0.001, 4.2) * rng.uniform(0.10, 0.28)
            pan = rng.uniform(0.15, 0.85)
            embers[off : off + zn, 0] += pop * (1.0 - pan)
            embers[off : off + zn, 1] += pop * pan
    return seamless_loop_wrap(np.stack([rumble_l + howl_l, rumble_r + howl_r], axis=1) + embers, 0.10)


def build_v17_sfx_jobs():
    return [
        ("sparking_ignite", synth_sparking_ignite(170), -0.8, -9.5, 5),
        ("transform_tier2", synth_transform_tier2(171), -0.8, -9.5, 5),
        ("revenge_counter_burst", synth_revenge_counter_burst(159), -0.8, -9.5, 5),
        ("dramatic_finish_boom", synth_dramatic_finish_boom(172), -0.6, -9.0, 5),
        ("beam_charge_cell", synth_beam_charge_cell(173), -1.4, -12.0, 5),
        ("cell_solar_kamehameha", synth_cell_solar_kamehameha(174), -0.8, -9.5, 5),
        ("shenron_summon_thunder", synth_shenron_summon_thunder(175), -0.8, -9.5, 5),
        ("tile_shatter_marble", synth_tile_shatter_marble(176), -1.0, -10.5, 5),
        ("building_debris_crash", synth_building_debris_crash(177), -0.9, -10.0, 5),
        ("ui_manga_slash", synth_ui_manga_slash(178), -2.4, -15.0, 5),
        ("ui_manga_confirm", synth_ui_manga_confirm(179), -2.2, -14.5, 5),
        ("ui_manga_back", synth_ui_manga_back(180), -2.8, -15.5, 5),
        ("ui_faceoff_clash", synth_ui_faceoff_clash(181), -1.4, -12.0, 5),
        ("zone_cell_games_ambience", synth_zone_cell_games_ambience(182), -8.0, -24.0, 4),
        ("zone_west_city_ambience", synth_zone_west_city_ambience(183), -8.0, -23.5, 4),
    ]


def build_all(only_v17=False):
    if only_v17:
        v17_jobs = build_v17_sfx_jobs()
        total_bytes = 0
        for name, sig, pk_db, rms_db, qual in v17_jobs:
            path = master_and_save_ogg(name, sig, target_peak_db=pk_db, target_rms_db=rms_db, quality=qual)
            sz = os.path.getsize(path)
            total_bytes += sz
            print(f"  [SFX-v17] {name}.ogg ({sz / 1024:.1f} KB)")
        print(f"Generated {len(v17_jobs)} v17.0 DBZ SFX/ambience .ogg assets in {OUT_DIR} ({total_bytes / 1024:.1f} KB)")
        return
    jobs = [
        # Martial arts & guard (existing 60 preserved verbatim + new round-robin & mechanics)
        ("melee_whiff_light", synth_melee_whiff(False, 10), -2.5, -16.0),
        ("melee_whiff_heavy", synth_melee_whiff(True, 11), -1.8, -14.5),
        ("melee_hit_jab", synth_melee_hit_variant(490.0, 74.0, 0.165, 128.0, False, 20), -1.2, -11.5),
        ("melee_hit_jab_1", synth_melee_jab_rr(1, 101), -1.2, -11.5),
        ("melee_hit_jab_2", synth_melee_jab_rr(2, 102), -1.2, -11.5),
        ("melee_hit_jab_3", synth_melee_jab_rr(3, 103), -1.2, -11.5),
        ("melee_hit_cross", synth_melee_hit_variant(430.0, 62.0, 0.195, 112.0, False, 21), -1.2, -11.0),
        ("melee_hit_kick", synth_melee_hit_variant(380.0, 54.0, 0.235, 102.0, False, 22), -1.0, -10.5),
        ("melee_hit_flurry", synth_melee_hit_flurry(24), -1.0, -10.5),
        ("heavy_charge_coil", synth_heavy_charge_coil(26), -2.2, -14.5),
        ("heavy_charge_glint", synth_heavy_charge_glint(27), -2.0, -15.5),
        ("melee_hit_heavy", synth_melee_hit_variant(620.0, 36.0, 0.54, 96.0, True, 25), -0.8, -9.5),
        ("melee_hit_heavy_1", synth_melee_heavy_rr(1, 111), -0.8, -9.5),
        ("melee_hit_heavy_2", synth_melee_heavy_rr(2, 112), -0.8, -9.5),
        ("melee_hit_heavy_3", synth_melee_heavy_rr(3, 113), -0.8, -9.5),
        ("guard_block", synth_guard_block(28), -1.5, -12.5),
        ("guard_crush", synth_guard_crush(29), -0.8, -9.5),
        # Teleport, 6-DOF flight & water
        ("z_vanish", synth_z_vanish(30), -1.2, -12.0),
        ("z_step", synth_z_step(31), -2.0, -14.0),
        ("jump_launch", synth_jump_launch(32), -2.0, -14.0),
        ("dragon_dash_start", synth_dragon_dash_start(33), -1.0, -10.5),
        ("dragon_dash_loop", synth_dragon_dash_loop(34), -3.0, -15.5),
        ("flight_wind_loop", synth_flight_wind_loop(35), -5.0, -21.0),
        ("water_skim", synth_water_skim(36), -3.0, -17.0),
        ("water_splash_heavy", synth_water_splash_heavy(37), -3.5, -14.0),
        # Auras & transformations
        ("aura_base_loop", synth_aura_loop(False, 40), -3.0, -15.0),
        ("aura_ssj_loop", synth_aura_loop(True, 41), -2.4, -13.5),
        ("electric_zappu_1", synth_electric_zappu(0.11, 42), -1.8, -14.0),
        ("electric_zappu_2", synth_electric_zappu(0.14, 43), -1.8, -14.0),
        ("sparking_overdrive", synth_sparking_overdrive(44), -1.0, -10.5),
        ("super_saiyan_transform", synth_super_saiyan_transform(45), -0.8, -9.5),
        # Character Ki, Specials & Beams
        ("ki_blast_fire", synth_ki_blast_fire(50), -1.5, -12.5),
        ("ki_blast_fire_1", synth_ki_blast_fire_rr(1, 121), -1.5, -12.5),
        ("ki_blast_fire_2", synth_ki_blast_fire_rr(2, 122), -1.5, -12.5),
        ("ki_blast_fire_3", synth_ki_blast_fire_rr(3, 123), -1.5, -12.5),
        ("ki_deflect", synth_ki_deflect(51), -1.5, -13.0),
        ("ki_hit_explode", synth_ki_hit_explode(52), -1.2, -11.0),
        ("death_beam_fire", synth_death_beam_fire(53), -1.2, -11.5),
        ("special_spirit_sphere", synth_special_spirit_sphere(54), -1.4, -12.0),
        ("special_big_bang", synth_special_big_bang(55), -1.0, -10.5),
        ("special_hellzone_scatter", synth_special_hellzone_scatter(56), -1.5, -12.5),
        ("special_hellzone_converge", synth_special_hellzone_converge(57), -1.2, -11.5),
        ("special_death_ball", synth_special_death_ball(58), -1.0, -10.5),
        ("beam_charge_kamehameha", synth_beam_charge("kamehameha", 60), -1.5, -12.0),
        ("beam_charge_galick", synth_beam_charge("galick", 61), -1.5, -12.0),
        ("beam_charge_makankosappo", synth_beam_charge("makankosappo", 62), -1.5, -12.0),
        ("beam_charge_deathwave", synth_beam_charge("deathwave", 63), -1.5, -12.0),
        ("beam_fire_kamehameha", synth_beam_fire("kamehameha", 65), -0.8, -9.5),
        ("beam_fire_galick", synth_beam_fire("galick", 66), -0.8, -9.5),
        ("beam_fire_makankosappo", synth_beam_fire("makankosappo", 67), -0.8, -9.5),
        ("beam_fire_deathwave", synth_beam_fire("deathwave", 68), -0.8, -9.5),
        ("beam_clash_lock", synth_beam_clash_lock(70), -0.8, -9.5),
        ("beam_clash_loop", synth_beam_clash_loop(71), -2.2, -13.0),
        ("beam_clash_mash", synth_beam_clash_mash(72), -1.8, -13.0),
        ("beam_clash_surge", synth_beam_clash_surge(73), -1.0, -10.5),
        ("explosion_large", synth_explosion(False, 74), -0.8, -9.5),
        ("explosion_large_1", synth_explosion_large_rr(1, 131), -0.8, -9.5),
        ("explosion_large_2", synth_explosion_large_rr(2, 132), -0.8, -9.5),
        ("explosion_large_3", synth_explosion_large_rr(3, 133), -0.8, -9.5),
        ("beam_clash_cataclysm", synth_explosion(True, 75), -0.6, -9.0),
        # New BT3 / Sparking! ZERO Combat Mechanics, Loops & Doppler Whiz-By
        ("dragon_pursuit_launch", synth_dragon_pursuit_launch(150), -1.0, -10.5),
        ("melee_clash_lock", synth_melee_clash_lock(151), -0.8, -9.5),
        ("melee_clash_loop", synth_melee_clash_loop(152), -2.2, -13.5),
        ("melee_clash_hit", synth_melee_clash_hit(1, 140), -1.0, -10.5),
        ("melee_clash_hit_1", synth_melee_clash_hit(1, 141), -1.0, -10.5),
        ("melee_clash_hit_2", synth_melee_clash_hit(2, 142), -1.0, -10.5),
        ("melee_clash_hit_3", synth_melee_clash_hit(3, 143), -1.0, -10.5),
        ("melee_clash_cataclysm", synth_melee_clash_cataclysm(153), -0.6, -9.0),
        ("sonic_sway_whoosh", synth_sonic_sway_whoosh(154), -1.6, -13.5),
        ("ki_reflect_ping", synth_ki_reflect_ping(155), -1.4, -12.5),
        ("grab_lock", synth_grab_lock(156), -1.4, -12.5),
        ("piccolo_arm_stretch", synth_piccolo_arm_stretch(157), -1.6, -13.0),
        ("throw_launch", synth_throw_launch(158), -1.0, -10.5),
        ("revenge_counter_burst", synth_revenge_counter_burst(159), -0.8, -9.5),
        ("terrain_skid_loop", synth_terrain_skid_loop(160), -2.8, -15.5),
        ("terrain_skid", synth_terrain_skid(161), -1.2, -11.5),
        ("wall_slam_crater", synth_wall_slam_crater(162), -0.8, -9.5),
        ("ukemi_snap", synth_ukemi_snap(163), -1.6, -13.5),
        ("projectile_whizby_ki", synth_projectile_whizby_ki(164), -1.8, -14.0),
        ("projectile_whizby_beam", synth_projectile_whizby_beam(165), -1.4, -12.0),
        ("negative_space_vacuum", synth_negative_space_vacuum(166), -1.8, -14.0),
        # Destruction, Zone Ambience, UI & K.O.
        ("rock_chip", synth_rock_chip(80), -1.8, -13.5),
        ("rock_shatter", synth_rock_shatter(81), -0.9, -10.0),
        ("ground_bounce", synth_ground_bounce(82), -0.9, -10.0),
        ("zone_wasteland_ambience", synth_zone_wasteland_ambience(83), -8.0, -24.0),
        ("zone_namek_ambience", synth_zone_namek_ambience(84), -8.0, -24.0),
        ("ui_hover", synth_ui_hover(85), -4.5, -18.0),
        ("ui_confirm", synth_ui_confirm(86), -2.5, -15.0),
        ("ui_back", synth_ui_back(87), -3.0, -16.0),
        ("ui_scouter_lock", synth_ui_scouter_lock(88), -2.0, -14.5),
        ("ui_capsule_upgrade", synth_ui_capsule_upgrade(89), -2.0, -14.5),
        ("ui_awaken_ready", synth_ui_awaken_ready(90), -2.2, -15.0),
        ("ko_finish_impact", synth_ko_finish_impact(91), -0.8, -9.5),
    ]

    total_bytes = 0
    for name, sig, pk_db, rms_db in jobs:
        path = master_and_save_ogg(name, sig, target_peak_db=pk_db, target_rms_db=rms_db, quality=5)
        total_bytes += os.path.getsize(path)
    for name, sig, pk_db, rms_db, qual in build_v17_sfx_jobs():
        path = master_and_save_ogg(name, sig, target_peak_db=pk_db, target_rms_db=rms_db, quality=qual)
        total_bytes += os.path.getsize(path)
    print(f"Generated {len(jobs) + len(build_v17_sfx_jobs())} DBZ SFX .ogg assets in {OUT_DIR} ({total_bytes / 1024:.1f} KB)")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Build Dragon Ball Z: Sparking Horizon mastered SFX & ambiences")
    parser.add_argument("--only-v17", action="store_true", help="Synthesize only the v17.0 cinema SFX, Manga UI & new arena ambiences")
    args = parser.parse_args()
    build_all(only_v17=args.only_v17)
