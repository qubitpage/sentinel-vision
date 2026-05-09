from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch, mm
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak, ListFlowable, ListItem, KeepTogether
from pathlib import Path

OUT = str(Path(__file__).resolve().parent)

styles = getSampleStyleSheet()
styles.add(ParagraphStyle(name="CoverTitle", fontSize=34, leading=38, textColor=colors.white, alignment=TA_LEFT, spaceAfter=18))
styles.add(ParagraphStyle(name="CoverSub", fontSize=15, leading=21, textColor=colors.HexColor("#ccfbf1"), spaceAfter=18))
styles.add(ParagraphStyle(name="H1x", fontSize=22, leading=26, textColor=colors.HexColor("#0f766e"), spaceBefore=16, spaceAfter=8))
styles.add(ParagraphStyle(name="H2x", fontSize=14, leading=18, textColor=colors.HexColor("#155e75"), spaceBefore=10, spaceAfter=5))
styles.add(ParagraphStyle(name="Bodyx", fontSize=9.8, leading=13.3, textColor=colors.HexColor("#102033"), spaceAfter=6))
styles.add(ParagraphStyle(name="Smallx", fontSize=8, leading=10, textColor=colors.HexColor("#475569")))
styles.add(ParagraphStyle(name="TableCell", fontSize=7.2, leading=9.4, textColor=colors.HexColor("#102033"), splitLongWords=1))
styles.add(ParagraphStyle(name="TableHead", fontSize=7.5, leading=9.5, textColor=colors.HexColor("#0f172a"), fontName="Helvetica-Bold", splitLongWords=1))
styles.add(ParagraphStyle(name="SlideTitle", fontSize=28, leading=32, textColor=colors.white, spaceAfter=12))
styles.add(ParagraphStyle(name="SlideSub", fontSize=14, leading=19, textColor=colors.HexColor("#ccfbf1"), spaceAfter=12))
styles.add(ParagraphStyle(name="SlideBody", fontSize=12.5, leading=16.2, textColor=colors.white, spaceAfter=6))
styles.add(ParagraphStyle(name="SlideFooter", fontSize=8, leading=10, textColor=colors.HexColor("#99f6e4")))
styles.add(ParagraphStyle(name="SlideBodyDark", fontSize=12.5, leading=16.2, textColor=colors.HexColor("#0f172a"), spaceAfter=6))


def bullet_list(items, style="Bodyx"):
    return ListFlowable([ListItem(Paragraph(i, styles[style]), leftIndent=10) for i in items], bulletType="bullet", start="circle", leftIndent=16)


def cover(canvas, doc):
    canvas.saveState()
    canvas.setFillColor(colors.HexColor("#031827"))
    canvas.rect(0, 0, A4[0], A4[1], fill=1, stroke=0)
    canvas.setFillColor(colors.HexColor("#0f766e"))
    canvas.circle(A4[0] - 60, A4[1] - 80, 140, fill=1, stroke=0)
    x = 24 * mm
    width = A4[0] - 48 * mm
    y = A4[1] - 78 * mm

    title = Paragraph("Sentinel Vision Navigator", styles["CoverTitle"])
    _, title_h = title.wrapOn(canvas, width, 60 * mm)
    title.drawOn(canvas, x, y - title_h)
    y -= title_h + 8 * mm

    subtitle = Paragraph("Giving eyes to blind and partially sighted people through live camera understanding, fluent voice guidance, Android handoffs, and opt-in screen control.", styles["CoverSub"])
    _, subtitle_h = subtitle.wrapOn(canvas, width, 60 * mm)
    subtitle.drawOn(canvas, x, y - subtitle_h)
    y -= subtitle_h + 8 * mm

    meta = Paragraph("AMD Developer Hackathon - Vision and Multimodal AI + AI Agents<br/>Built with AMD GPU training, Akash-hosted Qwen, Expo, Hugging Face, and MI300X research.", styles["CoverSub"])
    _, meta_h = meta.wrapOn(canvas, width, 70 * mm)
    meta.drawOn(canvas, x, y - meta_h)
    canvas.restoreState()


