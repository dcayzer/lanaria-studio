# Ten-image chart check

Runs the chart engine on a fixed set of real test images and scores each chart
(colours, lone stitches, patches of 3 or fewer stitches, near-identical thread
pairs), then draws before/after sheets. Every engine change is compared
against a saved baseline before it goes live.

    ./check.sh <path to chart/index.ts> <output dir>
    python3 compare.py <baseline dir> <new dir> sheet.png

Images are kept outside the repository (they include third-party artwork and
family photos); put them in `images/` with the names in `cases.txt`.
