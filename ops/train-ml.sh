#!/bin/sh
set -eu

cd "$(dirname "$0")/.."
device_uid=${1:-voltrix-esp32s3-001}
sh ops/export-ml-dataset.sh
python3 ml/train.py --dataset ml/data/real-readings.csv --device "$device_uid"
