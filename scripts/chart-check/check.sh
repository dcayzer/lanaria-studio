#!/bin/bash
# usage: check.sh <engine index.ts> <outdir>
cd "$(dirname "$0")"; ENG=$1; OUT=$2; mkdir -p $OUT
D=/home/claude/harness/node_modules/.bin/deno
while read name img mesh w h brand mode input; do
  ENGINE=$ENG IMG=images/$img OUT=$OUT/$name.json MESH=$mesh W=$w H=$h BRAND=$brand MODE=$mode INPUT=$input timeout 400 $D run -A --no-check --import-map=/home/claude/harness/map.json run.ts >/dev/null 2>&1 || echo "FAILED $name"
done < cases.txt
python3 -I metrics.py $OUT/metrics.json $(ls $OUT/*.json | grep -v metrics)
