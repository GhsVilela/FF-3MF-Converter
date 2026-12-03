from __future__ import annotations

import json
import os
import shutil
import socket
import subprocess
import tempfile
import time
import unittest
import urllib.request
import zipfile
from pathlib import Path

import helpers


def free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


@unittest.skipUnless(shutil.which("node"), "Node.js is required for the API integration test")
class ApiIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.server_entry = helpers.REPO_ROOT / "apps" / "api" / "dist" / "server.js"
        if not cls.server_entry.is_file():
            raise unittest.SkipTest("Build the workspaces before running the API integration test")
        cls.plugin, _ = helpers.load_plugin()
        cls.temp = tempfile.TemporaryDirectory(prefix="ff3mf-api-test-")
        cls.data_dir = Path(cls.temp.name) / "data"
        cls.log_path = Path(cls.temp.name) / "api.log"
        cls.port = free_port()
        env = {
            **os.environ,
            "PORT": str(cls.port),
            "HOST": "127.0.0.1",
            "DATA_DIR": str(cls.data_dir),
            "WEB_DIR": str(helpers.REPO_ROOT / "apps" / "web" / "dist"),
            "APP_VERSION": "integration",
            "LOG_LEVEL": "error",
            "RATE_LIMIT_MAX": "1000",
            "MAX_UPLOAD_MB": "100",
            "MAX_CONCURRENT_JOBS": "1",
            "CONVERSION_TIMEOUT_SECONDS": "120",
            "JOB_TTL_MINUTES": "10",
        }
        with cls.log_path.open("wb") as log:
            cls.process = subprocess.Popen(
                ["node", str(cls.server_entry)],
                cwd=helpers.REPO_ROOT,
                env=env,
                stdout=log,
                stderr=subprocess.STDOUT,
            )
        cls.base_url = f"http://127.0.0.1:{cls.port}"
        try:
            deadline = time.monotonic() + 30
            while time.monotonic() < deadline:
                if cls.process.poll() is not None:
                    raise AssertionError(cls._log_text())
                try:
                    with urllib.request.urlopen(f"{cls.base_url}/api/health", timeout=1) as response:
                        if response.status == 200:
                            break
                except Exception:
                    time.sleep(0.25)
            else:
                raise AssertionError(f"API did not start:\n{cls._log_text()}")
        except Exception:
            cls.process.terminate()
            cls.process.wait(timeout=5)
            cls.temp.cleanup()
            raise

    @classmethod
    def tearDownClass(cls) -> None:
        if getattr(cls, "process", None) is not None:
            cls.process.terminate()
            try:
                cls.process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                cls.process.kill()
                cls.process.wait(timeout=5)
        cls.temp.cleanup()

    @classmethod
    def _log_text(cls) -> str:
        try:
            return cls.log_path.read_text(encoding="utf-8", errors="replace")
        except OSError:
            return ""

    @classmethod
    def _json_request(cls, method: str, path: str, payload: dict | None = None) -> tuple[int, dict | None]:
        data = json.dumps(payload).encode("utf-8") if payload is not None else None
        request = urllib.request.Request(
            f"{cls.base_url}{path}",
            data=data,
            method=method,
            headers={"Content-Type": "application/json"} if data is not None else {},
        )
        with urllib.request.urlopen(request, timeout=10) as response:
            body = response.read()
            return response.status, json.loads(body) if body else None

    def test_upload_exposes_plate_previews(self) -> None:
        client = self.plugin.ConverterClient(self.base_url, timeout=30)
        upload = client.upload(helpers.MULTI_PREVIEW_FIXTURE, "multi-plate-preview.3mf")
        plates = self.plugin.FF3MFWorkflow._preview_plates(upload)
        self.assertGreaterEqual(len(plates), 2)
        for plate in plates:
            image, mime = client.thumbnail(upload["uploadId"], plate)
            self.assertGreater(len(image), 0, f"plate {plate} returned no image")
            self.assertIn(mime, {"image/png", "image/jpeg"})

    def test_upload_convert_download(self) -> None:
        client = self.plugin.ConverterClient(self.base_url, timeout=30)
        printers = client.printers()
        ad5x = next((printer for printer in printers["printers"] if printer["id"] == "ad5x"), None)
        self.assertIsNotNone(ad5x)
        nozzle = next(
            (item for item in ad5x["nozzles"] if str(item["diameter"]) == "0.4"),
            None,
        )
        self.assertIsNotNone(nozzle)

        upload = client.upload(helpers.FIXTURE_PATH, "four-color.3mf")
        self.assertTrue(upload["uploadId"])
        self.assertIn("analysis", upload)

        job = client.create_conversion(
            upload["uploadId"],
            {
                "printerId": "ad5x",
                "nozzle": "0.4",
                "layout": "center",
                "preserveTemperatures": True,
                "keepAllColors": False,
            },
        )
        job_id = job["id"]
        deadline = time.monotonic() + 120
        status = {}
        while time.monotonic() < deadline:
            status = client.conversion(job_id)
            if status.get("status") in {"completed", "failed"}:
                break
            time.sleep(0.5)
        self.assertEqual(status.get("status"), "completed", status.get("error"))

        with tempfile.TemporaryDirectory() as directory:
            destination = Path(directory) / "converted.3mf"
            client.download(job_id, destination)
            self.assertTrue(destination.is_file())
            self.plugin.inspect_3mf(destination, require_settings=True)
            with zipfile.ZipFile(destination) as archive:
                settings = json.loads(archive.read("Metadata/project_settings.config"))
            self.assertTrue(str(settings.get("printer_settings_id", "")).startswith("Flashforge AD5X"))
            self.assertIn("AD5X", str(settings.get("printer_model", "")))
            self.assertTrue(settings.get("filament_settings_id"))

        client.delete_conversion(job_id)

    def test_custom_gcode_override_is_applied_to_conversion(self) -> None:
        client = self.plugin.ConverterClient(self.base_url, timeout=30)
        start_gcode = "; custom start\nG28"
        end_gcode = "END_PRINT"
        try:
            status, details = self._json_request(
                "PUT",
                "/api/profile-overrides/ad5x/0.4",
                {
                    "overrides": {
                        "machine_start_gcode": start_gcode,
                        "machine_end_gcode": end_gcode,
                    }
                },
            )
            self.assertEqual(status, 200)
            self.assertTrue(details["active"])

            printers = client.printers()
            ad5x = next((printer for printer in printers["printers"] if printer["id"] == "ad5x"), None)
            self.assertIsNotNone(ad5x)
            nozzle = next(
                (item for item in ad5x["nozzles"] if str(item["diameter"]) == "0.4"),
                None,
            )
            self.assertIsNotNone(nozzle)
            self.assertTrue(nozzle["customGcode"]["active"])

            upload = client.upload(helpers.FIXTURE_PATH, "four-color.3mf")
            job = client.create_conversion(
                upload["uploadId"],
                {
                    "printerId": "ad5x",
                    "nozzle": "0.4",
                    "layout": "center",
                    "preserveTemperatures": True,
                    "keepAllColors": False,
                    "useProfileOverrides": True,
                },
            )
            job_id = job["id"]
            deadline = time.monotonic() + 120
            status_body = {}
            while time.monotonic() < deadline:
                status_body = client.conversion(job_id)
                if status_body.get("status") in {"completed", "failed"}:
                    break
                time.sleep(0.5)
            self.assertEqual(status_body.get("status"), "completed", status_body.get("error"))

            with tempfile.TemporaryDirectory() as directory:
                destination = Path(directory) / "converted.3mf"
                client.download(job_id, destination)
                with zipfile.ZipFile(destination) as archive:
                    settings = json.loads(archive.read("Metadata/project_settings.config"))
                self.assertEqual(settings.get("machine_start_gcode"), start_gcode)
                self.assertEqual(settings.get("machine_end_gcode"), end_gcode)
                diff = settings.get("different_settings_to_system", [])
                printer_overrides = str(diff[-1]).split(";") if diff else []
                self.assertIn("machine_start_gcode", printer_overrides)
                self.assertIn("machine_end_gcode", printer_overrides)
                self.assertEqual(
                    status_body.get("report", {}).get("target", {}).get("customGcode", {}).get("active"),
                    True,
                )
            client.delete_conversion(job_id)

            stock_job = client.create_conversion(
                upload["uploadId"],
                {
                    "printerId": "ad5x",
                    "nozzle": "0.4",
                    "layout": "center",
                    "preserveTemperatures": True,
                    "keepAllColors": False,
                    "useProfileOverrides": False,
                },
            )
            stock_job_id = stock_job["id"]
            deadline = time.monotonic() + 120
            stock_status = {}
            while time.monotonic() < deadline:
                stock_status = client.conversion(stock_job_id)
                if stock_status.get("status") in {"completed", "failed"}:
                    break
                time.sleep(0.5)
            self.assertEqual(stock_status.get("status"), "completed", stock_status.get("error"))
            with tempfile.TemporaryDirectory() as directory:
                destination = Path(directory) / "stock.3mf"
                client.download(stock_job_id, destination)
                with zipfile.ZipFile(destination) as archive:
                    settings = json.loads(archive.read("Metadata/project_settings.config"))
                self.assertNotEqual(settings.get("machine_start_gcode"), start_gcode)
                self.assertFalse(
                    stock_status.get("report", {}).get("target", {}).get("customGcode"),
                )
            client.delete_conversion(stock_job_id)
        finally:
            self._json_request("DELETE", "/api/profile-overrides/ad5x/0.4")

    def test_multiple_gcode_profiles_and_selection(self) -> None:
        client = self.plugin.ConverterClient(self.base_url, timeout=30)
        profile_ids: list[str] = []
        try:
            status, first = self._json_request(
                "POST",
                "/api/gcode-profiles/ad5x/0.4",
                {
                    "name": "Integration A",
                    "overrides": {"machine_start_gcode": "; PROFILE A\nG28"},
                },
            )
            self.assertEqual(status, 201)
            profile_ids.append(first["id"])
            status, second = self._json_request(
                "POST",
                "/api/gcode-profiles/ad5x/0.4",
                {
                    "name": "Integration B",
                    "notes": "second profile",
                    "overrides": {
                        "machine_end_gcode": "END_PRINT",
                        "post_process": "C:/Tools/add_md5.py",
                    },
                },
            )
            self.assertEqual(status, 201)
            profile_ids.append(second["id"])

            status, listing = self._json_request("GET", "/api/gcode-profiles/ad5x/0.4")
            self.assertEqual(status, 200)
            self.assertEqual(listing["defaultProfileId"], first["id"])
            self.assertEqual(len(listing["profiles"]), 2)

            status, listing = self._json_request(
                "PUT",
                "/api/gcode-profiles/ad5x/0.4/default",
                {"profileId": second["id"], "revision": listing["revision"]},
            )
            self.assertEqual(status, 200)
            self.assertEqual(listing["defaultProfileId"], second["id"])

            printers = client.printers()
            ad5x = next((printer for printer in printers["printers"] if printer["id"] == "ad5x"), None)
            nozzle = next(
                (item for item in ad5x["nozzles"] if str(item["diameter"]) == "0.4"),
                None,
            )
            self.assertEqual(nozzle["gcodeProfiles"]["defaultProfileId"], second["id"])
            self.assertEqual(len(nozzle["gcodeProfiles"]["profiles"]), 2)

            upload = client.upload(helpers.FIXTURE_PATH, "four-color.3mf")
            job = client.create_conversion(
                upload["uploadId"],
                {
                    "printerId": "ad5x",
                    "nozzle": "0.4",
                    "layout": "center",
                    "preserveTemperatures": True,
                    "keepAllColors": False,
                    "useProfileOverrides": True,
                    "gcodeProfileId": second["id"],
                },
            )
            job_id = job["id"]
            deadline = time.monotonic() + 120
            result = {}
            while time.monotonic() < deadline:
                result = client.conversion(job_id)
                if result.get("status") in {"completed", "failed"}:
                    break
                time.sleep(0.5)
            self.assertEqual(result.get("status"), "completed", result.get("error"))

            with tempfile.TemporaryDirectory() as directory:
                destination = Path(directory) / "selected.3mf"
                client.download(job_id, destination)
                with zipfile.ZipFile(destination) as archive:
                    settings = json.loads(archive.read("Metadata/project_settings.config"))
                self.assertEqual(settings.get("machine_end_gcode"), "END_PRINT")
                self.assertEqual(settings.get("post_process"), "C:/Tools/add_md5.py")
                process_overrides = str(settings.get("different_settings_to_system", [""])[0]).split(";")
                self.assertIn("post_process", process_overrides)
                custom = result.get("report", {}).get("target", {}).get("customGcode", {})
                self.assertEqual(custom.get("profileId"), second["id"])
                self.assertEqual(custom.get("profileName"), "Integration B")
                self.assertIn("post_process", custom.get("fields", []))

            status, duplicate = self._json_request(
                "POST",
                f"/api/gcode-profiles/ad5x/0.4/{first['id']}/duplicate",
                {"name": "Integration A copy"},
            )
            self.assertEqual(status, 201)
            profile_ids.append(duplicate["id"])
            self.assertEqual(duplicate["name"], "Integration A copy")

            client.delete_conversion(job_id)
        finally:
            for profile_id in profile_ids:
                self._json_request("DELETE", f"/api/gcode-profiles/ad5x/0.4/{profile_id}")


if __name__ == "__main__":
    unittest.main()
