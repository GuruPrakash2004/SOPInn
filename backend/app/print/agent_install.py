"""Builds the self-installing Setup .cmd for `tools/printagent` (see its README.md).

The compiled exe is base64-packed as plain text appended after the batch
script in the same file; the script finds its own path (`%~f0`) and uses
`more +N` to skip its own N header lines, decodes the rest with the
Windows-builtin `certutil -decode`, and starts the agent — matching the
one-click install the agent's README describes, with no extra tooling and
no admin rights required.
"""
from __future__ import annotations

import base64

from fastapi import HTTPException

from ..config import ROOT_DIR

CHUNK = 76


def _exe_path():
    return ROOT_DIR / "tools" / "printagent" / "bin" / "VTemplePrintAgent.exe"


def build_setup_script(origin: str) -> bytes:
    exe_path = _exe_path()
    if not exe_path.exists():
        raise HTTPException(503, "Print agent exe not built yet — run tools/printagent/build.cmd")
    origin = (origin or "").strip().rstrip("/")
    b64 = base64.b64encode(exe_path.read_bytes()).decode("ascii")
    payload_lines = [b64[i:i + CHUNK] for i in range(0, len(b64), CHUNK)]

    header = [
        "@echo off",
        "setlocal",
        'set "DATADIR=%LOCALAPPDATA%\\VTemplePrintAgent"',
        'if not exist "%DATADIR%" mkdir "%DATADIR%"',
        'set "EXE=%DATADIR%\\VTemplePrintAgent.exe"',
        'set "B64=%TEMP%\\posinn-print-agent.b64"',
        "taskkill /f /im VTemplePrintAgent.exe >nul 2>nul",
        'if exist "%B64%" del "%B64%"',
        "__MORE_LINE__",
        'certutil -f -decode "%B64%" "%EXE%" >nul',
        'del "%B64%"',
        f'findstr /x /c:"{origin}" "%DATADIR%\\printagent.txt" >nul 2>&1',
        f'if errorlevel 1 echo {origin}>> "%DATADIR%\\printagent.txt"',
        'reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run" /v VTemplePrintAgent /t REG_SZ '
        '/d "\\"%EXE%\\"" /f >nul',
        'start "" "%EXE%"',
        "echo Print agent installed and started. You can close this window.",
        "pause",
        "exit /b 0",
    ]
    skip = len(header)  # `more +N` skips N lines, so the payload must start right after this many header lines
    header[header.index("__MORE_LINE__")] = f'more +{skip} "%~f0" > "%B64%"'

    text = "\r\n".join(header) + "\r\n" + "\r\n".join(payload_lines) + "\r\n"
    return text.encode("ascii")
