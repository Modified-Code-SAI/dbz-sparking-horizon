#!/usr/bin/env python3
"""
Dragon Ball Z: Sparking Horizon — Neural Character Voice & Announcer Forge + Manifest Builder.

Synthesizes 64 expressive warrior & announcer voice lines for:
  - Goku (Heroic Tenor / High-Mix bright belt)
  - Vegeta (Raspy Compressed Baritone, Base Galick Gun + SSJ Final Flash)
  - Piccolo (Deep Namekian Bass-Baritone with pharyngeal chest resonance)
  - Frieza (Polished Aristocratic High-Tenor pivoting into piercing rage)
  - Arena Announcer (Commanding Stadium Baritone with slapback)

Uses multi-speaker neural TTS (`edge_tts`) with automatic offline fallback to locally cached
`Kokoro-82M` (`models--hexgrad--Kokoro-82M`), processed through character-specific `librosa`
+ `scipy` anime vocal chains, and compiles `assets/audio/manifest.json`.
"""

import asyncio
import json
import os
import subprocess
import tempfile
import numpy as np
from scipy import signal
import soundfile as sf
import librosa

SR = 44100
VOICES_DIR = os.path.join("assets", "audio", "voices")
SFX_DIR = os.path.join("assets", "audio", "sfx")
MUSIC_DIR = os.path.join("assets", "audio", "music")
MANIFEST_PATH = os.path.join("assets", "audio", "manifest.json")

# Character vocal specs & canonical lines (1:1 with src/sim/fightersData.mjs)
CHARACTER_SPECS = {
    "goku": {
        "edge_voice": "en-US-GuyNeural",
        "kokoro_voice": "am_michael",
        "edge_rate": "+18%",
        "edge_pitch": "+6Hz",
        "pitch_shift_st": 1.4,
        "lines": {
            "select": "Alright! Let's see how strong you are!",
            "kiai_1": "Haaah!",
            "kiai_2": "Taah!",
            "kiai_3": "Hyaah!",
            "heavy_smash": "Take this! Hraaah!",
            "vanish": "Too slow!",
            "special": "Spirit Sphere!",
            "beam_charge": "Ka me ha me!",
            "beam_fire": "Haaaaaaa!",
            "awaken": "Super Saiyan! Haaaaah!",
            "hit_1": "Ugh!",
            "hit_2": "Gaaah!",
            "ko": "Guaaagh!",
            "victory": "That was an awesome fight! Let's train again!",
        },
    },
    "vegeta": {
        "edge_voice": "en-US-EricNeural",
        "kokoro_voice": "am_fenrir",
        "edge_rate": "+16%",
        "edge_pitch": "-4Hz",
        "pitch_shift_st": -0.9,
        "lines": {
            "select": "Prepare to face the Prince of all Saiyans!",
            "kiai_1": "Hah!",
            "kiai_2": "Tch!",
            "kiai_3": "Daaah!",
            "heavy_smash": "Out of my sight!",
            "vanish": "Pathetic!",
            "special": "Big Bang! Attack!",
            "beam_charge": "Galick!",
            "beam_fire": "Guuuun!",
            "beam_charge_ssj": "Final!",
            "beam_fire_ssj": "Flaaaash!",
            "awaken": "Witness true Saiyan elite power! Hraaah!",
            "hit_1": "Nngh!",
            "hit_2": "Kh!",
            "ko": "Impossible!",
            "victory": "Hmph! Know your place, weakling!",
        },
    },
    "piccolo": {
        "edge_voice": "en-US-ChristopherNeural",
        "kokoro_voice": "am_fenrir",
        "edge_rate": "+10%",
        "edge_pitch": "-14Hz",
        "pitch_shift_st": -3.1,
        "lines": {
            "select": "Don't underestimate me. I won't hold back.",
            "kiai_1": "Hmph!",
            "kiai_2": "Sei!",
            "kiai_3": "Hah!",
            "heavy_smash": "You're wide open!",
            "vanish": "Behind you!",
            "special": "Scatter! Hellzone Grenade!",
            "beam_charge": "Special Beam!",
            "beam_fire": "Cannon!",
            "awaken": "Feel the power of Namek! Haaah!",
            "hit_1": "Ghh!",
            "hit_2": "Argh!",
            "ko": "Ngh! Not yet!",
            "victory": "Hmph. Your training isn't finished yet.",
        },
    },
    "frieza": {
        "edge_voice": "en-GB-RyanNeural",
        "kokoro_voice": "am_michael",
        "edge_rate": "+14%",
        "edge_pitch": "+18Hz",
        "pitch_shift_st": 3.2,
        "lines": {
            "select": "Ho ho ho! Allow me to turn you into space dust.",
            "kiai_1": "Ha!",
            "kiai_2": "There!",
            "kiai_3": "Perish!",
            "heavy_smash": "Kneel before me!",
            "vanish": "Over here!",
            "special": "Disappear! Death Ball!",
            "beam_charge": "Witness your end!",
            "beam_fire": "Death Wave!",
            "awaken": "One hundred percent full power! Kyaaaah!",
            "hit_1": "Tch!",
            "hit_2": "How dare you!",
            "ko": "No! I am Emperor Frieza!",
            "victory": "Ho ho ho! Truly a pathetic display.",
        },
    },
    "announcer": {
        "edge_voice": "en-US-RogerNeural",
        "kokoro_voice": "am_fenrir",
        "edge_rate": "+8%",
        "edge_pitch": "-10Hz",
        "pitch_shift_st": -2.0,
        "lines": {
            "fight": "Fight!",
            "beam_clash": "Beam Clash!",
            "guard_crush": "Guard Crush!",
            "ko": "K. O.!",
            "victory": "Victory!",
            "defeat": "Defeated!",
        },
    },
}


