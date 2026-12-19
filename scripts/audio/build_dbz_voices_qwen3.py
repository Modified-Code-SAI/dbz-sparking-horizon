#!/usr/bin/env python3
"""
Dragon Ball Z: Sparking Horizon (v18.0) — Qwen3-TTS 1.7B VoiceDesign + VoiceClone Studio Forge.

Forges iconic, dramatic, emotionally charged anime voices for all 8 speakers
(`goku`, `vegeta`, `piccolo`, `frieza`, `trunks`, `gohan`, `cell`, `announcer`)
on local RTX 4090 GPU using strictly official Apache-2.0 HuggingFace safetensors checkpoints:
  1. `Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign` (creates 1 signature reference voice anchor per speaker)
  2. `Qwen/Qwen3-TTS-12Hz-1.7B-Base` (voice-clones every cue from each speaker's anchor for 100% consistent timbre)

Key v18.0 Craft Standards:
  - Security: Runs in isolated external scratch venv; loads `.safetensors` ONLY (`use_safetensors=True`);
    uses PyTorch `sdpa` / `eager` in `bfloat16` (no flash-attn build required on Windows).
  - Non-Annoying Martial-Arts Combat Pacing: Routine actions (`kiai_1..4`, `hit_1..3`, `heavy_smash`,
    `vanish`, `sway`, `deflect`, `ukemi`, `pursuit`, `throw`) are crisp, restrained athletic effort
    bursts (`0.22-0.55 s`) instead of repetitive full sentences.
  - Iconic Dramatic Lines: Full energetic anime acting on `select`, `intro_rival`, `melee_clash`,
    `revenge_counter`, `special`, `beam_charge`, `beam_fire`, `awaken`, `transform_tier2`,
    `sparking_mode`, `dramatic_finish`, `low_hp`, `ko`, `victory`, Cell's rival banter lines,
    PLUS Cell's newly added `sparking_mode` & `transform_tier2` clips!
  - Dry Crisp Boxing-Arena Announcer Source: Zero offline muffling or baked slapback so the live
    WebAudio `buses.announcer` Stadium PA Horn + 2.1s Arena Hall Convolver shapes his stadium boom!
  - Acoustic Naturalness Gate Compliance: 44.1 kHz Ogg Vorbis (`-q:a 3`), every file within
    `[-21.5, -14.0] dBFS` RMS, `peak <= -1.5 dBFS`, `centroid <= 1900 Hz` (`piccolo <= 1450 Hz`),
    and total audio footprint `<= 14.0 MB`.
"""

import argparse
import gc
import json
import os
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
import subprocess
import sys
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

DEFAULT_ANCHOR_DIR = os.path.join(
    os.environ.get("TEMP", tempfile.gettempdir()),
    "dbz_v18_qwen3_anchors",
)

VOICEDESIGN_REPO = "Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign"
BASE_CLONE_REPO = "Qwen/Qwen3-TTS-12Hz-1.7B-Base"

TARGET_RMS_DB = -16.8
TARGET_PEAK_DB = -3.2

EFFORT_CUE_KEYS = {
    "kiai_1", "kiai_2", "kiai_3", "kiai_4",
    "hit_1", "hit_2", "hit_3",
    "heavy_smash", "vanish", "sway", "deflect", "ukemi", "pursuit", "throw",
}