def whitepaper():
    doc = SimpleDocTemplate(f"{OUT}\\sentinel-vision-whitepaper.pdf", pagesize=A4, rightMargin=16*mm, leftMargin=16*mm, topMargin=16*mm, bottomMargin=16*mm)
    story = []
    story.append(Spacer(1, 220*mm))
    story.append(PageBreak())
    sections = [
        ("Executive Summary", [
            "Sentinel Vision Navigator is an assistive AI prototype designed to act as a practical pair of eyes for blind and partially sighted users. It combines live camera analysis, spoken conversation, a 3D-style heads-up display, and an agent layer capable of consent-based handoffs to Android calls, SMS, WhatsApp, email, maps, contacts, location, ride/nearby search workflows, and native Accessibility Service screen actions when the user enables Sentinel Vision Control.",
            "When the user is alone, they can ask: What is in front of me? Guide me out of this room. Is someone approaching? Read that sign. The system responds with short, calm, body-centered guidance. It augments, but does not replace, a cane, guide dog, or orientation and mobility training.",
        ]),
        ("Problem", [
            "At least 2.2 billion people globally have near or distance vision impairment, according to WHO reporting, and at least 1 billion cases are preventable or unaddressed. Even with treatment or mobility training, daily navigation still includes difficult moments: unfamiliar rooms, silent obstacles, poorly marked doors, complex sidewalks, people approaching, and text that cannot be read independently.",
            "Existing tools solve fragments. OCR reads text. Maps give long-distance routing. General assistants answer questions. The missing layer is immediate, camera-based understanding of the physical environment.",
        ]),
        ("Solution", [
            "Sentinel Vision turns a phone camera into a live multimodal agent. For requests like guide me, get out, avoid obstacles, or which way, it ignores GPS and focuses on what is visible: obstacles, clear path, doors, stairs, walls, signs, people, vehicles, and curbs.",
            "The app retrieves blind-mobility guidance rules, sends the live camera frame to a Qwen multimodal model through Akash, and speaks one safe next step in fluent English.",
        ]),
    ]
    for title, paras in sections:
        story.append(Paragraph(title, styles["H1x"]))
        for p in paras:
            story.append(Paragraph(p, styles["Bodyx"]))

    story.append(Paragraph("Core Features", styles["H1x"]))
    story.append(bullet_list([
        "Live camera-based scene understanding for blind and partially sighted navigation.",
        "Fluent English voice assistant with short, calm guidance and interruption handling.",
        "Vision RAG knowledge base for indoor rooms, outdoor sidewalks, stairs, curbs, object finding, and sign reading.",
        "3D-style camera HUD with reticle, perspective grid, scan lines, detected object chips, hazard markers, and connector status.",
        "Android connector setup for camera, speech/mic, contacts, location, email app handoff, WhatsApp handoff, SMS, calls, maps, and native Accessibility settings.",
        "Multitasking agent actions: call, SMS, WhatsApp handoff, email compose/read handoff, maps directions, nearby search, ride handoff, battery, time, open apps, read visible text, find objects in camera view, describe scenes, and conversation.",
        "Native Android Accessibility Service: after the user enables Sentinel Vision Control, the APK can read visible screen text, tap visible controls, scroll, use navigation actions, and type into focused fields. It does not secretly access encrypted chats or account APIs.",
        "Web mode at amdvision.qubitpage.com supports camera, microphone, text fallback, local command handling, and APK download. Browser mode does not control other Android apps.",
        "Native Android APK path, with Apple/TestFlight path planned after Apple credentials and platform work.",
    ]))

    story.append(Paragraph("Architecture", styles["H1x"]))
    data = [["Layer", "Implementation", "Purpose"],
        ["Web", "HTML/CSS/JS, MediaDevices, Web Speech APIs", "Immediate browser demo over HTTPS."],
        ["Android", "Expo SDK 54, React Native, camera, speech, contacts, location, Accessibility Service bridge", "Native permissions, OS handoffs, and visible-screen accessibility actions after user opt-in."],
        ["AI", "Akash ML API, Qwen/Qwen3.6-35B-A3B", "Vision reasoning, command routing, fluent responses."],
        ["RAG", "Embedded navigationKnowledge module", "Indoor/outdoor/stairs/text/object safety rules."],
        ["Distribution", "nginx + HTTPS project hosting", "Public app, APK, and document downloads."],
        ["Hugging Face", "Model page and Space target", "Proof-of-concept SentinelBrain checkpoint, deployment target, and build logs."],
        ["AMD training", "AMD Developer Cloud, MI300X, ROCm/PyTorch", "Large-model training experiment, checkpoints, monitoring, and future specialized assistant path."],
    ]
    wrapped_data = []
    for row_index, row in enumerate(data):
        style = styles["TableHead"] if row_index == 0 else styles["TableCell"]
        wrapped_data.append([Paragraph(value, style) for value in row])
    table = Table(wrapped_data, colWidths=[24*mm, 54*mm, 88*mm], hAlign="LEFT")
    table.setStyle(TableStyle([
        ("BACKGROUND", (0,0), (-1,0), colors.HexColor("#e0f2fe")),
        ("GRID", (0,0), (-1,-1), 0.4, colors.HexColor("#cbd5e1")),
        ("FONTNAME", (0,0), (-1,0), "Helvetica-Bold"),
        ("VALIGN", (0,0), (-1,-1), "TOP"),
        ("LEFTPADDING", (0,0), (-1,-1), 4),
        ("RIGHTPADDING", (0,0), (-1,-1), 4),
        ("TOPPADDING", (0,0), (-1,-1), 4),
        ("BOTTOMPADDING", (0,0), (-1,-1), 4),
    ]))
    story.append(table)

    story.append(Paragraph("Providers and Models", styles["H1x"]))
    story.append(bullet_list([
        "AMD Developer Hackathon stack: AMD Developer Cloud, AMD Instinct MI300X, ROCm path, and AMD/Akash/Hugging Face ecosystem.",
        "Akash ML API: hosted model API used by web and Android applications.",
        "Qwen/Qwen3.6-35B-A3B: primary multimodal assistant model for visual understanding, command interpretation, and English responses.",
        "SentinelBrain-14B-MoE-v0.1: proof-of-concept Hugging Face training artifact. It is part of the competition story and future roadmap, not the production vision model currently serving the app.",
        "Public distribution site: HTTPS web demo plus APK/PDF downloads.",
        "Expo/EAS: Android APK build and Apple iOS build path.",
    ]))

    story.append(Paragraph("SentinelBrain Training Experiment", styles["H1x"]))
    story.append(Paragraph("SentinelBrain-14B-MoE-v0.1 is included as a proof-of-concept AMD GPU training experiment for the competition. The public model page documents the specialized assistant roadmap and preserves training artifacts connected to Sentinel Vision, while the shipped app currently uses Akash-hosted Qwen multimodal inference for live camera reasoning.", styles["Bodyx"]))
    story.append(Paragraph("The training work used AMD Developer Cloud with AMD Instinct MI300X-class hardware, ROCm/PyTorch, BF16 checkpoints, long-context datasets, watchdog monitoring, and recovery-oriented checkpointing. The architecture explored a 14B+ parameter model with 24 layers, d_model 4096, 32 heads, 4 experts, sequence lengths up to 6K, sharded binary datasets, batch size 1 with gradient accumulation 16, and a planned 8,544-step SFT pass over about 45,578 packed sequences.", styles["Bodyx"]))
    story.append(Paragraph("The experiment showed the AMD platform is stable and practical for multi-day large-model work, but the model is not claimed as production-ready. One planned 6K SFT pass needs roughly 45-60 hours on a single MI300X-class GPU, and a stronger production model would need more continued training, benchmark gates, safety testing, and separate multimodal/vision/audio components.", styles["Bodyx"]))

    story.append(Paragraph("Benefits", styles["H1x"]))
    story.append(bullet_list([
        "Environmental confidence: ask what is ahead without waiting for another person.",
        "Obstacle awareness: chairs, stairs, curbs, walls, cables, vehicles, people, and blocked paths.",
        "Social awareness: ask if someone is approaching or standing nearby.",
        "Text access: read signs, labels, screens, door numbers, and instructions aloud.",
        "Phone independence: calls, SMS, WhatsApp handoff, email handoff, maps, nearby search, ride handoff, contacts, app launching, and visible-screen Accessibility Service actions become voice-accessible after consent and platform enablement.",
        "Lower hardware barrier: runs on commodity smartphones and browsers, not only expensive specialized glasses.",
    ]))

    story.append(Paragraph("Safety and Limitations", styles["H1x"]))
    story.append(Paragraph("Sentinel Vision is an assistive prototype, not a medical device and not a replacement for a cane, guide dog, human assistance, or formal orientation and mobility training. AI vision can be wrong, delayed, or uncertain. The app is designed to be conservative: when unclear, it should tell the user to stop, hold steady, and pan slowly rather than invent a route.", styles["Bodyx"]))
    story.append(Paragraph("Current connectors use Android app handoffs for email and WhatsApp rather than direct account APIs. Direct Gmail, Outlook, calendar, WhatsApp Business, emergency contacts, and caregiver APIs require OAuth, platform review, and production backend connectors. Web mode can demonstrate camera, voice, text, and local routing, but it cannot control other Android apps; full screen control requires the Android APK and the user-enabled Sentinel Vision Control Accessibility Service.", styles["Bodyx"]))
    story.append(Paragraph("SentinelBrain-14B-MoE-v0.1 is also not claimed as a finished production model. It is a training experiment and model-progress artifact; production readiness requires more training, benchmark evaluation, safety testing, and modular vision/audio integration.", styles["Bodyx"]))

    story.append(Paragraph("Roadmap", styles["H1x"]))
    story.append(bullet_list([
        "Publish and keep current the Hugging Face Space and SentinelBrain model page.",
        "Continue SentinelBrain training: roughly 45-60 hours for the planned 8,544-step 6K SFT pass, then deeper benchmark gates.",
        "Add Gmail/Outlook OAuth, calendar, emergency contacts, caregiver dashboard, and WhatsApp Business where approved.",
        "Add depth estimation, optical flow, and on-device fallback models for safety prompts.",
        "Run blind and low-vision field testing for latency, accuracy, wording, and false-positive safety warnings.",
        "Build iOS through EAS and distribute via TestFlight/App Store after Apple Developer setup.",
    ]))

    story.append(Paragraph("Hackathon Qualification", styles["H1x"]))
    story.append(bullet_list([
        "Vision and Multimodal AI: primary track because the app processes camera, voice, text, and environment context.",
        "AI Agents and Agentic Workflows: strong fit because it coordinates perception, conversation, and OS actions.",
        "Fine-Tuning on AMD GPUs: implemented as a proof-of-concept training experiment through SentinelBrain-14B-MoE-v0.1, AMD Developer Cloud, ROCm/PyTorch, MI300X logs, checkpoints, and training reports.",
        "Hugging Face Special Prize: target Space deployment under the event organization.",
        "Build in Public: whitepaper, pitch deck, model-card logs, web demo, APK download, and technical updates.",
    ]))

    story.append(Spacer(1, 8*mm))
    story.append(Paragraph("Sentinel Vision Navigator - AMD Developer Hackathon whitepaper - Updated May 9, 2026", styles["Smallx"]))
    doc.build(story, onFirstPage=cover)


