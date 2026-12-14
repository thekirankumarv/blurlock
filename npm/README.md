# BlurLock

Hide anything in a photo or video. Click the thing you want gone. BlurLock selects it with AI, follows it through every frame of a video, and burns the blur into the pixels so it can't be undone.

Free, no API key, and fully local: your files never leave your computer.

```bash
npx blurlock
```

BlurLock opens in your browser. The first start downloads the AI runtime (about 2–3 GB), so it takes a few minutes. After that it starts in seconds and works offline.

This package is a small launcher. It installs [uv](https://docs.astral.sh/uv/) if needed and runs the [`blurlock`](https://pypi.org/project/blurlock/) Python package. Needs Node.js 18 or newer.

Full guide, screenshots and demo: [github.com/thekirankumarv/blurlock](https://github.com/thekirankumarv/blurlock)

License: Apache 2.0
