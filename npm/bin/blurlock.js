#!/usr/bin/env node
const { spawnSync } = require("node:child_process");
const { existsSync } = require("node:fs");
const { homedir } = require("node:os");
const { join } = require("node:path");
const { version } = require("../package.json");

const windows = process.platform === "win32";
const installedUv = join(homedir(), ".local", "bin", windows ? "uv.exe" : "uv");

function findUv() {
  if (spawnSync("uv", ["--version"], { stdio: "ignore" }).status === 0) return "uv";
  return existsSync(installedUv) ? installedUv : null;
}

function installUv() {
  console.log("Installing uv, the Python manager BlurLock runs on (one time)...");
  const result = windows
    ? spawnSync("powershell", ["-ExecutionPolicy", "ByPass", "-c", "irm https://astral.sh/uv/install.ps1 | iex"], { stdio: "inherit" })
    : spawnSync("sh", ["-c", "curl -LsSf https://astral.sh/uv/install.sh | sh"], { stdio: "inherit" });
  if (result.status !== 0 || !existsSync(installedUv)) {
    console.error("Could not install uv. Install it from https://docs.astral.sh/uv/getting-started/installation/ and run this again.");
    process.exit(1);
  }
  return installedUv;
}

const uv = findUv() ?? installUv();
console.log("Starting BlurLock. The first start downloads everything it needs and can take a few minutes.");
const result = spawnSync(uv, ["tool", "run", "--from", `blurlock==${version}`, "blurlock", ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...process.env, UV_TORCH_BACKEND: "auto", SAM2_BUILD_CUDA: "0" },
});
if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 0);
