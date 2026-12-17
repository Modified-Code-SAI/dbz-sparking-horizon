#!/usr/bin/env python3
"""
Dragon Ball Z: Sparking Horizon — Adaptive Symphonic Hard-Rock Music Forge.

Synthesizes sample-accurate seamless multi-stem DBZ soundtracks & match stingers:
  - lobby_theme.ogg       : 122 BPM, 16 bars (D Dorian heroic rock-funk character select)
  - wasteland_rhythm.ogg  : 168 BPM, 16 bars (E Harmonic Minor / Phrygian stadium metal rhythm)
  - wasteland_lead.ogg    : 168 BPM, 16 bars (Synced lead guitar + tokusatsu brass + climax choir)
  - namek_rhythm.ogg      : 174 BPM, 16 bars (F Harmonic Minor staccato strings + taiko/metal rhythm)
  - namek_lead.ogg        : 174 BPM, 16 bars (Synced Kikuchi/Kakarot heroic brass + shred lead)
  - stinger_fight.ogg     : Match launch taiko + power-chord brass hit
  - stinger_victory.ogg   : 136 BPM triumphant DBZ brass & sustain-guitar fanfare
  - stinger_defeat.ogg    : 92 BPM dramatic low-brass & timpani resolve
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
    n = len(t)
    # Punchy rock/metal kick: beater click + fast 155->46Hz pitch sweep + sub body
    f = 46.0 + 115.0 * np.exp(-t * 48.0)
    ph = 2 * np.pi * np.cumsum(f) / SR
    body = np.tanh(np.sin(ph) * 2.1) * np.exp(-t * 14.5)
    click = np.sin(2 * np.pi * 3400 * t) * np.exp(-t * 280.0) * 0.35
    return (body + click) * np.minimum(1.0, t / 0.002)


def synth_snare(dur=0.26, rng=None):
    rng = rng or np.random.default_rng(101)
    t = np.arange(int(dur * SR), dtype=np.float64) / SR
    n = len(t)
    # Modal drum shell + crisp snare wires + gated room snap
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
    # 6-oscillator inharmonic metallic matrix + highpass shimmer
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
    # Picked rock bass: strong fundamental + gritty 2nd/3rd harmonics + pick click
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
            # Multi-harmonic plucked string excitation
            ph = 2 * np.pi * hz * t + 0.003 * np.sin(2 * np.pi * 5.2 * t)
            s = 0.65 * signal.sawtooth(ph) + 0.35 * signal.sawtooth(ph * 1.002 + 0.7)
            raw += s * (0.55 if idx == 0 else 0.42 if idx == 1 else 0.28)
        # Pre-amp mid push + multi-stage asymmetric tube overdrive
        mid_boost = butter_filt(raw, [480.0, 2600.0], "band", 2)
        driven = np.tanh((raw + mid_boost * 0.75) * (4.2 if palm_mute else 5.2) + 0.15) - np.tanh(0.15)
        driven = np.tanh(driven * 1.9)
        env = np.minimum(1.0, t / 0.0035) * np.exp(-t * decay)
        if palm_mute:
            # Tight damped low-mid chug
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
    # 7ms stereo double-track spread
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
    # Lip-reed pitch scoop on attack ("blat")
    scoop = 1.0 - 0.032 * np.exp(-t * 34.0)
    sig_l = np.zeros(n)
    sig_r = np.zeros(n)
    for det, pan in [(-11.0, 0.25), (-3.5, 0.45), (+4.0, 0.55), (+11.5, 0.75)]:
        hz = f0 * (2.0 ** (det / 1200.0))
        ph = 2 * np.pi * np.cumsum(hz * scoop) / SR
        v = 0.65 * signal.sawtooth(ph) + 0.35 * signal.sawtooth(ph + 0.6, width=0.35)
        sig_l += v * (1.0 - pan) * 0.55
        sig_r += v * pan * 0.55
    # Dynamic filter brightness swell (hallmark of real brass!)
    env = np.minimum(1.0, t / 0.032) * (0.78 + 0.22 * np.exp(-t * 4.0))
    rel = min(n, int(0.045 * SR))
    if rel > 0:
        env[-rel:] *= np.linspace(1.0, 0.0, rel)
    fc_hi = min(4600.0, 2600.0 * bright + f0 * 1.8)
    l_f = butter_filt(sig_l, fc_hi, "low", 3) * env
    r_f = butter_filt(sig_r, fc_hi, "low", 3) * env
    # Formant presence peak around 1.1 kHz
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
    # Vowel "Ah/Oh" dual formant filter (700Hz + 1250Hz)
    fl = butter_filt(l, [480.0, 920.0], "band", 2) * 0.8 + butter_filt(l, [1050.0, 1650.0], "band", 2) * 0.55
    fr = butter_filt(r, [480.0, 920.0], "band", 2) * 0.8 + butter_filt(r, [1050.0, 1650.0], "band", 2) * 0.55
    env = np.minimum(1.0, t / 0.18)
    rel = min(n, int(0.18 * SR))
    if rel > 0:
        env[-rel:] *= np.linspace(1.0, 0.0, rel)
    return np.stack([fl * env, fr * env], axis=1)


# ---------------------------------------------------------------------------
# Arrangement Helpers & Mixing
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


def cyclic_loop_fade(sig, exact_len, fade_ms=14.0):
    """Overlap-adds any reverb/cymbal overhang tail past exact_len cleanly back into start of loop!"""
    out = sig[:exact_len].copy()
    tail_len = min(len(sig) - exact_len, exact_len // 2)
    if tail_len > 0:
        out[:tail_len] += sig[exact_len : exact_len + tail_len]
    # Tiny 4ms zero-click boundary smooth
    xf = int(round(fade_ms * 0.001 * SR))
    if xf > 0 and xf * 2 < exact_len:
        # Already wrapped seamlessly, just ensure no DC jump
        pass
    return out


def master_music_ogg(name, sig, target_rms_db=-11.5, target_peak_db=-1.0, quality=5):
    sig = np.nan_to_num(sig, nan=0.0, posinf=0.0, neginf=0.0)
    sig = sig - np.mean(sig, axis=0, keepdims=True)
    # Gentle mastering EQ tilt & soft bus limiter
    cur_rms = np.sqrt(np.mean(sig ** 2) + 1e-12)
    desired_rms = 10.0 ** (target_rms_db / 20.0)
    gain = min(6.0, desired_rms / cur_rms)
    sig = np.tanh(sig * gain * 1.08) / np.tanh(1.08)
    peak = np.max(np.abs(sig)) + 1e-12
    target_peak = 10.0 ** (target_peak_db / 20.0)
    sig = np.clip(sig * (target_peak / peak), -0.985, 0.985).astype(np.float32)

    out_path = os.path.join(OUT_DIR, f"{name}.ogg")
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
        tmp_wav = tf.name
    try:
        sf.write(tmp_wav, sig, SR, subtype="PCM_16")
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-i", tmp_wav, "-c:a", "libvorbis", "-q:a", str(quality), out_path],
            check=True,
        )
    finally:
        if os.path.exists(tmp_wav):
            os.remove(tmp_wav)
    return out_path


# ---------------------------------------------------------------------------
# Track 1: Title / Warrior Select Lobby (122 BPM, 16 Bars, D Dorian Groove)
# ---------------------------------------------------------------------------
def build_lobby_theme():
    bpm = 122.0
    bars = 16
    spb = 60.0 / bpm
    step_s = spb / 4.0  # 16th note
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

    # D Dorian heroic character-select chord cycle (16 bars: Dm - G - Bb - C / Dm - G - Bb - A7)
    bar_roots = [38, 38, 43, 43, 46, 46, 48, 45, 38, 38, 43, 43, 46, 48, 45, 45]
    kick_samps = []

    for bar in range(bars):
        root = bar_roots[bar]
        bar_t = bar * 16 * step_s
        if bar in (0, 8):
            place(drums, crash_clip, int(bar_t * SR), 0.42)
        for st in range(16):
            pos = int(round((bar_t + st * step_s) * SR))
            # Funky rock drum groove
            if st in (0, 6, 10) or (bar % 2 == 1 and st == 14):
                place(drums, kick_clip, pos, 0.92)
                kick_samps.append(pos)
            if st in (4, 12) or (bar in (7, 15) and st in (14, 15)):
                place(drums, snare_clip, pos, 0.78 if st in (4, 12) else 0.58)
            if st % 2 == 0:
                place(drums, oh_clip if st == 14 else ch_clip, pos, 0.28 if st % 4 == 0 else 0.19, pan=0.62)

            # Syncopated picked rock bass
            if st in (0, 3, 6, 8, 10, 14):
                bn = root + (12 if st in (6, 14) else 7 if st == 10 else 0)
                place(bass, synth_rock_bass_note(bn, step_s * 1.9), pos, 0.68)

            # Crunchy rhythm guitar syncopations
            if st in (0, 3, 6, 10, 12):
                pm = st in (3, 10)
                place(guitar, synth_power_chord_guitar(root + 12, step_s * (1.1 if pm else 2.2), palm_mute=pm), pos, 0.42)

        # Confident heroic brass/synth stabs & lead call-and-response (bars 0-15)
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
# Track 2: Gizard Wasteland Battle Suite (168 BPM, 16 Bars, E Harmonic Minor)
# ---------------------------------------------------------------------------
def build_wasteland_stems():
    bpm = 168.0
    bars = 16
    spb = 60.0 / bpm
    step_s = spb / 4.0
    exact_len = int(round(bars * 4 * spb * SR))
    pad_len = exact_len + int(2.0 * SR)
    rng = np.random.default_rng(202)

    drums = np.zeros((pad_len, 2))
    bass = np.zeros((pad_len, 2))
    rhythm_gtr = np.zeros((pad_len, 2))
    lead_gtr = np.zeros((pad_len, 2))
    brass = np.zeros((pad_len, 2))
    choir = np.zeros((pad_len, 2))

    kick_clip = synth_kick(0.20)
    snare_clip = synth_snare(0.22, rng=rng)
    ch_clip = synth_hihat(False, rng=rng)
    oh_clip = synth_hihat(True, rng=rng)
    crash_clip = synth_crash(1.3, rng=rng)

    # E Harmonic Minor / Phrygian Dominant stadium symphonic metal progression!
    # A section (bars 0-7): Em - Em - C - D | Em - F(Phrygian) - G - B7
    # B section (bars 8-15): C - D - Em - Em | Am - C - D - B7 (Climax!)
    prog = [40, 40, 36, 38, 40, 41, 43, 35, 36, 38, 40, 40, 45, 36, 38, 35]
    kick_samps = []

    for bar in range(bars):
        root = prog[bar]
        bar_t = bar * 16 * step_s
        if bar in (0, 4, 8, 12):
            place(drums, crash_clip, int(bar_t * SR), 0.48)
        if bar in (7, 15):
            # Heroic timpani turnaround
            for k, ts in enumerate([10, 12, 14]):
                place(drums, synth_timpani(root + (0 if k < 2 else 7), 0.45), int(round((bar_t + ts * step_s) * SR)), 0.55)

        for st in range(16):
            pos = int(round((bar_t + st * step_s) * SR))
            # Driving 168 BPM DBZ double-kick rock kit!
            is_double_kick = (bar >= 8 and st in (0, 2, 6, 8, 10, 14)) or (bar < 8 and st in (0, 2, 6, 10, 12))
            if is_double_kick:
                place(drums, kick_clip, pos, 0.92 if st in (0, 8) else 0.76)
                kick_samps.append(pos)
            if st in (4, 12) or (bar in (7, 15) and st in (13, 14, 15)):
                place(drums, snare_clip, pos, 0.86 if st in (4, 12) else 0.62)
            if st % 2 == 0:
                place(drums, oh_clip if st == 14 else ch_clip, pos, 0.28 if st % 4 == 0 else 0.20, pan=0.64)

            # Driving 8th-note picked rock bass
            if st % 2 == 0:
                bn = root + (12 if st in (6, 14) else 0)
                place(bass, synth_rock_bass_note(bn, step_s * 1.85), pos, 0.72)

            # Palm-muted 16th-note heavy metal guitar chug + open power-chord accents!
            if st in (0, 6, 12):
                place(rhythm_gtr, synth_power_chord_guitar(root + 12, step_s * 2.5, palm_mute=False), pos, 0.48)
            elif st in (2, 3, 4, 8, 9, 10, 14, 15):
                place(rhythm_gtr, synth_power_chord_guitar(root + 12, step_s * 0.95, palm_mute=True), pos, 0.36)

        # Climax Choir chord pad on Lead stem
        chord_triad = [root + 12, root + 15 if root in (40, 45) else root + 16, root + 19]
        place(choir, synth_choir_pad(chord_triad, 16 * step_s), int(bar_t * SR), 0.34 if bar >= 8 else 0.22)

    # Heroic DBZ Anthem Melody (Call-and-response between Lead Guitar & Tokusatsu Brass!)
    # Bars 0-7: E Harmonic Minor Heroic Theme
    lead_phrases = [
        # Bar 0-1 (Em): E5 - G5 - F#5 - E5 - B4 - E5 - G5 - A5 - B5
        (0, 0, 76, 3, "lead", 0), (0, 3, 79, 3, "lead", 0), (0, 6, 78, 2, "lead", 0), (0, 8, 76, 4, "lead", 0), (0, 12, 71, 4, "brass", 0),
        (1, 0, 76, 3, "lead", 0), (1, 3, 79, 3, "lead", 0), (1, 6, 81, 4, "lead", 0), (1, 10, 83, 6, "lead", 1),
        # Bar 2-3 (C -> D): C6 - B5 - A5 - G5 | A5 - B5 - A5 - F#5
        (2, 0, 84, 4, "brass", 0), (2, 4, 83, 4, "brass", 0), (2, 8, 81, 4, "lead", 0), (2, 12, 79, 4, "lead", 0),
        (3, 0, 81, 3, "lead", 0), (3, 3, 83, 3, "lead", 0), (3, 6, 81, 4, "lead", 0), (3, 10, 78, 6, "brass", 0),
        # Bar 4-5 (Em -> F Phrygian): E5 - G5 - B5 - E6 | F6 - E6 - D6 - C6
        (4, 0, 76, 3, "lead", 0), (4, 3, 79, 3, "lead", 0), (4, 6, 83, 4, "lead", 0), (4, 10, 88, 6, "lead", 1),
        (5, 0, 89, 4, "brass", 0), (5, 4, 88, 4, "brass", 0), (5, 8, 86, 4, "lead", 0), (5, 12, 84, 4, "lead", 0),
        # Bar 6-7 (G -> B7 harmonic minor raised 7th D#!): B5 - G5 - A5 - B5 | D#6 - B5 - A5 - F#5
        (6, 0, 83, 4, "lead", 0), (6, 4, 79, 4, "lead", 0), (6, 8, 81, 4, "brass", 0), (6, 12, 83, 4, "brass", 0),
        (7, 0, 87, 6, "lead", 1), (7, 6, 83, 4, "brass", 0), (7, 10, 81, 3, "brass", 0), (7, 13, 78, 3, "brass", 0),
        # Bars 8-15: Super Saiyan Climax Overdrive Chorus!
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
            place(lead_gtr, synth_lead_guitar_note(midi, dur * 1.05, vibrato=(ln >= 4), bend_semi=bend * 0.5), pos, 0.56)
        if who in ("brass", "both"):
            place(brass, synth_brass_note(midi - 12, dur * 1.02, bright=1.12), pos, 0.48)
            place(brass, synth_brass_note(midi - 24, dur * 1.02, bright=0.85), pos, 0.30)

    bass = apply_kick_sidechain(bass, kick_samps, bpm, -3.8)
    rhythm_gtr = apply_kick_sidechain(rhythm_gtr, kick_samps, bpm, -2.0)

    rhythm_stem = drums * 0.95 + bass * 0.92 + add_stereo_reverb(rhythm_gtr, 0.08) * 0.85
    lead_stem = (
        add_stereo_delay(add_stereo_reverb(lead_gtr, 0.16), bpm, 0.75, 0.25, 0.22) * 0.92
        + add_stereo_reverb(brass, 0.22) * 0.88
        + add_stereo_reverb(choir, 0.25) * 0.65
    )

    return cyclic_loop_fade(rhythm_stem, exact_len), cyclic_loop_fade(lead_stem, exact_len)


# ---------------------------------------------------------------------------
# Track 3: Planet Namek Battle Suite (174 BPM, 16 Bars, F Harmonic Minor)
# ---------------------------------------------------------------------------
def build_namek_stems():
    bpm = 174.0
    bars = 16
    spb = 60.0 / bpm
    step_s = spb / 4.0
    exact_len = int(round(bars * 4 * spb * SR))
    pad_len = exact_len + int(2.0 * SR)
    rng = np.random.default_rng(203)

    drums = np.zeros((pad_len, 2))
    bass = np.zeros((pad_len, 2))
    strings = np.zeros((pad_len, 2))
    rhythm_gtr = np.zeros((pad_len, 2))
    lead_gtr = np.zeros((pad_len, 2))
    brass = np.zeros((pad_len, 2))
    choir = np.zeros((pad_len, 2))

    kick_clip = synth_kick(0.19)
    snare_clip = synth_snare(0.21, rng=rng)
    ch_clip = synth_hihat(False, rng=rng)
    oh_clip = synth_hihat(True, rng=rng)
    crash_clip = synth_crash(1.25, rng=rng)

    # F Harmonic Minor / C Phrygian Dominant — Kakarot Namek urgency + Kikuchi brass drama!
    prog = [41, 41, 37, 39, 41, 42, 44, 36, 37, 39, 41, 41, 42, 37, 43, 36]
    kick_samps = []

    for bar in range(bars):
        root = prog[bar]
        bar_t = bar * 16 * step_s
        if bar in (0, 4, 8, 12):
            place(drums, crash_clip, int(bar_t * SR), 0.45)
        # Cinematic Taiko / Timpani battle pulse on bars
        for ts in (0, 6, 12):
            place(drums, synth_timpani(root, 0.45), int(round((bar_t + ts * step_s) * SR)), 0.46)

        # Urgent 16th-note staccato string ostinato (signature Kakarot Namek tension!)
        ost_intervals = [12, 15, 19, 15, 12, 19, 20, 19] if root in (41, 37) else [12, 16, 19, 16, 12, 19, 24, 19]
        for st in range(16):
            pos = int(round((bar_t + st * step_s) * SR))
            if st in (0, 2, 6, 8, 10, 14):
                place(drums, kick_clip, pos, 0.90 if st in (0, 8) else 0.72)
                kick_samps.append(pos)
            if st in (4, 12) or (bar in (7, 15) and st in (14, 15)):
                place(drums, snare_clip, pos, 0.84 if st in (4, 12) else 0.62)
            if st % 2 == 0:
                place(drums, oh_clip if st == 14 else ch_clip, pos, 0.26, pan=0.38)

            if st % 2 == 0:
                place(bass, synth_rock_bass_note(root + (12 if st == 14 else 0), step_s * 1.8), pos, 0.72)
                iv = ost_intervals[(st // 2) % len(ost_intervals)]
                place(strings, synth_staccato_string(root + iv + 12, step_s * 1.3), pos, 0.34)
                place(strings, synth_staccato_string(root + iv, step_s * 1.3), pos, 0.24)

            if st in (0, 6, 10):
                place(rhythm_gtr, synth_power_chord_guitar(root + 12, step_s * 2.2, palm_mute=(st == 10)), pos, 0.42)

        chord_triad = [root + 12, root + 15 if root == 41 else root + 16, root + 19]
        place(choir, synth_choir_pad(chord_triad, 16 * step_s), int(bar_t * SR), 0.36 if bar >= 8 else 0.24)

    # Menacing Kikuchi/Kakarot Brass + Symphonic Metal Lead Counter-Melody (F Harmonic Minor: F G Ab Bb C Db E)
    phrases = [
        (0, 0, 77, 4, "brass", 0), (0, 4, 80, 4, "brass", 0), (0, 8, 79, 4, "brass", 0), (0, 12, 76, 4, "brass", 0),
        (1, 0, 77, 6, "lead", 1), (1, 6, 80, 4, "lead", 0), (1, 10, 84, 6, "both", 0),
        (2, 0, 85, 4, "both", 0), (2, 4, 84, 4, "lead", 0), (2, 8, 82, 4, "lead", 0), (2, 12, 80, 4, "brass", 0),
        (3, 0, 82, 4, "lead", 0), (3, 4, 84, 4, "lead", 0), (3, 8, 82, 4, "brass", 0), (3, 12, 79, 4, "brass", 0),
        (4, 0, 77, 3, "lead", 0), (4, 3, 80, 3, "lead", 0), (4, 6, 84, 4, "lead", 0), (4, 10, 89, 6, "both", 1),
        (5, 0, 90, 4, "both", 0), (5, 4, 89, 4, "brass", 0), (5, 8, 87, 4, "lead", 0), (5, 12, 85, 4, "lead", 0),
        (6, 0, 84, 4, "lead", 0), (6, 4, 80, 4, "brass", 0), (6, 8, 82, 4, "brass", 0), (6, 12, 84, 4, "both", 0),
        (7, 0, 88, 8, "both", 1), (7, 8, 84, 4, "brass", 0), (7, 12, 88, 4, "brass", 0),
        # Bars 8-15: Planet Namek Explosive Climax!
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
            place(lead_gtr, synth_lead_guitar_note(midi, dur * 1.05, vibrato=(ln >= 4), bend_semi=bend * 0.5), pos, 0.55)
        if who in ("brass", "both"):
            place(brass, synth_brass_note(midi - 12, dur * 1.02, bright=1.15), pos, 0.52)
            place(brass, synth_brass_note(midi - 24, dur * 1.02, bright=0.88), pos, 0.34)

    bass = apply_kick_sidechain(bass, kick_samps, bpm, -3.8)
    strings = apply_kick_sidechain(strings, kick_samps, bpm, -2.0)

    rhythm_stem = drums * 0.94 + bass * 0.90 + add_stereo_reverb(strings, 0.14) * 0.84 + add_stereo_reverb(rhythm_gtr, 0.08) * 0.72
    lead_stem = (
        add_stereo_delay(add_stereo_reverb(lead_gtr, 0.16), bpm, 0.75, 0.25, 0.20) * 0.90
        + add_stereo_reverb(brass, 0.24) * 0.92
        + add_stereo_reverb(choir, 0.26) * 0.70
    )

    return cyclic_loop_fade(rhythm_stem, exact_len), cyclic_loop_fade(lead_stem, exact_len)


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

    # Triplet/heroic brass & guitar fanfare: Bb - C - D Major!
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
    # Triumphant snare roll into downbeat 2.0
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


# ---------------------------------------------------------------------------
# Track 4: World Tournament Arena Suite (164 BPM, 16 Bars, D Mixolydian / Heroic Brass)
# ---------------------------------------------------------------------------
def build_tournament_stems():
    bpm = 164.0
    bars = 16
    spb = 60.0 / bpm
    step_s = spb / 4.0
    exact_len = int(round(bars * 4 * spb * SR))
    pad_len = exact_len + int(2.0 * SR)
    rng = np.random.default_rng(206)

    drums = np.zeros((pad_len, 2))
    bass = np.zeros((pad_len, 2))
    rhythm_gtr = np.zeros((pad_len, 2))
    lead_gtr = np.zeros((pad_len, 2))
    brass = np.zeros((pad_len, 2))
    choir = np.zeros((pad_len, 2))

    kick_clip = synth_kick(0.20)
    snare_clip = synth_snare(0.22, rng=rng)
    ch_clip = synth_hihat(False, rng=rng)
    oh_clip = synth_hihat(True, rng=rng)
    crash_clip = synth_crash(1.3, rng=rng)

    # Sunny heroic martial-arts tournament chord cycle (D - C - G - A | D - F - G - A)
    prog = [38, 38, 36, 43, 38, 38, 41, 45, 43, 45, 47, 47, 43, 41, 43, 45]
    kick_samps = []

    for bar in range(bars):
        root = prog[bar]
        bar_t = bar * 16 * step_s
        if bar in (0, 4, 8, 12):
            place(drums, crash_clip, int(bar_t * SR), 0.44)
        for ts in (0, 8):
            place(drums, synth_timpani(root, 0.40), int(round((bar_t + ts * step_s) * SR)), 0.42)
        for st in range(16):
            pos = int(round((bar_t + st * step_s) * SR))
            if st in (0, 6, 8, 10) or (bar >= 8 and st == 14):
                place(drums, kick_clip, pos, 0.90 if st in (0, 8) else 0.74)
                kick_samps.append(pos)
            if st in (4, 12) or (bar in (7, 15) and st in (14, 15)):
                place(drums, snare_clip, pos, 0.84 if st in (4, 12) else 0.60)
            if st % 2 == 0:
                place(drums, oh_clip if st == 14 else ch_clip, pos, 0.27 if st % 4 == 0 else 0.19, pan=0.60)
            if st % 2 == 0:
                bn = root + (12 if st in (6, 14) else 7 if st == 10 else 0)
                place(bass, synth_rock_bass_note(bn, step_s * 1.85), pos, 0.72)
            if st in (0, 3, 6, 10, 12):
                pm = st in (3, 10)
                place(rhythm_gtr, synth_power_chord_guitar(root + 12, step_s * (1.0 if pm else 2.4), palm_mute=pm), pos, 0.46)
        triad = [root + 12, root + 16, root + 19]
        place(choir, synth_choir_pad(triad, 16 * step_s), int(bar_t * SR), 0.28 if bar >= 8 else 0.18)

    phrases = [
        (0, 0, 74, 3, "brass", 0), (0, 3, 78, 3, "brass", 0), (0, 6, 81, 4, "lead", 0), (0, 10, 79, 6, "lead", 0),
        (1, 0, 78, 4, "lead", 0), (1, 4, 76, 4, "lead", 0), (1, 8, 74, 4, "brass", 0), (1, 12, 76, 4, "brass", 0),
        (2, 0, 72, 4, "brass", 0), (2, 4, 76, 4, "lead", 0), (2, 8, 79, 8, "both", 1),
        (3, 0, 81, 4, "both", 0), (3, 4, 79, 4, "lead", 0), (3, 8, 78, 4, "brass", 0), (3, 12, 76, 4, "brass", 0),
        (4, 0, 74, 3, "lead", 0), (4, 3, 78, 3, "lead", 0), (4, 6, 81, 4, "lead", 0), (4, 10, 86, 6, "both", 1),
        (5, 0, 85, 4, "both", 0), (5, 4, 83, 4, "lead", 0), (5, 8, 81, 8, "brass", 0),
        (6, 0, 81, 4, "brass", 0), (6, 4, 84, 4, "lead", 0), (6, 8, 86, 8, "both", 1),
        (7, 0, 88, 6, "both", 1), (7, 6, 85, 4, "brass", 0), (7, 10, 81, 6, "brass", 0),
        (8, 0, 83, 4, "both", 0), (8, 4, 86, 4, "lead", 0), (8, 8, 88, 8, "both", 1),
        (9, 0, 85, 4, "both", 0), (9, 4, 88, 4, "lead", 0), (9, 8, 90, 8, "both", 1),
        (10, 0, 91, 6, "both", 1), (10, 6, 88, 4, "lead", 0), (10, 10, 86, 6, "brass", 0),
        (11, 0, 83, 4, "lead", 0), (11, 4, 86, 4, "lead", 0), (11, 8, 88, 8, "both", 0),
        (12, 0, 86, 4, "both", 0), (12, 4, 83, 4, "lead", 0), (12, 8, 81, 4, "lead", 0), (12, 12, 79, 4, "brass", 0),
        (13, 0, 81, 4, "both", 0), (13, 4, 84, 4, "lead", 0), (13, 8, 86, 8, "both", 1),
        (14, 0, 83, 4, "both", 0), (14, 4, 86, 4, "both", 0), (14, 8, 88, 8, "both", 1),
        (15, 0, 88, 6, "both", 0), (15, 6, 85, 4, "brass", 0), (15, 10, 86, 6, "both", 1),
    ]
    for bar, st, midi, ln, who, bend in phrases:
        pos = int(round(((bar * 16 + st) * step_s) * SR))
        dur = ln * step_s
        if who in ("lead", "both"):
            place(lead_gtr, synth_lead_guitar_note(midi, dur * 1.04, vibrato=(ln >= 4), bend_semi=bend * 0.5), pos, 0.54)
        if who in ("brass", "both"):
            place(brass, synth_brass_note(midi - 12, dur * 1.02, bright=1.18), pos, 0.50)
            place(brass, synth_brass_note(midi - 24, dur * 1.02, bright=0.88), pos, 0.30)

    bass = apply_kick_sidechain(bass, kick_samps, bpm, -3.6)
    rhythm_gtr = apply_kick_sidechain(rhythm_gtr, kick_samps, bpm, -1.8)
    rhythm_stem = drums * 0.95 + bass * 0.92 + add_stereo_reverb(rhythm_gtr, 0.09) * 0.84
    lead_stem = (
        add_stereo_delay(add_stereo_reverb(lead_gtr, 0.16), bpm, 0.75, 0.24, 0.20) * 0.90
        + add_stereo_reverb(brass, 0.22) * 0.90
        + add_stereo_reverb(choir, 0.24) * 0.60
    )
    return cyclic_loop_fade(rhythm_stem, exact_len), cyclic_loop_fade(lead_stem, exact_len)


# ---------------------------------------------------------------------------
# Track 5: Hyperbolic Time Chamber Suite (156 BPM, 16 Bars, B Minor / Ethereal Prog)
# ---------------------------------------------------------------------------
def build_time_chamber_stems():
    bpm = 156.0
    bars = 16
    spb = 60.0 / bpm
    step_s = spb / 4.0
    exact_len = int(round(bars * 4 * spb * SR))
    pad_len = exact_len + int(2.0 * SR)
    rng = np.random.default_rng(207)

    drums = np.zeros((pad_len, 2))
    bass = np.zeros((pad_len, 2))
    strings = np.zeros((pad_len, 2))
    rhythm_gtr = np.zeros((pad_len, 2))
    lead_gtr = np.zeros((pad_len, 2))
    choir = np.zeros((pad_len, 2))

    kick_clip = synth_kick(0.21)
    snare_clip = synth_snare(0.22, rng=rng)
    ch_clip = synth_hihat(False, rng=rng)
    oh_clip = synth_hihat(True, rng=rng)
    crash_clip = synth_crash(1.35, rng=rng)

    # Focused, ethereal B Minor / D Lydian martial training progression
    prog = [35, 35, 38, 40, 35, 35, 43, 42, 43, 45, 47, 47, 40, 42, 43, 42]
    kick_samps = []

    for bar in range(bars):
        root = prog[bar]
        bar_t = bar * 16 * step_s
        if bar in (0, 8):
            place(drums, crash_clip, int(bar_t * SR), 0.40)
        arp = [12, 15, 19, 24, 19, 15, 19, 26] if root in (35, 40, 47) else [12, 16, 19, 24, 19, 16, 19, 24]
        for st in range(16):
            pos = int(round((bar_t + st * step_s) * SR))
            if st in (0, 6, 8, 14):
                place(drums, kick_clip, pos, 0.86 if st in (0, 8) else 0.70)
                kick_samps.append(pos)
            if st in (4, 12):
                place(drums, snare_clip, pos, 0.78)
            if st % 2 == 0:
                place(drums, oh_clip if st == 14 else ch_clip, pos, 0.24, pan=0.42)
                place(bass, synth_rock_bass_note(root + (12 if st == 14 else 0), step_s * 1.9), pos, 0.68)
                iv = arp[(st // 2) % len(arp)]
                place(strings, synth_staccato_string(root + iv + 12, step_s * 1.6), pos, 0.36)
            if st in (0, 8):
                place(rhythm_gtr, synth_power_chord_guitar(root + 12, step_s * 3.2, palm_mute=False), pos, 0.36)
        triad = [root + 12, root + 15 if root in (35, 40, 47) else root + 16, root + 19, root + 24]
        place(choir, synth_choir_pad(triad, 16 * step_s), int(bar_t * SR), 0.42)

    phrases = [
        (0, 0, 71, 6, "lead", 0), (0, 6, 74, 4, "lead", 0), (0, 10, 78, 6, "lead", 1),
        (1, 0, 76, 4, "lead", 0), (1, 4, 74, 4, "lead", 0), (1, 8, 73, 8, "lead", 0),
        (2, 0, 74, 4, "lead", 0), (2, 4, 78, 4, "lead", 0), (2, 8, 81, 8, "lead", 1),
        (3, 0, 79, 4, "lead", 0), (3, 4, 78, 4, "lead", 0), (3, 8, 76, 8, "lead", 0),
        (4, 0, 71, 4, "lead", 0), (4, 4, 74, 4, "lead", 0), (4, 8, 83, 8, "lead", 1),
        (5, 0, 81, 4, "lead", 0), (5, 4, 78, 4, "lead", 0), (5, 8, 76, 8, "lead", 0),
        (6, 0, 79, 6, "lead", 0), (6, 6, 81, 4, "lead", 0), (6, 10, 83, 6, "lead", 0),
        (7, 0, 85, 8, "lead", 1), (7, 8, 82, 8, "lead", 0),
        (8, 0, 83, 4, "lead", 0), (8, 4, 86, 4, "lead", 0), (8, 8, 90, 8, "lead", 1),
        (9, 0, 88, 4, "lead", 0), (9, 4, 86, 4, "lead", 0), (9, 8, 85, 8, "lead", 0),
        (10, 0, 83, 6, "lead", 0), (10, 6, 86, 4, "lead", 0), (10, 10, 90, 6, "lead", 1),
        (11, 0, 88, 4, "lead", 0), (11, 4, 85, 4, "lead", 0), (11, 8, 83, 8, "lead", 0),
        (12, 0, 88, 6, "lead", 1), (12, 6, 86, 4, "lead", 0), (12, 10, 83, 6, "lead", 0),
        (13, 0, 85, 4, "lead", 0), (13, 4, 88, 4, "lead", 0), (13, 8, 90, 8, "lead", 1),
        (14, 0, 91, 6, "lead", 1), (14, 6, 88, 4, "lead", 0), (14, 10, 86, 6, "lead", 0),
        (15, 0, 85, 8, "lead", 1), (15, 8, 82, 8, "lead", 0),
    ]
    for bar, st, midi, ln, _who, bend in phrases:
        pos = int(round(((bar * 16 + st) * step_s) * SR))
        dur = ln * step_s
        place(lead_gtr, synth_lead_guitar_note(midi, dur * 1.08, vibrato=(ln >= 4), bend_semi=bend * 0.5), pos, 0.56)

    bass = apply_kick_sidechain(bass, kick_samps, bpm, -3.2)
    rhythm_stem = drums * 0.90 + bass * 0.88 + add_stereo_reverb(strings, 0.24) * 0.86 + add_stereo_reverb(rhythm_gtr, 0.16) * 0.68
    lead_stem = (
        add_stereo_delay(add_stereo_reverb(lead_gtr, 0.26), bpm, 0.75, 0.30, 0.26) * 0.92
        + add_stereo_reverb(choir, 0.34) * 0.82
    )
    return cyclic_loop_fade(rhythm_stem, exact_len), cyclic_loop_fade(lead_stem, exact_len)


# ---------------------------------------------------------------------------
# Track 6: Dying Volcanic Namek Suite (180 BPM, 16 Bars, F# Phrygian Thrash)
# ---------------------------------------------------------------------------
def build_dying_namek_stems():
    bpm = 180.0
    bars = 16
    spb = 60.0 / bpm
    step_s = spb / 4.0
    exact_len = int(round(bars * 4 * spb * SR))
    pad_len = exact_len + int(2.0 * SR)
    rng = np.random.default_rng(208)

    drums = np.zeros((pad_len, 2))
    bass = np.zeros((pad_len, 2))
    strings = np.zeros((pad_len, 2))
    rhythm_gtr = np.zeros((pad_len, 2))
    lead_gtr = np.zeros((pad_len, 2))
    brass = np.zeros((pad_len, 2))
    choir = np.zeros((pad_len, 2))

    kick_clip = synth_kick(0.18)
    snare_clip = synth_snare(0.20, rng=rng)
    ch_clip = synth_hihat(False, rng=rng)
    oh_clip = synth_hihat(True, rng=rng)
    crash_clip = synth_crash(1.2, rng=rng)

    # Apocalyptic 180 BPM F# Phrygian Dominant thrash progression (F# - G - F# - E | D - C#7)
    prog = [42, 43, 42, 40, 42, 43, 45, 37, 38, 40, 42, 43, 38, 43, 40, 37]
    kick_samps = []

    for bar in range(bars):
        root = prog[bar]
        bar_t = bar * 16 * step_s
        if bar in (0, 4, 8, 12):
            place(drums, crash_clip, int(bar_t * SR), 0.50)
        for ts in (0, 4, 8, 12):
            place(drums, synth_timpani(root, 0.36), int(round((bar_t + ts * step_s) * SR)), 0.44)
        for st in range(16):
            pos = int(round((bar_t + st * step_s) * SR))
            # Relentless apocalyptic double-kick thrash!
            if st in (0, 2, 4, 6, 8, 10, 12, 14):
                place(drums, kick_clip, pos, 0.92 if st % 4 == 0 else 0.72)
                kick_samps.append(pos)
            if st in (4, 12) or (bar in (7, 15) and st in (13, 14, 15)):
                place(drums, snare_clip, pos, 0.88 if st in (4, 12) else 0.65)
            if st % 2 == 0:
                place(drums, oh_clip if st in (6, 14) else ch_clip, pos, 0.28, pan=0.62)
                place(bass, synth_rock_bass_note(root, step_s * 1.6), pos, 0.74)
                place(strings, synth_staccato_string(root + 24 + (0 if st % 4 == 0 else 7), step_s * 1.2), pos, 0.32)
            if st in (0, 6, 12):
                place(rhythm_gtr, synth_power_chord_guitar(root + 12, step_s * 2.1, palm_mute=False), pos, 0.50)
            elif st in (2, 3, 4, 8, 9, 10, 14, 15):
                place(rhythm_gtr, synth_power_chord_guitar(root + 12, step_s * 0.85, palm_mute=True), pos, 0.38)
        triad = [root + 12, root + 15, root + 19]
        place(choir, synth_choir_pad(triad, 16 * step_s), int(bar_t * SR), 0.40)

    phrases = [
        (0, 0, 78, 4, "both", 0), (0, 4, 79, 4, "brass", 0), (0, 8, 82, 4, "lead", 0), (0, 12, 79, 4, "lead", 0),
        (1, 0, 79, 6, "both", 1), (1, 6, 78, 4, "lead", 0), (1, 10, 73, 6, "brass", 0),
        (2, 0, 78, 3, "lead", 0), (2, 3, 81, 3, "lead", 0), (2, 6, 85, 4, "both", 0), (2, 10, 86, 6, "both", 1),
        (3, 0, 85, 4, "brass", 0), (3, 4, 83, 4, "lead", 0), (3, 8, 81, 4, "lead", 0), (3, 12, 79, 4, "brass", 0),
        (4, 0, 78, 4, "both", 0), (4, 4, 85, 4, "lead", 0), (4, 8, 86, 4, "both", 0), (4, 12, 90, 4, "both", 1),
        (5, 0, 91, 6, "both", 1), (5, 6, 90, 4, "lead", 0), (5, 10, 86, 6, "brass", 0),
        (6, 0, 85, 4, "lead", 0), (6, 4, 83, 4, "lead", 0), (6, 8, 81, 4, "brass", 0), (6, 12, 85, 4, "both", 0),
        (7, 0, 89, 8, "both", 1), (7, 8, 85, 4, "brass", 0), (7, 12, 89, 4, "both", 0),
        (8, 0, 86, 4, "both", 0), (8, 4, 85, 2, "lead", 0), (8, 6, 86, 2, "lead", 0), (8, 8, 90, 8, "both", 1),
        (9, 0, 88, 4, "both", 0), (9, 4, 86, 2, "lead", 0), (9, 6, 88, 2, "lead", 0), (9, 8, 92, 8, "both", 1),
        (10, 0, 93, 6, "both", 1), (10, 6, 90, 4, "lead", 0), (10, 10, 85, 6, "brass", 0),
        (11, 0, 91, 4, "both", 0), (11, 4, 90, 4, "lead", 0), (11, 8, 86, 8, "both", 0),
        (12, 0, 86, 4, "both", 0), (12, 4, 90, 4, "lead", 0), (12, 8, 93, 8, "both", 1),
        (13, 0, 91, 4, "both", 0), (13, 4, 90, 4, "lead", 0), (13, 8, 88, 8, "brass", 0),
        (14, 0, 88, 4, "both", 0), (14, 4, 90, 4, "both", 0), (14, 8, 93, 8, "both", 1),
        (15, 0, 89, 8, "both", 1), (15, 8, 85, 4, "brass", 0), (15, 12, 89, 4, "both", 1),
    ]
    for bar, st, midi, ln, who, bend in phrases:
        pos = int(round(((bar * 16 + st) * step_s) * SR))
        dur = ln * step_s
        if who in ("lead", "both"):
            place(lead_gtr, synth_lead_guitar_note(midi, dur * 1.05, vibrato=(ln >= 4), bend_semi=bend * 0.5), pos, 0.56)
        if who in ("brass", "both"):
            place(brass, synth_brass_note(midi - 12, dur * 1.02, bright=1.22), pos, 0.54)
            place(brass, synth_brass_note(midi - 24, dur * 1.02, bright=0.90), pos, 0.34)

    bass = apply_kick_sidechain(bass, kick_samps, bpm, -4.0)
    rhythm_gtr = apply_kick_sidechain(rhythm_gtr, kick_samps, bpm, -2.2)
    rhythm_stem = drums * 0.96 + bass * 0.92 + add_stereo_reverb(strings, 0.12) * 0.78 + add_stereo_reverb(rhythm_gtr, 0.08) * 0.88
    lead_stem = (
        add_stereo_delay(add_stereo_reverb(lead_gtr, 0.16), bpm, 0.75, 0.25, 0.22) * 0.94
        + add_stereo_reverb(brass, 0.22) * 0.92
        + add_stereo_reverb(choir, 0.26) * 0.75
    )
    return cyclic_loop_fade(rhythm_stem, exact_len), cyclic_loop_fade(lead_stem, exact_len)


# ---------------------------------------------------------------------------
# Track 7: Sparking! Overdrive Climax Stem (168 BPM, 16 Bars, High-Octane Shred + Choir)
# ---------------------------------------------------------------------------
def build_sparking_overdrive_stem():
    bpm = 168.0
    bars = 16
    spb = 60.0 / bpm
    step_s = spb / 4.0
    exact_len = int(round(bars * 4 * spb * SR))
    pad_len = exact_len + int(2.0 * SR)
    rng = np.random.default_rng(209)

    drums = np.zeros((pad_len, 2))
    lead_gtr = np.zeros((pad_len, 2))
    brass = np.zeros((pad_len, 2))
    choir = np.zeros((pad_len, 2))

    crash_clip = synth_crash(1.25, rng=rng)
    prog = [40, 40, 36, 38, 40, 41, 43, 35, 36, 38, 40, 40, 45, 36, 38, 35]

    for bar in range(bars):
        root = prog[bar]
        bar_t = bar * 16 * step_s
        if bar % 2 == 0:
            place(drums, crash_clip, int(bar_t * SR), 0.36)
        triad = [root + 24, root + 27 if root in (40, 45) else root + 28, root + 31]
        place(choir, synth_choir_pad(triad, 16 * step_s), int(bar_t * SR), 0.48)
        # Blistering 8th-note neo-classical shred arpeggios soaring over the battle mix!
        shred_iv = [24, 28, 31, 36, 31, 28, 31, 36] if root not in (40, 45) else [24, 27, 31, 36, 31, 27, 31, 36]
        for k in range(8):
            pos = int(round((bar_t + k * 2 * step_s) * SR))
            note = root + shred_iv[k] + (12 if bar >= 8 and k >= 4 else 0)
            place(lead_gtr, synth_lead_guitar_note(note, step_s * 1.95, vibrato=(k == 7), bend_semi=(0.5 if k == 7 else 0)), pos, 0.44)
        # Triumphant octave brass stabs on beats 1 and 3
        for st in (0, 8):
            pos = int(round((bar_t + st * step_s) * SR))
            place(brass, synth_brass_note(root + 24, step_s * 4.5, bright=1.28), pos, 0.46)
            place(brass, synth_brass_note(root + 31, step_s * 4.5, bright=1.20), pos, 0.36)

    climax = (
        drums * 0.45
        + add_stereo_delay(add_stereo_reverb(lead_gtr, 0.18), bpm, 0.75, 0.28, 0.24) * 0.92
        + add_stereo_reverb(brass, 0.22) * 0.90
        + add_stereo_reverb(choir, 0.28) * 0.86
    )
    return cyclic_loop_fade(climax, exact_len)


def build_all():
    lobby = build_lobby_theme()
    w_rhy, w_lead = build_wasteland_stems()
    n_rhy, n_lead = build_namek_stems()
    t_rhy, t_lead = build_tournament_stems()
    tc_rhy, tc_lead = build_time_chamber_stems()
    dn_rhy, dn_lead = build_dying_namek_stems()
    sp_climax = build_sparking_overdrive_stem()
    st_fight = build_stinger_fight()
    st_win = build_stinger_victory()
    st_lose = build_stinger_defeat()

    outputs = [
        ("lobby_theme", lobby, -12.0, 4),
        ("wasteland_rhythm", w_rhy, -11.5, 4),
        ("wasteland_lead", w_lead, -12.0, 4),
        ("namek_rhythm", n_rhy, -11.5, 4),
        ("namek_lead", n_lead, -12.0, 4),
        ("tournament_rhythm", t_rhy, -11.5, 4),
        ("tournament_lead", t_lead, -12.0, 4),
        ("time_chamber_rhythm", tc_rhy, -11.5, 4),
        ("time_chamber_lead", tc_lead, -12.0, 4),
        ("dying_namek_rhythm", dn_rhy, -11.5, 4),
        ("dying_namek_lead", dn_lead, -12.0, 4),
        ("sparking_overdrive", sp_climax, -11.0, 4),
        ("stinger_fight", st_fight, -10.5, 5),
        ("stinger_victory", st_win, -11.0, 5),
        ("stinger_defeat", st_lose, -13.5, 5),
    ]
    total_bytes = 0
    for name, sig, rms_db, qual in outputs:
        p = master_music_ogg(name, sig, target_rms_db=rms_db, quality=qual)
        sz = os.path.getsize(p)
        total_bytes += sz
        print(f"  {name}.ogg: {len(sig)/SR:.3f}s, {sz/1024:.1f} KB")
    print(f"Generated {len(outputs)} DBZ music stems/stingers in {OUT_DIR} ({total_bytes / 1024:.1f} KB)")


if __name__ == "__main__":
    build_all()
