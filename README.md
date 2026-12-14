<div align="center">

<img src="https://raw.githubusercontent.com/thekirankumarv/blurlock/main/docs/logo.png" width="96" height="96" alt="BlurLock logo">

# BlurLock

**Hide anything in a photo or video, for good.**

Click the thing you want gone. BlurLock selects it with AI, follows it through every frame of a video,<br>
and burns the blur into the pixels so it can't be undone. Free, private, and fully on your computer.

[![PyPI](https://img.shields.io/pypi/v/blurlock.svg)](https://pypi.org/project/blurlock/)
[![npm](https://img.shields.io/npm/v/blurlock.svg)](https://www.npmjs.com/package/blurlock)
[![PyPI downloads](https://img.shields.io/pypi/dm/blurlock.svg?label=pypi%20downloads)](https://pypi.org/project/blurlock/)
[![npm downloads](https://img.shields.io/npm/dm/blurlock.svg?label=npm%20downloads)](https://www.npmjs.com/package/blurlock)
[![CI](https://github.com/thekirankumarv/blurlock/actions/workflows/ci.yml/badge.svg)](https://github.com/thekirankumarv/blurlock/actions/workflows/ci.yml)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-blue.svg)](https://github.com/thekirankumarv/blurlock/blob/main/LICENSE)

![Two children tracked and blurred through a whole video, original on the left and BlurLock on the right](https://raw.githubusercontent.com/thekirankumarv/blurlock/main/docs/video-before-after.gif)

<sub>One click on each child, one press of <b>Track</b>. Every frame of the 200-frame clip is covered, including fast jumps and when they pass behind each other.</sub>

</div>

## Quick start

```bash
npx blurlock
```

or, with Python's [uv](https://docs.astral.sh/uv/):

```bash
uvx --torch-backend auto blurlock
```

BlurLock opens in your browser. The first start downloads the AI runtime, so it takes a few minutes.

<!-- source-only -->
No terminal? Use the [double-click launcher](#double-click-launcher-no-terminal).
<!-- /source-only -->

## Why BlurLock

- **Free.** No account, no subscription, no watermark.
- **No API key.** The AI model runs on your own computer. Nothing calls a paid service.
- **Private.** Your files never leave your machine. The app only listens on `127.0.0.1` and refuses requests from anywhere else.
- **Works offline** after the first start.

## Contents

- [Quick start](#quick-start)
- [See it work](#see-it-work)
- [Features](#features)
- [Requirements](#requirements)
- [Install and run](#install-and-run)
- [How to use it](#how-to-use-it)
- [Effects](#effects)
- [AI quality](#ai-quality)
- [Privacy](#privacy)
- [Why the result can't be reversed](#why-the-result-cant-be-reversed)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Troubleshooting](#troubleshooting)
- [How it works](#how-it-works)
<!-- source-only -->
- [Development](#development)
<!-- /source-only -->
- [License](#license)

## See it work

![Walkthrough: selecting two children, tracking them through the video, previewing and exporting](https://raw.githubusercontent.com/thekirankumarv/blurlock/main/docs/walkthrough.gif)

The full walkthrough, with a photo and a video, is in [docs/walkthrough.mp4](https://github.com/thekirankumarv/blurlock/blob/main/docs/walkthrough.mp4) (70 seconds). The tracking step is sped up in the recording; on an Apple M5 it took about two minutes for two objects.

| Start | Photo: click to select | Video: tracked objects |
| --- | --- | --- |
| ![Home screen](https://raw.githubusercontent.com/thekirankumarv/blurlock/main/docs/screen-home.jpg) | ![The truck selected with one click](https://raw.githubusercontent.com/thekirankumarv/blurlock/main/docs/screen-photo.jpg) | ![Two tracked objects on the timeline](https://raw.githubusercontent.com/thekirankumarv/blurlock/main/docs/screen-video.jpg) |

## Features

**Photos and videos**
- Photos: JPG, PNG, WebP, HEIC/HEIF (iPhone), BMP and TIFF.
- Videos: MP4, MOV, MKV, WebM and anything else ffmpeg can read. Phone videos keep their correct orientation, and the sound is kept.

**Selection**
- **Click to select.** Click an object and the AI outlines it, including fine edges such as hair. Click again to add more of it. Alt-click or right-click removes a part.
- **Box.** Drag a frame around the object and the AI selects what is inside.
- **Brush and Erase.** Paint the area by hand when you want exact control. The brush size is adjustable.
- **Several objects.** Hide two faces and a number plate in the same file, each with its own selection.
- Undo and redo for every change.

**Video tracking**
- Select the object on one frame and press **Track**. BlurLock follows it forwards and backwards through the whole clip.
- Fix any frame with a click or the brush and press **Re-track**. The fix carries through the rest of the video.
- Frames where tracking looks unsure are marked in amber on the timeline, and **Review** jumps between them.
- The blur covers where the object was in the frame before and after each frame, so a fast move never shows a flash of the hidden area.
- If the AI suddenly loses the object, the last good selection is held instead of leaving the area uncovered.

**Effects and output**
- **Blur**, **Pixelate** or **Solid** colour, with adjustable strength.
- **Edge padding** grows the hidden area slightly. **Soft edge** fades the border.
- **Preview** shows exactly what the export will look like before you save.
- Click the file name in the top bar to choose what the export is called.
- Exports are clean new files: H.264 MP4 for video, and the original format for photos. All metadata (GPS location, camera details, embedded thumbnails) is removed.

**Easy to use**
- A short guided tour runs the first time you open a file. Replay it any time from **Help**.
- Built-in guide and FAQ (press `?`).
- Zoom and pan for detailed work.
- Pause, resume or delete the AI model downloads from the quality menu.

## Requirements

| Computer | Works? | Notes |
| --- | --- | --- |
| Mac with Apple Silicon (M1 or newer), macOS 14+ | Yes | Uses the Apple GPU. |
| Windows 10/11 with an NVIDIA GPU | Yes | Fastest. Keep the graphics driver up to date. |
| Windows or Linux without an NVIDIA GPU | Yes | Runs on the CPU. Photos are fine; long videos take a while. |
| Mac with an Intel chip | No | PyTorch no longer ships builds for Intel Macs. |

- 8 GB of memory is enough. 16 GB is better for the **Best** quality.
- About 3–4 GB of free disk space for the runtime and one AI model.
- An internet connection for the first start only.

You don't need to install Python, ffmpeg or anything else yourself. BlurLock sets it all up on the first start.

## Install and run

### One command

If you have Node.js:

```bash
npx blurlock
```

If you have Python's [uv](https://docs.astral.sh/uv/):

```bash
uvx --torch-backend auto blurlock
```

Either one installs everything BlurLock needs the first time and opens it in your browser. `--torch-backend auto` picks the right PyTorch for your graphics card, which matters on Windows with NVIDIA. `pipx install blurlock` works too, but on Windows it installs the slower CPU-only PyTorch.

<!-- source-only -->
### Double-click launcher (no terminal)

1. Download the project: click **Code → Download ZIP** on this page and unzip it, or run:
   ```bash
   git clone https://github.com/thekirankumarv/blurlock.git
   ```
2. Open the folder and double-click the launcher for your system:

   | System | Launcher |
   | --- | --- |
   | macOS | `Start BlurLock.command`. The first time, right-click it and choose **Open**, because macOS blocks downloaded scripts by default. |
   | Windows | `Start BlurLock.bat` |
   | Linux | `start.sh` (or run `./start.sh` in a terminal) |

3. BlurLock opens in your browser at `http://127.0.0.1:7777`. Keep the launcher window open while you use it. Close it, or press `Ctrl+C` in it, to quit.

The first start takes a few minutes. It installs [uv](https://docs.astral.sh/uv/) (a small Python manager), then Python, PyTorch and the other libraries, about 2–3 GB in total. Click the AI pill in the top-right corner to download a model. After that, BlurLock starts in seconds and works without internet.

### From source

```bash
git clone https://github.com/thekirankumarv/blurlock.git
cd blurlock
SAM2_BUILD_CUDA=0 uv run blurlock
```

On Windows PowerShell, use `$env:SAM2_BUILD_CUDA=0; uv run blurlock`.
<!-- /source-only -->

### Where files are kept

Everything BlurLock stores lives in `~/.blurlock` (`C:\Users\<you>\.blurlock` on Windows):

- `models/`: the downloaded AI models.
- `sessions/`: working copies of the files you open. Anything older than 24 hours is deleted the next time BlurLock starts.

To uninstall, delete `~/.blurlock` and the project folder if you downloaded one. If you used `npx` or `uvx`, also run `uv cache clean blurlock`.

## How to use it

### Photo

1. Drop a photo onto the window, or click to choose one.
2. With **Select** active, click what you want to hide. Click again to add parts, and Alt-click to remove parts.
3. Choose an effect on the right and adjust it.
4. Press **Tab** or click **Preview** to check the result.
5. Click **Export**.

### Video

1. Drop a video onto the window. BlurLock prepares the frames, which takes a few seconds.
2. Go to any frame where the object is clearly visible and select it.
3. Press **Track** and wait for it to finish.
4. Scrub the timeline or press **Space** to play it back. Check the amber marks with **Review**.
5. If a frame is wrong, correct it with a click or the brush and press **Re-track**.
6. Click **Export**. The sound is kept.

### Hiding more than one thing

Each selection is an **object**. Click **+ Add** in the Objects panel (or press `N`) for each separate thing, such as two different people. Objects are tracked independently, so one losing its place never affects another. Click an object in the list to edit it, or delete it with its trash icon.

## Effects

![The same photo with no effect, Blur, Pixelate and Solid](https://raw.githubusercontent.com/thekirankumarv/blurlock/main/docs/effects.jpg)

| Effect | What it does | Use it for |
| --- | --- | --- |
| **Blur** | Smooth blur. Strength sets how heavy it is. | Backgrounds, people in a crowd, a softer look. |
| **Pixelate** | Large mosaic blocks. | The classic "censored" look. |
| **Solid** | A flat block of colour. Choose from the swatches. | Anything critical: ID cards, passwords, documents. |

- **Strength:** low is a light, see-through blur; high hides everything.
- **Edge padding:** grows the hidden area past the object's outline so no edge shows.
- **Soft edge:** fades the border so it blends in. It only fades outwards, so the object itself stays fully covered.
- **Secure mode:** on by default. See [below](#why-the-result-cant-be-reversed).

## AI quality

Click the AI pill in the top-right corner to choose a model. All three are free and downloaded once.

| Quality | Download | Best for |
| --- | --- | --- |
| **Fast** | 156 MB | Computers without a graphics card, and long videos. |
| **Balanced** | 324 MB | Most Macs and everyday use. Accuracy is close to Best at about twice the speed. |
| **Best** | 898 MB | NVIDIA graphics cards, or short clips with very fine detail such as hair. |

BlurLock picks one for you the first time: Best on an NVIDIA card with 8 GB or more of video memory, Balanced on an Apple Silicon Mac, and Fast on everything else. You can switch at any time. Any model works on any computer, but a heavier model on a slow computer only means slower tracking. Clicking to select on a photo feels instant with all three.

As a guide, an Apple M5 tracks about 5.4 frames per second per object on Fast and 2.5 on Balanced.

## Privacy

- **Nothing is uploaded.** The AI, the video processing and the export all run on your computer.
- **No accounts, no API keys, no tracking, no analytics.**
- **Local only.** The server binds to `127.0.0.1` and rejects any request not addressed to `127.0.0.1` or `localhost`, so other devices on your network and websites in your browser can't reach it.
- The only network traffic is the one-time download of the runtime and the AI model from PyTorch and Meta's public servers.

## Why the result can't be reversed

Many editors put a blur on a separate layer. The original is still there underneath, and anyone with the project file can turn it off. A light blur can also sometimes be sharpened back by "unblur" tools. BlurLock is built so neither can happen.

- **Burned in.** The export is a brand-new, flat file. There are no layers or masks to remove.
- **Secure mode** (on by default). Before the blur is applied, the hidden area is reduced to coarse blocks, each at least 1/12 the size of the object, and mixed with random noise. The fine detail that deblurring or AI "enhance" tools need is gone before the blur even starts. Turning secure mode off allows a light, see-through blur, which can sometimes be partly recovered.
- **Solid** replaces the area with a flat colour. It is the only option that keeps nothing at all, so use it for anything critical.
- **No metadata.** Location, camera details and embedded thumbnails are all removed. A photo's built-in thumbnail would otherwise still show the original, unblurred picture.
- **Covers more, never less.** The selection is padded. In video it also covers the object's position in the neighbouring frames, and a lost object is held instead of exposed.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `S` | Select (click) tool |
| `B` | Box tool |
| `P` | Brush |
| `E` | Erase |
| `[` / `]` | Smaller / bigger brush |
| `N` | New object |
| `Tab` | Switch between Edit and Preview |
| `Space` | Play / pause video |
| `←` / `→` | Previous / next frame (hold `Shift` for 10) |
| `⌘Z` / `Ctrl+Z` | Undo |
| `⇧⌘Z` / `Ctrl+Shift+Z` | Redo |
| `?` | Help |

## Troubleshooting

<!-- source-only -->
**macOS says the launcher "cannot be opened".** Right-click `Start BlurLock.command` and choose **Open**, then **Open** again. You only need to do this once.
<!-- /source-only -->

**The browser didn't open.** Go to `http://127.0.0.1:7777` yourself. If that port is busy, the window you started it from shows the address it used instead.

**Tracking is slow.** Switch to **Fast** in the AI menu, or trim the video to the part you need first. Each extra object adds about the same time again.

**The selection grabbed too much or too little.** Alt-click the extra part to remove it, click a missing part to add it, or switch to the brush for exact edges.

**A frame in the video isn't covered properly.** Go to that frame, fix the selection, and press **Re-track**.

**Starting fresh.** Close BlurLock and delete `~/.blurlock/sessions`. To download models again, delete `~/.blurlock/models` too, or use the trash icon in the AI menu.

## How it works

| Part | Built with |
| --- | --- |
| Selection and tracking | [SAM 2.1](https://github.com/facebookresearch/sam2) by Meta (Apache 2.0) |
| Edge refinement | A guided filter that snaps the selection to the full-resolution image |
| Video in and out | ffmpeg, bundled through [imageio-ffmpeg](https://github.com/imageio/imageio-ffmpeg) |
| App | [FastAPI](https://fastapi.tiangolo.com/) on `127.0.0.1`, with a plain HTML/CSS/JS interface and no build step |
| Packaging | [uv](https://docs.astral.sh/uv/) with a locked dependency set |

- Video frames are read from disk one at a time during tracking, and only a short window of tracking memory is kept, so memory use stays flat even for long videos.
- On Apple Silicon, the heaviest parts of the model run in half precision, which makes tracking 2–3 times faster with the same accuracy.
- Frames you select or correct are treated as ground truth. Tracking runs both forwards and backwards from them.

<!-- source-only -->
```
blurlock/
├── server.py     HTTP API, background jobs, startup
├── engine.py     model download, device choice, selection and tracking
├── session.py    per-file state: frames, selections, tracking, export
├── effects.py    blur, pixelate, solid, secure mode, edge refinement
├── media.py      image and video reading and writing
└── web/          the interface (index.html, app.js, styles.css, logo.svg)
npm/              the `npx blurlock` launcher
tests/            pytest suite
docs/             README images and demo recordings
```
<!-- /source-only -->

<!-- source-only -->
## Development

```bash
uv sync
uv run blurlock
uv run pytest
```

Set `BLURLOCK_HOME` to keep models and sessions somewhere other than `~/.blurlock`. See [CONTRIBUTING.md](https://github.com/thekirankumarv/blurlock/blob/main/CONTRIBUTING.md) for the project layout and release steps, and [CHANGELOG.md](https://github.com/thekirankumarv/blurlock/blob/main/CHANGELOG.md) for what changed.
<!-- /source-only -->

## License

BlurLock is released under the [Apache License 2.0](https://github.com/thekirankumarv/blurlock/blob/main/LICENSE). It uses Meta's SAM 2.1 models, which are also Apache 2.0. The demo photo and video come from the [SAM 2 repository](https://github.com/facebookresearch/sam2) examples.
