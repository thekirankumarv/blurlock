# Security

BlurLock handles photos and videos people want to keep private, so it is built to keep them on your computer.

## How BlurLock protects you

- **Local only.** The server listens on `127.0.0.1`. Other machines on your network cannot connect to it.
- **No cross-site access.** Requests whose `Host` is not `127.0.0.1` or `localhost` are rejected, which blocks DNS rebinding attacks from websites open in your browser.
- **Nothing is uploaded.** Selection, tracking and export all run locally. The only downloads are the Python runtime and the AI model, from PyTorch's and Meta's public servers.
- **Clean exports.** Exports are new files with all metadata removed, including GPS location and embedded thumbnails.
- **Short-lived working files.** Working copies are kept in `~/.blurlock/sessions` and deleted after 24 hours.

## What you should know

- A light blur with secure mode turned off can sometimes be partly reversed. Use secure mode, or **Solid** for anything critical.
- The working copies in `~/.blurlock/sessions` contain the original, unblurred frames until they are cleaned up. Delete the folder yourself if that matters on a shared computer.
- Model files are loaded with PyTorch. Only use the official download built into BlurLock.

## Reporting a vulnerability

Please do not open a public issue for security problems. Report them privately through [GitHub security advisories](https://github.com/thekirankumarv/blurlock/security/advisories/new). You will get a response within a few days, and a fix will be released as soon as possible with credit to you, unless you prefer otherwise.
