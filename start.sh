#!/bin/bash
cd "$(dirname "$0")"
export SAM2_BUILD_CUDA=0
if ! command -v uv >/dev/null 2>&1 && [ ! -x "$HOME/.local/bin/uv" ]; then
  echo "Installing uv (one time)..."
  curl -LsSf https://astral.sh/uv/install.sh | sh
fi
export PATH="$HOME/.local/bin:$PATH"
echo "Starting BlurLock. The first start downloads everything it needs and can take a few minutes."
uv run --frozen blurlock
