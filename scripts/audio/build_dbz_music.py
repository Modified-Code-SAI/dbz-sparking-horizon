#!/usr/bin/env python3
"""
Dragon Ball Z: Sparking Horizon (v17.0) — 4-Tier Adaptive Symphonic Hard-Rock Music Forge.

Synthesizes sample-accurate seamless 4-tier vertical battle music suites across ALL 6 arenas
plus lobby theme & match stingers (44.1 kHz Ogg Vorbis):
  - lobby_theme.ogg       : 122 BPM, 16 bars (D Dorian heroic rock-funk character select)
  - wasteland_*           : 168 BPM, 16 bars (E Harmonic Minor / Phrygian stadium metal)
  - namek_*               : 174 BPM, 16 bars (F Harmonic Minor staccato strings + Kikuchi brass)
  - tournament_*          : 162 BPM,  8 bars (A Dorian heroic Tenkaichi Budokai brass rock)
  - time_chamber_*        : 154 BPM,  8 bars (E Aeolian ethereal progressive rock & void choir)
  - cell_games_*          : 164 BPM, 16 bars (D Harmonic Minor heroic orchestral-rock + Cell harpsichord)
  - west_city_*           : 158 BPM, 16 bars (C Minor / Phrygian tense apocalyptic synth-rock)
  - stinger_fight/victory/defeat.ogg

Each battle arena exports 4 exact sample-locked beat-synced vertical intensity stems:
  0. <zone>_neutral.ogg  : Base groove (tight drum pocket, rock/synth bass, palm-muted chug)
  1. <zone>_exchange.ogg : High-speed exchange (open power chords, double-kick/cymbals, strings/arps)
  2. <zone>_sparking.ogg : Sparking! Overdrive surge (blazing overdriven lead guitar + heroic brass)
  3. <zone>_climax.ogg   : Beam Clash / Low-HP climax (epic choir, soaring counter-brass, timpani rolls)
"""

import os
import subprocess
import tempfile
import numpy as np
from scipy import signal
import soundfile as sf

SR = 44100
OUT_DIR = os.path.join("assets", "audio", "music")
os.makedirs(OUT_DIR, exist_ok=True)


def midi_to_hz(m):
    return 440.0 * (2.0 ** ((m - 69.0) / 12.0))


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


def make_guitar_cab_ir():
    """Models a 4x12 Celestion-style rock/metal guitar cabinet impulse response."""
    n = 512
    t = np.arange(n, dtype=np.float64) / SR
    ir = (
        0.55 * np.exp(-t * 140) * np.sin(2 * np.pi * 115 * t + 0.3)
        + 0.42 * np.exp(-t * 420) * np.sin(2 * np.pi * 920 * t)
        + 0.38 * np.exp(-t * 680) * np.sin(2 * np.pi * 2350 * t)
        - 0.24 * np.exp(-t * 950) * np.sin(2 * np.pi * 3450 * t)
    )
    ir[0] += 0.35
    ir = butter_filt(ir, [78.0, 4700.0], "band", 4)
    ir /= np.sqrt(np.sum(ir ** 2) + 1e-12)
    return ir


CAB_IR = make_guitar_cab_ir()


def make_hall_ir(dur=1.25, seed=7):
    rng = np.random.default_rng(seed)
    n = int(dur * SR)
    t = np.arange(n) / SR
    ir = np.zeros((n, 2), dtype=np.float64)
    for ch in range(2):
        w = rng.standard_normal(n) * np.exp(-t * 3.8)
        w = butter_filt(w, [180.0, 4200.0], "band", 2)
        ir[:, ch] = w
    ir /= np.sqrt(np.sum(ir ** 2) + 1e-12) * 0.65
    return ir


HALL_IR = make_hall_ir()


def add_stereo_reverb(sig, wet=0.18):
    l = signal.fftconvolve(sig[:, 0], HALL_IR[:, 0], mode="full")[: len(sig)]
    r = signal.fftconvolve(sig[:, 1], HALL_IR[:, 1], mode="full")[: len(sig)]
    return sig + np.stack([l, r], axis=1) * wet


def add_stereo_delay(sig, bpm, subdiv=0.75, feedback=0.28, wet=0.22):
    """Dotted-8th / synced stereo ping-pong delay for soaring lead guitars & brass."""
    d_l = int(round((60.0 / bpm) * subdiv * SR))
    d_r = int(round((60.0 / bpm) * (subdiv * 0.666) * SR))
    out = sig.copy()
    dl = np.zeros_like(sig[:, 0])
    dr = np.zeros_like(sig[:, 1])
    if d_l < len(sig):
        dl[d_l:] = butter_filt(sig[:-d_l, 0], 3400, "low", 2) * wet
        if 2 * d_l < len(sig):
            dl[2 * d_l :] += butter_filt(sig[: -2 * d_l, 1], 2400, "low", 2) * (wet * feedback)
    if d_r < len(sig):
        dr[d_r:] = butter_filt(sig[:-d_r, 1], 3400, "low", 2) * wet
        if 2 * d_r < len(sig):
            dr[2 * d_r :] += butter_filt(sig[: -2 * d_r, 0], 2400, "low", 2) * (wet * feedback)
    out[:, 0] += dl
    out[:, 1] += dr
    return out


# ---------------------------------------------------------------------------
# Instrument Synthesizers (Offline Studio-Quality DSP)
# ---------------------------------------------------------------------------
def synth_kick(dur=0.24):
    t = np.arange(int(dur * SR), dtype=np.float64) / SR
    f = 46.0 + 115.0 * np.exp(-t * 48.0)
    ph = 2 * np.pi * np.cumsum(f) / SR
    body = np.tanh(np.sin(ph) * 2.1) * np.exp(-t * 14.5)
    click = np.sin(2 * np.pi * 3400 * t) * np.exp(-t * 280.0) * 0.35
    return (body + click) * np.minimum(1.0, t / 0.002)


def synth_snare(dur=0.26, rng=None):
    rng = rng or np.random.default_rng(101)
    t = np.arange(int(dur * SR), dtype=np.float64) / SR
    n = len(t)
    f_shell = 185.0 + 75.0 * np.exp(-t * 42.0)
    shell = np.sin(2 * np.pi * np.cumsum(f_shell) / SR) * np.exp(-t * 22.0) * 0.65
    shell2 = np.sin(2 * np.pi * 332.0 * t) * np.exp(-t * 32.0) * 0.30
    wires = butter_filt(rng.standard_normal(n), [1100.0, 9600.0], "band", 3) * np.exp(-t * 16.5) * 0.95
    crack = butter_filt(rng.standard_normal(n), [2400.0, 6800.0], "band", 2) * np.exp(-t * 95.0) * 0.65
    return np.tanh((shell + shell2 + wires + crack) * 1.55) * np.minimum(1.0, t / 0.0012)


def synth_hihat(open_hat=False, rng=None):
    rng = rng or np.random.default_rng(102)
    dur = 0.24 if open_hat else 0.065
    t = np.arange(int(dur * SR), dtype=np.float64) / SR
    n = len(t)
    metal = np.zeros(n)
    for hz in [205.3, 304.4, 369.6, 522.7, 540.0, 800.0]:
        metal += np.sign(np.sin(2 * np.pi * hz * 6.0 * t)) * 0.16
    noise = rng.standard_normal(n) * 0.55
    sig = butter_filt(metal + noise, 6200.0, "high", 4)
    decay = 13.0 if open_hat else 58.0
    return sig * np.exp(-t * decay) * np.minimum(1.0, t / 0.001)


def synth_crash(dur=1.45, rng=None):
    rng = rng or np.random.default_rng(103)
    t = np.arange(int(dur * SR), dtype=np.float64) / SR
    n = len(t)
    metal = np.zeros(n)
    for hz in [312.0, 448.0, 619.0, 882.0, 1215.0, 1690.0]:
        metal += np.sign(np.sin(2 * np.pi * hz * 3.0 * t)) * 0.14
    l = butter_filt(metal + rng.standard_normal(n) * 0.7, [3200.0, 12500.0], "band", 3) * np.exp(-t * 2.9)
    r = butter_filt(metal + rng.standard_normal(n) * 0.7, [3400.0, 12800.0], "band", 3) * np.exp(-t * 2.8)
    env = np.minimum(1.0, t / 0.006)
    return np.stack([l * env, r * env], axis=1)


def synth_timpani(midi_note, dur=0.72):
    t = np.arange(int(dur * SR), dtype=np.float64) / SR
    f0 = midi_to_hz(midi_note)
    f = f0 * (1.0 + 0.18 * np.exp(-t * 26.0))
    ph = 2 * np.pi * np.cumsum(f) / SR
    sig = (
        0.72 * np.sin(ph) * np.exp(-t * 4.2)
        + 0.35 * np.sin(ph * 1.504) * np.exp(-t * 7.5)
        + 0.22 * np.sin(ph * 1.99) * np.exp(-t * 11.0)
    )
    return np.tanh(sig * 1.65) * np.minimum(1.0, t / 0.004)


def synth_rock_bass_note(midi_note, dur):
    t = np.arange(int(dur * SR), dtype=np.float64) / SR
    n = len(t)
    f0 = midi_to_hz(midi_note)
    raw = (
        0.72 * np.sin(2 * np.pi * f0 * t)
        + 0.42 * signal.sawtooth(2 * np.pi * f0 * t)
        + 0.18 * np.sin(2 * np.pi * f0 * 3.0 * t) * np.exp(-t * 14.0)
    )
    sig = butter_filt(np.tanh(raw * 1.85), 980.0, "low", 3)
    env = np.minimum(1.0, t / 0.004) * np.exp(-t * 2.2)
    rel = min(n, int(0.018 * SR))
    if rel > 0:
        env[-rel:] *= np.linspace(1.0, 0.0, rel)
    return sig * env


