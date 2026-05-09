from __future__ import annotations

import tempfile
from pathlib import Path

from huggingface_hub import HfApi, hf_hub_download, upload_file, upload_folder

TOKEN_PATH = Path.home() / ".cache" / "huggingface" / "token"
SPACE_ID = "lablab-ai-amd-developer-hackathon/sentinel-vision-navigator"
MODEL_ID = "lablab-ai-amd-developer-hackathon/SentinelBrain-14B-MoE-v0.1"
ROOT = Path(__file__).resolve().parent
SPACE_DIR = ROOT / "hf-space"
MARKER = "<!-- sentinel-vision-navigator-progress-2026-05-07 -->"

PROGRESS = f"""

{MARKER}

## Sentinel Vision Navigator Progress Log

**Date:** 2026-05-07  
**Hackathon:** AMD Developer Hackathon  
**Tracks:** Vision & Multimodal AI, AI Agents & Agentic Workflows, Fine-Tuning on AMD GPUs, Hugging Face Space

Sentinel Vision Navigator is now connected to this model page as the applied assistive-AI product layer for the SentinelBrain roadmap. The public prototype focuses on blind and partially sighted users who need immediate, camera-first understanding of their surroundings.

### Current build

- Public web demo: https://amdvision.qubitpage.com/
- Hugging Face Space: https://huggingface.co/spaces/lablab-ai-amd-developer-hackathon/sentinel-vision-navigator
- Whitepaper PDF: https://amdvision.qubitpage.com/downloads/sentinel-vision-whitepaper.pdf
- Pitch deck PDF: https://amdvision.qubitpage.com/downloads/sentinel-vision-pitch-deck.pdf
- Android APK distribution path: https://amdvision.qubitpage.com/downloads/sentinel-vision.apk

### Implemented application features

- Live camera scene analysis for blind mobility prompts.
- Camera-first local navigation behavior for commands such as `guide me`, `get out`, `avoid obstacles`, and `which way`.
- Embedded vision-direction RAG knowledge for indoor paths, outdoor sidewalks, stairs, curbs, text reading, and object finding.
- Fluent English speech output with calmer, shorter instructions.
- Android first-run setup for camera, mic/speech, contacts, location, email handoff, WhatsApp handoff, SMS, and calls.
- Multitasking agent routing for navigation, calls, SMS, WhatsApp, email, maps, app opening, battery, time, text reading, object finding, and conversation.
- 3D Terminator-style camera HUD with reticle, scan line, perspective grid, connector status, and detected-object chips.

### Model status note

The production demo currently uses Akash-hosted Qwen multimodal inference for visual reasoning while SentinelBrain-14B-MoE-v0.1 remains the project model artifact and training/progress page for the specialized assistant roadmap. The next step is to collect interaction traces and evaluate a fine-tuned SentinelBrain navigation/router layer on AMD GPU infrastructure.
"""


def read_token() -> str:
    token = TOKEN_PATH.read_text(encoding="utf-8").strip()
    if not token:
        raise RuntimeError("Hugging Face token file is empty")
    return token


def publish_space(api: HfApi, token: str) -> None:
    api.create_repo(
        repo_id=SPACE_ID,
        repo_type="space",
        space_sdk="static",
        private=False,
        exist_ok=True,
        token=token,
    )
    upload_folder(
        repo_id=SPACE_ID,
        repo_type="space",
        folder_path=str(SPACE_DIR),
        commit_message="Publish Sentinel Vision Navigator Space",
        token=token,
    )


def update_model_card(token: str) -> None:
    try:
        card_path = Path(hf_hub_download(repo_id=MODEL_ID, filename="README.md", repo_type="model", token=token))
        text = card_path.read_text(encoding="utf-8")
    except Exception:
        text = f"---\nlanguage:\n- en\nlicense: apache-2.0\n---\n\n# {MODEL_ID.split('/')[-1]}\n"

    if MARKER not in text:
        text = text.rstrip() + PROGRESS + "\n"

    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / "README.md"
        out.write_text(text, encoding="utf-8")
        upload_file(
            repo_id=MODEL_ID,
            repo_type="model",
            path_or_fileobj=str(out),
            path_in_repo="README.md",
            commit_message="Add Sentinel Vision Navigator progress log",
            token=token,
        )


def main() -> None:
    token = read_token()
    api = HfApi(token=token)
    publish_space(api, token)
    update_model_card(token)
    print("Published HF Space and updated model card")


if __name__ == "__main__":
    main()