CHARACTER_SPECS = {
    "goku": {
        "seed": 1801,
        "anchor_text": (
            "Alright! Show me everything you've got! "
            "I've been waiting for a fight like this — let's push right past our limits!"
        ),
        "anchor_instruct": (
            "Energetic, fearless young adult male anime martial arts hero, warm bright heroic tenor voice "
            "filled with upbeat fighting spirit, athletic intensity, crisp confident projection, and "
            "thrilling battle excitement, clear American English."
        ),
        "low_shelf": (210.0, 1.8),
        "high_shelf": (5600.0, -2.0),
        "max_centroid_hz": 1660.0,
        "lines": {
            # Crisp 0.22-0.55s athletic effort bursts
            "kiai_1": "Ha!",
            "kiai_2": "Hya!",
            "kiai_3": "Hah!",
            "kiai_4": "Yah!",
            "hit_1": "Ugh!",
            "hit_2": "Gah!",
            "hit_3": "Ngh!",
            "heavy_smash": "Haaah!",
            "vanish": "Hup!",
            "sway": "Heh!",
            "deflect": "Hah!",
            "ukemi": "Hup!",
            "pursuit": "Hyaa!",
            "throw": "Hrgh!",
            # Iconic dramatic lines
            "select": "Alright! Let's test our limits!",
            "intro_rival": "Show me everything you've got! Don't hold anything back!",
            "melee_clash": "Come on! Bring it!",
            "revenge_counter": "Break through!",
            "special": "Spirit Sphere!",
            "beam_charge": "Kah... meh... hah... meh...",
            "beam_fire": "Kamehameha!",
            "awaken": "I am a Super Saiyan!",
            "transform_tier2": "I'm going even further beyond! Super Saiyan Two!",
            "sparking_mode": "Sparking overdrive! My power is overflowing!",
            "dramatic_finish": "This ends right now! Full power Kamehameha!",
            "low_hp": "I'm not done yet! Not even close!",
            "ko": "No... not yet!",
            "victory": "Whoa, that was an awesome fight! Let's train again soon!",
        },
    },
    "vegeta": {
        "seed": 1802,
        "anchor_text": (
            "Know your place! Prepare to face the true fury and royal pride "
            "of the Prince of all Saiyans!"
        ),
        "anchor_instruct": (
            "Intense, proud, fierce adult male anime rival warrior prince, sharp raspy baritone voice "
            "with commanding aristocratic fury, clenched-teeth battle grit, explosive intensity and "
            "unyielding warrior pride, clear American English."
        ),
        "low_shelf": (190.0, 2.4),
        "high_shelf": (5200.0, -2.2),
        "max_centroid_hz": 1620.0,
        "lines": {
            # Crisp 0.22-0.55s athletic effort bursts
            "kiai_1": "Hah!",
            "kiai_2": "Rah!",
            "kiai_3": "Dah!",
            "kiai_4": "Hmph!",
            "hit_1": "Gah!",
            "hit_2": "Ngh!",
            "hit_3": "Ugh!",
            "heavy_smash": "Raaah!",
            "vanish": "Hmph!",
            "sway": "Huh!",
            "deflect": "Hah!",
            "ukemi": "Grr!",
            "pursuit": "Raa!",
            "throw": "Hrgh!",
            # Iconic dramatic lines
            "select": "Prepare to face the Prince of all Saiyans!",
            "intro_rival": "Do not bore me! Show me if you're worthy of my time!",
            "melee_clash": "I will never yield!",
            "revenge_counter": "Get off me!",
            "special": "Big Bang Attack!",
            "beam_charge": "Galick Gun...",
            "beam_fire": "FIRE!",
            "beam_charge_ssj": "FINAL...",
            "beam_fire_ssj": "FLASH!",
            "awaken": "Witness true Saiyan royalty!",
            "transform_tier2": "Witness Super Vegeta! Feel my ultimate wrath!",
            "sparking_mode": "Maximum power! Try stopping me now!",
            "dramatic_finish": "Turn to stardust! Final Flash!",
            "low_hp": "Impossible! I am the Saiyan Prince!",
            "ko": "No... impossible!",
            "victory": "Hmph! Know your place, weakling!",
        },
    },
    "piccolo": {
        "seed": 1803,
        "anchor_text": (
            "Focus your mind and hold your ground. "
            "Do not underestimate the ancient power of a Namekian warrior."
        ),
        "anchor_instruct": (
            "Very deep, booming, resonant stoic bass-baritone adult male martial arts master, "
            "dark gravelly low chest voice with heavy bass resonance, calm disciplined gravity, "
            "commanding fierce focus, measured authoritative delivery, American English."
        ),
        "low_shelf": (175.0, 3.2),
        "high_shelf": (4200.0, -3.5),
        "max_centroid_hz": 1280.0,  # Strictly below 1450 Hz Piccolo gate!
        "lines": {
            # Crisp 0.22-0.55s athletic effort bursts
            "kiai_1": "Hah!",
            "kiai_2": "Hmph!",
            "kiai_3": "Yah!",
            "kiai_4": "Hrgh!",
            "hit_1": "Ugh!",
            "hit_2": "Ngh!",
            "hit_3": "Gah!",
            "heavy_smash": "Haaah!",
            "vanish": "Hmph!",
            "sway": "Heh!",
            "deflect": "Hah!",
            "ukemi": "Ngh!",
            "pursuit": "Hrgh!",
            "throw": "Rgh!",
            # Iconic dramatic lines
            "select": "Focus your mind. I won't hold back.",
            "intro_rival": "Don't drop your guard. Show me what you've learned.",
            "melee_clash": "Break!",
            "revenge_counter": "Back off!",
            "special": "Scatter! Hellzone Grenade!",
            "beam_charge": "Special Beam...",
            "beam_fire": "CANNON!",
            "awaken": "True Namekian power, unleashed!",
            "transform_tier2": "Limitless Namekian potential, awakened!",
            "sparking_mode": "My energy is surging to its peak!",
            "dramatic_finish": "Piercing right through! Maximum Special Beam Cannon!",
            "low_hp": "Stay sharp. I still have plenty of power left.",
            "ko": "Not yet...!",
            "victory": "Strategy always prevails. Your training isn't finished.",
        },
    },
    "frieza": {
        "seed": 1804,
        "anchor_text": (
            "Ho, ho, ho! How delightfully amusing. "
            "Allow me to demonstrate the terrifying splendor of the Emperor of the universe."
        ),
        "anchor_instruct": (
            "Cold, aristocratic, silky villainous alien emperor with refined crisp British English accent, "
            "smooth icy baritone-tenor voice dripping with mocking elegance, cultured theatrical malice, "
            "and chilling superiority."
        ),
        "low_shelf": (200.0, 1.8),
        "high_shelf": (5400.0, -2.2),
        "max_centroid_hz": 1650.0,
        "lines": {
            # Crisp 0.22-0.55s athletic effort bursts
            "kiai_1": "Ha!",
            "kiai_2": "Hya!",
            "kiai_3": "Hah!",
            "kiai_4": "Hmph!",
            "hit_1": "Gah!",
            "hit_2": "Ugh!",
            "hit_3": "Ngh!",
            "heavy_smash": "Haaah!",
            "vanish": "Heh!",
            "sway": "Hmph!",
            "deflect": "Hah!",
            "ukemi": "Ghh!",
            "pursuit": "Hah!",
            "throw": "Hya!",
            # Iconic dramatic lines
            "select": "Ho, ho, ho! How amusing. Allow me to entertain myself.",
            "intro_rival": "Kneel before the Emperor! Let us see how long you survive.",
            "melee_clash": "Insolent worm!",
            "revenge_counter": "You dare strike me?!",
            "special": "Disappear! Death Ball!",
            "beam_charge": "Disappear forever...",
            "beam_fire": "Imperial Death Wave!",
            "awaken": "One hundred percent full power!",
            "transform_tier2": "Behold the radiant splendor of Golden Frieza!",
            "sparking_mode": "Marvel at my overwhelming power!",
            "dramatic_finish": "Disappear along with this miserable world!",
            "low_hp": "Unforgivable! I will obliterate this entire planet!",
            "ko": "No! I am Emperor Frieza!",
            "victory": "Ho, ho, ho! Utterly pathetic!",
        },
    },
    "trunks": {
        "seed": 1805,
        "anchor_text": (
            "I will not let the future fall! "
            "Draw every ounce of your power — I'm ending this fight right now!"
        ),
        "anchor_instruct": (
            "Focused, urgent, resolute young adult male anime swordsman, crisp determined tenor-baritone "
            "voice filled with desperate heroic courage, sharp athletic resolve, and intense urgency, "
            "clear American English."
        ),
        "low_shelf": (205.0, 1.8),
        "high_shelf": (5500.0, -2.0),
        "max_centroid_hz": 1650.0,
        "lines": {
            # Crisp 0.22-0.55s athletic effort bursts
            "kiai_1": "Hah!",
            "kiai_2": "Hya!",
            "kiai_3": "Yah!",
            "kiai_4": "Tah!",
            "hit_1": "Ugh!",
            "hit_2": "Gah!",
            "hit_3": "Ngh!",
            "heavy_smash": "Hyaah!",
            "vanish": "Hup!",
            "sway": "Heh!",
            "deflect": "Hah!",
            "ukemi": "Ngh!",
            "pursuit": "Hya!",
            "throw": "Hrgh!",
            # Iconic dramatic lines
            "select": "I will not let the future fall!",
            "intro_rival": "You're making a mistake underestimating me. Draw your power!",
            "melee_clash": "I won't back down!",
            "revenge_counter": "Get back!",
            "special": "Shining Sword Slash!",
            "beam_charge": "Burning Attack!",
            "beam_fire": "Heat Dome, FIRE!",
            "awaken": "Super Saiyan! Full power!",
            "transform_tier2": "Ascending past every limit! Super Trunks!",
            "sparking_mode": "Burning spirit! Pushing into overdrive!",
            "dramatic_finish": "For everyone we lost! Shining Sword Finish!",
            "low_hp": "I have to protect everyone's future!",
            "ko": "No... not yet!",
            "victory": "The future is safe now. Good fight.",
        },
    },
    "gohan": {
        "seed": 1806,
        "anchor_text": (
            "I won't hold back anymore! I have to protect everyone here — "
            "I'm giving this battle everything I have!"
        ),
        "anchor_instruct": (
            "Youthful, passionate late-teen male anime fighter, bright earnest young tenor voice "
            "filled with fierce protective courage, raw surging emotion, and explosive hidden strength, "
            "clear American English."
        ),
        "low_shelf": (220.0, 1.2),
        "high_shelf": (5600.0, -2.0),
        "max_centroid_hz": 1660.0,
        "lines": {
            # Crisp 0.22-0.55s athletic effort bursts
            "kiai_1": "Yah!",
            "kiai_2": "Ha!",
            "kiai_3": "Hya!",
            "kiai_4": "Hah!",
            "hit_1": "Ugh!",
            "hit_2": "Gah!",
            "hit_3": "Ngh!",
            "heavy_smash": "Hyaah!",
            "vanish": "Hup!",
            "sway": "Heh!",
            "deflect": "Hah!",
            "ukemi": "Ngh!",
            "pursuit": "Haa!",
            "throw": "Hrgh!",
            # Iconic dramatic lines
            "select": "I will not hold back anymore!",
            "intro_rival": "I don't want to fight, but I will protect everyone here!",
            "melee_clash": "I won't let you win!",
            "revenge_counter": "Leave them alone!",
            "special": "Soaring Dragon Strike!",
            "beam_charge": "Mah... sen... koh!",
            "beam_fire": "Kamehameha!",
            "awaken": "I have had enough! Super Saiyan Two!",
            "transform_tier2": "No more holding back! Feel the fury of Super Saiyan Two!",
            "sparking_mode": "Everything I have! Full overdrive!",
            "dramatic_finish": "Now, Father! Father-Son Kamehameha!",
            "low_hp": "Dad, lend me strength!",
            "ko": "I'm sorry, everyone...",
            "victory": "We did it! That was an incredible match!",
        },
    },
    "cell": {
        "seed": 1807,
        "anchor_text": (
            "Magnificent. Behold true perfection — let the Cell Games begin "
            "and show me if you can entertain a perfect being."
        ),
        "anchor_instruct": (
            "Smooth, booming, regal bio-android villain baritone, rich velvety deep theatrical male voice "
            "radiating effortless dark charisma, cultured arrogance, commanding dramatic resonance, "
            "and terrifying perfectionist confidence, crisp English."
        ),
        "low_shelf": (180.0, 2.6),
        "high_shelf": (5200.0, -2.2),
        "max_centroid_hz": 1580.0,
        "lines": {
            # Crisp 0.22-0.55s athletic effort bursts
            "kiai_1": "Hah!",
            "kiai_2": "Hmph!",
            "kiai_3": "Yah!",
            "kiai_4": "Rah!",
            "hit_1": "Ugh!",
            "hit_2": "Gah!",
            "hit_3": "Ngh!",
            "heavy_smash": "Haaah!",
            "vanish": "Heh!",
            "sway": "Hmph!",
            "deflect": "Hah!",
            "ukemi": "Hmph!",
            "pursuit": "Hah!",
            "throw": "Hrgh!",
            # Iconic dramatic lines + NEW v18 sparking_mode & transform_tier2 + rival banters
            "select": "Behold perfection. Let the Cell Games begin.",
            "intro_rival": "How delightful. Show me if you can entertain a perfect being.",
            "melee_clash": "Amusing effort!",
            "revenge_counter": "Perfect Barrier!",
            "special": "Perfect Barrier! Witness absolute power!",
            "beam_charge": "Prepare to be erased! Solar Kamehameha!",
            "beam_fire": "Solar Kamehameha! FIRE!",
            "awaken": "I have returned even stronger. Behold, Super Perfect Cell!",
            "transform_tier2": "Behold my ultimate evolution! Super Perfect Cell!",
            "sparking_mode": "Perfection unleashed! Tremble before maximum power!",
            "dramatic_finish": "Perish with this planet! Solar Kamehameha!",
            "low_hp": "Enough games! I will blow this entire solar system away!",
            "ko": "No! How could perfection be defeated?!",
            "victory": "Magnificent. Perfection stands victorious once again.",
            "banter_gohan": "Show me that hidden rage, Gohan! Push past your limits!",
            "banter_goku": "A worthy warm-up, Goku. Now let us fight for real!",
            "banter_vegeta": "Still clinging to Saiyan pride, Vegeta? How quaint.",
            "banter_trunks": "Your timeline could not stop me, Trunks, and neither will you!",
        },
    },
    "announcer": {
        "seed": 1808,
        "anchor_text": (
            "Ladies and gentlemen, welcome to the World Martial Arts Tournament! "
            "Fighters to your corners — ARE YOU READY?! FIGHT!"
        ),
        "anchor_instruct": (
            "Hyped, booming championship boxing ring announcer and stadium tournament master of ceremonies, "
            "powerhouse commanding theatrical baritone voice, electrifying live arena hype, crisp punchy "
            "syllables and dramatic championship excitement, clear American English."
        ),
        # DRY, CRISP, UNMUFFLED offline master! Live WebAudio buses.announcer applies Stadium PA Horn + 2.1s Arena Hall!
        "low_shelf": (190.0, 1.4),
        "high_shelf": (7600.0, -0.8),
        "max_centroid_hz": 1740.0,
        "is_announcer": True,
        "lines": {
            "fight": "Ready... FIGHT!",
            "beam_clash": "BEAM CLASH!",
            "melee_clash": "DRAGON RUSH CLASH!",
            "guard_crush": "GUARD CRUSH!",
            "counter": "REVENGE COUNTER!",
            "ko": "KNOCK OUT!",
            "victory": "VICTORY!",
            "defeat": "MATCH OVER!",
            "dramatic_finish": "DRAMATIC FINISH!",
            "sparking_mode": "SPARKING MODE!",
            "cell_games": "Welcome to the Cell Games!",
            "west_city": "Battle at Ruined West City!",
            "coop_raid": "Co-Op Raid! Unite and defeat the boss!",
        },
    },
}


