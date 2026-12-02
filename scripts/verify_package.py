"""Fail the release build when the packaged manifest references missing assets."""
from pathlib import Path

import yaml


root = Path(__file__).resolve().parents[1]
manifest = yaml.safe_load((root / "lzc-manifest.yml").read_text())
asset_prefix = "file:///lzcapp/pkg/content/"
for inject in manifest["application"]["injects"]:
    for action in inject["do"]:
        source = action.get("src", "")
        if source.startswith(asset_prefix):
            asset = root / "content" / source.removeprefix(asset_prefix)
            if not asset.is_file():
                raise SystemExit(f"Missing inject asset: {asset}")
