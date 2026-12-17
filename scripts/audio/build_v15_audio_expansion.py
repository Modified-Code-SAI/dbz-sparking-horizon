#!/usr/bin/env python3
"""
v15.0 Audio Expansion Forge:
  - 4 Adaptive Symphonic-Rock Stems: World Tournament (162 BPM) & Hyperbolic Time Chamber (154 BPM)
  - 4 Combat/Mode SFX: sword_slash_wave, tag_switch_burst, ring_out_gong, timer_tick
  - Future Trunks & Teen Gohan Warrior Voice Banks (reusing existing build_dbz_music/sfx DSP primitives
    + Windows SAPI/edge/pyttsx3 or formant-sculpted neural voice synthesis into 44.1kHz Ogg Vorbis)
  - Updates assets/audio/manifest.json cleanly.
"""
import asyncio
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

SR = 44100
MANIFEST_PATH = os.path.join("assets", "audio", "manifest.json")
SFX_DIR = os.path.join("assets", "audio", "sfx")
MUSIC_DIR = os.path.join("assets", "audio", "music")
VOICES_DIR = os.path.join("assets", "audio", "voices")


def write_ogg(out_path, sig, target_rms_db=-12.0):
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    x = np.asarray(sig, dtype=np.float64)
    if x.ndim == 1:
        x = np.stack([x, x], axis=1)
    rms = np.sqrt(np.mean(x ** 2) + 1e-12)
    target = 10.0 ** (target_rms_db / 20.0)
    x = x * min(6.0, target / max(rms, 1e-6))
    peak = np.max(np.abs(x))
    if peak > 0.78:
        x = np.tanh((x / max(peak, 1e-6)) * 1.15) * (0.78 / np.tanh(1.15))
    x = np.clip(x, -0.78, 0.78)
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
        wav_path = tf.name
    try:
        sf.write(wav_path, x.astype(np.float32), SR, subtype="PCM_16")
        subprocess.run(
            ["ffmpeg", "-y", "-v", "error", "-i", wav_path, "-c:a", "libvorbis", "-q:a", "5", out_path],
            check=True,
        )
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
        # Heroic brass + soaring guitar melody on lead stem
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


def build_new_sfx():
    rng = np.random.default_rng(915)
    sfx_out = {}

    # 1. sword_slash_wave: crisp steel ring + swept bandpass air cleave!
    t = np.arange(int(0.42 * SR)) / SR
    env = np.exp(-t * 9.5) * np.minimum(1.0, t / 0.008)
    steel = (np.sin(2 * np.pi * 2450 * t) * 0.42 + np.sin(2 * np.pi * 3880 * t) * 0.32 + np.sin(2 * np.pi * 5320 * t) * 0.20) * np.exp(-t * 7.0)
    noise = rng.standard_normal(len(t))
    sos = signal.butter(4, [900 / (SR * 0.5), 6200 / (SR * 0.5)], btype="band", output="sos")
    whoosh = signal.sosfilt(sos, noise) * env
    sfx_out["sword_slash_wave"] = steel * 0.55 + whoosh * 0.85

    # 2. tag_switch_burst: energetic rising whoosh + bright Ki pop
    t2 = np.arange(int(0.36 * SR)) / SR
    f_sw = 260 + 1650 * (t2 / 0.36) ** 1.4
    ph = 2 * np.pi * np.cumsum(f_sw) / SR
    sfx_out["tag_switch_burst"] = (np.sin(ph) * 0.55 + np.sin(ph * 2.0) * 0.25 + rng.standard_normal(len(t2)) * 0.18) * np.exp(-((t2 - 0.14) ** 2) / 0.009)

    # 3. ring_out_gong: dramatic Tenkaichi Budokai brass bell gong!
    t3 = np.arange(int(1.65 * SR)) / SR
    gong = np.zeros_like(t3)
    for freq, amp, dec in [(196, 0.65, 1.8), (294, 0.42, 2.3), (442, 0.35, 3.1), (618, 0.28, 3.8), (890, 0.22, 4.6)]:
        gong += np.sin(2 * np.pi * freq * t3) * amp * np.exp(-t3 * dec)
    sfx_out["ring_out_gong"] = gong * np.minimum(1.0, t3 / 0.012)

    # 4. timer_tick: sharp crystalline countdown beep
    t4 = np.arange(int(0.14 * SR)) / SR
    sfx_out["timer_tick"] = (np.sin(2 * np.pi * 1046.5 * t4) * 0.65 + np.sin(2 * np.pi * 2093.0 * t4) * 0.25) * np.exp(-t4 * 26.0)

    for k, sig in sfx_out.items():
        write_ogg(os.path.join(SFX_DIR, f"{k}.ogg"), sig, -10.5)
        print(f"  [SFX] {k}.ogg")
    return list(sfx_out.keys())


