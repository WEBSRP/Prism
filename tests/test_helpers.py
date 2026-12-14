import concurrent.futures
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock
from PIL import Image

ROOT=Path(__file__).resolve().parents[1]
HELPERS=ROOT/"extension/helpers"
sys.path.insert(0,str(HELPERS))
import artwork
import manage
import probe


class Helpers(unittest.TestCase):
    def test_real_local(self):
        data=probe.local()
        self.assertGreater(data["_cpu"][0],0)
        self.assertIn("RAM",data)

    def test_health_response_and_connection_cleanup(self):
        with mock.patch("http.client.HTTPSConnection") as tls:
            tls.return_value.getresponse.return_value.status=503
            self.assertEqual(probe.probe("http","https://example.org/health")["status"],"Unhealthy")
            tls.return_value.close.assert_called_once()

    def test_cloudwatch_keeps_sample_time(self):
        result={"MetricDataResults":[{"Id":"m0","Values":[5.5],"Timestamps":["2026-12-01T05:00:00Z"]}]}
        with mock.patch.object(probe,"command",return_value=json.dumps(result)) as run:
            row=probe.cloud_metrics("ec2","i-0123456789abcdef0")
        self.assertIn("2026-12-01",row["CPU (%)"])
        self.assertIn("get-metric-data",run.call_args.args[0])

    def test_ssh_reads_linux_counters(self):
        sample="cpu 10 0 5 100 2 0 0 0\n7200.1 332.3\nMemAvailable: 250 kB\nMemTotal: 1000 kB\n/dev/test 100 50 50 50% /\n eth0: 10 1 0 0 0 0 0 0 20 1 0 0 0 0 0 0"
        with mock.patch.object(probe,"command",return_value=sample):
            row=probe.ssh_metrics(["ssh","example"])
        self.assertEqual((row["RAM"],row["Disk"],row["Uptime"],row["_bytes"]),("75%","50%","2h",30))

    def test_failed_observation(self):
        row=json.loads(subprocess.check_output([sys.executable,HELPERS/"probe.py","http","file:///etc/passwd"]))
        self.assertEqual(row["status"],"Check failed")
        self.assertIn("checked",row)

    def test_no_shell_injection(self):
        for name in ["-oProxyCommand=x","; evil","x y","name\nsuffix"]:
            with self.assertRaises(ValueError):probe.probe("ssh",name)

    def test_no_credential_urls(self):
        for url in ["https://user:pass@example.org","https://example.org/?token=secret"]:
            with self.assertRaises(ValueError):probe.probe("http",url)

    def test_art_cache(self):
        with tempfile.TemporaryDirectory() as d,mock.patch.dict(os.environ,XDG_CACHE_HOME=d):
            src=Path(d)/"cover.png"
            Image.new("RGB",(640,400),"#dd2233").save(src)
            first=artwork.prepare(src.as_uri(),False)
            self.assertEqual(first,artwork.prepare(src.as_uri(),False))
            self.assertEqual(first["accent"],"#dd2233")
            with Image.open(first["path"]) as img:
                self.assertEqual(img.size,(256,256))
                self.assertEqual(img.getpixel((0,0))[3],0)
            self.assertNotEqual(first["path"],artwork.prepare(src.as_uri(),False,"square")["path"])
            with self.assertRaises(ValueError):artwork.prepare("https://example.org/a.png",False)

    def test_agent_actions_are_redacted_and_atomic(self):
        with tempfile.TemporaryDirectory() as d:
            def publish(n):
                agent,event=[("codex","agent-turn-complete"),("claude","PermissionRequest"),("gemini","AfterAgent")][n%3]
                payload={"session_id":str(n),"type":event,"cwd":"/private/project","prompt":"private text"}
                subprocess.run([sys.executable,HELPERS/"agent-event.py",agent],input=json.dumps(payload),text=True,check=True,capture_output=True,env=dict(os.environ,XDG_STATE_HOME=d))
            with concurrent.futures.ThreadPoolExecutor(6) as pool:list(pool.map(publish,range(36)))
            path=Path(d)/"prism/activity.json"
            raw=path.read_text();rows=json.loads(raw)
            self.assertEqual(len(rows),32)
            self.assertNotIn("private",raw)
            self.assertEqual(path.stat().st_mode&0o777,0o600)
            self.assertTrue(any(r["status"]=="Approval requested" for r in rows))

    def test_dependency_order(self):
        start=manage.plan("ec2","i-0123456789abcdef0","start","database")
        stop=manage.plan("ec2","i-0123456789abcdef0","stop","database")
        self.assertEqual([cmd[0][2] for cmd in start],["start-db-instance","wait","start-instances"])
        self.assertEqual([cmd[0][2] for cmd in stop],["stop-instances","wait","stop-db-instance"])

    def test_failed_dependency_stops_sequence(self):
        with tempfile.TemporaryDirectory() as d,mock.patch.dict(os.environ,XDG_RUNTIME_DIR=d),mock.patch("subprocess.run",side_effect=OSError()) as call:
            with self.assertRaisesRegex(ValueError,"Step 1 of 3"):manage.execute("ec2","i-0123456789abcdef0","start","database")
            self.assertEqual(call.call_count,1)

    def test_explicit_script_only(self):
        with self.assertRaises(ValueError):manage.execute("script","echo shell;date","run")

    def test_probe_process_exits(self):
        output=subprocess.check_output([sys.executable,HELPERS/"probe.py","local",""],timeout=2)
        self.assertEqual(json.loads(output)["status"],"Available")


if __name__=="__main__": unittest.main()