def synth_dark_analog_bass(midi_note, dur):
    """Brooding apocalyptic synth-rock analog saw+sub bass for Ruined West City."""
    n = int(round(dur * SR))
    t = np.arange(n, dtype=np.float64) / SR
    f0 = midi_to_hz(midi_note)
    raw = (
        0.70 * np.sin(2 * np.pi * f0 * t)
        + 0.48 * signal.sawtooth(2 * np.pi * f0 * 1.003 * t)
        + 0.44 * signal.sawtooth(2 * np.pi * f0 * 0.997 * t + 0.4)
    )
    env_f = np.exp(-t * 8.0)
    sig = butter_filt(np.tanh(raw * 1.7), 620.0, "low", 3) + butter_filt(raw, [480.0, 1550.0], "band", 2) * env_f * 0.35
    env = np.minimum(1.0, t / 0.003) * np.exp(-t * 2.8)
    rel = min(n, int(0.014 * SR))
    if rel > 0:
        env[-rel:] *= np.linspace(1.0, 0.0, rel)
    return sig * env


def synth_cell_harpsichord_arp(midi_note, dur):
    """Regal, sinister baroque-synth harpsichord/bell pluck signature of Perfect Cell's theme."""
    n = int(round(dur * SR))
    t = np.arange(n, dtype=np.float64) / SR
    f0 = midi_to_hz(midi_note)
    ph = 2 * np.pi * f0 * t
    pluck = (
        0.55 * signal.sawtooth(ph, width=0.22)
        + 0.35 * signal.sawtooth(ph * 2.0 + 0.5, width=0.35)
        + 0.25 * np.sin(ph * 3.0) * np.exp(-t * 16.0)
    )
    sig = butter_filt(pluck, [360.0, 5400.0], "band", 2)
    env = np.minimum(1.0, t / 0.002) * np.exp(-t * 9.5)
    rel = min(n, int(0.012 * SR))
    if rel > 0:
        env[-rel:] *= np.linspace(1.0, 0.0, rel)
    mono = np.tanh(sig * env * 1.35)
    d = int(0.005 * SR)
    r = np.roll(mono, d)
    r[:d] = 0.0
    return np.stack([mono, r], axis=1)


def synth_cyber_arp_note(midi_note, dur):
    """Tense dramatic apocalyptic 16th-note resonant synth-rock arpeggio for West City."""
    n = int(round(dur * SR))
    t = np.arange(n, dtype=np.float64) / SR
    f0 = midi_to_hz(midi_note)
    raw = 0.62 * signal.sawtooth(2 * np.pi * f0 * t) + 0.45 * signal.sawtooth(2 * np.pi * f0 * 1.005 * t + 0.7)
    sig = butter_filt(raw, [340.0, 3800.0], "band", 2)
    env = np.minimum(1.0, t / 0.003) * np.exp(-t * 10.5)
    mono = np.tanh(sig * env * 1.4)
    d = int(0.006 * SR)
    return np.stack([mono, np.roll(mono, d)], axis=1)


def synth_power_chord_guitar(root_midi, dur, palm_mute=False, double_track=True):
    """High-gain electric rhythm guitar power chord (root + 5th + octave) through 4x12 cab IR!"""
    n = int(round(dur * SR))
    t = np.arange(n, dtype=np.float64) / SR
    intervals = [0, 7, 12]
    decay = 14.5 if palm_mute else 2.6

    def make_take(detune_cents):
        raw = np.zeros(n, dtype=np.float64)
        for idx, iv in enumerate(intervals):
            hz = midi_to_hz(root_midi + iv + detune_cents / 100.0)
            ph = 2 * np.pi * hz * t + 0.003 * np.sin(2 * np.pi * 5.2 * t)
            s = 0.65 * signal.sawtooth(ph) + 0.35 * signal.sawtooth(ph * 1.002 + 0.7)
            raw += s * (0.55 if idx == 0 else 0.42 if idx == 1 else 0.28)
        mid_boost = butter_filt(raw, [480.0, 2600.0], "band", 2)
        driven = np.tanh((raw + mid_boost * 0.75) * (4.2 if palm_mute else 5.2) + 0.15) - np.tanh(0.15)
        driven = np.tanh(driven * 1.9)
        env = np.minimum(1.0, t / 0.0035) * np.exp(-t * decay)
        if palm_mute:
            driven = butter_filt(driven * env, 1450.0, "low", 3)
        else:
            driven = driven * env
        rel = min(n, int(0.015 * SR))
        if rel > 0:
            driven[-rel:] *= np.linspace(1.0, 0.0, rel)
        return signal.fftconvolve(driven, CAB_IR, mode="full")[:n]

    if not double_track:
        g = make_take(0.0)
        return np.stack([g, g], axis=1)
    gl = make_take(-8.5)
    gr = make_take(+9.0)
    d = int(0.007 * SR)
    gr = np.roll(gr, d)
    gr[:d] = 0.0
    return np.stack([gl, gr], axis=1)


def synth_lead_guitar_note(midi_note, dur, vibrato=True, bend_semi=0.0):
    """Soaring overdriven DBZ lead guitar solo tone through 4x12 cab IR!"""
    n = int(round(dur * SR))
    t = np.arange(n, dtype=np.float64) / SR
    f_base = midi_to_hz(midi_note)
    vib = (0.013 * np.sin(2 * np.pi * 5.8 * t) * np.minimum(1.0, t / 0.14)) if vibrato else 0.0
    bend = (2.0 ** (bend_semi * (1.0 - np.exp(-t * 14.0)) / 12.0)) if bend_semi != 0.0 else 1.0
    f_arr = f_base * bend * (1.0 + vib)
    ph = 2 * np.pi * np.cumsum(f_arr) / SR
    raw = 0.65 * signal.sawtooth(ph) + 0.35 * np.sign(np.sin(ph)) * 0.45 + 0.25 * np.sin(ph * 2.0)
    mid = butter_filt(raw, [750.0, 3200.0], "band", 2)
    driven = np.tanh((raw + mid * 1.1) * 5.8 + 0.12) - np.tanh(0.12)
    driven = np.tanh(driven * 2.2)
    env = np.minimum(1.0, t / 0.006) * np.exp(-t * 1.15)
    rel = min(n, int(0.025 * SR))
    if rel > 0:
        env[-rel:] *= np.linspace(1.0, 0.0, rel)
    cab = signal.fftconvolve(driven * env, CAB_IR, mode="full")[:n]
    return np.stack([cab, np.roll(cab, int(0.004 * SR))], axis=1)


def synth_brass_note(midi_note, dur, bright=1.0):
    """Heroic Kikuchi/Yamamoto tokusatsu & orchestral brass section note."""
    n = int(round(dur * SR))
    t = np.arange(n, dtype=np.float64) / SR
    f0 = midi_to_hz(midi_note)
    scoop = 1.0 - 0.032 * np.exp(-t * 34.0)
    sig_l = np.zeros(n)
    sig_r = np.zeros(n)
    for det, pan in [(-11.0, 0.25), (-3.5, 0.45), (+4.0, 0.55), (+11.5, 0.75)]:
        hz = f0 * (2.0 ** (det / 1200.0))
        ph = 2 * np.pi * np.cumsum(hz * scoop) / SR
        v = 0.65 * signal.sawtooth(ph) + 0.35 * signal.sawtooth(ph + 0.6, width=0.35)
        sig_l += v * (1.0 - pan) * 0.55
        sig_r += v * pan * 0.55
    env = np.minimum(1.0, t / 0.032) * (0.78 + 0.22 * np.exp(-t * 4.0))
    rel = min(n, int(0.045 * SR))
    if rel > 0:
        env[-rel:] *= np.linspace(1.0, 0.0, rel)
    fc_hi = min(4600.0, 2600.0 * bright + f0 * 1.8)
    l_f = butter_filt(sig_l, fc_hi, "low", 3) * env
    r_f = butter_filt(sig_r, fc_hi, "low", 3) * env
    l_f += butter_filt(sig_l, [700.0, 1850.0], "band", 2) * env * 0.45
    r_f += butter_filt(sig_r, [700.0, 1850.0], "band", 2) * env * 0.45
    return np.tanh(np.stack([l_f, r_f], axis=1) * 1.35)


def synth_staccato_string(midi_note, dur):
    """Urgent Kakarot/Sparking! ZERO 16th-note staccato string ostinato."""
    n = int(round(dur * SR))
    t = np.arange(n, dtype=np.float64) / SR
    f0 = midi_to_hz(midi_note)
    l = np.zeros(n)
    r = np.zeros(n)
    for det, p in [(-14, 0.2), (-6, 0.4), (0, 0.5), (+6, 0.6), (+14, 0.8)]:
        hz = f0 * (2.0 ** (det / 1200.0))
        v = signal.sawtooth(2 * np.pi * hz * t + det)
        l += v * (1.0 - p) * 0.38
        r += v * p * 0.38
    env = np.minimum(1.0, t / 0.012) * np.exp(-t * 9.5)
    l = butter_filt(l, [280.0, 4800.0], "band", 2) * env
    r = butter_filt(r, [280.0, 4800.0], "band", 2) * env
    return np.stack([l, r], axis=1)


def synth_choir_pad(midi_notes, dur):
    """Epic Dragon Ball Super / Sparking! ZERO orchestral choir chord pad."""
    n = int(round(dur * SR))
    t = np.arange(n, dtype=np.float64) / SR
    l = np.zeros(n)
    r = np.zeros(n)
    for m in midi_notes:
        f0 = midi_to_hz(m)
        for det, pan in [(-9, 0.25), (0, 0.5), (+9, 0.75)]:
            hz = f0 * (2.0 ** (det / 1200.0)) * (1.0 + 0.004 * np.sin(2 * np.pi * 4.8 * t + det))
            v = signal.sawtooth(2 * np.pi * hz * t)
            l += v * (1.0 - pan) * 0.16
            r += v * pan * 0.16
    fl = butter_filt(l, [480.0, 920.0], "band", 2) * 0.8 + butter_filt(l, [1050.0, 1650.0], "band", 2) * 0.55
    fr = butter_filt(r, [480.0, 920.0], "band", 2) * 0.8 + butter_filt(r, [1050.0, 1650.0], "band", 2) * 0.55
    env = np.minimum(1.0, t / 0.18)
    rel = min(n, int(0.18 * SR))
    if rel > 0:
        env[-rel:] *= np.linspace(1.0, 0.0, rel)
    return np.stack([fl * env, fr * env], axis=1)


