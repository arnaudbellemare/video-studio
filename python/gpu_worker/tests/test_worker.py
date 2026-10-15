"""The worker against a small fake studio: it talks only to its own studio over https (http only on localhost),
follows no redirects, takes inputs only from its studio and only when their sha256 matches, keeps its pairing
private, and reports every job as done or failed."""
import hashlib
import json
import os
import stat
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer

from slopacc_gpu_worker import config
from slopacc_gpu_worker.client import Studio, StudioError, check_studio_url
from slopacc_gpu_worker.worker import run_job, run_once

SONG = b"RIFF fake song bytes"


class Fake(BaseHTTPRequestHandler):
    calls: list = []
    job: dict = {}

    def log_message(self, *args):  # quiet
        pass

    def _send(self, status, body=b"", headers=None):
        self.send_response(status)
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read(self):
        n = int(self.headers.get("content-length") or 0)
        return self.rfile.read(n) if n else b""

    def do_GET(self):
        Fake.calls.append(("GET", self.path, self.headers))
        if self.path.startswith("/v1/signed/media/song"):
            return self._send(200, SONG)
        if self.path == "/bounce":
            return self._send(302, b"", {"location": "http://169.254.169.254/"})
        self._send(404)

    def do_POST(self):
        body = self._read()
        Fake.calls.append(("POST", self.path, self.headers, body))
        if self.path.startswith("/v1/gpu/next"):
            return self._send(200, json.dumps({"job": Fake.job or None}).encode(), {"content-type": "application/json"})
        if self.path.endswith("/done"):
            return self._send(200, b'{"state":"done"}', {"content-type": "application/json"})
        if self.path == "/v1/gpu/hello":
            return self._send(201, b'{"workerId":"gpw_0123456789abcdef","token":"gpw_0123456789abcdef.secret"}', {"content-type": "application/json"})
        self._send(404)

    def do_PUT(self):
        body = self._read()
        Fake.calls.append(("PUT", self.path, self.headers, body))
        self._send(201, b'{"stored":"words.json"}', {"content-type": "application/json"})


class WorkerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = HTTPServer(("127.0.0.1", 0), Fake)
        cls.base = f"http://127.0.0.1:{cls.server.server_port}"
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()

    def setUp(self):
        Fake.calls = []
        self.studio = Studio(self.base, "gpw_0123456789abcdef.secret")
        Fake.job = {"id": "gpj_1", "task": "whisper_words", "outputs": ["words.json"], "params": {},
                    "inputs": [{"name": "song.wav", "url": f"{self.base}/v1/signed/media/song?sig=x", "sha256": hashlib.sha256(SONG).hexdigest()}]}

    def test_only_https_studios_or_this_machine(self):
        self.assertEqual(check_studio_url("https://studio.example.com/x"), "https://studio.example.com")
        self.assertEqual(check_studio_url("http://127.0.0.1:8080"), "http://127.0.0.1:8080")
        with self.assertRaises(ValueError):
            check_studio_url("http://studio.example.com")

    def test_a_job_runs_and_its_output_goes_back_with_its_sha256(self):
        seen = {}

        def handler(inputs, params):
            with open(inputs["song.wav"], "rb") as f:
                seen["song"] = f.read()
            return {"words.json": b'[{"word":"hey","start":0.1,"end":0.4}]'}

        self.assertTrue(run_once(self.studio, {"whisper_words": handler}, wait=0))
        self.assertEqual(seen["song"], SONG)
        nxt = [c for c in Fake.calls if c[0] == "POST" and c[1].startswith("/v1/gpu/next")][0]
        self.assertIn("tasks=whisper_words", nxt[1], "it asks only for what it can do")
        put = [c for c in Fake.calls if c[0] == "PUT"][0]
        self.assertEqual(put[1], "/v1/gpu/jobs/gpj_1/out/words.json")
        self.assertEqual(put[2]["x-sha256"], hashlib.sha256(put[3]).hexdigest())
        self.assertEqual(json.loads([c for c in Fake.calls if c[1].endswith("/done")][0][3]), {"ok": True})
        self.assertEqual(put[2]["Authorization"], "Bearer gpw_0123456789abcdef.secret")

    def test_a_failing_job_is_reported_failed(self):
        def broken(inputs, params):
            raise RuntimeError("no GPU memory")

        self.assertFalse(run_job(self.studio, Fake.job, {"whisper_words": broken}))
        done = json.loads([c for c in Fake.calls if c[1].endswith("/done")][0][3])
        self.assertEqual(done["ok"], False)
        self.assertIn("no GPU memory", done["error"])

    def test_inputs_come_only_from_this_studio_and_must_match(self):
        with self.assertRaises(StudioError):
            self.studio.download("https://elsewhere.example/song.wav", hashlib.sha256(SONG).hexdigest())
        with self.assertRaises(StudioError):
            self.studio.download(f"{self.base}/v1/signed/media/song", "0" * 64)
        foreign = dict(Fake.job, inputs=[{"name": "song.wav", "url": "https://elsewhere.example/a", "sha256": "0" * 64}])
        self.assertFalse(run_job(self.studio, foreign, {"whisper_words": lambda i, p: {"words.json": b"[]"}}))
        self.assertFalse(any(c[0] == "PUT" for c in Fake.calls), "nothing uploaded for a refused job")

    def test_no_redirect_is_followed(self):
        with self.assertRaises(StudioError) as caught:
            self.studio.download(f"{self.base}/bounce", "0" * 64)
        self.assertEqual(caught.exception.code, "redirect_refused")

    def test_the_pairing_is_kept_private(self):
        with tempfile.TemporaryDirectory() as home:
            os.environ["SLOPACC_GPU_WORKER_HOME"] = home
            try:
                path = config.save({"studio": self.base, "worker_id": "gpw_x", "token": "secret"})
                self.assertEqual(stat.S_IMODE(os.stat(path).st_mode), 0o600)
                self.assertEqual(config.load()["token"], "secret")
                self.assertTrue(config.forget())
                self.assertIsNone(config.load())
            finally:
                del os.environ["SLOPACC_GPU_WORKER_HOME"]


if __name__ == "__main__":
    unittest.main()
