#!/usr/bin/env python3
"""
Dragon Ball Z: Sparking Horizon (v16.0) — Unified Natural Neural Character Voice Forge.

Synthesizes all 160 warrior & announcer voice cues across ALL 7 speakers using
local Kokoro-82M neural studio voice actors with clean, natural adult/teen male
registers (zero synthetic sawtooth roars, zero harsh tanh overdrive, zero chipmunk
pitch-shifting):

  - Goku      (am_michael) : Energetic heroic adult male tenor    (~1200-1550 Hz)
  - Vegeta    (am_fenrir)  : Grounded intense proud baritone      (~1050-1380 Hz)
  - Piccolo   (am_onyx)    : Deep calm Namekian bass-baritone     (~850-1200 Hz, <= 1450 Hz)
  - Frieza    (bm_george)  : Smooth refined aristocratic British  (~1150-1500 Hz)
  - Trunks    (am_adam)    : Steady young-adult baritone-tenor    (~1100-1450 Hz)
  - Gohan     (am_puck)    : Earnest teen-hero tenor              (~1300-1600 Hz)
  - Announcer (am_liam)    : Resonant stadium broadcast baritone  (~1000-1350 Hz)

Mastering Chain:
  - Clean sub-rumble high-pass (75 Hz)
  - Gentle low-shelf warmth (160-240 Hz) + gentle high-shelf roll-off above 6 kHz
  - Transparent peak-only soft ceiling (zero distortion / fuzz)
  - Calm -17.0 dBFS RMS loudness, true-peak <= -3.0 dBFS after Vorbis decode
"""

import argparse
import json
import os
# STRICT GPU POLICY: Leave RTX 4090 GPU exclusively for forge-3d (Hunyuan3D); run Kokoro-82M strictly on CPU!
os.environ["CUDA_VISIBLE_DEVICES"] = "-1"
import subprocess
import tempfile
import time
import numpy as np
from scipy import signal
import soundfile as sf
import librosa

SR = 44100
VOICES_DIR = os.path.join("assets", "audio", "voices")
SFX_DIR = os.path.join("assets", "audio", "sfx")
MUSIC_DIR = os.path.join("assets", "audio", "music")
MANIFEST_PATH = os.path.join("assets", "audio", "manifest.json")

TARGET_RMS_DB = -17.0
TARGET_PEAK_DB = -3.3  # Leaves comfortable headroom so decoded Ogg Vorbis stays <= -3.0 dBFS


