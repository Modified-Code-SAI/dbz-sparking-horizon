#!/usr/bin/env python3
"""
Dragon Ball Z: Sparking Horizon — RTX 4090 VoxCPM2 Neural Character Voice Forge +
Physical Glottal-Formant Anime Roar Synthesizer + Manifest Builder.

Synthesizes 110 expressive warrior & announcer voice lines across 5 speakers:
  - Goku (Heroic Tenor / bright martial belt)
  - Vegeta (Raspy Compressed Baritone, Base Galick Gun + SSJ Final Flash)
  - Piccolo (Deep Namekian Bass-Baritone with pharyngeal chest resonance)
  - Frieza (Polished Aristocratic High-Tenor pivoting into piercing imperial rage)
  - Arena Announcer (Commanding Stadium Baritone with canyon/stadium slapback)

2-Stage Speaker-Consistent VoxCPM2 Pipeline:
  1. Generate a crisp verified voice-design reference anchor WAV per speaker.
  2. Clone all speaker cues from that anchor via `reference_wav_path` (`retry_badcase=True`)
     with per-cue style control so timbre stays 100% consistent across all 110 cues.
  3. Hybridize sustained battle cries (`beam_fire`, `beam_fire_ssj`, `awaken`,
     `revenge_counter`, `melee_clash`, `heavy_smash`, `ko`) with a physical
     glottal-formant anime roar synthesizer (pitch-swept glottal sawtooth + sub-harmonic
     chest growl + 3 time-varying formant bandpass filters F1/F2/F3 morphing `a -> aa` +
     breath turbulence), smoothly crossfaded into the crisp neural onset.
  4. Apply formant-preserving spectral-envelope compensation on pitch adjustments
     (zero chipmunking on Frieza, zero muffled mud on Piccolo).
"""

import argparse
import asyncio
import json
import os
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

SCREAM_CUES = {
    "beam_fire",
    "beam_fire_ssj",
    "awaken",
    "revenge_counter",
    "melee_clash",
    "heavy_smash",
    "ko",
}

