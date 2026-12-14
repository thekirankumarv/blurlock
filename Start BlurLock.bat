@echo off
cd /d "%~dp0"
set SAM2_BUILD_CUDA=0
where uv >nul 2>nul
if errorlevel 1 (
  if not exist "%USERPROFILE%\.local\bin\uv.exe" (
    echo Installing uv ^(one time^)...
    powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
  )
  set "PATH=%USERPROFILE%\.local\bin;%PATH%"
)
echo Starting BlurLock. The first start downloads everything it needs and can take a few minutes.
uv run --frozen blurlock
pause