CHARACTER_SPECS = {
    "goku": {
        "lang": "a",
        "kokoro_voice": "am_michael",
        "speed": 1.07,
        "low_shelf": (220.0, 2.2),
        "deess_shelf": (4600.0, -2.2),
        "high_shelf": (6000.0, -4.2),
        "max_centroid_hz": 1620.0,
        "lines": {
            "select": "Alright! Let's see how strong you are!",
            "intro_rival": "I've been waiting for a fight like this! Give it everything you've got!",
            "kiai_1": "Ha!",
            "kiai_2": "Hey!",
            "kiai_3": "Hiya!",
            "kiai_4": "Yah!",
            "heavy_smash": "Take this!",
            "vanish": "Too slow!",
            "pursuit": "I'm not done yet!",
            "melee_clash": "Come on!",
            "sway": "Missed me!",
            "deflect": "Back at you!",
            "throw": "Here you go!",
            "revenge_counter": "Break out!",
            "ukemi": "Not bad!",
            "special": "Spirit Sphere!",
            "beam_charge": "Ka, me, ha, me!",
            "beam_fire": "Kamehameha!",
            "awaken": "Super Saiyan!",
            "hit_1": "Ugh!",
            "hit_2": "Gah!",
            "hit_3": "Oof!",
            "low_hp": "I can't lose now! I'm just getting started!",
            "ko": "No, not yet!",
            "victory": "That was an awesome fight! Let's train again soon!",
            "transform_tier2": "I'm going even further beyond! Super Saiyan Two!",
            "sparking_mode": "Sparking overdrive! My power is overflowing!",
            "dramatic_finish": "This ends right now! Full power Kamehameha!",
        },
    },
    "vegeta": {
        "lang": "a",
        "kokoro_voice": "am_fenrir",
        "speed": 1.06,
        "low_shelf": (195.0, 3.0),
        "deess_shelf": (4000.0, -3.5),
        "high_shelf": (6000.0, -4.8),
        "max_centroid_hz": 1460.0,
        "lines": {
            "select": "Prepare to face the Prince of all Saiyans!",
            "intro_rival": "Know your place! A low-class warrior cannot stand before me!",
            "kiai_1": "Hah!",
            "kiai_2": "Hmph!",
            "kiai_3": "Dah!",
            "kiai_4": "Rah!",
            "heavy_smash": "Out of my sight!",
            "vanish": "Pathetic!",
            "pursuit": "Nowhere to run!",
            "melee_clash": "I won't yield!",
            "sway": "Predictable!",
            "deflect": "Useless!",
            "throw": "Get lost!",
            "revenge_counter": "Don't touch me!",
            "ukemi": "Lucky shot!",
            "special": "Big Bang Attack!",
            "beam_charge": "Galick Gun!",
            "beam_fire": "Fire!",
            "beam_charge_ssj": "Final!",
            "beam_fire_ssj": "Final Flash!",
            "awaken": "Witness true Saiyan elite power!",
            "hit_1": "Ugh!",
            "hit_2": "Argh!",
            "hit_3": "Gah!",
            "low_hp": "Impossible! I am the Saiyan Prince!",
            "ko": "Impossible!",
            "victory": "Hmph! Know your place, weakling!",
            "transform_tier2": "Witness Super Vegeta! Feel my ultimate wrath!",
            "sparking_mode": "Maximum power! Try stopping me now!",
            "dramatic_finish": "Turn to stardust! Final Flash, obliterate everything!",
        },
    },
    "piccolo": {
        "lang": "a",
        "kokoro_voice": "am_onyx",
        "speed": 1.02,
        "low_shelf": (160.0, -0.5),
        "deess_shelf": (1350.0, 2.8),
        "high_shelf": (6000.0, -3.8),
        "max_centroid_hz": 1280.0,
        "lines": {
            "select": "Don't underestimate me. I won't hold back.",
            "intro_rival": "Show me what you've learned. Let's begin.",
            "kiai_1": "Hmph!",
            "kiai_2": "Hey!",
            "kiai_3": "Hah!",
            "kiai_4": "Yah!",
            "heavy_smash": "You're wide open!",
            "vanish": "Behind you!",
            "pursuit": "Stay right there!",
            "melee_clash": "Break!",
            "sway": "Too slow.",
            "deflect": "Not enough!",
            "throw": "Got you!",
            "revenge_counter": "Back off!",
            "ukemi": "Steady!",
            "special": "Scatter! Hellzone Grenade!",
            "beam_charge": "Special Beam!",
            "beam_fire": "Cannon!",
            "awaken": "Feel the power of Namek!",
            "hit_1": "Ugh!",
            "hit_2": "Argh!",
            "hit_3": "Oof!",
            "low_hp": "Focus. I still have power left.",
            "ko": "Not yet!",
            "victory": "Hmph. Your training isn't finished yet.",
            "transform_tier2": "Limitless Namekian potential, awakened!",
            "sparking_mode": "My energy is surging to its peak!",
            "dramatic_finish": "Piercing right through! Maximum Special Beam Cannon!",
        },
    },
    "frieza": {
        "lang": "b",
        "kokoro_voice": "bm_george",
        "speed": 1.05,
        "low_shelf": (210.0, 1.8),
        "deess_shelf": (4500.0, -2.0),
        "high_shelf": (6000.0, -3.8),
        "max_centroid_hz": 1580.0,
        "lines": {
            "select": "Ho ho ho! Allow me to turn you into space dust.",
            "intro_rival": "How amusing. Let us see how long you survive.",
            "kiai_1": "Ha!",
            "kiai_2": "There!",
            "kiai_3": "Perish!",
            "kiai_4": "Fool!",
            "heavy_smash": "Kneel before me!",
            "vanish": "Over here!",
            "pursuit": "Where do you think you're going?",
            "melee_clash": "Insolent worm!",
            "sway": "How clumsy!",
            "deflect": "Trivial!",
            "throw": "Begone!",
            "revenge_counter": "You dare strike me!",
            "ukemi": "Filthy pest!",
            "special": "Disappear! Death Ball!",
            "beam_charge": "Witness your end!",
            "beam_fire": "Death Wave!",
            "awaken": "One hundred percent full power!",
            "hit_1": "Tsk!",
            "hit_2": "How dare you!",
            "hit_3": "Gah!",
            "low_hp": "Unforgivable! I will obliterate this planet!",
            "ko": "No! I am Emperor Frieza!",
            "victory": "Ho ho ho! Truly a pathetic display.",
            "transform_tier2": "Behold the radiant splendor of Golden Frieza!",
            "sparking_mode": "Marvel at my overwhelming power!",
            "dramatic_finish": "Disappear along with this miserable world!",
        },
    },
    "trunks": {
        "lang": "a",
        "kokoro_voice": "am_adam",
        "speed": 1.06,
        "low_shelf": (205.0, 2.0),
        "deess_shelf": (4400.0, -2.5),
        "high_shelf": (6000.0, -4.0),
        "max_centroid_hz": 1520.0,
        "lines": {
            "select": "I will not let the future fall! Let's end this!",
            "intro_rival": "You're making a mistake underestimating me. Draw your power!",
            "kiai_1": "Hah!",
            "kiai_2": "Slash!",
            "kiai_3": "Hiya!",
            "kiai_4": "Yah!",
            "heavy_smash": "Cut through!",
            "vanish": "Behind you!",
            "pursuit": "I'm finishing this now!",
            "melee_clash": "I won't back down!",
            "sway": "Read your move!",
            "deflect": "Not this time!",
            "throw": "Stand down!",
            "revenge_counter": "Get back!",
            "ukemi": "Still standing!",
            "special": "Shining Sword Slash!",
            "beam_charge": "Burning Attack!",
            "beam_fire": "Heat Dome, fire!",
            "awaken": "Super Saiyan! Full power!",
            "hit_1": "Ugh!",
            "hit_2": "Argh!",
            "hit_3": "Oof!",
            "low_hp": "I have to protect everyone's future!",
            "ko": "No, not yet!",
            "victory": "The future is safe now. Good fight.",
            "transform_tier2": "Ascending past every limit! Super Trunks, full power!",
            "sparking_mode": "Burning spirit! Pushing into overdrive!",
            "dramatic_finish": "For everyone we lost! Shining Sword Finish!",
        },
    },
    "gohan": {
        "lang": "a",
        "kokoro_voice": "am_puck",
        "speed": 1.06,
        "low_shelf": (220.0, -0.8),
        "deess_shelf": (2200.0, 1.2),
        "high_shelf": (6200.0, -3.2),
        "max_centroid_hz": 1680.0,
        "lines": {
            "select": "I won't hold back anymore! Here I come!",
            "intro_rival": "I don't want to fight, but I will protect everyone here!",
            "kiai_1": "Yah!",
            "kiai_2": "Hey!",
            "kiai_3": "Ha!",
            "kiai_4": "Hiya!",
            "heavy_smash": "Take this!",
            "vanish": "Right here!",
            "pursuit": "I'm right behind you!",
            "melee_clash": "I won't let you win!",
            "sway": "Saw it coming!",
            "deflect": "I'll stop that!",
            "throw": "Watch out!",
            "revenge_counter": "Leave them alone!",
            "ukemi": "I'm okay!",
            "special": "Soaring Dragon Strike!",
            "beam_charge": "Ma, sen, ko!",
            "beam_fire": "Kamehameha!",
            "awaken": "I have had enough! Super Saiyan Two!",
            "hit_1": "Ugh!",
            "hit_2": "Agh!",
            "hit_3": "Oof!",
            "low_hp": "I can't give up now! Dad, lend me strength!",
            "ko": "I'm sorry, everyone.",
            "victory": "We did it! That was an incredible match!",
            "transform_tier2": "No more holding back! Feel the fury of Super Saiyan Two!",
            "sparking_mode": "Everything I have! Full overdrive!",
            "dramatic_finish": "Now, Father! Father-Son Kamehameha!",
        },
    },
    "cell": {
        "lang": "b",
        "kokoro_voice": "bm_lewis",
        "speed": 1.01,
        "low_shelf": (175.0, 2.8),
        "deess_shelf": (4000.0, -3.2),
        "high_shelf": (5200.0, -2.5),
        "max_centroid_hz": 1480.0,
        "lines": {
            "select": "Behold perfection. Let the Cell Games begin.",
            "intro_rival": "How delightful. Show me if you can entertain a perfect being.",
            "kiai_1": "Hah!",
            "kiai_2": "Hmph!",
            "kiai_3": "There!",
            "kiai_4": "Break!",
            "heavy_smash": "Know perfection!",
            "vanish": "Too slow.",
            "pursuit": "Running already?",
            "melee_clash": "Amusing effort!",
            "sway": "How predictable.",
            "deflect": "Trivial.",
            "throw": "Out of my sight.",
            "revenge_counter": "Perfect Barrier!",
            "ukemi": "Impressive.",
            "special": "Perfect Barrier! Witness absolute power!",
            "beam_charge": "Prepare to be erased! Solar Kamehameha!",
            "beam_fire": "Solar Kamehameha! Fire!",
            "awaken": "I have returned even stronger. Behold, Super Perfect Cell!",
            "hit_1": "Ugh!",
            "hit_2": "Tch!",
            "hit_3": "Impossible!",
            "low_hp": "Enough games! I will blow this entire solar system away!",
            "ko": "No! How could perfection be defeated!",
            "victory": "Magnificent. Perfection stands victorious once again.",
            "dramatic_finish": "Perish with this planet! Solar Kamehameha, obliterate them!",
            "banter_gohan": "Show me that hidden rage, Gohan! Push past your limits!",
            "banter_goku": "A worthy warm-up, Goku. Now let us fight for real!",
            "banter_vegeta": "Still clinging to Saiyan pride, Vegeta? How quaint.",
            "banter_trunks": "Your timeline could not stop me, Trunks, and neither will you.",
        },
    },
    "announcer": {
        "lang": "a",
        "kokoro_voice": "am_liam",
        "speed": 1.03,
        "low_shelf": (185.0, 2.8),
        "deess_shelf": (4200.0, -2.8),
        "high_shelf": (5200.0, -2.5),
        "max_centroid_hz": 1440.0,
        "lines": {
            "fight": "Fight!",
            "beam_clash": "Beam Clash!",
            "melee_clash": "Dragon Rush!",
            "guard_crush": "Guard Crush!",
            "counter": "Counter!",
            "ko": "Knock Out!",
            "victory": "Victory!",
            "defeat": "Defeated!",
            "dramatic_finish": "Dramatic Finish!",
            "sparking_mode": "Sparking Mode!",
            "cell_games": "Welcome to the Cell Games!",
            "west_city": "Battle at Ruined West City!",
            "coop_raid": "Co-Op Raid! Unite and defeat the boss!",
        },
    },
}


