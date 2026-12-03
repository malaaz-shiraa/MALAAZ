# local_env.py
# Safe reader/writer for the project-local ai/.env (MALAZ addition).
# - Parses KEY=VALUE lines only: no shell execution, no variable expansion,
#   no command substitution. Comments and blank lines are ignored.
# - Only ALLOWED keys are taken; GEMINI_ENABLED and the service token can
#   never come from this file (enabling Gemini is an explicit runtime
#   decision; the token is managed by the preview scripts).
# - Values already in the process environment win (container-friendly).
# - Updates rewrite only the given keys, atomically, keeping mode 600 and
#   every other line (including the API key) byte-for-byte.

from __future__ import annotations

import os
import re
import tempfile
from pathlib import Path
from typing import Dict, Optional

ENV_PATH = Path(__file__).with_name(".env")
ALLOWED = frozenset({
    "GEMINI_API_KEY",
    "GEMINI_MODEL",
    "GEMINI_CONVERSATION_MODEL",
    "ASSESS_DEADLINE_MS",
    "CONVERSATION_DEADLINE_MS",
    "ASSESS_MAX_CONCURRENCY",
})
_LINE = re.compile(r"^([A-Z][A-Z0-9_]*)=(.*)$")


class EnvFileError(ValueError):
    pass


def parse(text: str) -> Dict[str, str]:
    values: Dict[str, str] = {}
    for number, raw in enumerate(text.splitlines(), start=1):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        match = _LINE.match(line)
        if not match:
            raise EnvFileError(f"line {number}: expected KEY=VALUE")
        key, value = match.group(1), match.group(2).strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        elif " #" in value:
            value = value.split(" #", 1)[0].rstrip()
        if key in ALLOWED:
            values[key] = value
    return values


def read(path: Path = ENV_PATH) -> Dict[str, str]:
    if not path.exists():
        return {}
    return parse(path.read_text(encoding="utf-8"))


def load_into_environ(path: Path = ENV_PATH, environ=None) -> Dict[str, str]:
    """Adds missing allowed values to the environment; returns what was applied."""
    environ = os.environ if environ is None else environ
    applied = {}
    for key, value in read(path).items():
        if value and not environ.get(key):
            environ[key] = value
            applied[key] = value
    return applied


def permissions_ok(path: Path = ENV_PATH) -> bool:
    return path.exists() and (path.stat().st_mode & 0o077) == 0


def secure_permissions(path: Path = ENV_PATH) -> str:
    """Tightens the file to 600. Returns "ok", "missing", or "unsupported"
    when the filesystem cannot store permissions (e.g. an NTFS or FAT drive
    mounted without permission mapping, where every file reads as 777)."""
    if not path.exists():
        return "missing"
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass
    return "ok" if permissions_ok(path) else "unsupported"


def update(values: Dict[str, str], path: Path = ENV_PATH) -> None:
    """Sets the given keys (never the API key) and keeps everything else."""
    if "GEMINI_API_KEY" in values:
        raise EnvFileError("the API key is never written by tools")
    for key, value in values.items():
        if key not in ALLOWED or not re.fullmatch(r"[A-Za-z0-9_.:+-]*", value):
            raise EnvFileError(f"refusing to write {key}")
    lines = path.read_text(encoding="utf-8").splitlines() if path.exists() else []
    seen = set()
    for index, raw in enumerate(lines):
        match = _LINE.match(raw.strip())
        if match and match.group(1) in values:
            lines[index] = f"{match.group(1)}={values[match.group(1)]}"
            seen.add(match.group(1))
    lines += [f"{key}={value}" for key, value in values.items() if key not in seen]
    descriptor, temporary = tempfile.mkstemp(dir=path.parent, prefix=".env.", suffix=".tmp")
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
            handle.write("\n".join(lines) + "\n")
        os.chmod(temporary, 0o600)
        os.replace(temporary, path)
    except BaseException:
        Path(temporary).unlink(missing_ok=True)
        raise


def key_problem(value: Optional[str]) -> Optional[str]:
    """Why a key looks unusable (never echoes it), or None."""
    if not value:
        return "GEMINI_API_KEY is empty: paste your key into ai/.env"
    if not re.fullmatch(r"[\x21-\x7e]{20,256}", value):
        return "GEMINI_API_KEY looks malformed (spaces, quotes or wrong length)"
    return None