# ---------------------------------------------------------------------------
# Arrangement Helpers & Mastering
# ---------------------------------------------------------------------------
def place(buf, clip, start_samp, gain=1.0, pan=0.5):
    if start_samp >= len(buf) or start_samp < 0:
        return
    n = min(len(clip), len(buf) - start_samp)
    if clip.ndim == 2:
        buf[start_samp : start_samp + n] += clip[:n] * gain
    else:
        buf[start_samp : start_samp + n, 0] += clip[:n] * gain * np.cos(pan * np.pi * 0.5) * 1.414
        buf[start_samp : start_samp + n, 1] += clip[:n] * gain * np.sin(pan * np.pi * 0.5) * 1.414


def apply_kick_sidechain(buf, kick_samples, bpm, duck_db=-3.6):
    """Tight studio sidechain pump on bass/chords every kick hit."""
    gain_env = np.ones(len(buf), dtype=np.float64)
    min_g = 10.0 ** (duck_db / 20.0)
    rel_n = int((60.0 / bpm) * 0.35 * SR)
    curve = min_g + (1.0 - min_g) * (np.linspace(0.0, 1.0, rel_n) ** 1.4)
    for ks in kick_samples:
        e = min(len(buf), ks + rel_n)
        gain_env[ks:e] = np.minimum(gain_env[ks:e], curve[: e - ks])
    return buf * gain_env[:, None]