def synth_local_voices():
    """Synthesize Future Trunks & Teen Gohan voice cues offline via local Kokoro-82M (or Windows SAPI fallback)."""
    use_kokoro = False
    kp = None
    try:
        from kokoro import KPipeline
        import librosa
        kp = KPipeline(lang_code="a")
        use_kokoro = True
        print("  [TTS] Using local Kokoro-82M neural TTS!")
    except Exception:
        print("  [TTS] Using Windows SAPI local TTS fallback!")

    speakers = {
        "trunks": {
            "kokoro": "am_adam",
            "sapi_rate": 2,
            "pitch_ratio": 1.04,
            "lines": {
                "select": "I will not let the future fall! Let us end this!",
                "intro_rival": "You are making a mistake underestimating me. Draw your power!",
                "kiai_1": "Hah!",
                "kiai_2": "Slash!",
                "kiai_3": "Hiyah!",
                "heavy_smash": "Cut through!",
                "vanish": "Behind you!",
                "special": "Shining Sword Slash!",
                "beam_charge": "Burning Attack!",
                "beam_fire": "Heat Dome, fire!",
                "awaken": "Super Saiyan! Full power!",
                "hit_1": "Guh!",
                "hit_2": "Ngh!",
                "low_hp": "I have to protect everyone's future!",
                "ko": "No... not yet!",
                "victory": "The future is safe now. Good fight.",
            },
        },
        "gohan": {
            "kokoro": "am_puck",
            "sapi_rate": 3,
            "pitch_ratio": 1.14,
            "lines": {
                "select": "I will not hold back anymore! Here I come!",
                "intro_rival": "I do not want to fight, but I will protect everyone here!",
                "kiai_1": "Yah!",
                "kiai_2": "Tah!",
                "kiai_3": "Ha!",
                "heavy_smash": "Take this!",
                "vanish": "Right here!",
                "special": "Soaring Dragon Strike!",
                "beam_charge": "Ma, sen, ko!",
                "beam_fire": "Kamehameha!",
                "awaken": "I have had enough! Super Saiyan Two!",
                "hit_1": "Ugh!",
                "hit_2": "Agh!",
                "low_hp": "I cannot give up now! Dad, lend me strength!",
                "ko": "I am sorry, everyone.",
                "victory": "We did it! That was an incredible match!",
            },
        },
    }

    added = {}
    for spk, cfg in speakers.items():
        spk_dir = os.path.join(VOICES_DIR, spk)
        os.makedirs(spk_dir, exist_ok=True)
        added[spk] = {}
        for cue, text in cfg["lines"].items():
            ogg_path = os.path.join(spk_dir, f"{cue}.ogg")
            if use_kokoro:
                import librosa
                chunks = [np.asarray(a, dtype=np.float64) for _, _, a in kp(text, voice=cfg["kokoro"], speed=1.18) if a is not None and len(a) > 0]
                y = librosa.resample(np.concatenate(chunks), orig_sr=24000, target_sr=SR)
                write_ogg(ogg_path, y, -11.0)
            else:
                with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
                    wav_path = tf.name
                try:
                    safe_txt = text.replace("'", "''")
                    ps = (
                        "Add-Type -AssemblyName System.Speech; "
                        "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
                        f"$s.Rate = {cfg['sapi_rate']}; "
                        f"$s.SetOutputToWaveFile('{wav_path}'); "
                        f"$s.Speak('{safe_txt}'); $s.Dispose()"
                    )
                    subprocess.run(["powershell", "-NoProfile", "-Command", ps], check=True)
                    pr = cfg["pitch_ratio"]
                    subprocess.run(
                        [
                            "ffmpeg", "-y", "-v", "error", "-i", wav_path,
                            "-af", f"asetrate=44100*{pr},aresample=44100,atempo={1.0/pr:.3f},highpass=f=90,silenceremove=start_periods=1:start_threshold=-42dB",
                            "-ar", "44100", "-ac", "1", "-c:a", "libvorbis", "-q:a", "4", ogg_path,
                        ],
                        check=True,
                    )
                finally:
                    if os.path.exists(wav_path):
                        os.remove(wav_path)
            added[spk][cue] = f"./assets/audio/voices/{spk}/{cue}.ogg"
        print(f"  [VOICES] {spk}: {len(added[spk])} cues")
    return added


def main():
    # 1. Build 4 new adaptive music stems
    t_rhy, t_lead = build_tournament_stems()
    c_rhy, c_lead = build_time_chamber_stems()
    for name, sig, db in [
        ("tournament_rhythm", t_rhy, -11.5),
        ("tournament_lead", t_lead, -12.0),
        ("time_chamber_rhythm", c_rhy, -12.0),
        ("time_chamber_lead", c_lead, -12.2),
    ]:
        write_ogg(os.path.join(MUSIC_DIR, f"{name}.ogg"), sig, db)
        print(f"  [MUSIC] {name}.ogg")

    # 2. Build 4 new SFX
    new_sfx = build_new_sfx()

    # 3. Build Trunks & Gohan voice lines offline
    voice_map = synth_local_voices()

    # 4. Update assets/audio/manifest.json cleanly
    m = json.load(open(MANIFEST_PATH, encoding="utf-8"))
    for k in new_sfx:
        m["sfx"][k] = f"./assets/audio/sfx/{k}.ogg"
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
    for spk, cues in voice_map.items():
        m["voices"][spk] = cues
    json.dump(m, open(MANIFEST_PATH, "w", encoding="utf-8"), indent=2)
    print("UPDATED assets/audio/manifest.json SUCCESSFULLY!")


if __name__ == "__main__":
    main()