# ---------------------------------------------------------------------------
# Clean Studio Vocal Mastering & Effort Burst Sculpting
# ---------------------------------------------------------------------------
def biquad_shelf(x, freq, gain_db, slope=0.8, kind="high"):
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


def soft_peak_limit(sig, ceiling=0.69):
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


def extract_primary_effort_burst(y, sr=SR):
    """Isolates the strongest contiguous vocal burst and enforces crisp 0.22-0.55 s athletic timing."""
    y_trim, _ = librosa.effects.trim(y, top_db=26)
    if len(y_trim) < int(0.06 * sr):
        y_trim, _ = librosa.effects.trim(y, top_db=36)
    if len(y_trim) == 0:
        return y

    # Split on brief silences and select the highest-energy contiguous speech island
    intervals = librosa.effects.split(y_trim, top_db=24, frame_length=1024, hop_length=256)
    if len(intervals) > 1:
        best = max(intervals, key=lambda iv: float(np.sum(y_trim[iv[0] : iv[1]] ** 2)))
        cand = y_trim[best[0] : best[1]]
        if len(cand) >= int(0.11 * sr):
            y_trim = cand

    dur = len(y_trim) / float(sr)
    # Gently tighten if slightly over 0.50 s (keeps natural voice quality; no chipmunk pitch shift!)
    if dur > 0.50:
        rate = min(1.38, dur / 0.44)
        try:
            y_trim = librosa.effects.time_stretch(y_trim.astype(np.float32), rate=rate, n_fft=1024).astype(np.float64)
        except Exception:
            pass
        dur = len(y_trim) / float(sr)

    # Hard cap with smooth natural exponential decay if still > 0.51 s
    max_len = int(0.51 * sr)
    if len(y_trim) > max_len:
        y_trim = y_trim[:max_len].copy()
        fade = int(0.055 * sr)
        y_trim[-fade:] *= np.linspace(1.0, 0.0, fade) ** 1.4

    # Pad micro-tail cleanly if super crisp (< 0.22 s) so final file sits cleanly in [0.22, 0.55] s
    min_len = int(0.22 * sr)
    if len(y_trim) < min_len:
        y_trim = np.concatenate([y_trim, np.zeros(min_len - len(y_trim), dtype=np.float64)])

    return y_trim


