#!/usr/bin/env python3
"""
Assemble the submission video from real recordings and the narration.

Each scene = parts cut from recorded footage (times come from the shot logs in
video/raw/*.json), fitted to the narration line for that scene. Only waiting time is cut;
nothing is reordered within the live flow. Output: video/out/reanimate-demo.mp4
"""
import json, subprocess, os, wave, textwrap

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW, VOICE, OUT = f"{ROOT}/video/raw", f"{ROOT}/video/voice", f"{ROOT}/video/out"
TMP = f"{OUT}/tmp"
os.makedirs(TMP, exist_ok=True)
FONT = "/usr/share/fonts/liberation-sans-fonts/LiberationSans-Regular.ttf"
if False:
    FONT = subprocess.check_output(["fc-match", "-f", "%{file}", "DejaVu Sans"]).decode()

LF = f"{RAW}/app-live-flow.webm"
SCENES = [
    # id, [(file, start, end, zoom)]
    ("01-hook", [(f"{RAW}/app-landing-long.webm", 1.6, 18.0, True)]),
    ("02-lab", [(LF, 1.5, 10.0, True), (LF, 56.0, 59.5, True), (LF, 88.5, 94.5, True)]),
    ("03-diagnosis", [(LF, 96.0, 100.0, True), (LF, 113.5, 130.0, True)]),
    ("04-reasoning", [(LF, 141.0, 151.0, True), (LF, 161.5, 166.5, True)]),
    ("05-fix", [(LF, 168.0, 173.5, True), (LF, 181.0, 193.0, True)]),
    ("06-approve", [(LF, 196.5, 205.5, True), (f"{RAW}/app-finish.webm", 0.3, 6.0, True)]),
    ("07-alive", [(f"{RAW}/app-finish.webm", 6.5, 13.6, True)]),
    ("08-replay-b", [(f"{RAW}/app-replay-b-long.webm", 1.8, 19.0, True)]),
    ("09-kiro", [(f"{RAW}/term-kiro-tour.mp4", 0.0, 24.8, False)]),
    ("10-close", [(f"{RAW}/app-landing-long.webm", 1.6, 2.2, True)]),
]
LEAD, TAIL = 0.35, 0.55  # silence before / after each narration line


def run(args):
    subprocess.run(args, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)


def duration(path):
    return float(subprocess.check_output(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path]).decode())


def wav_seconds(path):
    with wave.open(path) as w:
        return w.getnframes() / w.getframerate()


def esc(text):
    return text.replace("\\", "\\\\").replace(":", "\\:").replace("'", "\u2019").replace("%", "\\%").replace(",", "\\,")


narration = {s["id"]: s["text"] for s in json.load(open(f"{ROOT}/video/script/narration.json"))}
scene_files, srt, clock = [], [], 0.0

