#!/usr/bin/env bash

export LD_LIBRARY_PATH="$(python - <<'PY'
import pathlib
import site

paths = []

for root in site.getsitepackages():
    nvidia = pathlib.Path(root) / "nvidia"

    if nvidia.exists():
        paths.extend(str(p) for p in nvidia.glob("*/lib"))

print(":".join(paths))
PY
)${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"

echo "NVIDIA runtime libraries configured."
