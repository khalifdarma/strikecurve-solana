import asyncio
import os
import subprocess
import sys

sys.path.insert(0, r"D:\hackathon\projects\codegeist-2026\.media-libs")

import edge_tts
import imageio_ffmpeg
from PIL import Image, ImageDraw, ImageFont

ROOT = r"D:\hackathon\projects\strikecurve-solana"
SHOTS = os.path.join(ROOT, "docs", "screenshots")
OUT_DIR = os.path.join(ROOT, "media")
TMP_DIR = os.path.join(OUT_DIR, "tmp_segments")
os.makedirs(TMP_DIR, exist_ok=True)

FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
VOICE = "en-US-AndrewNeural"
W, H = 1920, 1080

FONT_BOLD = r"C:\Windows\Fonts\segoeuib.ttf"
FONT_REG = r"C:\Windows\Fonts\segoeui.ttf"
FONT_MONO = r"C:\Windows\Fonts\consolab.ttf"


def load_font(path, size):
    try:
        return ImageFont.truetype(path, size)
    except Exception:
        return ImageFont.load_default()


def fit_screenshot(img_path, box_w, box_h):
    im = Image.open(img_path).convert("RGB")
    iw, ih = im.size
    scale = box_w / iw
    new_h = int(ih * scale)
    resized = im.resize((box_w, new_h), Image.Resampling.LANCZOS)
    if new_h > box_h:
        resized = resized.crop((0, 0, box_w, box_h))
    else:
        canvas = Image.new("RGB", (box_w, box_h), (244, 246, 248))
        canvas.paste(resized, (0, (box_h - new_h) // 2))
        resized = canvas
    return resized


def make_title_card(out_path):
    img = Image.new("RGB", (W, H), (11, 15, 23))
    draw = ImageDraw.Draw(img)
    draw.rectangle([0, 0, W, 8], fill=(56, 189, 248))
    draw.rounded_rectangle([1240, 140, 1820, 940], radius=16, fill=(18, 24, 38), outline=(40, 53, 77), width=2)

    f_badge = load_font(FONT_MONO, 25)
    f_title = load_font(FONT_BOLD, 76)
    f_sub = load_font(FONT_REG, 33)
    f_b = load_font(FONT_REG, 29)
    f_mono = load_font(FONT_MONO, 23)

    draw.rounded_rectangle([110, 145, 650, 200], radius=10, fill=(14, 41, 66), outline=(56, 189, 248), width=2)
    draw.text((134, 159), "SOLANA DEVNET | PREDICT pm-AMM", fill=(125, 211, 252), font=f_badge)

    draw.text((110, 240), "StrikeCurve", fill=(241, 245, 249), font=f_title)
    draw.text((110, 355), "Perpetuals-Anchored Price-Range Prediction Markets", fill=(203, 213, 225), font=f_sub)
    draw.text((110, 405), "& Multi-Outcome Coherence Keeper on Solana", fill=(203, 213, 225), font=f_sub)

    bullets = [
        "6 live pm-AMM pools on Solana Devnet (GV1FM...N16y)",
        "Live perp mark, funding & vol -> Black-Scholes Phi(d2)",
        "Live Multi-Outcome Coherence Keeper (+3,231 bps arb)",
        "1-Tap Auto-Funded Devnet Burner Wallet (zero popups)",
    ]
    y = 505
    for b in bullets:
        draw.rounded_rectangle([110, y + 11, 126, y + 27], radius=3, fill=(56, 189, 248))
        draw.text((150, y), b, fill=(241, 245, 249), font=f_b)
        y += 66

    draw.text((1285, 185), "LIVE DEVNET PROOF", fill=(125, 211, 252), font=f_badge)
    stats = [
        ("Program ID", "GV1FM...TwN16y"),
        ("Active Markets", "6 pools (Dec 19 expiry)"),
        ("3-Leg SOL Band", "Sum P_i = 132.31%"),
        ("Coherence Edge", "+1,727 bps net of fee"),
        ("Seeded TVL", "830 mUSDC + live swaps"),
        ("Perp Anchor", "Hyperliquid Live Perps"),
        ("Judge UX", "1-Tap Burner (1K mUSDC)"),
        ("Quant Tests", "5/5 invariants passing"),
    ]
    sy = 258
    for k, v in stats:
        draw.text((1285, sy), k, fill=(148, 163, 184), font=f_mono)
        draw.text((1285, sy + 27), v, fill=(241, 245, 249), font=load_font(FONT_MONO, 25))
        draw.line([(1285, sy + 67), (1775, sy + 67)], fill=(40, 53, 77), width=1)
        sy += 82

    img.save(out_path, "PNG")


def make_slide(out_path, shot_path, step_label, heading, caption):
    img = Image.new("RGB", (W, H), (11, 15, 23))
    draw = ImageDraw.Draw(img)
    draw.rectangle([0, 0, W, 6], fill=(56, 189, 248))

    f_step = load_font(FONT_MONO, 22)
    f_head = load_font(FONT_BOLD, 34)
    f_cap = load_font(FONT_REG, 23)

    draw.rounded_rectangle([54, 24, 290, 66], radius=8, fill=(14, 41, 66), outline=(56, 189, 248), width=1)
    draw.text((70, 32), step_label, fill=(125, 211, 252), font=f_step)
    draw.text((312, 22), heading, fill=(241, 245, 249), font=f_head)
    draw.text((54, 78), caption, fill=(203, 213, 225), font=f_cap)

    frame_x, frame_y, frame_w, frame_h = 54, 122, 1812, 914
    shot = fit_screenshot(shot_path, frame_w, frame_h)
    img.paste(shot, (frame_x, frame_y))
    draw.rectangle([frame_x, frame_y, frame_x + frame_w, frame_y + frame_h], outline=(40, 53, 77), width=2)
    img.save(out_path, "PNG")


def make_cover_banner():
    cw, ch = 1500, 1000
    img = Image.new("RGB", (cw, ch), (244, 246, 248))
    draw = ImageDraw.Draw(img)
    draw.rectangle([0, 0, cw, 12], fill=(15, 76, 129))

    f_badge = load_font(FONT_MONO, 24)
    f_title = load_font(FONT_BOLD, 64)
    f_sub = load_font(FONT_REG, 27)

    draw.rounded_rectangle([64, 44, 560, 92], radius=8, fill=(224, 239, 251))
    draw.text((84, 55), "SOLANA DEVNET | PREDICT pm-AMM", fill=(15, 76, 129), font=f_badge)
    draw.text((64, 108), "StrikeCurve", fill=(15, 23, 42), font=f_title)
    draw.text(
        (64, 188),
        "Perps-Anchored Binary Strikes, Multi-Outcome Coherence Keeper & Dynamic pm-AMM LVR",
        fill=(51, 65, 85),
        font=f_sub,
    )

    shot = fit_screenshot(os.path.join(SHOTS, "01-markets-light.png"), 1372, 710)
    img.paste(shot, (64, 246))
    draw.rectangle([64, 246, 64 + 1372, 246 + 710], outline=(159, 176, 196), width=3)
    out = os.path.join(SHOTS, "cover-banner.png")
    img.save(out, "PNG")
    print("[COVER]", out)


SLIDES = [
    {
        "id": "01_intro",
        "kind": "title",
        "narration": (
            "Meet StrikeCurve, a perpetuals-anchored prediction market terminal and multi-outcome coherence engine built live on Solana Devnet using Predict's open-source Paradigm dynamic pm-AMM program. "
            "Leveraged perpetual traders get liquidated on intraday wicks, while prediction market traders lack a live perpetuals fair-value anchor and face multi-outcome probability drift. "
            "StrikeCurve bridges both worlds in one live zero-setup Solana web app."
        ),
    },
    {
        "id": "02_markets",
        "kind": "shot",
        "shot": "01-markets-light.png",
        "step": "01 / LIVE DESK",
        "heading": "Live Perp Feeds vs On-Chain Solana Devnet pm-AMM Markets",
        "caption": "6 live Devnet markets expiring Dec 19, Black-Scholes Phi(d2) fair odds, exact accrual quotes, and 1-tap auto-funded burner wallet.",
        "narration": (
            "At the top, StrikeCurve streams live SOL, BTC, and ETH perpetual mark prices, hourly funding APR, and realized volatility, then computes live Black-Scholes digital probabilities Phi of d-two. "
            "Below, six live Solana Devnet pm-AMM pools are fetched in a single batched RPC call, highlighting exact mispricing edge in basis points. "
            "Every visitor automatically receives one thousand test mUSDC in a local Devnet burner wallet so anyone can quote exact accrual-adjusted swaps, buy YES or NO with zero liquidation risk, or deposit dynamic liquidity in one click."
        ),
    },
    {
        "id": "03_coherence",
        "kind": "shot",
        "shot": "02-coherence-dark.png",
        "step": "02 / COHERENCE",
        "heading": "Multi-Outcome Coherence Keeper (Solves Predict §5 & §7 Drift)",
        "caption": "SOL Price Band Dec 19 (<$52, $52-$62, >$62) live Sum P_i = 132.31% (+3,231 bps) -> +1,727 bps net-of-fee arbitrage.",
        "narration": (
            "Switching to dark mode on the Multi-Outcome Coherence Keeper directly solves the open protocol challenge documented in Predict's specification. "
            "Because each outcome leg in a multi-outcome pm-AMM group trades as an independent binary pool, probabilities drift away from summing to one hundred percent. "
            "On our live three-leg SOL Price Band group on Solana Devnet, the sum of YES prices sits at one hundred thirty-two point three one percent. "
            "StrikeCurve calculates the exact three-leg NO basket cost of zero point eight three eight dollars per guaranteed dollar payout, yielding over one thousand seven hundred basis points net of the two percent fee, with one-tap single-leg and full-basket on-chain execution."
        ),
    },
    {
        "id": "04_curve",
        "kind": "shot",
        "shot": "03-curve-workbench.png",
        "step": "03 / WHY pm-AMM",
        "heading": "Dynamic pm-AMM Uniform LVR vs Uniswap CPMM & Hanson LMSR",
        "caption": "Interactive time-decay workbench anchored to the selected Solana Devnet pool's live L_eff and reserves.",
        "narration": (
            "Why build strike markets on Paradigm's dynamic pm-AMM instead of order books, Uniswap constant-product pools, or LMSR? "
            "Crypto price-minus-strike payoffs follow Gaussian score dynamics. Our interactive curve workbench plots live pool value, uniform LVR across all probabilities, and the square-root time-decay withdrawal schedule L of t equals L-zero times the square root of one minus t over T, proving visually why dynamic pm-AMM preserves LP wealth while generic AMMs bleed out near expiry."
        ),
    },
    {
        "id": "05_launcher",
        "kind": "shot",
        "shot": "04-launcher.png",
        "step": "04 / LAUNCHER",
        "heading": "Deploy New Perp-Anchored Strike Markets in One Click",
        "caption": "Auto-computes initialPriceBps from live perp mark, funding APR, and vol -> deploys directly via @pm-amm/sdk.",
        "narration": (
            "Finally, any builder can launch new SOL, BTC, or ETH binary strike markets directly on Solana Devnet with fair seed probabilities computed automatically from live perpetuals telemetry. "
            "StrikeCurve is open source under MIT, deployed live on GitHub Pages, and backed by verified Solana Devnet transactions. Thank you for reviewing StrikeCurve."
        ),
    },
]


async def synth_audio(text, out_mp3):
    comm = edge_tts.Communicate(text, VOICE, rate="+5%")
    await comm.save(out_mp3)


def probe_duration(mp3_path):
    res = subprocess.run([FFMPEG, "-i", mp3_path], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    for line in res.stderr.splitlines():
        if "Duration:" in line:
            t = line.split("Duration:")[1].split(",")[0].strip()
            h, m, s = t.split(":")
            return int(h) * 3600 + int(m) * 60 + float(s)
    return 10.0


async def main():
    make_cover_banner()
    seg_files = []
    total_dur = 0.0

    for item in SLIDES:
        img_path = os.path.join(TMP_DIR, f"{item['id']}.png")
        mp3_path = os.path.join(TMP_DIR, f"{item['id']}.mp3")
        mp4_path = os.path.join(TMP_DIR, f"{item['id']}.mp4")

        if item["kind"] == "title":
            make_title_card(img_path)
        else:
            make_slide(img_path, os.path.join(SHOTS, item["shot"]), item["step"], item["heading"], item["caption"])

        await synth_audio(item["narration"], mp3_path)
        dur = probe_duration(mp3_path) + 0.5
        total_dur += dur
        print(f"[SEG] {item['id']} ({dur:.2f}s)")

        subprocess.run(
            [
                FFMPEG, "-y", "-loop", "1", "-i", img_path, "-i", mp3_path,
                "-c:v", "libx264", "-tune", "stillimage", "-pix_fmt", "yuv420p", "-r", "30",
                "-c:a", "aac", "-b:a", "192k", "-t", f"{dur:.2f}", "-shortest", mp4_path,
            ],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        seg_files.append(mp4_path)

    concat_txt = os.path.join(TMP_DIR, "concat.txt")
    with open(concat_txt, "w", encoding="utf-8") as f:
        for sf in seg_files:
            f.write(f"file '{sf.replace(chr(92), '/')}'\n")

    final_mp4 = os.path.join(OUT_DIR, "strikecurve-solana-demo.mp4")
    subprocess.run(
        [
            FFMPEG, "-y", "-f", "concat", "-safe", "0", "-i", concat_txt,
            "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k",
            "-movflags", "+faststart", final_mp4,
        ],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    print(f"[DONE] {final_mp4} | {total_dur:.1f}s | {os.path.getsize(final_mp4)/(1024*1024):.2f} MB")


if __name__ == "__main__":
    asyncio.run(main())
