"""Talking to the studio: outbound HTTPS only, to the one studio this worker was paired with.

The worker never opens a port. It follows no redirects, and it only downloads inputs from its own studio's origin
(the studio hands out signed, expiring links on its own address), so a job cannot point it anywhere else.
"""
from __future__ import annotations

import hashlib
import json
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Optional

TIMEOUT = 40  # seconds: the studio holds a long poll for up to 20 s
MAX_INPUT_BYTES = 200 * 1024 * 1024


class StudioError(Exception):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(f"{status} {code}: {message}")
        self.status = status
        self.code = code


class _NoRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):  # noqa: D401 - urllib's hook
        raise StudioError(code, "redirect_refused", f"the studio answered with a redirect to {newurl}; not followed")


_opener = urllib.request.build_opener(_NoRedirects())


def check_studio_url(url: str) -> str:
    """The studio's origin: https, or http only on this machine (for a studio running locally)."""
    parsed = urllib.parse.urlsplit(url.strip())
    local = parsed.hostname in ("localhost", "127.0.0.1", "::1")
    if parsed.scheme != "https" and not (parsed.scheme == "http" and local):
        raise ValueError("the studio address must start with https:// (http:// only for localhost)")
    if not parsed.hostname:
        raise ValueError("that is not a studio address")
    return f"{parsed.scheme}://{parsed.netloc}"


class Studio:
    def __init__(self, base: str, token: Optional[str] = None):
        self.base = check_studio_url(base)
        self.token = token

    def _request(self, method: str, path: str, body: Optional[bytes] = None, headers: Optional[dict] = None) -> Any:
        req = urllib.request.Request(self.base + path, data=body, method=method, headers=dict(headers or {}))
        if self.token:
            req.add_header("Authorization", f"Bearer {self.token}")
        try:
            with _opener.open(req, timeout=TIMEOUT) as res:
                raw = res.read()
        except urllib.error.HTTPError as err:
            try:
                info = json.loads(err.read() or b"{}").get("error", {})
            except ValueError:
                info = {}
            raise StudioError(err.code, info.get("code", "error"), info.get("message", str(err))) from None
        return json.loads(raw) if raw else None

    def _json(self, method: str, path: str, payload: Any) -> Any:
        return self._request(method, path, json.dumps(payload).encode(), {"content-type": "application/json"})

    def hello(self, code: str, name: str) -> dict:
        """Trades a one-time pairing code for this worker's token."""
        return self._json("POST", "/v1/gpu/hello", {"code": code, "name": name})

    def next(self, tasks: list, wait: int = 20) -> Optional[dict]:
        query = urllib.parse.urlencode({"wait": wait, "tasks": ",".join(tasks)})
        return self._request("POST", f"/v1/gpu/next?{query}").get("job")

    def rotate(self) -> str:
        return self._request("POST", "/v1/gpu/rotate")["token"]

    def put_output(self, job_id: str, name: str, data: bytes) -> dict:
        digest = hashlib.sha256(data).hexdigest()
        path = f"/v1/gpu/jobs/{urllib.parse.quote(job_id)}/out/{urllib.parse.quote(name)}"
        return self._request("PUT", path, data, {"x-sha256": digest, "content-type": "application/octet-stream"})

    def done(self, job_id: str, ok: bool, error: Optional[str] = None) -> dict:
        payload: dict = {"ok": ok}
        if error:
            payload["error"] = error[:500]
        return self._json("POST", f"/v1/gpu/jobs/{urllib.parse.quote(job_id)}/done", payload)

    def download(self, url: str, sha256: str) -> bytes:
        """An input, only from this studio's own origin, checked against the sha256 the job gave."""
        target = urllib.parse.urlsplit(url)
        if f"{target.scheme}://{target.netloc}" != self.base:
            raise StudioError(0, "foreign_input", f"an input is not on this studio ({target.netloc}); refused")
        req = urllib.request.Request(url, method="GET")
        with _opener.open(req, timeout=TIMEOUT) as res:
            data = res.read(MAX_INPUT_BYTES + 1)
        if len(data) > MAX_INPUT_BYTES:
            raise StudioError(0, "input_too_large", "an input is over 200 MB")
        if hashlib.sha256(data).hexdigest() != sha256.lower():
            raise StudioError(0, "sha256_mismatch", "an input does not match its sha256")
        return data