for idx, (sid, parts) in enumerate(SCENES):
    voice = f"{VOICE}/{sid}.wav"
    target = LEAD + wav_seconds(voice) + TAIL
    # 1. cut and normalise each part
    part_files = []
    for j, (src, a, b, zoom) in enumerate(parts):
        out = f"{TMP}/{sid}-{j}.mp4"
        vf = ("crop=1440:810:240:0," if zoom else "") + "scale=1920:1080:flags=lanczos,fps=30,setsar=1,format=yuv420p"
        run(["ffmpeg", "-y", "-ss", f"{a}", "-to", f"{b}", "-i", src, "-an", "-vf", vf,
             "-c:v", "libx264", "-preset", "medium", "-crf", "18", out])
        part_files.append(out)
    # 2. join parts with short cross-fades
    joined = f"{TMP}/{sid}-joined.mp4"
    if len(part_files) == 1:
        os.replace(part_files[0], joined)
    else:
        inputs, chain, offset, last = [], "", 0.0, "0:v"
        durs = [duration(p) for p in part_files]
        for p in part_files:
            inputs += ["-i", p]
        for k in range(1, len(part_files)):
            offset += durs[k - 1] - 0.4
            label = f"x{k}"
            chain += f"[{last}][{k}:v]xfade=transition=fade:duration=0.4:offset={offset:.3f}[{label}];"
            last = label
        run(["ffmpeg", "-y", *inputs, "-filter_complex", chain.rstrip(";"), "-map", f"[{last}]",
             "-c:v", "libx264", "-preset", "medium", "-crf", "18", joined])
    # 3. fit to the narration: trim if long, hold the last frame if short
    have = duration(joined)
    vf = f"tpad=stop_mode=clone:stop_duration={max(0.0, target - have) + 0.1:.3f},trim=duration={target:.3f},setpts=PTS-STARTPTS"
    if sid == "10-close":
        # End card: the landing hero dimmed and blurred, with the links on top
        vf += ",boxblur=12:2,eq=brightness=-0.32"
        lines = [("Reanimate", 96, "0xe8ecf0", 330), ("From production alert to verified fix.", 50, "0x7ee787", 470),
                 ("Live demo   43-205-111-8.sslip.io", 40, "0xe8ecf0", 610),
                 ("Code   github.com/chandrakantdubey/project-reanimate", 40, "0xe8ecf0", 680),
                 ("Built with Kiro  ·  Kiroween 2026  ·  Frankenstein", 32, "0xa3adbd", 780)]
        for text, size, color, y in lines:
            vf += f",drawtext=fontfile={FONT}:text='{esc(text)}':fontsize={size}:fontcolor={color}:x=(w-text_w)/2:y={y}"
    scene = f"{TMP}/{sid}-scene.mp4"
    run(["ffmpeg", "-y", "-i", joined, "-i", voice, "-filter_complex",
         f"[0:v]{vf}[v];[1:a]adelay={int(LEAD * 1000)}|{int(LEAD * 1000)},apad,atrim=duration={target:.3f},aresample=48000,aformat=channel_layouts=stereo[a]",
         "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-preset", "medium", "-crf", "18",
         "-c:a", "aac", "-b:a", "192k", scene])
    scene_files.append(scene)
    # 4. captions: split the line into chunks timed by character count
    text = narration[sid]
    chunks = textwrap.wrap(text, 84)
    pairs = [" ".join(chunks[i:i + 1]) for i in range(len(chunks))]
    speak = wav_seconds(voice)
    t = clock + LEAD
    total_chars = sum(len(c) for c in pairs)
    for c in pairs:
        d = speak * len(c) / total_chars
        srt.append((t, t + d, c))
        t += d
    clock += target
    print(f"{sid}: {target:.1f}s (footage {have:.1f}s)")

# 5. concatenate scenes, burn captions, normalise loudness
listing = f"{TMP}/scenes.txt"
open(listing, "w").write("".join(f"file '{p}'\n" for p in scene_files))
concat = f"{TMP}/concat.mp4"
run(["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", listing, "-c", "copy", concat])


def ts(x):
    h, r = divmod(x, 3600); m, s = divmod(r, 60)
    return f"{int(h):02}:{int(m):02}:{int(s):02},{int(round((s % 1) * 1000)):03}"


srt_path = f"{OUT}/reanimate-demo.srt"
with open(srt_path, "w") as f:
    for n, (a, b, c) in enumerate(srt, 1):
        f.write(f"{n}\n{ts(a)} --> {ts(b)}\n{c}\n\n")
style = "FontName=DejaVu Sans,FontSize=13,PrimaryColour=&H00F0ECE8,OutlineColour=&H00101010,BorderStyle=3,Outline=1,Shadow=0,MarginV=28"
final = f"{OUT}/reanimate-demo.mp4"
run(["ffmpeg", "-y", "-i", concat, "-vf", f"subtitles={srt_path}:force_style='{style}'",
     "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-ar", "48000", "-c:v", "libx264", "-preset", "slow", "-crf", "20",
     "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", final])
print(f"\n{final}: {duration(final):.1f}s")
