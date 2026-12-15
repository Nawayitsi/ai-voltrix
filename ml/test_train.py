import csv
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

from train import train


class TrainingTests(unittest.TestCase):
    def make_dataset(self, root, days=21, source="sensor"):
        dataset = Path(root) / "readings.csv"
        start = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0) - timedelta(days=days)
        with dataset.open("w", newline="") as handle:
            writer = csv.writer(handle)
            writer.writerow(["device_uid", "measured_at", "source", "quality", "power_w"])
            for index in range(days * 24 + 1):
                timestamp = start + timedelta(hours=index)
                local_hour = (timestamp.hour + 7) % 24
                power = 350 + (240 if 18 <= local_hour <= 22 else 0) + index % 3
                writer.writerow(["device-001", timestamp.isoformat(), source, "valid", power])
        return dataset

    def test_trains_real_sensor_and_writes_model(self):
        with tempfile.TemporaryDirectory() as root:
            dataset = self.make_dataset(root)
            destination, model = train(dataset, "device-001", Path(root) / "models")
            self.assertTrue(destination.exists())
            self.assertEqual(model["schema_version"], 1)
            self.assertEqual(len(model["hourly_profile_w"]), 24)
            self.assertLessEqual(model["mae_w"], model["constant_baseline_mae_w"])
            self.assertGreaterEqual(model["coverage"], 0.7)

    def test_rejects_simulator(self):
        with tempfile.TemporaryDirectory() as root:
            dataset = self.make_dataset(root, source="simulator")
            with self.assertRaisesRegex(ValueError, "simulator"):
                train(dataset, "device-001", Path(root) / "models")

    def test_rejects_short_history(self):
        with tempfile.TemporaryDirectory() as root:
            dataset = self.make_dataset(root, days=3)
            with self.assertRaisesRegex(ValueError, "insufficient real data"):
                train(dataset, "device-001", Path(root) / "models")


if __name__ == "__main__":
    unittest.main()