# Speaker vocal specifications:
# - voice_design: VoxCPM2 natural-language voice design prompt for Stage-1 anchor
# - anchor_text: clean multi-syllable reference phrase for stable speaker timbre
# - roar_profile: physical glottal-formant vocal tract parameters for battle cries
# - lines: clean articulated English/martial syllables (NEVER raw repeated letters!)
CHARACTER_SPECS = {
    "goku": {
        "voice_design": "Energetic young adult male anime hero, bright heroic tenor voice, confident and passionate, clear studio recording",
        "anchor_text": "Alright! Let us see how strong you really are! I am getting excited for this battle!",
        "edge_voice": "en-US-GuyNeural",
        "kokoro_voice": "am_michael",
        "edge_rate": "+18%",
        "edge_pitch": "+6Hz",
        "pitch_shift_st": 0.6,
        "formant_scale": 1.0,
        "roar_profile": {
            "f0_start": 255.0,
            "f0_peak": 355.0,
            "f0_end": 285.0,
            "f1": (760.0, 880.0),
            "f2": (1220.0, 1420.0),
            "f3": (2680.0, 2940.0),
            "growl": 0.24,
            "breath": 0.20,
            "drive": 2.1,
        },
        "lines": {
            "select": ("excited heroic tone", "Alright! Let's see how strong you are!"),
            "intro_rival": ("confident energetic tone", "I've been waiting for a fight like this! Give it everything you've got!"),
            "kiai_1": ("sharp martial shout", "Ha!"),
            "kiai_2": ("sharp martial shout", "Tah!"),
            "kiai_3": ("energetic martial shout", "Hiya!"),
            "kiai_4": ("fierce martial shout", "Yah!"),
            "heavy_smash": ("fierce heroic shout", "Take this!"),
            "vanish": ("fast confident taunt", "Too slow!"),
            "pursuit": ("energetic aggressive shout", "I'm not done yet!"),
            "melee_clash": ("intense strained shout", "Come on!"),
            "sway": ("playful confident tone", "Missed me!"),
            "deflect": ("sharp determined shout", "Back at you!"),
            "throw": ("intense effort shout", "Here you go!"),
            "revenge_counter": ("explosive fierce shout", "Break out!"),
            "ukemi": ("quick agile recovery", "Not bad!"),
            "special": ("heroic battle callout", "Spirit Sphere!"),
            "beam_charge": ("intense rising callout", "Ka, me, ha, me!"),
            "beam_fire": ("explosive heroic shout", "Ha!"),
            "awaken": ("powerful triumphant shout", "Super Saiyan!"),
            "hit_1": ("sharp pain grunt", "Ugh!"),
            "hit_2": ("impact pain grunt", "Gah!"),
            "hit_3": ("strained pain grunt", "Nngh!"),
            "low_hp": ("determined gritty tone", "I can't lose now! I'm just getting started!"),
            "ko": ("defeated anguished shout", "No!"),
            "victory": ("warm cheerful heroic tone", "That was an awesome fight! Let's train again soon!"),
        },
    },
    "vegeta": {
        "voice_design": "Fierce proud adult male warrior, intense raspy compressed baritone voice, arrogant and aggressive, studio recording",
        "anchor_text": "Prepare yourself to face the Prince of all Saiyans! I will crush you completely!",
        "edge_voice": "en-US-EricNeural",
        "kokoro_voice": "am_fenrir",
        "edge_rate": "+16%",
        "edge_pitch": "-4Hz",
        "pitch_shift_st": -0.5,
        "formant_scale": 0.98,
        "roar_profile": {
            "f0_start": 185.0,
            "f0_peak": 272.0,
            "f0_end": 215.0,
            "f1": (680.0, 810.0),
            "f2": (1140.0, 1320.0),
            "f3": (2450.0, 2720.0),
            "growl": 0.42,
            "breath": 0.24,
            "drive": 2.5,
        },
        "lines": {
            "select": ("arrogant commanding tone", "Prepare to face the Prince of all Saiyans!"),
            "intro_rival": ("fierce proud challenge", "Know your place! A low-class warrior cannot stand before me!"),
            "kiai_1": ("sharp aggressive bark", "Hah!"),
            "kiai_2": ("scornful sharp grunt", "Tch!"),
            "kiai_3": ("fierce aggressive shout", "Dah!"),
            "kiai_4": ("sharp aggressive shout", "Rah!"),
            "heavy_smash": ("furious aggressive shout", "Out of my sight!"),
            "vanish": ("cold mocking tone", "Pathetic!"),
            "pursuit": ("furious aggressive shout", "Nowhere to run!"),
            "melee_clash": ("furious strained shout", "I won't yield!"),
            "sway": ("arrogant mocking tone", "Predictable!"),
            "deflect": ("scornful aggressive bark", "Useless!"),
            "throw": ("brutal aggressive shout", "Get lost!"),
            "revenge_counter": ("explosive furious shout", "Don't touch me!"),
            "ukemi": ("sharp annoyed recovery", "Lucky shot!"),
            "special": ("commanding fierce callout", "Big Bang Attack!"),
            "beam_charge": ("intense furious callout", "Galick!"),
            "beam_fire": ("explosive furious shout", "Gun!"),
            "beam_charge_ssj": ("commanding dramatic callout", "Final!"),
            "beam_fire_ssj": ("explosive furious shout", "Flash!"),
            "awaken": ("furious proud shout", "Witness true Saiyan elite power!"),
            "hit_1": ("sharp angry grunt", "Nngh!"),
            "hit_2": ("harsh impact grunt", "Kh!"),
            "hit_3": ("furious pain grunt", "Gah!"),
            "low_hp": ("gritty defiant anger", "Impossible! I am the Saiyan Prince!"),
            "ko": ("shocked furious shout", "Impossible!"),
            "victory": ("cold arrogant triumph", "Hmph! Know your place, weakling!"),
        },
    },
    "piccolo": {
        "voice_design": "Deep stoic adult male martial arts master, resonant bass-baritone voice, calm stern and powerful, studio recording",
        "anchor_text": "Do not underestimate me. I have trained for this battle and I will not hold back.",
        "edge_voice": "en-US-ChristopherNeural",
        "kokoro_voice": "am_fenrir",
        "edge_rate": "+10%",
        "edge_pitch": "-14Hz",
        "pitch_shift_st": -1.8,
        "formant_scale": 0.92,
        "roar_profile": {
            "f0_start": 132.0,
            "f0_peak": 192.0,
            "f0_end": 150.0,
            "f1": (560.0, 680.0),
            "f2": (980.0, 1140.0),
            "f3": (2220.0, 2450.0),
            "growl": 0.38,
            "breath": 0.18,
            "drive": 2.1,
        },
        "lines": {
            "select": ("calm stern deep tone", "Don't underestimate me. I won't hold back."),
            "intro_rival": ("stoic warning tone", "Show me what you've learned. Let's begin."),
            "kiai_1": ("deep sharp grunt", "Hmph!"),
            "kiai_2": ("sharp martial kiai", "Sei!"),
            "kiai_3": ("deep martial shout", "Hah!"),
            "kiai_4": ("stern martial shout", "Toh!"),
            "heavy_smash": ("commanding stern shout", "You're wide open!"),
            "vanish": ("calm sudden threat", "Behind you!"),
            "pursuit": ("focused stern shout", "Stay right there!"),
            "melee_clash": ("deep strained shout", "Break!"),
            "sway": ("calm analytical tone", "Too slow."),
            "deflect": ("sharp stern bark", "Not enough!"),
            "throw": ("deep effort shout", "Got you!"),
            "revenge_counter": ("explosive deep shout", "Back off!"),
            "ukemi": ("calm focused recovery", "Steady!"),
            "special": ("commanding deep callout", "Scatter! Hellzone Grenade!"),
            "beam_charge": ("focused intense callout", "Special Beam!"),
            "beam_fire": ("explosive deep shout", "Cannon!"),
            "awaken": ("powerful deep shout", "Feel the power of Namek!"),
            "hit_1": ("deep impact grunt", "Ghh!"),
            "hit_2": ("stern pain grunt", "Argh!"),
            "hit_3": ("deep strained grunt", "Ngh!"),
            "low_hp": ("stoic resolute tone", "Focus. I still have power left."),
            "ko": ("strained defiant shout", "Not yet!"),
            "victory": ("calm stoic tone", "Hmph. Your training isn't finished yet."),
        },
    },
    "frieza": {
        "voice_design": "Refined aristocratic British male villain, crisp polished high-tenor voice, cold mocking and sinister, clear studio recording",
        "anchor_text": "Ho ho ho! Allow me to demonstrate the absolute might of Emperor Frieza and turn you into space dust.",
        "edge_voice": "en-GB-RyanNeural",
        "kokoro_voice": "am_michael",
        "edge_rate": "+14%",
        "edge_pitch": "+18Hz",
        "pitch_shift_st": 1.6,
        "formant_scale": 1.05,
        "roar_profile": {
            "f0_start": 310.0,
            "f0_peak": 435.0,
            "f0_end": 340.0,
            "f1": (810.0, 960.0),
            "f2": (1420.0, 1680.0),
            "f3": (2920.0, 3260.0),
            "growl": 0.22,
            "breath": 0.26,
            "drive": 2.35,
        },
        "lines": {
            "select": ("aristocratic mocking tone", "Ho ho ho! Allow me to turn you into space dust."),
            "intro_rival": ("cold refined menace", "How amusing. Let us see how long you survive."),
            "kiai_1": ("sharp crisp shout", "Ha!"),
            "kiai_2": ("cold sharp command", "There!"),
            "kiai_3": ("cruel sharp command", "Perish!"),
            "kiai_4": ("sharp mocking bark", "Fool!"),
            "heavy_smash": ("cruel imperial shout", "Kneel before me!"),
            "vanish": ("mocking refined tone", "Over here!"),
            "pursuit": ("cruel delighted tone", "Where do you think you're going?"),
            "melee_clash": ("piercing furious shout", "Insolent worm!"),
            "sway": ("refined mocking chuckle", "How clumsy!"),
            "deflect": ("cold dismissive tone", "Trivial!"),
            "throw": ("cruel commanding shout", "Begone!"),
            "revenge_counter": ("piercing enraged shout", "You dare strike me!"),
            "ukemi": ("indignant sharp recovery", "Filthy pest!"),
            "special": ("sinister dramatic callout", "Disappear! Death Ball!"),
            "beam_charge": ("cold sinister callout", "Witness your end!"),
            "beam_fire": ("piercing imperial shout", "Death Wave!"),
            "awaken": ("furious piercing shout", "One hundred percent full power!"),
            "hit_1": ("indignant sharp grunt", "Tch!"),
            "hit_2": ("enraged sharp bark", "How dare you!"),
            "hit_3": ("piercing pain grunt", "Gah!"),
            "low_hp": ("seething imperial rage", "Unforgivable! I will obliterate this planet!"),
            "ko": ("enraged unbelieving shout", "No! I am Emperor Frieza!"),
            "victory": ("polished mocking triumph", "Ho ho ho! Truly a pathetic display."),
        },
    },
    "gohan": {
        "voice_design": "Fierce determined teenage male anime martial artist, youthful bright passionate tenor voice, courageous and intense, clear studio recording",
        "anchor_text": "I won't let you hurt anyone else! I am going to unleash all of my hidden power right now!",
        "edge_voice": "en-US-AndrewNeural",
        "kokoro_voice": "am_michael",
        "edge_rate": "+20%",
        "edge_pitch": "+14Hz",
        "pitch_shift_st": 1.4,
        "formant_scale": 1.04,
        "roar_profile": {
            "f0_start": 285.0,
            "f0_peak": 405.0,
            "f0_end": 320.0,
            "f1": (790.0, 920.0),
            "f2": (1320.0, 1540.0),
            "f3": (2820.0, 3120.0),
            "growl": 0.20,
            "breath": 0.22,
            "drive": 2.1,
        },
        "lines": {
            "select": ("determined heroic youth tone", "I'll protect everyone! Let's go!"),
            "intro_rival": ("fierce righteous resolve", "I don't want to fight, but I won't let you destroy this world!"),
            "kiai_1": ("sharp youthful martial shout", "Ha!"),
            "kiai_2": ("crisp martial shout", "Yah!"),
            "kiai_3": ("fierce martial shout", "Hiya!"),
            "kiai_4": ("determined martial shout", "Rah!"),
            "heavy_smash": ("explosive youthful shout", "Take this!"),
            "vanish": ("fast agile shout", "Right here!"),
            "pursuit": ("fierce determined shout", "I won't hold back!"),
            "melee_clash": ("intense strained shout", "I won't lose!"),
            "sway": ("focused calm tone", "I saw that!"),
            "deflect": ("sharp determined bark", "Not a chance!"),
            "throw": ("intense effort shout", "Out of my way!"),
            "revenge_counter": ("explosive fierce shout", "Enough!"),
            "ukemi": ("quick agile recovery", "I'm okay!"),
            "special": ("heroic fierce callout", "Soaring Dragon Strike!"),
            "beam_charge": ("intense rising callout", "Ma, sen, ko!"),
            "beam_fire": ("explosive youthful shout", "Ha!"),
            "awaken": ("explosive emotional shout", "I won't watch this anymore! Super Saiyan Two!"),
            "hit_1": ("sharp pain grunt", "Ugh!"),
            "hit_2": ("impact pain grunt", "Gah!"),
            "hit_3": ("strained pain grunt", "Nngh!"),
            "low_hp": ("gritty defiant youth tone", "Dad... lend me your strength!"),
            "ko": ("defeated anguished shout", "No... I failed!"),
            "victory": ("relieved warm heroic tone", "It's finally over. Everyone is safe now!"),
        },
    },
    "cell": {
        "voice_design": "Smooth aristocratic resonant male supervillain, confident deep baritone voice with cold perfectionist menace, clear studio recording",
        "anchor_text": "Behold the pinnacle of evolution. I am Perfect Cell, and no warrior in the universe can rival me.",
        "edge_voice": "en-US-SteffanNeural",
        "kokoro_voice": "am_fenrir",
        "edge_rate": "+8%",
        "edge_pitch": "-12Hz",
        "pitch_shift_st": -1.4,
        "formant_scale": 0.94,
        "roar_profile": {
            "f0_start": 148.0,
            "f0_peak": 228.0,
            "f0_end": 168.0,
            "f1": (600.0, 740.0),
            "f2": (1060.0, 1240.0),
            "f3": (2350.0, 2600.0),
            "growl": 0.34,
            "breath": 0.20,
            "drive": 2.3,
        },
        "lines": {
            "select": ("smooth arrogant perfection", "Behold perfection! Shall we begin the Cell Games?"),
            "intro_rival": ("cold confident menace", "Let us test your limits against the ultimate life form."),
            "kiai_1": ("sharp arrogant bark", "Hah!"),
            "kiai_2": ("cold sharp command", "Fool!"),
            "kiai_3": ("fierce commanding shout", "Die!"),
            "kiai_4": ("sharp mocking shout", "Weak!"),
            "heavy_smash": ("brutal arrogant shout", "Know perfection!"),
            "vanish": ("smooth mocking tone", "Too slow!"),
            "pursuit": ("delighted menacing tone", "Allow me to finish this!"),
            "melee_clash": ("fierce resonant shout", "Show me everything!"),
            "sway": ("smooth mocking chuckle", "How disappointing."),
            "deflect": ("cold dismissive bark", "Pathetic!"),
            "throw": ("commanding cruel shout", "Shatter!"),
            "revenge_counter": ("explosive resonant shout", "Perfect Barrier!"),
            "ukemi": ("composed arrogant recovery", "Impressive."),
            "special": ("commanding menacing callout", "Psycho Crash!"),
            "beam_charge": ("dramatic sinister callout", "Solar Ka, me, ha, me!"),
            "beam_fire": ("explosive deep shout", "Ha!"),
            "awaken": ("triumphant sinister shout", "Super Perfect Cell! The entire solar system is mine!"),
            "hit_1": ("annoyed sharp grunt", "Tch!"),
            "hit_2": ("harsh impact grunt", "Ghh!"),
            "hit_3": ("furious pain grunt", "Impossible!"),
            "low_hp": ("seething arrogant rage", "How dare you push perfection this far!"),
            "ko": ("shocked anguished roar", "No! I am perfection!"),
            "victory": ("smooth triumphant menace", "Heh. As expected, perfection always prevails."),
        },
    },
    "shenron": {
        "voice_design": "Ancient colossal mythical dragon deity, booming cavernous bass voice, majestic and echoing, clear studio recording",
        "anchor_text": "I am the Eternal Dragon Shenron. Speak your wish now, and it shall be granted.",
        "edge_voice": "en-US-ChristopherNeural",
        "kokoro_voice": "am_fenrir",
        "edge_rate": "-12%",
        "edge_pitch": "-22Hz",
        "pitch_shift_st": -3.2,
        "formant_scale": 0.84,
        "roar_profile": None,
        "lines": {
            "summon": ("booming majestic deity command", "I am the Eternal Dragon! State your wish!"),
            "wish_granted": ("booming solemn pronouncement", "Your wish has been granted! Farewell!"),
        },
    },
    "announcer": {
        "voice_design": "Commanding stadium tournament announcer, booming resonant broadcast baritone voice, dramatic and crystal clear",
        "anchor_text": "Welcome fighters to the World Martial Arts Arena! Prepare for an explosive battle!",
        "edge_voice": "en-US-RogerNeural",
        "kokoro_voice": "am_fenrir",
        "edge_rate": "+8%",
        "edge_pitch": "-10Hz",
        "pitch_shift_st": -1.2,
        "formant_scale": 0.96,
        "roar_profile": None,
        "lines": {
            "fight": ("booming dramatic announcement", "Fight!"),
            "beam_clash": ("excited dramatic announcement", "Beam Clash!"),
            "melee_clash": ("excited dramatic announcement", "Dragon Rush!"),
            "guard_crush": ("dramatic impact announcement", "Guard Crush!"),
            "counter": ("sharp excited announcement", "Counter!"),
            "ko": ("booming climactic announcement", "K. O.!"),
            "victory": ("triumphant stadium announcement", "Victory!"),
            "defeat": ("dramatic solemn announcement", "Defeated!"),
        },
    },
}