def butter_filt(x, cutoff, btype="low", order=3):
    nyq = SR * 0.5
    if isinstance(cutoff, (list, tuple)):
        wn = [max(25.0, min(nyq * 0.96, c)) / nyq for c in cutoff]
    else:
        wn = max(25.0, min(nyq * 0.96, cutoff)) / nyq
    sos = signal.butter(order, wn, btype=btype, output="sos")
    return signal.sosfilt(sos, x)


def decode_audio_to_mono_44k(path):
    """Decodes MP3/WAV via ffmpeg into 44.1 kHz float64 mono array."""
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
    for _, _, audio in _KOKORO_PIPELINE(text, voice=voice_name, speed=1.18):
        if audio is not None and len(audio) > 0:
            chunks.append(np.asarray(audio, dtype=np.float64))
    if not chunks:
        raise RuntimeError(f"Kokoro returned empty audio for: {text}")
    y24 = np.concatenate(chunks)
    return librosa.resample(y24, orig_sr=24000, target_sr=SR)


def process_character_voice(y, speaker, cue_key, pitch_st, rng):
    """Applies anime combat vocal DSP tailored to each DBZ warrior's physiology."""
    # 1. Tight silence trim for zero combat latency
    y_trim, _ = librosa.effects.trim(y, top_db=28)
    if len(y_trim) < int(0.08 * SR):
        y_trim = y
    y = y_trim.astype(np.float64)

    # 2. High-pass clean rumble below 85 Hz
    y = butter_filt(y, 85.0, "high", 3)

    # 3. Pitch shift to canonical character vocal register
    if abs(pitch_st) > 0.05:
        y = librosa.effects.pitch_shift(y, sr=SR, n_steps=pitch_st)

    # 4. Speed up slightly for snappy combat kiais & charges
    is_kiai = cue_key.startswith("kiai_") or cue_key.startswith("hit_")
    is_scream = cue_key in ("beam_fire", "beam_fire_ssj", "awaken", "heavy_smash", "ko")
    if is_kiai and len(y) > int(0.28 * SR):
        y = librosa.effects.time_stretch(y, rate=min(1.45, len(y) / (0.24 * SR)))
    elif cue_key in ("beam_charge", "beam_charge_ssj") and len(y) > int(0.75 * SR):
        y = librosa.effects.time_stretch(y, rate=1.22)

    # 5. Character-specific timbre & vocal-fold coloration
    if speaker == "goku":
        # Bright brassy heroic tenor presence (+4dB @ 2.4kHz) + chest warmth
        pres = butter_filt(y, [1800.0, 3800.0], "band", 2)
        chest = butter_filt(y, [180.0, 460.0], "band", 2)
        y = y + pres * 0.42 + chest * 0.22
        if is_scream or is_kiai:
            # Diaphragmatic high-pressure belt drive
            y = np.tanh(y * 1.95) / np.tanh(1.95)
    elif speaker == "vegeta":
        # Compressed metallic baritone + subglottic false-cord gravel rasp!
        grit_band = butter_filt(y, [1200.0, 3400.0], "band", 2)
        gravel = np.tanh((grit_band + 0.08) * 4.5) - np.tanh(0.08 * 4.5)
        y = y * 0.88 + gravel * (0.38 if is_scream or is_kiai else 0.24)
        y = np.tanh(y * 1.75) / np.tanh(1.75)
    elif speaker == "piccolo":
        # Deep hollow Namekian pharyngeal chest resonance + cavernous presence
        chest = butter_filt(y, [120.0, 340.0], "band", 2)
        pharynx = butter_filt(y, [380.0, 720.0], "band", 2)
        y = y * 0.90 + chest * 0.55 + pharynx * 0.28
        if is_scream:
            y = np.tanh(y * 1.65) / np.tanh(1.65)
    elif speaker == "frieza":
        # Crisp polished upper-register clarity + sharp cruel edge on screams
        sheen = butter_filt(y, [2600.0, 6200.0], "band", 2)
        y = y * 0.92 + sheen * 0.44
        if is_scream:
            y = np.tanh(y * 2.1) / np.tanh(2.1)
    elif speaker == "announcer":
        # Broadcast stadium punch
        low = butter_filt(y, [110.0, 290.0], "band", 2)
        hi = butter_filt(y, [2200.0, 5200.0], "band", 2)
        y = np.tanh((y + low * 0.35 + hi * 0.38) * 1.65) / np.tanh(1.65)

    # 6. Energetic breath/exertion micro-layer on martial-arts screams & kiais
    if is_scream or is_kiai:
        n = len(y)
        breath = butter_filt(rng.standard_normal(n), [1600.0, 5400.0], "band", 2) * (np.abs(y) + 0.02)
        y = y + breath * (0.14 if is_scream else 0.10)

    # 7. Fast FET-style anime vocal leveling (keeps voice cutting cleanly above combat SFX!)
    rms = np.sqrt(np.mean(y ** 2) + 1e-12)
    y = np.tanh((y / (rms * 3.2)) * 1.45) / np.tanh(1.45)

    # 8. Stereo presentation (Haas cavernous doubling for Piccolo, stadium slapback for Announcer)
    pad_tail = int(0.16 * SR) if speaker == "announcer" else int(0.05 * SR)
    y_pad = np.concatenate([y, np.zeros(pad_tail)])
    if speaker == "piccolo":
        d = int(0.014 * SR)
        r = np.roll(y_pad, d) * 0.85
        r[:d] = 0.0
        st = np.stack([y_pad, y_pad * 0.78 + r * 0.28], axis=1)
    elif speaker == "announcer":
        d = int(0.085 * SR)
        slap = np.zeros_like(y_pad)
        slap[d:] = butter_filt(y_pad[:-d], 2800.0, "low", 2) * 0.28
        st = np.stack([y_pad + slap * 0.9, y_pad + np.roll(slap, 240) * 1.1], axis=1)
    else:
        # Subtle short canyon vocal air (24ms) so voices sit naturally inside the 3D arena
        d = int(0.024 * SR)
        air = np.zeros_like(y_pad)
        if d < len(y_pad):
            air[d:] = butter_filt(y_pad[:-d], 3200.0, "low", 2) * 0.14
        st = np.stack([y_pad + air * 0.85, y_pad + np.roll(air, 120) * 1.15], axis=1)

    # Clean 6ms edge fades
    f_n = min(len(st) // 6, int(0.006 * SR))
    if f_n > 1:
        st[:f_n] *= np.linspace(0.0, 1.0, f_n)[:, None]
        st[-f_n:] *= np.linspace(1.0, 0.0, f_n)[:, None]

    # Peak normalize to -2.6 dBFS for clean true-peak Vorbis headroom
    pk = np.max(np.abs(st)) + 1e-12
    st = np.clip(st * (10.0 ** (-2.6 / 20.0) / pk), -0.78, 0.78).astype(np.float32)
    return st


def save_ogg(sig, out_path, quality=4):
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


async def generate_all_voices():
    rng = np.random.default_rng(777)
    edge_ok = True
    total_files = 0
    total_bytes = 0
    used_backends = set()

    for speaker, spec in CHARACTER_SPECS.items():
        spk_dir = os.path.join(VOICES_DIR, speaker)
        os.makedirs(spk_dir, exist_ok=True)
        for cue_key, text in spec["lines"].items():
            raw_y = None
            if edge_ok:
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
                    used_backends.add("edge_tts")
                except Exception as exc:
                    print(f"[voice] edge_tts failed for {speaker}/{cue_key} ({exc}); falling back to Kokoro-82M.")
                    edge_ok = False
                finally:
                    if os.path.exists(tmp_mp3):
                        os.remove(tmp_mp3)

            if raw_y is None:
                raw_y = synth_kokoro_tts(text, spec["kokoro_voice"])
                used_backends.add("kokoro_82m")

            processed = process_character_voice(raw_y, speaker, cue_key, spec["pitch_shift_st"], rng)
            out_ogg = os.path.join(spk_dir, f"{cue_key}.ogg")
            save_ogg(processed, out_ogg, quality=4)
            total_files += 1
            total_bytes += os.path.getsize(out_ogg)
        print(f"  Synthesized {len(spec['lines'])} cues for {speaker}")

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
    print(f"Wrote {MANIFEST_PATH} ({len(sfx_map)} SFX, {len(music_map)} music entries, {sum(len(v) for v in voices_map.values())} voice cues)")


if __name__ == "__main__":
    asyncio.run(generate_all_voices())
    write_manifest()