# ---------------------------------------------------------------------------
# Clean Studio EQ & Transparent Vocal Mastering (Zero Sawtooth / Distortion)
# ---------------------------------------------------------------------------
def biquad_shelf(x, freq, gain_db, slope=0.8, kind="high"):
    """Smooth RBJ audio biquad shelving filter for natural vocal warmth and de-essing."""
    if abs(gain_db) < 0.05:
        return x
    A = 10.0 ** (gain_db / 40.0)
    w0 = 2.0 * np.pi * min(SR * 0.45, max(40.0, freq)) / SR
    cw = np.cos(w0)
    sw = np.sin(w0)
    alpha = sw / 2.0 * np.sqrt((A + 1.0 / A) * (1.0 / slope - 1.0) + 2.0)
    two_sqA_a = 2.0 * np.sqrt(A) * alpha
    if kind == "low":
        b0 = A * ((A + 1.0) - (A - 1.0) * cw + two_sqA_a)
        b1 = 2.0 * A * ((A - 1.0) - (A + 1.0) * cw)
        b2 = A * ((A + 1.0) - (A - 1.0) * cw - two_sqA_a)
        a0 = (A + 1.0) + (A - 1.0) * cw + two_sqA_a
        a1 = -2.0 * ((A - 1.0) + (A + 1.0) * cw)
        a2 = (A + 1.0) + (A - 1.0) * cw - two_sqA_a
    else:
        b0 = A * ((A + 1.0) + (A - 1.0) * cw + two_sqA_a)
        b1 = -2.0 * A * ((A - 1.0) + (A + 1.0) * cw)
        b2 = A * ((A + 1.0) + (A - 1.0) * cw - two_sqA_a)
        a0 = (A + 1.0) - (A - 1.0) * cw + two_sqA_a
        a1 = 2.0 * ((A - 1.0) - (A + 1.0) * cw)
        a2 = (A + 1.0) - (A - 1.0) * cw - two_sqA_a
    b = np.array([b0, b1, b2], dtype=np.float64) / a0
    a = np.array([1.0, a1 / a0, a2 / a0], dtype=np.float64)
    return signal.lfilter(b, a, x)