def cyclic_loop_fade(sig, exact_len):
    """Overlap-adds any reverb/cymbal overhang tail past exact_len cleanly back into start of loop!"""
    out = sig[:exact_len].copy()
    tail_len = min(len(sig) - exact_len, exact_len // 2)
    if tail_len > 0:
        out[:tail_len] += sig[exact_len : exact_len + tail_len]
    return out


def master_music_ogg(name, sig, target_rms_db=-12.0, target_peak_db=-2.2, quality=3):
    sig = np.nan_to_num(sig, nan=0.0, posinf=0.0, neginf=0.0)
    sig = sig - np.mean(sig, axis=0, keepdims=True)
    cur_rms = np.sqrt(np.mean(sig ** 2) + 1e-12)
    desired_rms = 10.0 ** (target_rms_db / 20.0)
    gain = min(8.0, desired_rms / cur_rms)
    sig = np.tanh(sig * gain * 1.08) / np.tanh(1.08)
    peak = np.max(np.abs(sig)) + 1e-12
    target_peak = 10.0 ** (min(target_peak_db, -2.2) / 20.0)
    sig = np.clip(sig * min(1.0, target_peak / peak), -0.82, 0.82).astype(np.float32)

    out_path = os.path.join(OUT_DIR, f"{name}.ogg")
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
        tmp_wav = tf.name
    try:
        cur_sig = sig
        for _ in range(3):
            sf.write(tmp_wav, cur_sig, SR, subtype="PCM_16")
            subprocess.run(
                ["ffmpeg", "-y", "-loglevel", "error", "-i", tmp_wav, "-c:a", "libvorbis", "-q:a", str(quality), out_path],
                check=True,
            )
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
# Track 0: Title / Warrior Select Lobby (122 BPM, 16 Bars, D Dorian Groove)
# ---------------------------------------------------------------------------
def build_lobby_theme():
    bpm = 122.0
    bars = 16
    spb = 60.0 / bpm
    step_s = spb / 4.0
    exact_len = int(round(bars * 4 * spb * SR))
    pad_len = exact_len + int(2.0 * SR)
    rng = np.random.default_rng(201)

    drums = np.zeros((pad_len, 2))
    bass = np.zeros((pad_len, 2))
    guitar = np.zeros((pad_len, 2))
    brass = np.zeros((pad_len, 2))

    kick_clip = synth_kick()
    snare_clip = synth_snare(rng=rng)
    ch_clip = synth_hihat(False, rng=rng)
    oh_clip = synth_hihat(True, rng=rng)
    crash_clip = synth_crash(rng=rng)

    bar_roots = [38, 38, 43, 43, 46, 46, 48, 45, 38, 38, 43, 43, 46, 48, 45, 45]
    kick_samps = []

    for bar in range(bars):
        root = bar_roots[bar]
        bar_t = bar * 16 * step_s
        if bar in (0, 8):
            place(drums, crash_clip, int(bar_t * SR), 0.42)
        for st in range(16):
            pos = int(round((bar_t + st * step_s) * SR))
            if st in (0, 6, 10) or (bar % 2 == 1 and st == 14):
                place(drums, kick_clip, pos, 0.92)
                kick_samps.append(pos)
            if st in (4, 12) or (bar in (7, 15) and st in (14, 15)):
                place(drums, snare_clip, pos, 0.78 if st in (4, 12) else 0.58)
            if st % 2 == 0:
                place(drums, oh_clip if st == 14 else ch_clip, pos, 0.28 if st % 4 == 0 else 0.19, pan=0.62)
            if st in (0, 3, 6, 8, 10, 14):
                bn = root + (12 if st in (6, 14) else 7 if st == 10 else 0)
                place(bass, synth_rock_bass_note(bn, step_s * 1.9), pos, 0.68)
            if st in (0, 3, 6, 10, 12):
                pm = st in (3, 10)
                place(guitar, synth_power_chord_guitar(root + 12, step_s * (1.1 if pm else 2.2), palm_mute=pm), pos, 0.42)

        mel_pat = (
            [(0, 62, 3), (3, 65, 3), (6, 69, 4), (10, 67, 3), (14, 65, 2)]
            if bar % 4 == 0
            else [(0, 67, 4), (6, 65, 3), (10, 62, 4)]
            if bar % 4 == 1
            else [(0, 70, 3), (3, 69, 3), (6, 67, 4), (10, 65, 3), (14, 67, 2)]
            if bar % 4 == 2
            else [(0, 69, 6), (8, 72, 4), (12, 74 if bar == 15 else 69, 4)]
        )
        for st, note, ln in mel_pat:
            pos = int(round((bar_t + st * step_s) * SR))
            place(brass, synth_brass_note(note, ln * step_s, bright=0.95), pos, 0.34)
            if bar >= 8:
                place(brass, synth_lead_guitar_note(note + (12 if bar == 15 else 0), ln * step_s), pos, 0.22)

    bass = apply_kick_sidechain(bass, kick_samps, bpm, -3.5)
    brass = add_stereo_delay(add_stereo_reverb(brass, 0.20), bpm, 0.75, 0.22, 0.16)
    guitar = add_stereo_reverb(guitar, 0.10)
    mix = drums * 0.95 + bass * 0.92 + guitar * 0.75 + brass * 0.78
    return cyclic_loop_fade(mix, exact_len)


# ---------------------------------------------------------------------------
# Arena 1: Gizard Wasteland 4-Tier Suite (168 BPM, 16 Bars, E Harmonic Minor)
# ---------------------------------------------------------------------------
def build_wasteland_4tier():
    bpm = 168.0
    bars = 16
    spb = 60.0 / bpm
    step_s = spb / 4.0
    exact_len = int(round(bars * 4 * spb * SR))
    pad_len = exact_len + int(2.0 * SR)
    rng = np.random.default_rng(202)

    base_drums = np.zeros((pad_len, 2))
    exch_drums = np.zeros((pad_len, 2))
    bass = np.zeros((pad_len, 2))
    chug_gtr = np.zeros((pad_len, 2))
    open_gtr = np.zeros((pad_len, 2))
    strings = np.zeros((pad_len, 2))
    lead_gtr = np.zeros((pad_len, 2))
    brass = np.zeros((pad_len, 2))
    choir = np.zeros((pad_len, 2))
    climax_extra = np.zeros((pad_len, 2))

    kick_clip = synth_kick(0.20)
    snare_clip = synth_snare(0.22, rng=rng)
    ch_clip = synth_hihat(False, rng=rng)
    oh_clip = synth_hihat(True, rng=rng)
    crash_clip = synth_crash(1.3, rng=rng)

    prog = [40, 40, 36, 38, 40, 41, 43, 35, 36, 38, 40, 40, 45, 36, 38, 35]
    kick_samps = []

    for bar in range(bars):
        root = prog[bar]
        bar_t = bar * 16 * step_s
        if bar in (0, 4, 8, 12):
            place(exch_drums, crash_clip, int(bar_t * SR), 0.48)
        # War timpani on climax layer every 2 bars + turnarounds
        for ts in (0, 8) if bar % 2 == 0 else (10, 12, 14):
            place(climax_extra, synth_timpani(root + (7 if ts == 14 else 0), 0.48), int(round((bar_t + ts * step_s) * SR)), 0.52)

        ost_iv = [12, 15, 19, 15] if root in (40, 45) else [12, 16, 19, 16]
        for st in range(16):
            pos = int(round((bar_t + st * step_s) * SR))
            if st in (0, 6, 10):
                place(base_drums, kick_clip, pos, 0.90)
                kick_samps.append(pos)
            elif (bar >= 8 and st in (2, 8, 14)) or (bar < 8 and st in (2, 12)):
                place(exch_drums, kick_clip, pos, 0.78)
                kick_samps.append(pos)

            if st in (4, 12):
                place(base_drums, snare_clip, pos, 0.84)
            elif bar in (7, 15) and st in (13, 14, 15):
                place(exch_drums, snare_clip, pos, 0.64)

            if st % 2 == 0:
                place(exch_drums, oh_clip if st == 14 else ch_clip, pos, 0.30 if st % 4 == 0 else 0.21, pan=0.64)
                bn = root + (12 if st in (6, 14) else 0)
                place(bass, synth_rock_bass_note(bn, step_s * 1.85), pos, 0.74)
                iv = ost_iv[(st // 2) % len(ost_iv)]
                place(strings, synth_staccato_string(root + iv + 12, step_s * 1.25), pos, 0.28)

            if st in (0, 6, 12):
                place(open_gtr, synth_power_chord_guitar(root + 12, step_s * 2.5, palm_mute=False), pos, 0.50)
            elif st in (2, 3, 4, 8, 9, 10, 14, 15):
                place(chug_gtr, synth_power_chord_guitar(root + 12, step_s * 0.95, palm_mute=True), pos, 0.42)

        chord_triad = [root + 12, root + 15 if root in (40, 45) else root + 16, root + 19, root + 24]
        place(choir, synth_choir_pad(chord_triad, 16 * step_s), int(bar_t * SR), 0.46 if bar >= 8 else 0.34)
        # Soaring high climax counter-brass hits
        place(climax_extra, synth_brass_note(root + 24, 6 * step_s, bright=1.22), int(bar_t * SR), 0.34)
        place(climax_extra, synth_brass_note(root + 19, 4 * step_s, bright=1.15), int(round((bar_t + 8 * step_s) * SR)), 0.30)

    lead_phrases = [
        (0, 0, 76, 3, "lead", 0), (0, 3, 79, 3, "lead", 0), (0, 6, 78, 2, "lead", 0), (0, 8, 76, 4, "lead", 0), (0, 12, 71, 4, "brass", 0),
        (1, 0, 76, 3, "lead", 0), (1, 3, 79, 3, "lead", 0), (1, 6, 81, 4, "lead", 0), (1, 10, 83, 6, "lead", 1),
        (2, 0, 84, 4, "brass", 0), (2, 4, 83, 4, "brass", 0), (2, 8, 81, 4, "lead", 0), (2, 12, 79, 4, "lead", 0),
        (3, 0, 81, 3, "lead", 0), (3, 3, 83, 3, "lead", 0), (3, 6, 81, 4, "lead", 0), (3, 10, 78, 6, "brass", 0),
        (4, 0, 76, 3, "lead", 0), (4, 3, 79, 3, "lead", 0), (4, 6, 83, 4, "lead", 0), (4, 10, 88, 6, "lead", 1),
        (5, 0, 89, 4, "brass", 0), (5, 4, 88, 4, "brass", 0), (5, 8, 86, 4, "lead", 0), (5, 12, 84, 4, "lead", 0),
        (6, 0, 83, 4, "lead", 0), (6, 4, 79, 4, "lead", 0), (6, 8, 81, 4, "brass", 0), (6, 12, 83, 4, "brass", 0),
        (7, 0, 87, 6, "lead", 1), (7, 6, 83, 4, "brass", 0), (7, 10, 81, 3, "brass", 0), (7, 13, 78, 3, "brass", 0),
        (8, 0, 84, 4, "both", 0), (8, 4, 83, 2, "lead", 0), (8, 6, 84, 2, "lead", 0), (8, 8, 88, 8, "both", 1),
        (9, 0, 86, 4, "both", 0), (9, 4, 84, 2, "lead", 0), (9, 6, 86, 2, "lead", 0), (9, 8, 90, 8, "both", 1),
        (10, 0, 91, 6, "both", 1), (10, 6, 88, 4, "lead", 0), (10, 10, 83, 6, "brass", 0),
        (11, 0, 88, 3, "lead", 0), (11, 3, 86, 3, "lead", 0), (11, 6, 84, 4, "lead", 0), (11, 10, 83, 6, "both", 0),
        (12, 0, 81, 4, "both", 0), (12, 4, 84, 4, "lead", 0), (12, 8, 88, 4, "lead", 0), (12, 12, 86, 4, "brass", 0),
        (13, 0, 84, 4, "both", 0), (13, 4, 83, 4, "lead", 0), (13, 8, 81, 4, "lead", 0), (13, 12, 79, 4, "brass", 0),
        (14, 0, 81, 4, "both", 0), (14, 4, 83, 4, "both", 0), (14, 8, 86, 4, "both", 0), (14, 12, 88, 4, "both", 0),
        (15, 0, 87, 8, "both", 1), (15, 8, 83, 4, "brass", 0), (15, 12, 87, 4, "both", 0),
    ]
    for bar, st, midi, ln, who, bend in lead_phrases:
        pos = int(round(((bar * 16 + st) * step_s) * SR))
        dur = ln * step_s
        if who in ("lead", "both"):
            place(lead_gtr, synth_lead_guitar_note(midi, dur * 1.05, vibrato=(ln >= 4), bend_semi=bend * 0.5), pos, 0.58)
        if who in ("brass", "both"):
            place(brass, synth_brass_note(midi - 12, dur * 1.02, bright=1.12), pos, 0.48)
            place(brass, synth_brass_note(midi - 24, dur * 1.02, bright=0.85), pos, 0.30)

    bass = apply_kick_sidechain(bass, kick_samps, bpm, -3.8)
    open_gtr = apply_kick_sidechain(open_gtr, kick_samps, bpm, -2.0)

    neutral = base_drums * 0.94 + bass * 0.92 + add_stereo_reverb(chug_gtr, 0.08) * 0.86
    exchange = exch_drums * 0.88 + add_stereo_reverb(open_gtr, 0.10) * 0.88 + add_stereo_reverb(strings, 0.14) * 0.72
    sparking = add_stereo_delay(add_stereo_reverb(lead_gtr, 0.16), bpm, 0.75, 0.25, 0.22) * 0.94 + add_stereo_reverb(brass, 0.22) * 0.88
    climax = add_stereo_reverb(choir, 0.28) * 0.92 + add_stereo_reverb(climax_extra, 0.22) * 0.85

    return {
        "neutral": cyclic_loop_fade(neutral, exact_len),
        "exchange": cyclic_loop_fade(exchange, exact_len),
        "sparking": cyclic_loop_fade(sparking, exact_len),
        "climax": cyclic_loop_fade(climax, exact_len),
    }


# ---------------------------------------------------------------------------
# Arena 2: Planet Namek 4-Tier Suite (174 BPM, 16 Bars, F Harmonic Minor)
# ---------------------------------------------------------------------------
def build_namek_4tier():
    bpm = 174.0
    bars = 16
    spb = 60.0 / bpm
    step_s = spb / 4.0
    exact_len = int(round(bars * 4 * spb * SR))
    pad_len = exact_len + int(2.0 * SR)
    rng = np.random.default_rng(203)

    base_drums = np.zeros((pad_len, 2))
    exch_drums = np.zeros((pad_len, 2))
    bass = np.zeros((pad_len, 2))
    strings = np.zeros((pad_len, 2))
    chug_gtr = np.zeros((pad_len, 2))
    open_gtr = np.zeros((pad_len, 2))
    lead_gtr = np.zeros((pad_len, 2))
    brass = np.zeros((pad_len, 2))
    choir = np.zeros((pad_len, 2))
    climax_extra = np.zeros((pad_len, 2))

    kick_clip = synth_kick(0.19)
    snare_clip = synth_snare(0.21, rng=rng)
    ch_clip = synth_hihat(False, rng=rng)
    oh_clip = synth_hihat(True, rng=rng)
    crash_clip = synth_crash(1.25, rng=rng)

    prog = [41, 41, 37, 39, 41, 42, 44, 36, 37, 39, 41, 41, 42, 37, 43, 36]
    kick_samps = []

    for bar in range(bars):
        root = prog[bar]
        bar_t = bar * 16 * step_s
        if bar in (0, 4, 8, 12):
            place(exch_drums, crash_clip, int(bar_t * SR), 0.45)
        for ts in (0, 6, 12):
            place(base_drums, synth_timpani(root, 0.45), int(round((bar_t + ts * step_s) * SR)), 0.42)
            place(climax_extra, synth_timpani(root + 12, 0.38), int(round((bar_t + (ts + 2) * step_s) * SR)), 0.44)

        ost_intervals = [12, 15, 19, 15, 12, 19, 20, 19] if root in (41, 37) else [12, 16, 19, 16, 12, 19, 24, 19]
        for st in range(16):
            pos = int(round((bar_t + st * step_s) * SR))
            if st in (0, 6, 8):
                place(base_drums, kick_clip, pos, 0.90)
                kick_samps.append(pos)
            elif st in (2, 10, 14):
                place(exch_drums, kick_clip, pos, 0.74)
                kick_samps.append(pos)
            if st in (4, 12):
                place(base_drums, snare_clip, pos, 0.82)
            elif bar in (7, 15) and st in (14, 15):
                place(exch_drums, snare_clip, pos, 0.64)
            if st % 2 == 0:
                place(exch_drums, oh_clip if st == 14 else ch_clip, pos, 0.28, pan=0.38)
                place(bass, synth_rock_bass_note(root + (12 if st == 14 else 0), step_s * 1.8), pos, 0.74)
                iv = ost_intervals[(st // 2) % len(ost_intervals)]
                place(strings, synth_staccato_string(root + iv + 12, step_s * 1.3), pos, 0.36)
                place(strings, synth_staccato_string(root + iv, step_s * 1.3), pos, 0.26)
            if st in (0, 6):
                place(open_gtr, synth_power_chord_guitar(root + 12, step_s * 2.2, palm_mute=False), pos, 0.46)
            elif st in (2, 4, 10, 12, 14):
                place(chug_gtr, synth_power_chord_guitar(root + 12, step_s * 0.95, palm_mute=True), pos, 0.38)

        chord_triad = [root + 12, root + 15 if root == 41 else root + 16, root + 19, root + 24]
        place(choir, synth_choir_pad(chord_triad, 16 * step_s), int(bar_t * SR), 0.48 if bar >= 8 else 0.36)
        place(climax_extra, synth_brass_note(root + 24, 6 * step_s, bright=1.24), int(bar_t * SR), 0.34)
        place(climax_extra, synth_brass_note(root + 19, 6 * step_s, bright=1.12), int(round((bar_t + 8 * step_s) * SR)), 0.30)

    phrases = [
        (0, 0, 77, 4, "brass", 0), (0, 4, 80, 4, "brass", 0), (0, 8, 79, 4, "brass", 0), (0, 12, 76, 4, "brass", 0),
        (1, 0, 77, 6, "lead", 1), (1, 6, 80, 4, "lead", 0), (1, 10, 84, 6, "both", 0),
        (2, 0, 85, 4, "both", 0), (2, 4, 84, 4, "lead", 0), (2, 8, 82, 4, "lead", 0), (2, 12, 80, 4, "brass", 0),
        (3, 0, 82, 4, "lead", 0), (3, 4, 84, 4, "lead", 0), (3, 8, 82, 4, "brass", 0), (3, 12, 79, 4, "brass", 0),
        (4, 0, 77, 3, "lead", 0), (4, 3, 80, 3, "lead", 0), (4, 6, 84, 4, "lead", 0), (4, 10, 89, 6, "both", 1),
        (5, 0, 90, 4, "both", 0), (5, 4, 89, 4, "brass", 0), (5, 8, 87, 4, "lead", 0), (5, 12, 85, 4, "lead", 0),
        (6, 0, 84, 4, "lead", 0), (6, 4, 80, 4, "brass", 0), (6, 8, 82, 4, "brass", 0), (6, 12, 84, 4, "both", 0),
        (7, 0, 88, 8, "both", 1), (7, 8, 84, 4, "brass", 0), (7, 12, 88, 4, "brass", 0),
        (8, 0, 85, 4, "both", 0), (8, 4, 84, 2, "lead", 0), (8, 6, 85, 2, "lead", 0), (8, 8, 89, 8, "both", 1),
        (9, 0, 87, 4, "both", 0), (9, 4, 85, 2, "lead", 0), (9, 6, 87, 2, "lead", 0), (9, 8, 91, 8, "both", 1),
        (10, 0, 92, 6, "both", 1), (10, 6, 89, 4, "lead", 0), (10, 10, 84, 6, "brass", 0),
        (11, 0, 89, 3, "lead", 0), (11, 3, 87, 3, "lead", 0), (11, 6, 85, 4, "lead", 0), (11, 10, 84, 6, "both", 0),
        (12, 0, 90, 4, "both", 0), (12, 4, 89, 4, "lead", 0), (12, 8, 85, 4, "lead", 0), (12, 12, 84, 4, "brass", 0),
        (13, 0, 85, 4, "both", 0), (13, 4, 84, 4, "lead", 0), (13, 8, 82, 4, "lead", 0), (13, 12, 80, 4, "brass", 0),
        (14, 0, 82, 4, "both", 0), (14, 4, 85, 4, "both", 0), (14, 8, 88, 8, "both", 1),
        (15, 0, 88, 6, "both", 0), (15, 6, 84, 4, "brass", 0), (15, 10, 88, 6, "both", 1),
    ]
    for bar, st, midi, ln, who, bend in phrases:
        pos = int(round(((bar * 16 + st) * step_s) * SR))
        dur = ln * step_s
        if who in ("lead", "both"):
            place(lead_gtr, synth_lead_guitar_note(midi, dur * 1.05, vibrato=(ln >= 4), bend_semi=bend * 0.5), pos, 0.56)
        if who in ("brass", "both"):
            place(brass, synth_brass_note(midi - 12, dur * 1.02, bright=1.15), pos, 0.52)
            place(brass, synth_brass_note(midi - 24, dur * 1.02, bright=0.88), pos, 0.34)

    bass = apply_kick_sidechain(bass, kick_samps, bpm, -3.8)
    strings = apply_kick_sidechain(strings, kick_samps, bpm, -2.0)

    neutral = base_drums * 0.94 + bass * 0.92 + add_stereo_reverb(chug_gtr, 0.08) * 0.80
    exchange = exch_drums * 0.86 + add_stereo_reverb(strings, 0.14) * 0.92 + add_stereo_reverb(open_gtr, 0.08) * 0.80
    sparking = add_stereo_delay(add_stereo_reverb(lead_gtr, 0.16), bpm, 0.75, 0.25, 0.20) * 0.92 + add_stereo_reverb(brass, 0.24) * 0.92
    climax = add_stereo_reverb(choir, 0.28) * 0.92 + add_stereo_reverb(climax_extra, 0.22) * 0.86

    return {
        "neutral": cyclic_loop_fade(neutral, exact_len),
        "exchange": cyclic_loop_fade(exchange, exact_len),
        "sparking": cyclic_loop_fade(sparking, exact_len),
        "climax": cyclic_loop_fade(climax, exact_len),
    }


# ---------------------------------------------------------------------------
# Arena 3: World Tournament 4-Tier Suite (162 BPM, 8 Bars, A Dorian Stadium Rock)
# ---------------------------------------------------------------------------
def build_tournament_4tier():
    bpm = 162.0
    bars = 8
    spb = 60.0 / bpm
    step_s = spb / 4.0
    exact_len = int(round(bars * 4 * spb * SR))
    pad_len = exact_len + int(2.0 * SR)
    rng = np.random.default_rng(701)

    base_drums = np.zeros((pad_len, 2))
    exch_drums = np.zeros((pad_len, 2))
    bass = np.zeros((pad_len, 2))
    chug_gtr = np.zeros((pad_len, 2))
    open_gtr = np.zeros((pad_len, 2))
    strings = np.zeros((pad_len, 2))
    lead_gtr = np.zeros((pad_len, 2))
    brass = np.zeros((pad_len, 2))
    choir = np.zeros((pad_len, 2))
    climax_extra = np.zeros((pad_len, 2))

    kick_clip = synth_kick(0.21)
    snare_clip = synth_snare(0.19, rng=rng)
    ch_clip = synth_hihat(False, rng=rng)
    oh_clip = synth_hihat(True, rng=rng)
    crash_clip = synth_crash(1.15, rng=rng)

    roots = [45, 45, 48, 50, 52, 50, 48, 47]
    mel = [69, 72, 74, 76, 79, 76, 74, 72, 71, 74, 76, 79, 81, 79, 76, 74]
    kick_samps = []

    for bar in range(bars):
        rt = roots[bar]
        bar_t = bar * 16 * step_s
        if bar in (0, 4):
            place(exch_drums, crash_clip, int(bar_t * SR), 0.44)
        for ts in (0, 6, 12, 14) if bar == 7 else (0, 8):
            place(climax_extra, synth_timpani(rt - 12, 0.46), int(round((bar_t + ts * step_s) * SR)), 0.50)

        for st in range(16):
            pos = int(round((bar_t + st * step_s) * SR))
            if st in (0, 8):
                place(base_drums, kick_clip, pos, 0.88)
                kick_samps.append(pos)
            elif st in (6, 14):
                place(exch_drums, kick_clip, pos, 0.72)
                kick_samps.append(pos)
            if st in (4, 12):
                place(base_drums, snare_clip, pos, 0.80)
            elif bar in (3, 7) and st in (14, 15):
                place(exch_drums, snare_clip, pos, 0.62)
            if st % 2 == 0:
                place(exch_drums, oh_clip if st == 14 else ch_clip, pos, 0.28, pan=0.60)
                place(bass, synth_rock_bass_note(rt - 12 + (12 if st == 14 else 0), step_s * 1.8), pos, 0.70)
            if st in (0, 6, 12):
                place(open_gtr, synth_power_chord_guitar(rt, step_s * 2.4, palm_mute=False), pos, 0.48)
            elif st in (2, 4, 8, 10, 14):
                place(chug_gtr, synth_power_chord_guitar(rt, step_s * 1.0, palm_mute=True), pos, 0.38)
            if st % 4 == 0:
                place(strings, synth_staccato_string(rt + 12 + (7 if st == 8 else 0), step_s * 1.6), pos, 0.30)

        for s in range(2):
            idx = (bar * 2 + s) % len(mel)
            pos = int(round((bar_t + s * 8 * step_s) * SR))
            note = mel[idx]
            place(brass, synth_brass_note(note, spb * 1.65, bright=1.25), pos, 0.48)
            place(brass, synth_brass_note(note - 5, spb * 1.55, bright=0.95), pos, 0.32)
            place(lead_gtr, synth_lead_guitar_note(note + 12, spb * 1.45, vibrato=True), pos + int(0.5 * spb * SR), 0.46)
            place(climax_extra, synth_brass_note(note + 12, spb * 1.4, bright=1.28), pos, 0.30)

        place(choir, synth_choir_pad([rt + 12, rt + 15 if rt in (45, 52) else rt + 16, rt + 19], 16 * step_s), int(bar_t * SR), 0.42)

    bass = apply_kick_sidechain(bass, kick_samps, bpm, -3.5)
    neutral = base_drums * 0.92 + bass * 0.90 + add_stereo_reverb(chug_gtr, 0.10) * 0.84
    exchange = exch_drums * 0.88 + add_stereo_reverb(open_gtr, 0.14) * 0.88 + add_stereo_reverb(strings, 0.16) * 0.72
    sparking = add_stereo_delay(add_stereo_reverb(lead_gtr, 0.20), bpm, 0.75, 0.24, 0.20) * 0.92 + add_stereo_reverb(brass, 0.22) * 0.90
    climax = add_stereo_reverb(choir, 0.26) * 0.90 + add_stereo_reverb(climax_extra, 0.24) * 0.88

    return {
        "neutral": cyclic_loop_fade(neutral, exact_len),
        "exchange": cyclic_loop_fade(exchange, exact_len),
        "sparking": cyclic_loop_fade(sparking, exact_len),
        "climax": cyclic_loop_fade(climax, exact_len),
    }


# ---------------------------------------------------------------------------
# Arena 4: Hyperbolic Time Chamber 4-Tier Suite (154 BPM, 8 Bars, E Aeolian)
# ---------------------------------------------------------------------------
def build_time_chamber_4tier():
    bpm = 154.0
    bars = 8
    spb = 60.0 / bpm
    step_s = spb / 4.0
    exact_len = int(round(bars * 4 * spb * SR))
    pad_len = exact_len + int(2.0 * SR)
    rng = np.random.default_rng(808)

    base_drums = np.zeros((pad_len, 2))
    exch_drums = np.zeros((pad_len, 2))
    bass = np.zeros((pad_len, 2))
    chug_gtr = np.zeros((pad_len, 2))
    open_gtr = np.zeros((pad_len, 2))
    arp_str = np.zeros((pad_len, 2))
    lead_gtr = np.zeros((pad_len, 2))
    brass = np.zeros((pad_len, 2))
    choir = np.zeros((pad_len, 2))
    climax_extra = np.zeros((pad_len, 2))

    kick_clip = synth_kick(0.24)
    snare_clip = synth_snare(0.22, rng=rng)
    ch_clip = synth_hihat(False, rng=rng)
    oh_clip = synth_hihat(True, rng=rng)
    crash_clip = synth_crash(1.35, rng=rng)

    roots = [40, 43, 45, 47, 48, 45, 43, 42]
    chords = [[64, 67, 71], [67, 71, 74], [69, 72, 76], [71, 74, 78]]
    kick_samps = []

    for bar in range(bars):
        rt = roots[bar]
        ch = chords[bar % len(chords)]
        bar_t = bar * 16 * step_s
        if bar in (0, 4):
            place(exch_drums, crash_clip, int(bar_t * SR), 0.40)
        place(choir, synth_choir_pad([m for m in ch] + [ch[0] - 12], 16 * step_s), int(bar_t * SR), 0.48)
        for ts in (0, 10, 14):
            place(climax_extra, synth_timpani(rt - 12, 0.55), int(round((bar_t + ts * step_s) * SR)), 0.46)

        for st in range(16):
            pos = int(round((bar_t + st * step_s) * SR))
            if st in (0, 6, 10):
                place(base_drums, kick_clip, pos, 0.80)
                kick_samps.append(pos)
            elif st in (2, 14):
                place(exch_drums, kick_clip, pos, 0.66)
                kick_samps.append(pos)
            if st == 8:
                place(base_drums, snare_clip, pos, 0.72)
            elif st == 4 or (bar in (3, 7) and st in (12, 14)):
                place(exch_drums, snare_clip, pos, 0.52)
            if st % 2 == 0:
                place(exch_drums, oh_clip if st == 14 else ch_clip, pos, 0.24, pan=0.42)
                place(bass, synth_rock_bass_note(rt - 12, step_s * 1.9), pos, 0.66)
                arp_m = ch[(st // 2) % len(ch)] + (12 if (st // 2) % 4 == 3 else 0)
                place(arp_str, synth_staccato_string(arp_m, step_s * 1.4), pos, 0.34)
            if st in (0, 8):
                place(open_gtr, synth_power_chord_guitar(rt, step_s * 3.0, palm_mute=False), pos, 0.42)
            elif st in (4, 12):
                place(chug_gtr, synth_power_chord_guitar(rt, step_s * 1.4, palm_mute=True), pos, 0.36)

        for k in range(4):
            pos = int(round((bar_t + k * 4 * step_s) * SR))
            n_midi = ch[k % len(ch)] + 12
            place(lead_gtr, synth_lead_guitar_note(n_midi, spb * 0.92, vibrato=(k == 3)), pos, 0.48)
            if k in (0, 2):
                place(brass, synth_brass_note(ch[0], spb * 1.55, bright=1.08), pos, 0.38)
                place(climax_extra, synth_brass_note(ch[2] + 12, spb * 1.45, bright=1.20), pos, 0.30)

    bass = apply_kick_sidechain(bass, kick_samps, bpm, -3.2)
    neutral = add_stereo_reverb(base_drums * 0.90 + bass * 0.88 + chug_gtr * 0.78, 0.20)
    exchange = exch_drums * 0.84 + add_stereo_reverb(open_gtr, 0.22) * 0.84 + add_stereo_reverb(arp_str, 0.24) * 0.88
    sparking = add_stereo_delay(add_stereo_reverb(lead_gtr, 0.28), bpm, 0.75, 0.30, 0.24) * 0.92 + add_stereo_reverb(brass, 0.28) * 0.86
    climax = add_stereo_reverb(choir, 0.34) * 0.94 + add_stereo_reverb(climax_extra, 0.28) * 0.86

    return {
        "neutral": cyclic_loop_fade(neutral, exact_len),
        "exchange": cyclic_loop_fade(exchange, exact_len),
        "sparking": cyclic_loop_fade(sparking, exact_len),
        "climax": cyclic_loop_fade(climax, exact_len),
    }


# ---------------------------------------------------------------------------
# Arena 5: Cell Games Ring 4-Tier Suite (164 BPM, 16 Bars, D Harmonic Minor)
# Heroic Orchestral-Rock + Regal Perfect Cell Baroque-Synth Harpsichord!
# ---------------------------------------------------------------------------
def build_cell_games_4tier():
    bpm = 164.0
    bars = 16
    spb = 60.0 / bpm
    step_s = spb / 4.0
    exact_len = int(round(bars * 4 * spb * SR))
    pad_len = exact_len + int(2.0 * SR)
    rng = np.random.default_rng(1701)

    base_drums = np.zeros((pad_len, 2))
    exch_drums = np.zeros((pad_len, 2))
    bass = np.zeros((pad_len, 2))
    chug_gtr = np.zeros((pad_len, 2))
    open_gtr = np.zeros((pad_len, 2))
    harpsi_str = np.zeros((pad_len, 2))
    lead_gtr = np.zeros((pad_len, 2))
    brass = np.zeros((pad_len, 2))
    choir = np.zeros((pad_len, 2))
    climax_extra = np.zeros((pad_len, 2))

    kick_clip = synth_kick(0.20)
    snare_clip = synth_snare(0.22, rng=rng)
    ch_clip = synth_hihat(False, rng=rng)
    oh_clip = synth_hihat(True, rng=rng)
    crash_clip = synth_crash(1.30, rng=rng)

    # D Harmonic Minor regal heroic Cell Games march:
    # A (0-7): Dm - Dm - Bb - A7 | Dm - Gm - Bb - A7 (C# raised 7th tension!)
    # B (8-15): Bb - C - Dm - Dm | Gm - Bb - C - A7 (SSJ2 Gohan vs Super Perfect Cell!)
    prog = [38, 38, 46, 45, 38, 43, 46, 45, 46, 48, 38, 38, 43, 46, 48, 45]
    kick_samps = []

    for bar in range(bars):
        root = prog[bar]
        bar_t = bar * 16 * step_s
        if bar in (0, 4, 8, 12):
            place(exch_drums, crash_clip, int(bar_t * SR), 0.46)
        # Orchestral war timpani driving Cell Games showdown
        for ts in (0, 6, 12) if bar % 2 == 0 else (0, 8, 12, 14):
            place(climax_extra, synth_timpani(root, 0.48), int(round((bar_t + ts * step_s) * SR)), 0.52)

        is_minor = root in (38, 43)
        arp_iv = [12, 15, 19, 24, 19, 15, 19, 22] if is_minor else [12, 16, 19, 24, 19, 16, 19, 22 if root == 45 else 24]
        for st in range(16):
            pos = int(round((bar_t + st * step_s) * SR))
            if st in (0, 6, 10):
                place(base_drums, kick_clip, pos, 0.92)
                kick_samps.append(pos)
            elif (bar >= 8 and st in (2, 8, 14)) or (bar < 8 and st in (3, 14)):
                place(exch_drums, kick_clip, pos, 0.78)
                kick_samps.append(pos)

            if st in (4, 12):
                place(base_drums, snare_clip, pos, 0.86)
            elif bar in (7, 15) and st in (13, 14, 15):
                place(exch_drums, snare_clip, pos, 0.66)

            if st % 2 == 0:
                place(exch_drums, oh_clip if st == 14 else ch_clip, pos, 0.28, pan=0.62)
                bn = root + (12 if st in (6, 14) else 0)
                place(bass, synth_rock_bass_note(bn, step_s * 1.85), pos, 0.74)
                iv = arp_iv[(st // 2) % len(arp_iv)]
                place(harpsi_str, synth_cell_harpsichord_arp(root + iv + 12, step_s * 1.45), pos, 0.34)
                place(harpsi_str, synth_staccato_string(root + iv, step_s * 1.3), pos, 0.28)

            if st in (0, 6, 12):
                place(open_gtr, synth_power_chord_guitar(root + 12, step_s * 2.5, palm_mute=False), pos, 0.48)
            elif st in (2, 3, 4, 8, 9, 10, 14, 15):
                place(chug_gtr, synth_power_chord_guitar(root + 12, step_s * 0.95, palm_mute=True), pos, 0.40)

        triad = [root + 12, root + (15 if is_minor else 16), root + 19, root + 24]
        place(choir, synth_choir_pad(triad, 16 * step_s), int(bar_t * SR), 0.48 if bar >= 8 else 0.36)
        place(climax_extra, synth_brass_note(root + 24, 6 * step_s, bright=1.24), int(bar_t * SR), 0.34)
        place(climax_extra, synth_brass_note(root + 19, 5 * step_s, bright=1.16), int(round((bar_t + 8 * step_s) * SR)), 0.30)

    # Cell Games Heroic Orchestral-Rock Theme (D Harmonic Minor: D E F G A Bb C#)
    phrases = [
        (0, 0, 74, 4, "brass", 0), (0, 4, 77, 4, "brass", 0), (0, 8, 81, 4, "lead", 0), (0, 12, 79, 4, "lead", 0),
        (1, 0, 77, 3, "lead", 0), (1, 3, 76, 3, "lead", 0), (1, 6, 74, 4, "lead", 0), (1, 10, 81, 6, "both", 1),
        (2, 0, 82, 4, "both", 0), (2, 4, 81, 4, "lead", 0), (2, 8, 79, 4, "lead", 0), (2, 12, 77, 4, "brass", 0),
        (3, 0, 85, 6, "both", 1), (3, 6, 81, 4, "brass", 0), (3, 10, 79, 3, "lead", 0), (3, 13, 76, 3, "brass", 0),
        (4, 0, 74, 3, "lead", 0), (4, 3, 77, 3, "lead", 0), (4, 6, 81, 4, "lead", 0), (4, 10, 86, 6, "both", 1),
        (5, 0, 86, 4, "both", 0), (5, 4, 84, 4, "lead", 0), (5, 8, 82, 4, "lead", 0), (5, 12, 79, 4, "brass", 0),
        (6, 0, 82, 4, "lead", 0), (6, 4, 81, 4, "lead", 0), (6, 8, 79, 4, "brass", 0), (6, 12, 81, 4, "brass", 0),
        (7, 0, 85, 8, "both", 1), (7, 8, 81, 4, "brass", 0), (7, 12, 85, 4, "both", 0),
        # Bars 8-15: SSJ2 Gohan / Cell Games Overdrive Chorus!
        (8, 0, 82, 4, "both", 0), (8, 4, 81, 2, "lead", 0), (8, 6, 82, 2, "lead", 0), (8, 8, 86, 8, "both", 1),
        (9, 0, 84, 4, "both", 0), (9, 4, 82, 2, "lead", 0), (9, 6, 84, 2, "lead", 0), (9, 8, 88, 8, "both", 1),
        (10, 0, 89, 6, "both", 1), (10, 6, 86, 4, "lead", 0), (10, 10, 81, 6, "brass", 0),
        (11, 0, 86, 3, "lead", 0), (11, 3, 84, 3, "lead", 0), (11, 6, 82, 4, "lead", 0), (11, 10, 81, 6, "both", 0),
        (12, 0, 79, 4, "both", 0), (12, 4, 82, 4, "lead", 0), (12, 8, 86, 4, "lead", 0), (12, 12, 84, 4, "brass", 0),
        (13, 0, 82, 4, "both", 0), (13, 4, 81, 4, "lead", 0), (13, 8, 79, 4, "lead", 0), (13, 12, 77, 4, "brass", 0),
        (14, 0, 79, 4, "both", 0), (14, 4, 81, 4, "both", 0), (14, 8, 84, 4, "both", 0), (14, 12, 86, 4, "both", 0),
        (15, 0, 85, 8, "both", 1), (15, 8, 81, 4, "brass", 0), (15, 12, 85, 4, "both", 1),
    ]
    for bar, st, midi, ln, who, bend in phrases:
        pos = int(round(((bar * 16 + st) * step_s) * SR))
        dur = ln * step_s
        if who in ("lead", "both"):
            place(lead_gtr, synth_lead_guitar_note(midi, dur * 1.05, vibrato=(ln >= 4), bend_semi=bend * 0.5), pos, 0.58)
        if who in ("brass", "both"):
            place(brass, synth_brass_note(midi - 12, dur * 1.02, bright=1.18), pos, 0.52)
            place(brass, synth_brass_note(midi - 24, dur * 1.02, bright=0.90), pos, 0.34)

    bass = apply_kick_sidechain(bass, kick_samps, bpm, -3.8)
    open_gtr = apply_kick_sidechain(open_gtr, kick_samps, bpm, -2.0)

    neutral = base_drums * 0.94 + bass * 0.92 + add_stereo_reverb(chug_gtr, 0.09) * 0.84
    exchange = exch_drums * 0.86 + add_stereo_reverb(open_gtr, 0.10) * 0.86 + add_stereo_reverb(harpsi_str, 0.16) * 0.90
    sparking = add_stereo_delay(add_stereo_reverb(lead_gtr, 0.18), bpm, 0.75, 0.25, 0.22) * 0.94 + add_stereo_reverb(brass, 0.24) * 0.90
    climax = add_stereo_reverb(choir, 0.30) * 0.94 + add_stereo_reverb(climax_extra, 0.24) * 0.86

    return {
        "neutral": cyclic_loop_fade(neutral, exact_len),
        "exchange": cyclic_loop_fade(exchange, exact_len),
        "sparking": cyclic_loop_fade(sparking, exact_len),
        "climax": cyclic_loop_fade(climax, exact_len),
    }


# ---------------------------------------------------------------------------
# Arena 6: Ruined West City 4-Tier Suite (158 BPM, 16 Bars, C Minor Synth-Rock)
# Tense Dramatic Apocalyptic Synth-Rock (Future Trunks Last-Stand Vibe)!
# ---------------------------------------------------------------------------
def build_west_city_4tier():
    bpm = 158.0
    bars = 16
    spb = 60.0 / bpm
    step_s = spb / 4.0
    exact_len = int(round(bars * 4 * spb * SR))
    pad_len = exact_len + int(2.0 * SR)
    rng = np.random.default_rng(1702)

    base_drums = np.zeros((pad_len, 2))
    exch_drums = np.zeros((pad_len, 2))
    bass = np.zeros((pad_len, 2))
    chug_gtr = np.zeros((pad_len, 2))
    open_gtr = np.zeros((pad_len, 2))
    synth_arp = np.zeros((pad_len, 2))
    lead_gtr = np.zeros((pad_len, 2))
    brass = np.zeros((pad_len, 2))
    choir = np.zeros((pad_len, 2))
    climax_extra = np.zeros((pad_len, 2))

    kick_clip = synth_kick(0.22)
    snare_clip = synth_snare(0.24, rng=rng)
    ch_clip = synth_hihat(False, rng=rng)
    oh_clip = synth_hihat(True, rng=rng)
    crash_clip = synth_crash(1.35, rng=rng)

    # C Minor / Phrygian dramatic apocalyptic progression:
    # Cm - Cm - Ab - Bb | Cm - Db(Phrygian dread!) - Ab - G7
    # Ab - Bb - Cm - Eb | Fm - Ab - Bb - G7 (Future Trunks defiant climax!)
    prog = [36, 36, 44, 46, 36, 37, 44, 43, 44, 46, 36, 39, 41, 44, 46, 43]
    kick_samps = []

    for bar in range(bars):
        root = prog[bar]
        bar_t = bar * 16 * step_s
        if bar in (0, 4, 8, 12):
            place(exch_drums, crash_clip, int(bar_t * SR), 0.46)
        for ts in (0, 6, 12) if bar % 2 == 0 else (0, 8, 11, 14):
            place(climax_extra, synth_timpani(root, 0.52), int(round((bar_t + ts * step_s) * SR)), 0.52)

        is_minor = root in (36, 41)
        arp_seq = [12, 15, 19, 24, 19, 15, 19, 22] if is_minor else [12, 16, 19, 24, 19, 16, 19, 24]
        for st in range(16):
            pos = int(round((bar_t + st * step_s) * SR))
            if st in (0, 6, 10):
                place(base_drums, kick_clip, pos, 0.92)
                kick_samps.append(pos)
            elif (bar >= 8 and st in (2, 8, 14)) or (bar < 8 and st in (3, 14)):
                place(exch_drums, kick_clip, pos, 0.78)
                kick_samps.append(pos)

            if st in (4, 12):
                place(base_drums, snare_clip, pos, 0.88)
            elif bar in (7, 15) and st in (13, 14, 15):
                place(exch_drums, snare_clip, pos, 0.68)

            # Driving 16th-note apocalyptic analog synth-bass pulse on neutral
            if st % 2 == 0:
                place(exch_drums, oh_clip if st == 14 else ch_clip, pos, 0.28, pan=0.40)
                bn = root + (12 if st in (6, 14) else 0)
                place(bass, synth_dark_analog_bass(bn, step_s * 1.85), pos, 0.78)
            else:
                place(bass, synth_dark_analog_bass(root, step_s * 0.95), pos, 0.42)

            # Urgent 16th cyberpunk/apocalyptic synth arpeggio + strings on exchange!
            iv = arp_seq[st % len(arp_seq)]
            if st % 2 == 0:
                place(synth_arp, synth_cyber_arp_note(root + iv + 12, step_s * 1.4), pos, 0.36)
                place(synth_arp, synth_staccato_string(root + iv, step_s * 1.25), pos, 0.26)
            else:
                place(synth_arp, synth_cyber_arp_note(root + iv + 12, step_s * 0.9), pos, 0.22)

            if st in (0, 6, 12):
                place(open_gtr, synth_power_chord_guitar(root + 12, step_s * 2.5, palm_mute=False), pos, 0.50)
            elif st in (2, 4, 8, 10, 14):
                place(chug_gtr, synth_power_chord_guitar(root + 12, step_s * 1.0, palm_mute=True), pos, 0.42)

        triad = [root + 12, root + (15 if is_minor else 16), root + 19, root + 24]
        place(choir, synth_choir_pad(triad, 16 * step_s), int(bar_t * SR), 0.50 if bar >= 8 else 0.36)
        place(climax_extra, synth_brass_note(root + 24, 6 * step_s, bright=1.18), int(bar_t * SR), 0.34)
        place(climax_extra, synth_brass_note(root + 19, 6 * step_s, bright=1.10), int(round((bar_t + 8 * step_s) * SR)), 0.30)

    # Defiant Melancholic Future Trunks Synth-Rock Anthem (C Minor: C D Eb F G Ab Bb / B)
    phrases = [
        (0, 0, 72, 4, "lead", 0), (0, 4, 75, 4, "lead", 0), (0, 8, 79, 4, "brass", 0), (0, 12, 77, 4, "lead", 0),
        (1, 0, 75, 4, "lead", 0), (1, 4, 74, 4, "lead", 0), (1, 8, 72, 8, "both", 1),
        (2, 0, 80, 4, "both", 0), (2, 4, 79, 4, "lead", 0), (2, 8, 75, 4, "lead", 0), (2, 12, 74, 4, "brass", 0),
        (3, 0, 77, 4, "lead", 0), (3, 4, 75, 4, "lead", 0), (3, 8, 74, 8, "brass", 0),
        (4, 0, 72, 3, "lead", 0), (4, 3, 75, 3, "lead", 0), (4, 6, 79, 4, "lead", 0), (4, 10, 84, 6, "both", 1),
        (5, 0, 85, 4, "both", 0), (5, 4, 84, 4, "brass", 0), (5, 8, 80, 4, "lead", 0), (5, 12, 79, 4, "lead", 0),
        (6, 0, 80, 4, "lead", 0), (6, 4, 79, 4, "lead", 0), (6, 8, 77, 4, "brass", 0), (6, 12, 75, 4, "brass", 0),
        (7, 0, 83, 8, "both", 1), (7, 8, 79, 4, "brass", 0), (7, 12, 83, 4, "both", 0),
        # Bars 8-15: Future Hope Overdrive Climax!
        (8, 0, 80, 4, "both", 0), (8, 4, 79, 2, "lead", 0), (8, 6, 80, 2, "lead", 0), (8, 8, 84, 8, "both", 1),
        (9, 0, 82, 4, "both", 0), (9, 4, 80, 2, "lead", 0), (9, 6, 82, 2, "lead", 0), (9, 8, 86, 8, "both", 1),
        (10, 0, 87, 6, "both", 1), (10, 6, 84, 4, "lead", 0), (10, 10, 79, 6, "brass", 0),
        (11, 0, 84, 3, "lead", 0), (11, 3, 82, 3, "lead", 0), (11, 6, 80, 4, "lead", 0), (11, 10, 79, 6, "both", 0),
        (12, 0, 77, 4, "both", 0), (12, 4, 80, 4, "lead", 0), (12, 8, 84, 4, "lead", 0), (12, 12, 82, 4, "brass", 0),
        (13, 0, 80, 4, "both", 0), (13, 4, 79, 4, "lead", 0), (13, 8, 77, 4, "lead", 0), (13, 12, 75, 4, "brass", 0),
        (14, 0, 77, 4, "both", 0), (14, 4, 79, 4, "both", 0), (14, 8, 82, 4, "both", 0), (14, 12, 84, 4, "both", 0),
        (15, 0, 83, 8, "both", 1), (15, 8, 79, 4, "brass", 0), (15, 12, 83, 4, "both", 1),
    ]
    for bar, st, midi, ln, who, bend in phrases:
        pos = int(round(((bar * 16 + st) * step_s) * SR))
        dur = ln * step_s
        if who in ("lead", "both"):
            place(lead_gtr, synth_lead_guitar_note(midi, dur * 1.05, vibrato=(ln >= 4), bend_semi=bend * 0.5), pos, 0.58)
        if who in ("brass", "both"):
            place(brass, synth_brass_note(midi - 12, dur * 1.02, bright=1.10), pos, 0.50)
            place(brass, synth_brass_note(midi - 24, dur * 1.02, bright=0.85), pos, 0.34)

    bass = apply_kick_sidechain(bass, kick_samps, bpm, -3.8)
    open_gtr = apply_kick_sidechain(open_gtr, kick_samps, bpm, -2.0)

    neutral = base_drums * 0.94 + bass * 0.94 + add_stereo_reverb(chug_gtr, 0.10) * 0.82
    exchange = exch_drums * 0.88 + add_stereo_reverb(open_gtr, 0.12) * 0.84 + add_stereo_reverb(synth_arp, 0.18) * 0.90
    sparking = add_stereo_delay(add_stereo_reverb(lead_gtr, 0.18), bpm, 0.75, 0.28, 0.24) * 0.94 + add_stereo_reverb(brass, 0.24) * 0.88
    climax = add_stereo_reverb(choir, 0.32) * 0.94 + add_stereo_reverb(climax_extra, 0.26) * 0.86

    return {
        "neutral": cyclic_loop_fade(neutral, exact_len),
        "exchange": cyclic_loop_fade(exchange, exact_len),
        "sparking": cyclic_loop_fade(sparking, exact_len),
        "climax": cyclic_loop_fade(climax, exact_len),
    }


# ---------------------------------------------------------------------------
# Match Stingers (Fight Launch, Victory Fanfare 136 BPM, Defeat Resolve 92 BPM)
# ---------------------------------------------------------------------------
def build_stinger_fight():
    dur = 1.55
    n = int(dur * SR)
    buf = np.zeros((n, 2))
    rng = np.random.default_rng(204)
    place(buf, synth_timpani(38, 0.6), 0, 0.85)
    place(buf, synth_crash(1.35, rng), 0, 0.58)
    place(buf, synth_power_chord_guitar(50, 1.2, palm_mute=False), 0, 0.72)
    for m in [62, 69, 74]:
        place(buf, synth_brass_note(m, 1.05, bright=1.2), 0, 0.42)
    return add_stereo_reverb(buf, 0.22)


def build_stinger_victory():
    """136 BPM Heroic DBZ Victory Fanfare (Bb -> C -> D Major Picardy Triumph!)."""
    bpm = 136.0
    spb = 60.0 / bpm
    dur = 5.6
    n = int(dur * SR)
    buf = np.zeros((n, 2))
    rng = np.random.default_rng(205)

    events = [
        (0.0, [58, 62, 65, 70], 0.95, 46),
        (1.0, [60, 64, 67, 72], 0.95, 48),
        (2.0, [62, 66, 69, 74], 3.20, 50),
    ]
    for beat, chord, d_beats, root in events:
        pos = int(round(beat * spb * SR))
        d_s = d_beats * spb
        place(buf, synth_crash(1.4, rng), pos, 0.48 if beat == 2.0 else 0.30)
        place(buf, synth_timpani(root - 12, 0.8), pos, 0.75)
        place(buf, synth_power_chord_guitar(root, d_s, palm_mute=False), pos, 0.55)
        place(buf, synth_rock_bass_note(root - 12, d_s), pos, 0.70)
        for m in chord:
            place(buf, synth_brass_note(m, d_s, bright=1.2), pos, 0.36)
        place(buf, synth_lead_guitar_note(chord[-1] + 12, d_s, vibrato=(beat == 2.0), bend_semi=(0.5 if beat == 2.0 else 0)), pos, 0.48)
    for k in range(6):
        place(buf, synth_snare(0.16, rng), int(round((1.5 + k * 0.08) * spb * SR)), 0.32 + k * 0.08)
    place(buf, synth_choir_pad([62, 66, 69, 74], 3.2 * spb), int(round(2.0 * spb * SR)), 0.42)
    return add_stereo_reverb(buf, 0.28)


def build_stinger_defeat():
    """92 BPM Dramatic Minor Brass & Timpani Defeat Resolve."""
    bpm = 92.0
    spb = 60.0 / bpm
    dur = 4.6
    n = int(dur * SR)
    buf = np.zeros((n, 2))
    events = [
        (0.0, [50, 53, 57, 62], 1.5, 38),
        (1.5, [48, 52, 55, 60], 1.5, 36),
        (3.0, [46, 50, 53, 57], 3.2, 34),
    ]
    for beat, chord, d_beats, root in events:
        pos = int(round(beat * spb * SR))
        d_s = min(dur - beat * spb - 0.05, d_beats * spb)
        if d_s <= 0.1:
            continue
        place(buf, synth_timpani(root, 0.9), pos, 0.72)
        for m in chord:
            place(buf, synth_brass_note(m, d_s, bright=0.72), pos, 0.34)
        place(buf, synth_choir_pad(chord, d_s), pos, 0.32)
    return add_stereo_reverb(buf, 0.32)


def cleanup_legacy_2stem_files():
    """Remove superseded v16 *_rhythm.ogg and *_lead.ogg files now replaced by 4-tier stems."""
    removed = 0
    for zone in ("wasteland", "namek", "tournament", "time_chamber"):
        for suffix in ("rhythm", "lead"):
            p = os.path.join(OUT_DIR, f"{zone}_{suffix}.ogg")
            if os.path.isfile(p):
                os.remove(p)
                removed += 1
    if removed:
        print(f"  Cleaned up {removed} legacy 2-stem .ogg files")


def build_all():
    cleanup_legacy_2stem_files()

    lobby = build_lobby_theme()
    st_fight = build_stinger_fight()
    st_win = build_stinger_victory()
    st_lose = build_stinger_defeat()

    suites = [
        ("wasteland", build_wasteland_4tier(), 2.5),
        ("namek", build_namek_4tier(), 2.5),
        ("tournament", build_tournament_4tier(), 3.0),
        ("time_chamber", build_time_chamber_4tier(), 3.0),
        ("cell_games", build_cell_games_4tier(), 2.5),
        ("west_city", build_west_city_4tier(), 2.5),
    ]

    tier_rms = {
        "neutral": -12.0,
        "exchange": -12.5,
        "sparking": -12.5,
        "climax": -13.0,
    }

    outputs = [
        ("lobby_theme", lobby, -12.0, 3.0),
        ("stinger_fight", st_fight, -10.5, 4.0),
        ("stinger_victory", st_win, -11.0, 4.0),
        ("stinger_defeat", st_lose, -13.5, 4.0),
    ]
    for zone, stems, qual in suites:
        for tier in ("neutral", "exchange", "sparking", "climax"):
            outputs.append((f"{zone}_{tier}", stems[tier], tier_rms[tier], qual))

    total_bytes = 0
    for name, sig, rms_db, qual in outputs:
        p = master_music_ogg(name, sig, target_rms_db=rms_db, quality=qual)
        sz = os.path.getsize(p)
        total_bytes += sz
        print(f"  {name}.ogg: {len(sig)/SR:.3f}s, {sz/1024:.1f} KB")
    print(f"Generated {len(outputs)} DBZ 4-tier music stems/stingers in {OUT_DIR} ({total_bytes / (1024*1024):.2f} MB)")


if __name__ == "__main__":
    build_all()