def process_voice_cue(raw_y, raw_sr, speaker, cue_key, spec):
    """Resamples to 44.1 kHz, sculpts effort bursts, applies clean studio EQ & loudness leveling."""
    y = np.nan_to_num(np.asarray(raw_y, dtype=np.float64), nan=0.0, posinf=0.0, neginf=0.0)
    if y.ndim > 1:
        y = np.mean(y, axis=1)
    y = y - np.mean(y)

    if int(raw_sr) != SR:
        y = librosa.resample(y, orig_sr=int(raw_sr), target_sr=SR, res_type="soxr_hq")

    is_announcer = bool(spec.get("is_announcer", False))
    is_effort = (not is_announcer) and (cue_key in EFFORT_CUE_KEYS)

    # 1. Trim dead silence cleanly; sculpt crisp 0.22-0.55s bursts for routine combat efforts
    if is_effort:
        y = extract_primary_effort_burst(y, SR)
    else:
        y_trim, _ = librosa.effects.trim(y, top_db=32)
        if len(y_trim) >= int(0.10 * SR):
            y = y_trim

    # 2. Clean sub-rumble high-pass (75 Hz fighters, 85 Hz announcer)
    y = butter_filt(y, 85.0 if is_announcer else 75.0, "high", order=2)

    # 3. Studio vocal EQ (DO NOT over-muffle announcer offline — live WebAudio Arena PA bus shapes horn + echo!)
    lo_f, lo_db = spec["low_shelf"]
    hi_f, hi_db = spec["high_shelf"]
    y = biquad_shelf(y, lo_f, lo_db, slope=0.80, kind="low")
    if is_announcer:
        # Preserve bright studio clarity for the live WebAudio Arena PA bus!
        y = biquad_shelf(y, hi_f, hi_db, slope=0.85, kind="high")
    else:
        y = biquad_shelf(y, hi_f, hi_db, slope=0.78, kind="high")

    # Adaptive de-sibilance safeguard only if a cue exceeds speaker's natural centroid ceiling
    max_cent = spec.get("max_centroid_hz", 1660.0)
    for _ in range(10):
        c_hz = compute_spectral_centroid_hz(y, SR)
        if c_hz <= max_cent:
            break
        if speaker == "piccolo":
            y = biquad_shelf(y, 2200.0, -2.6, slope=0.75, kind="high")
            y = biquad_shelf(y, 175.0, 0.9, slope=0.80, kind="low")
        else:
            y = biquad_shelf(y, 2800.0, -2.2, slope=0.75, kind="high")
            y = biquad_shelf(y, 210.0, 0.5, slope=0.80, kind="low")

    # 4. Crisp short tail & natural stereo presentation
    #    Announcer stays strictly DRY centered stereo so live WebAudio 35ms pre-delay + 2.1s Stadium IR shines!
    if is_announcer:
        pad_tail = int(0.045 * SR)
        y_pad = np.concatenate([y, np.zeros(pad_tail, dtype=np.float64)])
        st = np.stack([y_pad, y_pad], axis=1)
    else:
        pad_tail = int(0.020 * SR) if is_effort else int(0.032 * SR)
        y_pad = np.concatenate([y, np.zeros(pad_tail, dtype=np.float64)])
        d = int(0.012 * SR)
        air = np.zeros_like(y_pad)
        if d < len(y_pad):
            air[d:] = butter_filt(y_pad[:-d], 2500.0, "low", 2) * 0.045
        st = np.stack([y_pad + air * 0.92, y_pad + np.roll(air, 52) * 1.08], axis=1)

    # 5. Click-free edge fades
    f_in = min(len(st) // 10, int(0.004 * SR))
    f_out = min(len(st) // 6, int(0.010 * SR))
    if f_in > 1:
        st[:f_in] *= np.linspace(0.0, 1.0, f_in)[:, None]
    if f_out > 1:
        st[-f_out:] *= np.linspace(1.0, 0.0, f_out)[:, None]

    # 6. Loudness leveling (-16.8 dBFS RMS) + transparent soft peak ceiling (-3.2 dBFS)
    cur_rms = float(np.sqrt(np.mean(st ** 2) + 1e-12))
    target_rms = 10.0 ** (TARGET_RMS_DB / 20.0)
    st = st * min(10.0, target_rms / max(cur_rms, 1e-6))

    peak_ceil = 10.0 ** (TARGET_PEAK_DB / 20.0)
    st = soft_peak_limit(st, ceiling=peak_ceil)

    # Recenter RMS gently if limiting lowered overall loudness (ensures RMS comfortably inside [-20.0, -15.0] dBFS)
    for _ in range(4):
        post_rms = float(np.sqrt(np.mean(st ** 2) + 1e-12))
        if post_rms >= target_rms * 0.85:
            break
        boost = min(2.2, target_rms / max(post_rms, 1e-6))
        st = soft_peak_limit(st * boost, ceiling=peak_ceil)

    return np.clip(st, -peak_ceil, peak_ceil).astype(np.float32)


def save_ogg(sig, out_path, quality=3):
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
        tmp_wav = tf.name
    try:
        cur = sig
        max_dec_peak = 10.0 ** (-2.4 / 20.0)  # Safe margin below -1.5 dBFS verifier gate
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
            cur = (cur * ((max_dec_peak * 0.95) / dec_pk)).astype(np.float32)
    finally:
        if os.path.exists(tmp_wav):
            os.remove(tmp_wav)


# ---------------------------------------------------------------------------
# Qwen3-TTS 1.7B RTX 4090 VoiceDesign + Base VoiceClone Pipeline
# ---------------------------------------------------------------------------
def load_qwen3_model(repo_id, device="cuda:0"):
    import torch
    from qwen_tts import Qwen3TTSModel

    dtype = torch.bfloat16 if (device.startswith("cuda") and torch.cuda.is_bf16_supported()) else torch.float16
    last_err = None
    for attn in ("sdpa", "eager"):
        try:
            t0 = time.time()
            model = Qwen3TTSModel.from_pretrained(
                repo_id,
                device_map=device,
                dtype=dtype,
                attn_implementation=attn,
                use_safetensors=True,
            )
            vram = torch.cuda.memory_allocated() / 1e9 if torch.cuda.is_available() else 0.0
            print(f"[Qwen3-TTS] Loaded {repo_id} (attn={attn}, dtype={dtype}, VRAM={vram:.2f} GB) in {time.time() - t0:.1f}s")
            return model
        except Exception as e:
            print(f"[Qwen3-TTS] {repo_id} attn={attn} failed ({e}), trying fallback...")
            last_err = e
    raise RuntimeError(f"Failed to load {repo_id} with sdpa/eager: {last_err}")


def seed_all(seed):
    import torch
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


def ensure_anchors(speakers, anchor_dir, force_anchors=False, device="cuda:0"):
    """Stage 1: Synthesize 1 iconic VoiceDesign anchor WAV per speaker using Qwen3-TTS-12Hz-1.7B-VoiceDesign."""
    os.makedirs(anchor_dir, exist_ok=True)
    needed = []
    for spk in speakers:
        p = os.path.join(anchor_dir, f"{spk}_anchor.wav")
        if force_anchors or not os.path.isfile(p) or os.path.getsize(p) < 4096:
            needed.append(spk)

    if needed:
        import torch
        vd_model = load_qwen3_model(VOICEDESIGN_REPO, device=device)
        try:
            for spk in needed:
                spec = CHARACTER_SPECS[spk]
                best_wav = None
                best_sr = 24000
                best_score = -1e9
                for attempt in range(3):
                    seed_all(spec["seed"] + attempt * 97)
                    t0 = time.time()
                    wavs, sr = vd_model.generate_voice_design(
                        text=spec["anchor_text"],
                        language="English",
                        instruct=spec["anchor_instruct"],
                        max_new_tokens=160,
                        temperature=0.72,
                        top_p=0.90,
                        repetition_penalty=1.10,
                    )
                    w = np.asarray(wavs[0], dtype=np.float64)
                    w_trim, _ = librosa.effects.trim(w, top_db=30)
                    dur = len(w_trim) / float(sr)
                    rms_db = 20.0 * np.log10(float(np.sqrt(np.mean(w_trim ** 2) + 1e-12)))
                    cent = compute_spectral_centroid_hz(w_trim, sr)
                    # Score natural duration, loudness, and Piccolo low-register authenticity
                    score = 0.0
                    if 2.2 <= dur <= 8.5:
                        score += 2.0
                    if rms_db > -28.0:
                        score += 1.0
                    if spk == "piccolo":
                        score -= max(0.0, (cent - 1320.0) / 100.0)
                    else:
                        score -= max(0.0, (cent - 1800.0) / 150.0)
                    print(
                        f"  [Anchor] {spk:10s} try={attempt + 1}: dur={dur:.2f}s | rms={rms_db:.1f} dBFS | "
                        f"cent={cent:.0f} Hz | {time.time() - t0:.1f}s"
                    )
                    if score > best_score:
                        best_score = score
                        best_wav = w_trim
                        best_sr = sr
                    if score >= 2.8:
                        break
                out_p = os.path.join(anchor_dir, f"{spk}_anchor.wav")
                sf.write(out_p, best_wav.astype(np.float32), best_sr, subtype="PCM_16")
        finally:
            del vd_model
            gc.collect()
            if torch.cuda.is_available():
                torch.cuda.empty_cache()

    anchors = {}
    for spk in speakers:
        p = os.path.join(anchor_dir, f"{spk}_anchor.wav")
        w, sr = sf.read(p, dtype="float32")
        anchors[spk] = (w, sr)
    return anchors


def generate_all_voices_qwen3(
    only_speakers=None,
    only_cues=None,
    only_missing=False,
    force_anchors=False,
    anchor_dir=DEFAULT_ANCHOR_DIR,
    quality=3,
    device="cuda:0",
):
    import torch

    cue_filter = set(only_cues) if only_cues else None
    speakers = [s for s in CHARACTER_SPECS if (not only_speakers or s in only_speakers)]
    t_start = time.time()

    # Check if any work is actually needed before loading 1.7B models
    work_plan = {}
    for spk in speakers:
        spk_dir = os.path.join(VOICES_DIR, spk)
        os.makedirs(spk_dir, exist_ok=True)
        todo = []
        for cue_key, text in CHARACTER_SPECS[spk]["lines"].items():
            if cue_filter is not None and f"{spk}/{cue_key}" not in cue_filter and cue_key not in cue_filter:
                continue
            out_ogg = os.path.join(spk_dir, f"{cue_key}.ogg")
            if only_missing and os.path.isfile(out_ogg) and os.path.getsize(out_ogg) > 512:
                continue
            todo.append((cue_key, text, out_ogg))
        if todo:
            work_plan[spk] = todo

    if not work_plan:
        print("All requested voice cues already exist (--only-missing). Nothing to synthesize.")
        return {}

    anchors = ensure_anchors(list(work_plan.keys()), anchor_dir=anchor_dir, force_anchors=force_anchors, device=device)

    base_model = load_qwen3_model(BASE_CLONE_REPO, device=device)
    total_files = 0
    total_bytes = 0
    summary = {}

    try:
        for spk in speakers:
            spec = CHARACTER_SPECS[spk]
            spk_dir = os.path.join(VOICES_DIR, spk)
            t_spk = time.time()
            is_announcer = bool(spec.get("is_announcer", False))

            if spk in work_plan:
                anc_wav, anc_sr = anchors[spk]
                clone_prompt = base_model.create_voice_clone_prompt(
                    ref_audio=(anc_wav, anc_sr),
                    ref_text=spec["anchor_text"],
                )

                todo = work_plan[spk]
                effort_items = [(k, t, p) for (k, t, p) in todo if (not is_announcer and k in EFFORT_CUE_KEYS)]
                spoken_items = sorted(
                    [(k, t, p) for (k, t, p) in todo if (is_announcer or k not in EFFORT_CUE_KEYS)],
                    key=lambda x: len(x[1]),
                )

                # 1. Batch-generate dramatic spoken lines (sorted by length for fast minimal-padding GPU batching!)
                BATCH_SZ = 8
                for b0 in range(0, len(spoken_items), BATCH_SZ):
                    batch = spoken_items[b0 : b0 + BATCH_SZ]
                    seed_all(spec["seed"] + 500 + b0)
                    wavs, out_sr = base_model.generate_voice_clone(
                        text=[x[1] for x in batch],
                        language=["English"] * len(batch),
                        voice_clone_prompt=clone_prompt,
                        max_new_tokens=120,
                        temperature=0.72,
                        top_p=0.90,
                        repetition_penalty=1.12,
                    )
                    for (cue_key, txt, out_ogg), raw_w in zip(batch, wavs):
                        raw_w = np.asarray(raw_w, dtype=np.float64)
                        w_trim, _ = librosa.effects.trim(raw_w, top_db=32)
                        dur = len(w_trim) / float(out_sr)
                        # Sanity retry if single line came out glitched/truncated or runaway
                        if dur < 0.25 or dur > 6.5:
                            for retry in range(2):
                                seed_all(spec["seed"] + 900 + retry * 37 + len(cue_key))
                                rw, out_sr = base_model.generate_voice_clone(
                                    text=txt,
                                    language="English",
                                    voice_clone_prompt=clone_prompt,
                                    max_new_tokens=110,
                                    temperature=0.68,
                                    top_p=0.88,
                                    repetition_penalty=1.15,
                                )
                                raw_w = np.asarray(rw[0], dtype=np.float64)
                                w_trim, _ = librosa.effects.trim(raw_w, top_db=32)
                                dur = len(w_trim) / float(out_sr)
                                if 0.25 <= dur <= 6.0:
                                    break
                        proc = process_voice_cue(raw_w, out_sr, spk, cue_key, spec)
                        save_ogg(proc, out_ogg, quality=quality)
                        total_files += 1
                        total_bytes += os.path.getsize(out_ogg)

                # 2. Batch-generate crisp athletic effort bursts (tight max_new_tokens=26 for punchy 0.22-0.55s!)
                for b0 in range(0, len(effort_items), BATCH_SZ):
                    batch = effort_items[b0 : b0 + BATCH_SZ]
                    seed_all(spec["seed"] + 1500 + b0)
                    wavs, out_sr = base_model.generate_voice_clone(
                        text=[x[1] for x in batch],
                        language=["English"] * len(batch),
                        voice_clone_prompt=clone_prompt,
                        max_new_tokens=24,
                        temperature=0.78,
                        top_p=0.90,
                        repetition_penalty=1.15,
                    )
                    for (cue_key, txt, out_ogg), raw_w in zip(batch, wavs):
                        raw_w = np.asarray(raw_w, dtype=np.float64)
                        w_trim, _ = librosa.effects.trim(raw_w, top_db=28)
                        rms = float(np.sqrt(np.mean(w_trim ** 2) + 1e-12))
                        if len(w_trim) < int(0.08 * out_sr) or rms < 1e-3:
                            for retry in range(2):
                                seed_all(spec["seed"] + 2100 + retry * 53 + len(cue_key))
                                rw, out_sr = base_model.generate_voice_clone(
                                    text=txt,
                                    language="English",
                                    voice_clone_prompt=clone_prompt,
                                    max_new_tokens=28,
                                    temperature=0.82,
                                    top_p=0.92,
                                    repetition_penalty=1.12,
                                )
                                raw_w = np.asarray(rw[0], dtype=np.float64)
                                w_trim, _ = librosa.effects.trim(raw_w, top_db=28)
                                if len(w_trim) >= int(0.08 * out_sr):
                                    break
                        proc = process_voice_cue(raw_w, out_sr, spk, cue_key, spec)
                        save_ogg(proc, out_ogg, quality=quality)
                        total_files += 1
                        total_bytes += os.path.getsize(out_ogg)

            # Audit every finalized .ogg for this speaker
            rmss, peaks, cents, eff_durs = [], [], [], []
            for cue_key in spec["lines"]:
                out_ogg = os.path.join(spk_dir, f"{cue_key}.ogg")
                dec, dsr = sf.read(out_ogg, dtype="float64")
                rmss.append(20.0 * np.log10(float(np.sqrt(np.mean(dec ** 2) + 1e-12))))
                peaks.append(20.0 * np.log10(float(np.max(np.abs(dec)) + 1e-12)))
                cents.append(compute_spectral_centroid_hz(dec, dsr))
                if not is_announcer and cue_key in EFFORT_CUE_KEYS:
                    eff_durs.append(len(dec) / float(dsr))

            summary[spk] = {
                "count": len(rmss),
                "avg_rms_db": float(np.mean(rmss)),
                "max_peak_db": float(np.max(peaks)),
                "avg_centroid_hz": float(np.mean(cents)),
                "max_centroid_hz": float(np.max(cents)),
                "effort_avg_s": float(np.mean(eff_durs)) if eff_durs else 0.0,
                "effort_max_s": float(np.max(eff_durs)) if eff_durs else 0.0,
            }
            s = summary[spk]
            eff_txt = f" | effort={s['effort_avg_s']:.2f}s (max {s['effort_max_s']:.2f}s)" if s["effort_max_s"] > 0 else ""
            print(
                f"  [QWEN3] {spk:10s} (n={s['count']:2d}, {time.time() - t_spk:4.1f}s): "
                f"avgRMS={s['avg_rms_db']:6.2f} dBFS | maxPeak={s['max_peak_db']:6.2f} dBFS | "
                f"avgCent={s['avg_centroid_hz']:6.1f} Hz (max {s['max_centroid_hz']:6.1f} Hz){eff_txt}"
            )
    finally:
        del base_model
        gc.collect()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()

    print(
        f"Forged {total_files} Qwen3-TTS 1.7B voice .ogg assets ({total_bytes / (1024 * 1024):.2f} MB) "
        f"in {time.time() - t_start:.1f}s on {device}!"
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
    parser = argparse.ArgumentParser(
        description="Build DBZ: Sparking Horizon v18.0 Qwen3-TTS 1.7B VoiceDesign + VoiceClone voices"
    )
    parser.add_argument("--speakers", nargs="*", default=None, help="Subset of speakers to synthesize (default: all 8)")
    parser.add_argument("--only-cues", nargs="*", default=None, help="Optional list of speaker/cue targets to regenerate")
    parser.add_argument("--only-missing", action="store_true", help="Skip existing valid .ogg voice files")
    parser.add_argument("--force-anchors", action="store_true", help="Regenerate VoiceDesign reference anchors")
    parser.add_argument("--anchor-dir", default=DEFAULT_ANCHOR_DIR, help="External scratch dir for anchor WAVs")
    parser.add_argument("--quality", type=int, default=3, help="Ogg Vorbis quality (default: 3)")
    parser.add_argument("--device", default="cuda:0", help="Torch device (default: cuda:0)")
    parser.add_argument("--manifest-only", action="store_true", help="Rebuild manifest.json only")
    args = parser.parse_args()

    if not args.manifest_only:
        generate_all_voices_qwen3(
            only_speakers=args.speakers,
            only_cues=args.only_cues,
            only_missing=args.only_missing,
            force_anchors=args.force_anchors,
            anchor_dir=args.anchor_dir,
            quality=args.quality,
            device=args.device,
        )
    write_manifest()