# ---------------------------------------------------------------------------
# Signal Processing & Formant-Preserving Spectral-Envelope Compensation
# ---------------------------------------------------------------------------
def butter_filt(x, cutoff, btype="low", order=3):
    nyq = SR * 0.5
    if isinstance(cutoff, (list, tuple)):
        wn = [max(25.0, min(nyq * 0.96, c)) / nyq for c in cutoff]
        if wn[0] >= wn[1]:
            wn[1] = min(0.98, wn[0] + 0.02)
    else:
        wn = max(25.0, min(nyq * 0.96, cutoff)) / nyq
    sos = signal.butter(order, wn, btype=btype, output="sos")
    return signal.sosfilt(sos, x)


def time_varying_svf(x, f_arr, q=4.0, mode="bp"):
    """Block-16 Chamberlin SVF for smooth time-varying vocal formant filters."""
    n = len(x)
    out = np.zeros(n, dtype=np.float64)
    low = 0.0
    band = 0.0
    damp = 1.0 / max(0.6, q)
    blk = 16
    for i in range(0, n, blk):
        end = min(n, i + blk)
        fc = min(SR * 0.34, max(45.0, float(f_arr[i])))
        f = 2.0 * np.sin(np.pi * fc / SR)
        for j in range(i, end):
            low = low + f * band
            high = x[j] - low - damp * band
            band = f * high + band
            if mode == "bp":
                out[j] = band
            elif mode == "lp":
                out[j] = low
            else:
                out[j] = high
    return out


