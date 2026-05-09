from __future__ import annotations

import shutil
import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parent
PITCH_DECK = ROOT / "sentinel-vision-pitch-deck.pdf"
OUT = ROOT / "sentinel-vision-presentation.mp4"
WORK = ROOT / "video_render"
SLIDES = WORK / "slides"
AUDIO = WORK / "audio"
SEGMENTS = WORK / "segments"

NARRATION = [
    "Sentinel Vision Navigator gives blind and partially sighted people a practical voice-first pair of AI eyes. The app combines live camera understanding, spoken guidance, Android handoffs, and an opt-in native Accessibility Service called Sentinel Vision Control.",
    "The problem is immediate physical uncertainty. Maps help with long-range travel and OCR reads text, but neither explains the chair, curb, stairs, sign, person, or blocked doorway directly in front of the user.",
    "Our solution turns the phone camera into a mobility assistant. The user asks natural questions like guide me, what is ahead, read that sign, or call my mother, and Sentinel responds with one calm physical action at a time.",
    "The product flow is simple. First the user connects camera, microphone, contacts, location, calls, messaging, maps, and Sentinel Vision Control. Then they ask by voice or text. The system answers with short movement guidance.",
    "The Android app also includes a 3D-style environment HUD for demos, partial sight, caregivers, and debugging. It shows a reticle, scan line, perspective grid, object chips, hazard markers, and connector status, while voice remains the main interface.",
    "The architecture combines Akash-hosted Qwen multimodal inference, a mobility guidance knowledge base, an agent router, Android app intents, and the native Accessibility Service for visible screen reading, taps, scrolling, and typing after user opt-in.",
    "For the AMD Developer Hackathon, Sentinel Vision fits Vision and Multimodal AI first, and AI Agents second. It also includes SentinelBrain-14B-MoE-v0.1 as a proof-of-concept MI300X and ROCm training artifact for the competition story.",
    "The build stack is web plus Android plus AMD training. The web demo uses camera, speech, text fallback, HTTPS delivery, and local command routing. The Android app uses Expo, React Native, EAS APK builds, native connectors, and Accessibility Service integration.",
    "The user benefits are independence, safety, and access on everyday phones. Sentinel can describe obstacles, stairs, curbs, vehicles, people, signs, labels, and screens, while helping with calls, messages, maps, nearby search, and app handoffs by voice.",
    "SentinelBrain is a training experiment, not the production model currently serving live camera inference. The public app currently uses Akash-hosted Qwen, while SentinelBrain documents the future specialized assistant path and AMD GPU training progress.",
    "The roadmap is honest. We continue SentinelBrain training and evaluation, add approved OAuth connectors, add depth and optical flow, test with blind and low-vision users, and build the iOS path after Apple platform work is ready.",
    "The submission package includes the public web demo, Android APK, whitepaper, pitch deck, Hugging Face targets, and SentinelBrain training artifact. The goal is practical AI eyes for blind users, with clear limits and no false claims.",
]


def run(command: list[str]) -> None:
    print(" ".join(command))
    subprocess.run(command, check=True)


def require_tool(name: str) -> str:
    path = shutil.which(name)
    if not path:
        raise SystemExit(f"Missing required tool: {name}")
    return path


def render_slides(pdftoppm: str) -> list[Path]:
    SLIDES.mkdir(parents=True, exist_ok=True)
    for old in SLIDES.glob("slide-*.png"):
        old.unlink()
    run([
        pdftoppm,
        "-png",
        "-r",
        "160",
        str(PITCH_DECK),
        str(SLIDES / "slide"),
    ])
    slides = sorted(SLIDES.glob("slide-*.png"))
    if len(slides) != len(NARRATION):
        raise SystemExit(f"Expected {len(NARRATION)} slide images, got {len(slides)}")
    return slides


def synthesize_audio() -> list[Path]:
    AUDIO.mkdir(parents=True, exist_ok=True)
    for old in AUDIO.glob("*.wav"):
        old.unlink()

    ps1 = WORK / "synthesize.ps1"
    ps1.write_text(
        "param([string]$TextPath, [string]$OutPath)\n"
        "Add-Type -AssemblyName System.Speech\n"
        "$text = Get-Content -Raw -Encoding UTF8 $TextPath\n"
        "$speaker = New-Object System.Speech.Synthesis.SpeechSynthesizer\n"
        "$speaker.Rate = -1\n"
        "$speaker.Volume = 100\n"
        "$speaker.SetOutputToWaveFile($OutPath)\n"
        "$speaker.Speak($text)\n"
        "$speaker.Dispose()\n",
        encoding="utf-8",
    )

    audio_paths: list[Path] = []
    for index, text in enumerate(NARRATION, 1):
        text_path = AUDIO / f"slide-{index:02d}.txt"
        wav_path = AUDIO / f"slide-{index:02d}.wav"
        text_path.write_text(text, encoding="utf-8")
        run([
            "powershell",
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
            str(ps1),
            str(text_path),
            str(wav_path),
        ])
        audio_paths.append(wav_path)
    return audio_paths


def make_segments(ffmpeg: str, slides: list[Path], audio_paths: list[Path]) -> list[Path]:
    SEGMENTS.mkdir(parents=True, exist_ok=True)
    for old in SEGMENTS.glob("segment-*.mp4"):
        old.unlink()

    segments: list[Path] = []
    for index, (slide, wav) in enumerate(zip(slides, audio_paths), 1):
        segment = SEGMENTS / f"segment-{index:02d}.mp4"
        run([
            ffmpeg,
            "-y",
            "-loop",
            "1",
            "-i",
            str(slide),
            "-i",
            str(wav),
            "-vf",
            "scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,format=yuv420p",
            "-r",
            "30",
            "-c:v",
            "libx264",
            "-preset",
            "medium",
            "-tune",
            "stillimage",
            "-c:a",
            "aac",
            "-b:a",
            "160k",
            "-shortest",
            str(segment),
        ])
        segments.append(segment)
    return segments


def concat_segments(ffmpeg: str, segments: list[Path]) -> None:
    concat_file = WORK / "concat.txt"
    concat_file.write_text("\n".join(f"file '{segment.as_posix()}'" for segment in segments), encoding="utf-8")
    run([
        ffmpeg,
        "-y",
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        str(concat_file),
        "-c",
        "copy",
        str(OUT),
    ])


def main() -> None:
    if not PITCH_DECK.exists():
        raise SystemExit(f"Missing pitch deck PDF: {PITCH_DECK}")

    ffmpeg = require_tool("ffmpeg")
    pdftoppm = require_tool("pdftoppm")
    WORK.mkdir(parents=True, exist_ok=True)

    slides = render_slides(pdftoppm)
    audio_paths = synthesize_audio()
    segments = make_segments(ffmpeg, slides, audio_paths)
    concat_segments(ffmpeg, segments)
    print(f"Generated {OUT}")


if __name__ == "__main__":
    main()