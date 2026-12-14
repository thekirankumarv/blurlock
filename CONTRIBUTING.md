# Contributing

Thanks for helping improve BlurLock. Bug reports, ideas and pull requests are all welcome. Please follow the [code of conduct](CODE_OF_CONDUCT.md).

## Setup

You need [uv](https://docs.astral.sh/uv/). It installs the right Python for you.

```sh
git clone https://github.com/thekirankumarv/blurlock.git
cd blurlock
uv sync
uv run blurlock
```

Set `BLURLOCK_HOME` to keep models and working files away from your normal `~/.blurlock`.

## Project layout

```text
blurlock/
  server.py      HTTP API, background jobs, startup
  engine.py      model download, device choice, selection and tracking
  session.py     per-file state: frames, selections, tracking, export
  effects.py     blur, pixelate, solid, secure mode, edge refinement
  media.py       image and video reading and writing
  web/           the interface: plain HTML, CSS and JavaScript, no build step
npm/             the `npx blurlock` launcher
tests/           pytest suite
docs/            README images and demo recordings
```

## Checks

```sh
uv run pytest
```

CI runs the tests on macOS, Linux and Windows, then installs the built package in a clean environment and starts it.

## Guidelines

- Exports must never show what the user chose to hide. Any change to tracking, masks or export should fail closed: cover more, never less.
- Everything stays local. No telemetry, no network calls apart from the model download.
- Code should work on macOS, Linux and Windows, and on computers without a graphics card.
- Add a test in `tests/` for logic that is easy to get wrong, such as mask handling or frame counts.
- Keep code self-explanatory, and comments for the rare "why".
- For larger changes, open an issue first so we can agree on the approach.

## Releasing

1. Update `version` in `pyproject.toml` and `npm/package.json` to the same number, and add a section to `CHANGELOG.md`.
2. Run `uv lock`, commit and push.
3. Create a GitHub release with the tag `v<version>`, for example `gh release create v0.2.0 --generate-notes`.

The release workflow checks that the tag and both versions match, publishes to PyPI and then npm with trusted publishing, and attaches the built files to the release.

## Reporting bugs

Open an issue with your computer, how you started BlurLock, what you did, what you expected and what happened. Please don't attach private photos or videos.

For security problems, follow [SECURITY.md](SECURITY.md) instead.
