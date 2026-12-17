#!/usr/bin/env python3
"""Train an auditable hourly power baseline from real VOLTRIX sensor readings."""

import argparse
import csv
import hashlib
import json
import math
import os
import re
import statistics
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

TZ = ZoneInfo("Asia/Jakarta")
MIN_DURATION = timedelta(days=14)
MIN_COVERAGE = 0.70


def parse_timestamp(value):
    normalized = value.strip().replace(" ", "T", 1) if " " in value else value.strip()
    normalized = re.sub(r"([+-]\d{2})$", r"\1:00", normalized.replace("Z", "+00:00"))
    parsed = datetime.fromisoformat(normalized)
    if parsed.tzinfo is None:
        raise ValueError("measured_at must include a timezone")
    if parsed.astimezone(timezone.utc) > datetime.now(timezone.utc) + timedelta(minutes=5):
        raise ValueError("dataset contains future readings")
    return parsed.astimezone(timezone.utc)


def parse_time(value):
    return parse_timestamp(value).replace(minute=0, second=0, microsecond=0)


def read_hourly(dataset, device_uid):
    buckets = defaultdict(list)
    selected = 0
    first_reading = None
    last_reading = None
    with open(dataset, newline="", encoding="utf-8") as handle:
        reader = csv.DictReader(handle)
        required = {"device_uid", "measured_at", "source", "quality", "power_w"}
        if not required.issubset(reader.fieldnames or []):
            raise ValueError(f"dataset needs columns: {', '.join(sorted(required))}")
        for row in reader:
            if row["device_uid"] != device_uid:
                continue
            selected += 1
            if row["source"] != "sensor" or row["quality"] != "valid":
                raise ValueError("selected device contains simulator or invalid readings")
            measured_at = parse_timestamp(row["measured_at"])
            hour = measured_at.replace(minute=0, second=0, microsecond=0)
            first_reading = measured_at if first_reading is None else min(first_reading, measured_at)
            last_reading = measured_at if last_reading is None else max(last_reading, measured_at)
            power = float(row["power_w"])
            if not math.isfinite(power) or not 0 <= power <= 30000:
                raise ValueError("power_w must be finite and between 0 and 30000")
            buckets[hour].append(power)
    if not selected:
        raise ValueError("no readings for selected device")
    return sorted((hour, statistics.median(values)) for hour, values in buckets.items()), selected, first_reading, last_reading


def make_profile(points):
    by_hour = defaultdict(list)
    for timestamp, power in points:
        by_hour[timestamp.astimezone(TZ).hour].append(power)
    if any(len(by_hour[hour]) < 3 for hour in range(24)):
        raise ValueError("training data needs at least 3 observations for each local hour")
    return [round(statistics.median(by_hour[hour]), 3) for hour in range(24)]


def train(dataset, device_uid, output_dir):
    points, raw_count, first_reading, last_reading = read_hourly(dataset, device_uid)
    total_hours = int((points[-1][0] - points[0][0]).total_seconds() / 3600) + 1
    coverage = len(points) / total_hours
    if last_reading - first_reading < MIN_DURATION or coverage < MIN_COVERAGE:
        raise ValueError(
            f"insufficient real data: {len(points)}/{total_hours} hourly buckets "
            f"({coverage:.1%}); need at least 14 days and 70% coverage"
        )

    cutoff = points[0][0] + timedelta(hours=int(total_hours * 0.8))
    training = [(t, p) for t, p in points if t < cutoff]
    validation = [(t, p) for t, p in points if t >= cutoff]
    if len(training) < 7 * 24 or len(validation) < 48:
        raise ValueError("chronological training or validation window is too small")

    hourly_profile = make_profile(training)
    constant = statistics.median(power for _, power in training)
    baseline_mae = statistics.mean(abs(power - constant) for _, power in validation)
    hourly_mae = statistics.mean(
        abs(power - hourly_profile[t.astimezone(TZ).hour]) for t, power in validation
    )
    method = "hourly_median_baseline" if hourly_mae <= baseline_mae else "constant_median_baseline"
    profile = hourly_profile if method == "hourly_median_baseline" else [round(constant, 3)] * 24
    errors = [power - profile[t.astimezone(TZ).hour] for t, power in validation]
    mae = statistics.mean(abs(error) for error in errors)
    rmse = math.sqrt(statistics.mean(error * error for error in errors))

    training_residuals = [
        abs(power - profile[t.astimezone(TZ).hour]) for t, power in training
    ]
    median_residual = statistics.median(training_residuals)
    residual_mad = statistics.median(
        abs(value - median_residual) for value in training_residuals
    )
    threshold_w = max(100.0, 3.5 * 1.4826 * residual_mad)
    sorted_abs_errors = sorted(abs(error) for error in errors)
    error_p90 = sorted_abs_errors[math.ceil(0.9 * len(sorted_abs_errors)) - 1]

    digest = hashlib.sha256()
    with open(dataset, "rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    model = {
        "schema_version": 1,
        "method": method,
        "device_uid": device_uid,
        "timezone": "Asia/Jakarta",
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "first_reading_at": first_reading.isoformat(),
        "last_reading_at": last_reading.isoformat(),
        "dataset_sha256": digest.hexdigest(),
        "raw_readings": raw_count,
        "hourly_buckets": len(points),
        "coverage": round(coverage, 4),
        "validation_hours": len(validation),
        "mae_w": round(mae, 3),
        "rmse_w": round(rmse, 3),
        "constant_baseline_mae_w": round(baseline_mae, 3),
        "error_p90_w": round(error_p90, 3),
        "anomaly_threshold_w": round(threshold_w, 3),
        "hourly_profile_w": profile,
    }
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    name = hashlib.sha256(device_uid.encode()).hexdigest() + ".json"
    destination = output_dir / name
    temporary = destination.with_suffix(".tmp")
    temporary.write_text(json.dumps(model, indent=2) + "\n", encoding="utf-8")
    os.replace(temporary, destination)
    return destination, model


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", required=True, help="CSV exported from sensor readings")
    parser.add_argument("--device", required=True, help="device_uid to train")
    parser.add_argument("--output-dir", default="ml/models")
    args = parser.parse_args()
    try:
        destination, model = train(args.dataset, args.device, args.output_dir)
    except (ValueError, OSError) as error:
        parser.exit(1, f"Training refused: {error}\n")
    print(json.dumps({
        "model": str(destination),
        "device_uid": model["device_uid"],
        "coverage": model["coverage"],
        "mae_w": model["mae_w"],
        "baseline_mae_w": model["constant_baseline_mae_w"],
    }))


if __name__ == "__main__":
    main()