def slide_bg(canvas, doc, dark=True):
    w, h = landscape((16*inch, 9*inch))
    canvas.saveState()
    canvas.setFillColor(colors.HexColor("#020617") if dark else colors.HexColor("#f8fafc"))
    canvas.rect(0, 0, w, h, fill=1, stroke=0)
    canvas.setFillColor(colors.HexColor("#0f766e") if dark else colors.HexColor("#ccfbf1"))
    canvas.circle(w-130, h-90, 180, fill=1, stroke=0)
    canvas.restoreState()


def pitch_deck():
    size = landscape((16*inch, 9*inch))
    doc = SimpleDocTemplate(f"{OUT}\\sentinel-vision-pitch-deck.pdf", pagesize=size, rightMargin=6.1*inch, leftMargin=0.7*inch, topMargin=0.6*inch, bottomMargin=0.4*inch)
    slides = []
    slide_data = [
        ("Sentinel Vision Navigator", "Giving eyes to blind and partially sighted people through live camera understanding, fluent voice guidance, Android handoffs, and opt-in native Accessibility Service control.", ["AMD Developer Hackathon", "Vision and Multimodal AI", "AI Agents", "Akash + Qwen", "MI300X Training", "Hugging Face"]),
        ("The Problem", "Blind and partially sighted people may be alone without knowing what is directly around them: chairs, stairs, curbs, doors, signs, people approaching, vehicles, or blocked paths.", ["Maps solve long-range routing, not immediate room safety.", "OCR reads text, but does not guide movement.", "General assistants do not understand the physical environment.", "WHO reports at least 2.2B people with near or distance vision impairment."]),
        ("Our Solution", "A voice-first AI mobility assistant that turns a phone camera into practical environmental awareness.", ["Ask: guide me, what is ahead, read that sign, is someone approaching, call my mother.", "Camera-first local guidance: ignore GPS for room-scale movement.", "One calm physical action at a time: stop, turn, step, pan, wait."]),
        ("Product Experience", "Setup, ask, move safely.", ["First-run connector setup: camera, speech, contacts, location, email/WhatsApp handoffs, SMS, calls, maps, and Sentinel Vision Control.", "Natural voice commands and text fallback.", "3D camera HUD for detected objects, hazards, connector status, and debugging."]),
        ("3D Environment HUD", "A Terminator-style visual layer sits over the camera for demos, partial sight, caregivers, and debugging.", ["Perspective grid, scan line, reticle, object chips, hazard markers.", "Shows door, chair, stairs, car, person, sign, obstacle, path.", "Voice remains primary; visuals support testing and presentation."]),
        ("AI Architecture", "Multimodal model + RAG + agent router + OS/Accessibility handoffs.", ["Akash ML API with Qwen/Qwen3.6-35B-A3B for live app inference.", "Vision RAG for indoor rooms, sidewalks, stairs, curbs, signs, and object finding.", "Agent router for navigation, calls, SMS, WhatsApp/email handoffs, maps, battery, time, apps, Accessibility Service actions, and conversation."]),
        ("Why AMD Hackathon", "The project combines high-impact accessibility with multimodal AI, agentic workflows, and AMD GPU training.", ["Primary fit: Vision and Multimodal AI.", "Secondary fit: AI Agents and Agentic Workflows.", "Fine-Tuning on AMD GPUs: SentinelBrain-14B-MoE-v0.1 is a proof-of-concept MI300X/ROCm training artifact.", "Hugging Face Space and public model progress pages support the submission."]),
        ("Build Stack", "Web + Android + AMD training + Apple roadmap.", ["Web: HTML/CSS/JS, camera, speech, HTTPS delivery, local command routing.", "Android: Expo SDK 54, React Native, EAS APK, Android connectors, native Accessibility Service.", "Apple: planned Expo/EAS iOS path when credentials and platform work are ready.", "AI: Akash/Qwen live inference, SentinelBrain MI300X training artifact, Hugging Face pages."]),
        ("Benefits", "Independence, safety, and access on everyday phones.", ["Know if someone approaches or if an obstacle blocks the path.", "Read signs, labels, screens, and door numbers.", "Use calls, messages, WhatsApp/email handoffs, maps, nearby search, ride handoff, and contacts by voice.", "Lower barrier than specialized wearable hardware."]),
        ("SentinelBrain Training", "A proof-of-concept competition training artifact, not the finished production app model.", ["AMD Developer Cloud + MI300X + ROCm/PyTorch supported 14B+ BF16 experiments.", "Training architecture included sharded datasets, long-context SFT, watchdogs, checkpoint recovery, and Hugging Face publication.", "The planned 8,544-step 6K SFT pass needs roughly 45-60 hours on one MI300X-class GPU; production quality needs more training and benchmark gates."]),
        ("Roadmap", "From hackathon prototype to production assistive platform.", ["Keep HF Space and SentinelBrain model page current.", "Continue SentinelBrain training and evaluation beyond proof of concept.", "Add OAuth connectors for Gmail/Outlook/calendar and emergency contacts.", "Add depth, optical flow, on-device fallback, caregiver dashboard, and field testing."]),
        ("Submission", "Public web demo, Android APK, whitepaper, pitch deck, Hugging Face Space target, and SentinelBrain training artifact.", ["Demo: amdvision.qubitpage.com", "APK: includes opt-in Sentinel Vision Control Accessibility Service.", "Model/progress: SentinelBrain-14B-MoE-v0.1", "Goal: practical AI eyes for blind users."]),
    ]
    for i, (title, subtitle, bullets) in enumerate(slide_data, 1):
        slides.append(Paragraph(title, styles["SlideTitle"]))
        slides.append(Paragraph(subtitle, styles["SlideSub"]))
        slides.append(bullet_list(bullets, "SlideBody"))
        slides.append(Spacer(1, 0.12*inch))
        slides.append(Paragraph(f"Sentinel Vision Navigator | {i:02d}", styles["SlideFooter"]))
        if i != len(slide_data):
            slides.append(PageBreak())
    doc.build(slides, onFirstPage=lambda c,d: slide_bg(c,d,True), onLaterPages=lambda c,d: slide_bg(c,d,True))

if __name__ == "__main__":
    whitepaper()
    pitch_deck()
    print("Generated PDFs")