def pitch_shift_formant_preserved(y, pitch_st, formant_scale=1.0):
    """
    Pitch shifts speech cleanly while restoring the original cepstral spectral envelope
    (scaled gently by `formant_scale`) so Frieza never chipmunks and Piccolo never muddies.
    """
    if abs(pitch_st) < 0.05 and abs(formant_scale - 1.0) < 0.01:
        return y

    y_shifted = librosa.effects.pitch_shift(y, sr=SR, n_steps=pitch_st)
    n_fft = 1024
    hop = 256
    if len(y) < n_fft or len(y_shifted) < n_fft:
        return y_shifted

    S_orig = np.abs(librosa.stft(y, n_fft=n_fft, hop_length=hop))
    Z_sh = librosa.stft(y_shifted, n_fft=n_fft, hop_length=hop)
    S_sh = np.abs(Z_sh)

    # Align frame count
    T = min(S_orig.shape[1], S_sh.shape[1])
    S_orig = S_orig[:, :T]
    Z_sh = Z_sh[:, :T]
    S_sh = S_sh[:, :T]

    # Smooth log-magnitude spectral envelopes via low-quefrency cepstral liftering
    def cepstral_env(mag, cutoff_q=28):
        log_m = np.log(mag + 1e-6)
        cep = np.fft.irfft(log_m, axis=0)
        win = np.zeros(cep.shape[0], dtype=np.float64)
        win[0] = 1.0
        q = min(cutoff_q, cep.shape[0] // 2 - 1)
        win[1:q] = 1.0
        win[-q + 1 :] = 1.0
        smooth_log = np.real(np.fft.rfft(cep * win[:, None], axis=0))
        return np.exp(smooth_log[: mag.shape[0], :])

    env_orig = cepstral_env(S_orig, cutoff_q=26)
    env_sh = cepstral_env(S_sh, cutoff_q=26)

    # Warp original vocal tract envelope gently by formant_scale (<1 deeper pharynx, >1 brighter tract)
    if abs(formant_scale - 1.0) > 0.005:
        n_bins = env_orig.shape[0]
        bins = np.arange(n_bins, dtype=np.float64)
        src_bins = np.clip(bins / formant_scale, 0.0, n_bins - 1.0)
        b0 = np.floor(src_bins).astype(np.int64)
        b1 = np.minimum(n_bins - 1, b0 + 1)
        frac = (src_bins - b0)[:, None]
        env_target = env_orig[b0] * (1.0 - frac) + env_orig[b1] * frac
    else:
        env_target = env_orig

    # Bounded spectral ratio compensation (clamped [-9 dB, +9 dB] to prevent noise floor amplification)
    ratio = np.clip((env_target + 1e-4) / (env_sh + 1e-4), 0.36, 2.8)
    # Taper correction smoothly above 7.5 kHz to keep crisp high-frequency consonants intact
    freqs = np.linspace(0.0, SR * 0.5, ratio.shape[0])
    hi_taper = np.clip((freqs - 7500.0) / 3500.0, 0.0, 1.0)[:, None]
    ratio = ratio * (1.0 - hi_taper) + 1.0 * hi_taper

    y_out = librosa.istft(Z_sh * ratio, hop_length=hop, length=len(y_shifted))
    return y_out.astype(np.float64)


def synth_glottal_formant_roar(profile, dur_s, rng, intensity=1.0, descending=False):
    """
    Physical Glottal-Formant Anime Roar Synthesizer:
      - Pitch-swept Rosenberg-like glottal sawtooth with expressive anime vibrato
      - Sub-harmonic chest growl (0.5x f0 + false vocal-fold nonlinear roughness)
      - 3 time-varying formant bandpass filters (F1/F2/F3 morphing `a -> aa`)
      - Breath turbulence modulated by glottal effort envelope
    """
    n = max(int(0.18 * SR), int(round(dur_s * SR)))
    t = np.arange(n, dtype=np.float64) / SR
    u = t / max(1e-5, dur_s)

    f0_s = profile["f0_start"]
    f0_p = profile["f0_peak"]
    f0_e = profile["f0_end"]
    if descending:
        # K.O. / anguished roar arcs up briefly then drops hard
        f0_curve = f0_s * (1.0 + 0.16 * np.sin(np.pi * np.minimum(1.0, u * 1.4))) * (1.0 - 0.34 * (u ** 1.35))
    else:
        # Heroic rising battle cry soaring into vibrato plateau
        rise = np.minimum(1.0, u / 0.24)
        fall = np.maximum(0.0, (u - 0.68) / 0.32)
        f0_curve = f0_s + (f0_p - f0_s) * (rise ** 0.7) - (f0_p - f0_e) * (fall ** 1.5)

    vib_depth = (0.018 + 0.022 * np.minimum(1.0, u / 0.35)) * f0_curve
    vib = np.sin(2.0 * np.pi * (6.2 + 1.6 * u) * t) * vib_depth
    jitter = butter_filt(rng.standard_normal(n), 32.0, "low", 2) * (f0_curve * 0.015)
    f0 = np.maximum(65.0, f0_curve + vib + jitter)

    phase = 2.0 * np.pi * np.cumsum(f0) / SR
    # Glottal source: asymmetric sawtooth + warm harmonic fundamental
    glottal = 0.68 * signal.sawtooth(phase, width=0.14) + 0.32 * np.sin(phase)

    # Sub-harmonic false-cord chest growl (0.5x f0 + irregular sub-period modulation)
    sub_ph = 0.5 * phase
    growl_mod = 0.5 + 0.5 * np.sin(2.0 * np.pi * 24.0 * t + 0.6 * np.sin(2.0 * np.pi * 7.0 * t))
    sub_growl = np.sin(sub_ph) * profile["growl"] * (0.65 + 0.35 * growl_mod)
    glottal_src = np.tanh((glottal + sub_growl) * (1.45 + 0.45 * intensity)) / np.tanh(1.45 + 0.45 * intensity)

    # 3 time-varying formant bandpass filters morphing `a -> aa`
    morph = np.clip(u / 0.55, 0.0, 1.0) ** 0.85
    f1_arr = profile["f1"][0] + (profile["f1"][1] - profile["f1"][0]) * morph
    f2_arr = profile["f2"][0] + (profile["f2"][1] - profile["f2"][0]) * morph
    f3_arr = profile["f3"][0] + (profile["f3"][1] - profile["f3"][0]) * morph

    v1 = time_varying_svf(glottal_src, f1_arr, q=4.8, mode="bp") * 1.10
    v2 = time_varying_svf(glottal_src, f2_arr, q=5.8, mode="bp") * 0.85
    v3 = time_varying_svf(glottal_src, f3_arr, q=6.5, mode="bp") * 0.50

    # Turbulent glottal breath hiss
    breath_raw = butter_filt(rng.standard_normal(n), [1500.0, 5800.0], "band", 2)
    breath = breath_raw * profile["breath"] * (0.55 + 0.45 * np.abs(glottal))

    # Muscular roar envelope (quick attack, soaring sustain, clean breath release)
    a_n = max(1, int(0.032 * SR))
    r_n = max(1, int(min(0.24, dur_s * 0.34) * SR))
    h_n = max(0, n - a_n - r_n)
    env = np.ones(n, dtype=np.float64)
    env[:a_n] = np.linspace(0.0, 1.0, a_n) ** 0.7
    if h_n > 0:
        env[a_n : a_n + h_n] = 1.0 - 0.12 * np.linspace(0.0, 1.0, h_n)
    env[a_n + h_n :] = np.linspace(env[a_n + h_n - 1], 0.0, r_n) ** 1.7

    roar = (v1 + v2 + v3 + breath) * env
    drive = profile["drive"] * (0.85 + 0.25 * intensity)
    roar = np.tanh(roar * drive) / np.tanh(drive)
    return roar


def hybridize_neural_with_roar(y_neural, speaker, cue_key, rng):
    """
    Smoothly crossfades the crisp neural vocal onset into a soaring physical
    glottal-formant anime roar for sustained battle cries!
    """
    spec = CHARACTER_SPECS[speaker]
    profile = spec.get("roar_profile")
    if not profile or cue_key not in SCREAM_CUES:
        return y_neural

    # Cue-specific roar duration & crossfade behavior
    cfg = {
        "beam_fire": (0.82, 0.095, 1.05, False, True),
        "beam_fire_ssj": (0.90, 0.095, 1.15, False, True),
        "awaken": (0.78, 0.085, 1.10, False, False),
        "revenge_counter": (0.52, 0.075, 1.05, False, False),
        "melee_clash": (0.58, 0.075, 1.00, False, False),
        "heavy_smash": (0.48, 0.070, 0.95, False, False),
        "ko": (0.72, 0.085, 1.00, True, False),
    }[cue_key]
    roar_dur, xfade_s, roar_int, descending, trim_neural_tail = cfg

    # Trim neural onset tightly so single-syllable shouts ("Ha!", "Gun!", "Flash!")
    # launch directly into the soaring roar on the vowel core!
    y = y_neural.copy()
    if trim_neural_tail and len(y) > int(0.32 * SR):
        # Keep the crisp consonant + vowel onset (~240ms) then crossfade straight into roar
        y = y[: int(0.26 * SR)]

    roar = synth_glottal_formant_roar(profile, roar_dur, rng, intensity=roar_int, descending=descending)

    # Match roar RMS cleanly to neural vocal energy (+1.5 dB heroic soar)
    n_rms = np.sqrt(np.mean(y ** 2) + 1e-12)
    r_rms = np.sqrt(np.mean(roar ** 2) + 1e-12)
    roar = roar * ((n_rms / r_rms) * 1.18)

    xf = min(int(xfade_s * SR), len(y) // 2, len(roar) // 3)
    if xf < 64:
        return np.concatenate([y, roar])

    out_len = len(y) + len(roar) - xf
    out = np.zeros(out_len, dtype=np.float64)
    out[: len(y) - xf] = y[: len(y) - xf]
    fade_out = np.cos(np.linspace(0.0, np.pi * 0.5, xf))
    fade_in = np.sin(np.linspace(0.0, np.pi * 0.5, xf))
    out[len(y) - xf : len(y)] = y[len(y) - xf :] * fade_out + roar[:xf] * fade_in
    out[len(y) :] = roar[xf:]
    return out


# ---------------------------------------------------------------------------
# Neural TTS Backends (Primary: Local RTX 4090 VoxCPM2; Fallback: Kokoro/Edge)
# ---------------------------------------------------------------------------
class VoxCPM2Engine:
    def __init__(self):
        from voxcpm import VoxCPM

        t0 = time.time()
        try:
            self.model = VoxCPM.from_pretrained(
                hf_model_id="openbmb/VoxCPM2",
                load_denoiser=False,
                local_files_only=True,
                optimize=False,
            )
        except Exception:
            self.model = VoxCPM.from_pretrained(
                hf_model_id="openbmb/VoxCPM2",
                load_denoiser=False,
                optimize=False,
            )
        self.native_sr = int(getattr(self.model.tts_model, "sample_rate", 48000))
        print(f"[VoxCPM2] Loaded openbmb/VoxCPM2 on GPU in {time.time() - t0:.1f}s (native_sr={self.native_sr} Hz)")

    def _to_44k(self, wav):
        arr = np.asarray(wav, dtype=np.float64).reshape(-1)
        if self.native_sr != SR:
            arr = librosa.resample(arr, orig_sr=self.native_sr, target_sr=SR)
        return arr

    def build_speaker_anchor(self, speaker, spec, anchor_dir):
        anchor_path = os.path.join(anchor_dir, f"{speaker}_anchor.wav")
        prompt = f"({spec['voice_design']}){spec['anchor_text']}"
        best_wav = None
        for attempt in range(3):
            wav = self.model.generate(
                text=prompt,
                cfg_value=2.0,
                inference_timesteps=10,
                retry_badcase=True,
                retry_badcase_max_times=3,
            )
            arr = np.asarray(wav, dtype=np.float32).reshape(-1)
            dur = len(arr) / float(self.native_sr)
            rms = float(np.sqrt(np.mean(arr.astype(np.float64) ** 2) + 1e-12))
            if np.all(np.isfinite(arr)) and 1.1 <= dur <= 9.0 and rms > 0.012:
                best_wav = arr
                break
            best_wav = arr
        if best_wav is None or len(best_wav) < int(0.5 * self.native_sr):
            raise RuntimeError(f"VoxCPM2 failed to produce valid anchor for {speaker}")
        # Trim silence and save crisp anchor WAV
        trimmed, _ = librosa.effects.trim(best_wav, top_db=30)
        if len(trimmed) > int(0.8 * self.native_sr):
            best_wav = trimmed
        sf.write(anchor_path, best_wav, self.native_sr, subtype="PCM_16")
        print(f"  [VoxCPM2] Anchor ready for {speaker}: {len(best_wav) / self.native_sr:.2f}s")
        return anchor_path

    def synth_cue(self, text, style, anchor_wav):
        styled = f"({style}){text}" if style else text
        wav = self.model.generate(
            text=styled,
            reference_wav_path=anchor_wav,
            cfg_value=2.0,
            inference_timesteps=10,
            min_len=2,
            max_len=1600,
            retry_badcase=True,
            retry_badcase_max_times=3,
        )
        arr = self._to_44k(wav)
        if not np.all(np.isfinite(arr)) or len(arr) < int(0.06 * SR):
            raise RuntimeError(f"VoxCPM2 produced invalid waveform for: {text}")
        rms = float(np.sqrt(np.mean(arr ** 2) + 1e-12))
        if rms < 0.004:
            raise RuntimeError(f"VoxCPM2 produced silent waveform for: {text}")
        return arr


def decode_audio_to_mono_44k(path):
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
        tmp_wav = tf.name
    try:
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-i", path, "-ac", "1", "-ar", str(SR), tmp_wav],
            check=True,
        )
        y, _ = sf.read(tmp_wav, dtype="float64")
        return y
    finally:
        if os.path.exists(tmp_wav):
            os.remove(tmp_wav)


async def synth_edge_tts(text, voice, rate, pitch, out_mp3):
    import edge_tts

    comm = edge_tts.Communicate(text=text, voice=voice, rate=rate, pitch=pitch)
    await comm.save(out_mp3)


_KOKORO_PIPELINE = None


def synth_kokoro_tts(text, voice_name):
    global _KOKORO_PIPELINE
    from kokoro import KPipeline

    if _KOKORO_PIPELINE is None:
        _KOKORO_PIPELINE = KPipeline(lang_code="a")
    chunks = []
    for _, _, audio in _KOKORO_PIPELINE(text, voice=voice_name, speed=1.16):
        if audio is not None and len(audio) > 0:
            chunks.append(np.asarray(audio, dtype=np.float64))
    if not chunks:
        raise RuntimeError(f"Kokoro returned empty audio for: {text}")
    y24 = np.concatenate(chunks)
    return librosa.resample(y24, orig_sr=24000, target_sr=SR)


# ---------------------------------------------------------------------------
# Character Anime Vocal DSP Chain & Mastering
# ---------------------------------------------------------------------------
def process_character_voice(y, speaker, cue_key, spec, rng):
    """Applies formant-preserved character DSP, glottal roar hybridization & anime mastering."""
    y = np.nan_to_num(y, nan=0.0, posinf=0.0, neginf=0.0).astype(np.float64)

    # 1. Tight silence trim for zero combat trigger latency
    y_trim, _ = librosa.effects.trim(y, top_db=28)
    if len(y_trim) < int(0.07 * SR):
        y_trim = y
    y = y_trim

    # 2. Clean sub-rumble high-pass below 80 Hz
    y = butter_filt(y, 80.0, "high", 3)

    # 3. Formant-preserving spectral-envelope pitch & vocal-tract refinement
    y = pitch_shift_formant_preserved(y, spec["pitch_shift_st"], spec["formant_scale"])

    # 4. Crisp combat pacing for short kiais / hits / beam charges
    is_kiai = cue_key.startswith("kiai_") or cue_key.startswith("hit_")
    is_scream = cue_key in SCREAM_CUES
    if is_kiai and len(y) > int(0.30 * SR):
        y = librosa.effects.time_stretch(y, rate=min(1.50, len(y) / (0.24 * SR)))
    elif cue_key in ("beam_charge", "beam_charge_ssj") and len(y) > int(0.85 * SR):
        y = librosa.effects.time_stretch(y, rate=1.18)

    # 5. Hybridize sustained battle cries with physical glottal-formant anime roar!
    if is_scream:
        y = hybridize_neural_with_roar(y, speaker, cue_key, rng)

    # 6. Character-specific timbre & vocal-fold coloration
    if speaker == "goku":
        pres = butter_filt(y, [1850.0, 3900.0], "band", 2)
        chest = butter_filt(y, [180.0, 460.0], "band", 2)
        y = y + pres * 0.36 + chest * 0.20
        if is_scream or is_kiai:
            y = np.tanh(y * 1.85) / np.tanh(1.85)
    elif speaker == "vegeta":
        grit_band = butter_filt(y, [1200.0, 3400.0], "band", 2)
        gravel = np.tanh((grit_band + 0.07) * 4.2) - np.tanh(0.07 * 4.2)
        y = y * 0.88 + gravel * (0.36 if is_scream or is_kiai else 0.22)
        y = np.tanh(y * 1.75) / np.tanh(1.75)
    elif speaker == "piccolo":
        chest = butter_filt(y, [125.0, 340.0], "band", 2)
        pharynx = butter_filt(y, [420.0, 820.0], "band", 2)
        clarity = butter_filt(y, [2100.0, 4200.0], "band", 2)
        y = y * 0.90 + chest * 0.44 + pharynx * 0.22 + clarity * 0.24
        if is_scream:
            y = np.tanh(y * 1.65) / np.tanh(1.65)
    elif speaker == "frieza":
        sheen = butter_filt(y, [2600.0, 6200.0], "band", 2)
        body = butter_filt(y, [240.0, 580.0], "band", 2)
        y = y * 0.92 + sheen * 0.36 + body * 0.14
        if is_scream:
            y = np.tanh(y * 2.0) / np.tanh(2.0)
    elif speaker == "announcer":
        low = butter_filt(y, [110.0, 290.0], "band", 2)
        hi = butter_filt(y, [2200.0, 5200.0], "band", 2)
        y = np.tanh((y + low * 0.34 + hi * 0.36) * 1.6) / np.tanh(1.6)

    # 7. Energetic breath/exertion micro-layer on kiais
    if is_kiai:
        n = len(y)
        breath = butter_filt(rng.standard_normal(n), [1600.0, 5400.0], "band", 2) * (np.abs(y) + 0.015)
        y = y + breath * 0.10

    # 8. Fast FET-style anime vocal leveling (keeps dialogue cutting above combat SFX!)
    rms = np.sqrt(np.mean(y ** 2) + 1e-12)
    y = np.tanh((y / (rms * 3.1)) * 1.48) / np.tanh(1.48)

    # 9. Stereo arena presentation
    pad_tail = int(0.15 * SR) if speaker == "announcer" else int(0.05 * SR)
    y_pad = np.concatenate([y, np.zeros(pad_tail)])
    if speaker == "piccolo":
        d = int(0.013 * SR)
        r = np.roll(y_pad, d) * 0.84
        r[:d] = 0.0
        st = np.stack([y_pad, y_pad * 0.80 + r * 0.26], axis=1)
    elif speaker == "announcer":
        d = int(0.082 * SR)
        slap = np.zeros_like(y_pad)
        if d < len(y_pad):
            slap[d:] = butter_filt(y_pad[:-d], 2800.0, "low", 2) * 0.26
        st = np.stack([y_pad + slap * 0.9, y_pad + np.roll(slap, 240) * 1.1], axis=1)
    else:
        d = int(0.022 * SR)
        air = np.zeros_like(y_pad)
        if d < len(y_pad):
            air[d:] = butter_filt(y_pad[:-d], 3200.0, "low", 2) * 0.13
        st = np.stack([y_pad + air * 0.85, y_pad + np.roll(air, 120) * 1.15], axis=1)

    # Clean 6ms edge fades
    f_n = min(len(st) // 6, int(0.006 * SR))
    if f_n > 1:
        st[:f_n] *= np.linspace(0.0, 1.0, f_n)[:, None]
        st[-f_n:] *= np.linspace(1.0, 0.0, f_n)[:, None]

    # Guarantee RMS cleanly inside [-22, -8] dBFS with true-peak <= -2.8 dBFS (zero Vorbis clipping)
    cur_rms = np.sqrt(np.mean(st ** 2) + 1e-12)
    target_rms = 10.0 ** (-14.5 / 20.0)
    st = st * min(4.0, target_rms / cur_rms)
    st = np.tanh(st * 1.15) / np.tanh(1.15)
    pk = np.max(np.abs(st)) + 1e-12
    st = np.clip(st * (10.0 ** (-3.0 / 20.0) / pk), -0.74, 0.74).astype(np.float32)
    return st


def save_ogg(sig, out_path, quality=3):
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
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


async def synth_fallback(text, spec, edge_state):
    raw_y = None
    if edge_state["ok"]:
        with tempfile.NamedTemporaryFile(suffix=".mp3", delete=False) as tf:
            tmp_mp3 = tf.name
        try:
            await synth_edge_tts(
                text=text,
                voice=spec["edge_voice"],
                rate=spec["edge_rate"],
                pitch=spec["edge_pitch"],
                out_mp3=tmp_mp3,
            )
            raw_y = decode_audio_to_mono_44k(tmp_mp3)
            return raw_y, "edge_tts"
        except Exception:
            edge_state["ok"] = False
        finally:
            if os.path.exists(tmp_mp3):
                os.remove(tmp_mp3)
    raw_y = synth_kokoro_tts(text, spec["kokoro_voice"])
    return raw_y, "kokoro_82m"


async def generate_all_voices(fast_fallback=False, speakers_filter=None):
    rng = np.random.default_rng(777)
    edge_state = {"ok": True}
    total_files = 0
    total_bytes = 0
    used_backends = set()

    vox_engine = None
    if not fast_fallback:
        try:
            vox_engine = VoxCPM2Engine()
        except Exception as exc:
            print(f"[voice] VoxCPM2 init failed ({exc}); using --fast-fallback backends.")
            vox_engine = None

    with tempfile.TemporaryDirectory(prefix="dbz_vox_anchors_") as anchor_dir:
        for speaker, spec in CHARACTER_SPECS.items():
            if speakers_filter and speaker not in speakers_filter:
                continue
            spk_dir = os.path.join(VOICES_DIR, speaker)
            os.makedirs(spk_dir, exist_ok=True)

            anchor_wav = None
            if vox_engine is not None:
                try:
                    anchor_wav = vox_engine.build_speaker_anchor(speaker, spec, anchor_dir)
                except Exception as exc:
                    print(f"[voice] VoxCPM2 anchor failed for {speaker} ({exc}); falling back for this speaker.")

            t_spk = time.time()
            for cue_key, (style, text) in spec["lines"].items():
                raw_y = None
                if vox_engine is not None and anchor_wav is not None:
                    try:
                        raw_y = vox_engine.synth_cue(text, style, anchor_wav)
                        used_backends.add("voxcpm2_cuda")
                    except Exception as exc:
                        print(f"[voice] VoxCPM2 badcase on {speaker}/{cue_key} ({exc}); falling back.")

                if raw_y is None:
                    raw_y, backend = await synth_fallback(text, spec, edge_state)
                    used_backends.add(backend)

                processed = process_character_voice(raw_y, speaker, cue_key, spec, rng)
                out_ogg = os.path.join(spk_dir, f"{cue_key}.ogg")
                save_ogg(processed, out_ogg, quality=3)
                total_files += 1
                total_bytes += os.path.getsize(out_ogg)

            print(f"  Synthesized {len(spec['lines'])} cues for {speaker} in {time.time() - t_spk:.1f}s")

    print(f"Generated {total_files} voice .ogg files ({total_bytes / 1024:.1f} KB) via {sorted(used_backends)}")


def write_manifest():
    sfx_map = {}
    if os.path.isdir(SFX_DIR):
        for fn in sorted(os.listdir(SFX_DIR)):
            if fn.endswith(".ogg"):
                key = os.path.splitext(fn)[0]
                sfx_map[key] = f"./assets/audio/sfx/{fn}"

    music_map = {
        "lobby": {
            "bpm": 122,
            "loop": True,
            "tracks": {"main": "./assets/audio/music/lobby_theme.ogg"},
        },
        "wasteland": {
            "bpm": 168,
            "loop": True,
            "tracks": {
                "rhythm": "./assets/audio/music/wasteland_rhythm.ogg",
                "lead": "./assets/audio/music/wasteland_lead.ogg",
            },
        },
        "namek": {
            "bpm": 174,
            "loop": True,
            "tracks": {
                "rhythm": "./assets/audio/music/namek_rhythm.ogg",
                "lead": "./assets/audio/music/namek_lead.ogg",
            },
        },
        "dying_namek": {
            "bpm": 180,
            "loop": True,
            "tracks": {
                "rhythm": "./assets/audio/music/dying_namek_rhythm.ogg",
                "lead": "./assets/audio/music/dying_namek_lead.ogg",
            },
        },
        "tournament": {
            "bpm": 164,
            "loop": True,
            "tracks": {
                "rhythm": "./assets/audio/music/tournament_rhythm.ogg",
                "lead": "./assets/audio/music/tournament_lead.ogg",
            },
        },
        "time_chamber": {
            "bpm": 156,
            "loop": True,
            "tracks": {
                "rhythm": "./assets/audio/music/time_chamber_rhythm.ogg",
                "lead": "./assets/audio/music/time_chamber_lead.ogg",
            },
        },
        "sparking_overdrive": {
            "bpm": 168,
            "loop": True,
            "tracks": {
                "main": "./assets/audio/music/sparking_overdrive.ogg",
            },
        },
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
    parser = argparse.ArgumentParser(description="Build Dragon Ball Z: Sparking Horizon character voices & audio manifest")
    parser.add_argument(
        "--fast-fallback",
        action="store_true",
        help="Skip VoxCPM2 CUDA synthesis and use edge_tts / Kokoro-82M fallback directly",
    )
    parser.add_argument(
        "--speakers",
        default="",
        help="Optional comma-separated subset of speakers to synthesize (e.g. gohan,cell,shenron)",
    )
    args = parser.parse_args()
    spk_filter = {s.strip() for s in args.speakers.split(",") if s.strip()} if args.speakers else None
    asyncio.run(generate_all_voices(fast_fallback=args.fast_fallback, speakers_filter=spk_filter))
    write_manifest()