def butter_filt(x, cutoff, btype="high", order=2):
    nyq = SR * 0.5
    wn = max(25.0, min(nyq * 0.96, cutoff)) / nyq
    sos = signal.butter(order, wn, btype=btype, output="sos")
    return signal.sosfilt(sos, x)


def compute_spectral_centroid_hz(sig, sr=SR):
    mono = np.mean(sig, axis=1) if sig.ndim > 1 else sig
    n_fft = 2048
    hop = 512
    if len(mono) < n_fft:
        mono = np.pad(mono, (0, n_fft - len(mono)))
    win = np.hanning(n_fft)
    freqs = np.fft.rfftfreq(n_fft, 1.0 / sr)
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


def soft_peak_limit(sig, ceiling=0.68):
    """Transparent soft-knee peak limiter: linear below 78% of ceiling, gently rounds only spikes."""
    knee = ceiling * 0.78
    abs_s = np.abs(sig)
    over = np.maximum(0.0, abs_s - knee)
    headroom = ceiling - knee
    limited_mag = np.where(
        abs_s <= knee,
        abs_s,
        knee + headroom * np.tanh(over / max(1e-6, headroom)),
    )
    return np.sign(sig) * limited_mag


def process_natural_voice(y, speaker, cue_key, spec):
    """Applies clean studio vocal EQ, calm -17 dBFS leveling, and natural stereo presentation."""
    y = np.nan_to_num(y, nan=0.0, posinf=0.0, neginf=0.0).astype(np.float64)
    y = y - np.mean(y)

    # 1. Trim leading/trailing dead silence cleanly without clipping consonants
    y_trim, _ = librosa.effects.trim(y, top_db=34)
    if len(y_trim) >= int(0.08 * SR):
        y = y_trim

    # 2. Clean sub-rumble high-pass at 75 Hz
    y = butter_filt(y, 75.0, "high", order=2)

    # 3. Gentle warm studio vocal EQ (low-shelf warmth + soft de-ess + -2.5 dB @ 5.2 kHz de-harsh shelf)
    lo_f, lo_db = spec["low_shelf"]
    de_f, de_db = spec["deess_shelf"]
    hi_f, hi_db = spec["high_shelf"]
    y = biquad_shelf(y, lo_f, lo_db, slope=0.80, kind="low")
    y = biquad_shelf(y, de_f, de_db, slope=0.72, kind="high")
    y = biquad_shelf(y, 5200.0, -2.5, slope=0.80, kind="high")
    if abs(hi_f - 5200.0) > 100.0:
        y = biquad_shelf(y, hi_f, hi_db, slope=0.85, kind="high")

    # Adaptive de-sibilance safeguard for consonant-heavy short words ("Slash!", "Tsk!", "Perish!")
    # Applies only gentle extra high-shelf warmth if a single cue's centroid exceeds speaker's ceiling.
    max_cent = spec.get("max_centroid_hz", 1650.0)
    for _ in range(3):
        c_hz = compute_spectral_centroid_hz(y, SR)
        if c_hz <= max_cent:
            break
        y = biquad_shelf(y, 3400.0, -2.5, slope=0.75, kind="high")

    # 4. Crisp short tail & natural studio presentation (subtle stadium air only for announcer)
    pad_tail = int(0.10 * SR) if speaker == "announcer" else int(0.035 * SR)
    y_pad = np.concatenate([y, np.zeros(pad_tail, dtype=np.float64)])
    if speaker == "announcer":
        d = int(0.068 * SR)
        slap = np.zeros_like(y_pad)
        if d < len(y_pad):
            slap[d:] = butter_filt(y_pad[:-d], 2200.0, "low", 2) * 0.14
        st = np.stack([y_pad + slap * 0.92, y_pad + np.roll(slap, 140) * 1.08], axis=1)
    else:
        # Clean centered vocal with ultra-subtle warm room micro-air (-22 dB)
        d = int(0.016 * SR)
        air = np.zeros_like(y_pad)
        if d < len(y_pad):
            air[d:] = butter_filt(y_pad[:-d], 2400.0, "low", 2) * 0.06
        st = np.stack([y_pad + air * 0.9, y_pad + np.roll(air, 64) * 1.1], axis=1)

    # 5. Click-free 5ms edge fades
    f_n = min(len(st) // 8, int(0.005 * SR))
    if f_n > 1:
        st[:f_n] *= np.linspace(0.0, 1.0, f_n)[:, None]
        st[-f_n:] *= np.linspace(1.0, 0.0, f_n)[:, None]

    # 6. Calm -17.0 dBFS RMS leveling with transparent peak ceiling <= -3.3 dBFS
    cur_rms = float(np.sqrt(np.mean(st ** 2) + 1e-12))
    target_rms = 10.0 ** (TARGET_RMS_DB / 20.0)
    st = st * min(8.0, target_rms / cur_rms)

    peak_ceil = 10.0 ** (TARGET_PEAK_DB / 20.0)
    st = soft_peak_limit(st, ceiling=peak_ceil)

    # One final gentle RMS recenter if peak limiting pulled RMS slightly down
    post_rms = float(np.sqrt(np.mean(st ** 2) + 1e-12))
    if post_rms > 1e-6:
        rms_ratio = target_rms / post_rms
        if rms_ratio > 1.02:
            max_safe = peak_ceil / max(float(np.max(np.abs(st))), 1e-6)
            st = st * min(rms_ratio, max_safe)

    return np.clip(st, -peak_ceil, peak_ceil).astype(np.float32)


def save_ogg(sig, out_path, quality=3):
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
        tmp_wav = tf.name
    try:
        cur = sig
        max_dec_peak = 10.0 ** (-3.0 / 20.0)
        for _ in range(3):
            sf.write(tmp_wav, cur, SR, subtype="PCM_16")
            subprocess.run(
                ["ffmpeg", "-y", "-loglevel", "error", "-i", tmp_wav, "-c:a", "libvorbis", "-q:a", str(quality), out_path],
                check=True,
            )
            dec, _ = sf.read(out_path, dtype="float64")
            dec_pk = float(np.max(np.abs(dec)))
            if dec_pk <= max_dec_peak:
                break
            cur = (cur * ((max_dec_peak * 0.96) / dec_pk)).astype(np.float32)
    finally:
        if os.path.exists(tmp_wav):
            os.remove(tmp_wav)


class KokoroVoiceEngine:
    """Deterministic local Kokoro-82M neural TTS engine on CPU (zero RTX 4090 VRAM conflict)."""

    def __init__(self):
        from kokoro import KPipeline

        t0 = time.time()
        self.pipelines = {
            "a": KPipeline(lang_code="a", repo_id="hexgrad/Kokoro-82M", device="cpu"),
            "b": KPipeline(lang_code="b", repo_id="hexgrad/Kokoro-82M", device="cpu"),
        }
        print(f"[Kokoro-82M] Loaded US ('a') & UK ('b') local CPU neural pipelines in {time.time() - t0:.2f}s")

    def synth_cue(self, text, lang, voice_name, speed=1.05):
        pipe = self.pipelines[lang]
        chunks = []
        for _, _, audio in pipe(text, voice=voice_name, speed=speed):
            if audio is not None and len(audio) > 0:
                chunks.append(np.asarray(audio, dtype=np.float64))
        if not chunks:
            raise RuntimeError(f"Kokoro-82M returned empty audio for ({voice_name}): {text}")
        y24 = np.concatenate(chunks)
        return librosa.resample(y24, orig_sr=24000, target_sr=SR)


def generate_all_voices(only_speakers=None, only_missing=False):
    engine = None
    total_files = 0
    total_bytes = 0
    skipped = 0
    summary = {}

    for speaker, spec in CHARACTER_SPECS.items():
        if only_speakers and speaker not in only_speakers:
            continue
        spk_dir = os.path.join(VOICES_DIR, speaker)
        os.makedirs(spk_dir, exist_ok=True)

        t_spk = time.time()
        rmss, peaks, cents = [], [], []
        for cue_key, text in spec["lines"].items():
            out_ogg = os.path.join(spk_dir, f"{cue_key}.ogg")
            if only_missing and os.path.isfile(out_ogg) and os.path.getsize(out_ogg) > 512:
                skipped += 1
            else:
                if engine is None:
                    engine = KokoroVoiceEngine()
                raw_y = engine.synth_cue(
                    text=text,
                    lang=spec["lang"],
                    voice_name=spec["kokoro_voice"],
                    speed=spec["speed"],
                )
                processed = process_natural_voice(raw_y, speaker, cue_key, spec)
                save_ogg(processed, out_ogg, quality=3)
                total_files += 1
                total_bytes += os.path.getsize(out_ogg)

            dec, dsr = sf.read(out_ogg, dtype="float64")
            rmss.append(20.0 * np.log10(float(np.sqrt(np.mean(dec ** 2) + 1e-12))))
            peaks.append(20.0 * np.log10(float(np.max(np.abs(dec)) + 1e-12)))
            cents.append(compute_spectral_centroid_hz(dec, dsr))

        summary[speaker] = {
            "count": len(rmss),
            "avg_rms_db": float(np.mean(rmss)),
            "max_peak_db": float(np.max(peaks)),
            "avg_centroid_hz": float(np.mean(cents)),
            "max_centroid_hz": float(np.max(cents)),
        }
        s = summary[speaker]
        print(
            f"  [VOICES] {speaker:10s} ({spec['kokoro_voice']:10s}, n={s['count']:2d}, {time.time() - t_spk:4.1f}s): "
            f"avgRMS={s['avg_rms_db']:6.2f} dBFS | maxPeak={s['max_peak_db']:6.2f} dBFS | "
            f"avgCent={s['avg_centroid_hz']:6.1f} Hz | maxCent={s['max_centroid_hz']:6.1f} Hz"
        )

    print(
        f"Generated {total_files} natural neural voice .ogg files ({total_bytes / 1024:.1f} KB, "
        f"kept {skipped} existing) via Kokoro-82M (CPU)"
    )
    return summary


def write_manifest():
    sfx_map = {}
    if os.path.isdir(SFX_DIR):
        for fn in sorted(os.listdir(SFX_DIR)):
            if fn.endswith(".ogg"):
                key = os.path.splitext(fn)[0]
                sfx_map[key] = f"./assets/audio/sfx/{fn}"

    def four_tier_tracks(zone):
        return {
            "neutral": f"./assets/audio/music/{zone}_neutral.ogg",
            "exchange": f"./assets/audio/music/{zone}_exchange.ogg",
            "sparking": f"./assets/audio/music/{zone}_sparking.ogg",
            "climax": f"./assets/audio/music/{zone}_climax.ogg",
        }

    music_map = {
        "lobby": {
            "bpm": 122,
            "loop": True,
            "tracks": {"main": "./assets/audio/music/lobby_theme.ogg"},
        },
        "wasteland": {"bpm": 168, "loop": True, "tiers": 4, "tracks": four_tier_tracks("wasteland")},
        "namek": {"bpm": 174, "loop": True, "tiers": 4, "tracks": four_tier_tracks("namek")},
        "tournament": {"bpm": 162, "loop": True, "tiers": 4, "tracks": four_tier_tracks("tournament")},
        "time_chamber": {"bpm": 154, "loop": True, "tiers": 4, "tracks": four_tier_tracks("time_chamber")},
        "cell_games": {"bpm": 164, "loop": True, "tiers": 4, "tracks": four_tier_tracks("cell_games")},
        "west_city": {"bpm": 158, "loop": True, "tiers": 4, "tracks": four_tier_tracks("west_city")},
        "stinger_fight": {"bpm": 168, "loop": False, "tracks": {"main": "./assets/audio/music/stinger_fight.ogg"}},
        "stinger_victory": {"bpm": 136, "loop": False, "tracks": {"main": "./assets/audio/music/stinger_victory.ogg"}},
        "stinger_defeat": {"bpm": 92, "loop": False, "tracks": {"main": "./assets/audio/music/stinger_defeat.ogg"}},
    }

    voices_map = {}
    for speaker in CHARACTER_SPECS:
        spk_dir = os.path.join(VOICES_DIR, speaker)
        voices_map[speaker] = {}
        if os.path.isdir(spk_dir):
            for fn in sorted(os.listdir(spk_dir)):
                if fn.endswith(".ogg"):
                    key = os.path.splitext(fn)[0]
                    voices_map[speaker][key] = f"./assets/audio/voices/{speaker}/{fn}"

    manifest = {
        "version": 2,
        "sampleRate": SR,
        "sfx": sfx_map,
        "music": music_map,
        "voices": voices_map,
    }
    os.makedirs(os.path.dirname(MANIFEST_PATH), exist_ok=True)
    with open(MANIFEST_PATH, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print(
        f"Wrote {MANIFEST_PATH} ({len(sfx_map)} SFX, {len(music_map)} music entries, "
        f"{sum(len(v) for v in voices_map.values())} voice cues)"
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Build Dragon Ball Z: Sparking Horizon natural neural voices & manifest")
    parser.add_argument(
        "--speakers",
        nargs="*",
        default=None,
        help="Optional subset of speakers to regenerate (default: all 8 speakers)",
    )
    parser.add_argument(
        "--only-missing",
        action="store_true",
        help="Only synthesize missing cues (preserves existing verified .ogg voices)",
    )
    parser.add_argument(
        "--manifest-only",
        action="store_true",
        help="Rebuild assets/audio/manifest.json without re-synthesizing voices",
    )
    args = parser.parse_args()
    if not args.manifest_only:
        generate_all_voices(only_speakers=args.speakers, only_missing=args.only_missing)
    write_manifest()
