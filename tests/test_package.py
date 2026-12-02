import struct
import unittest
from pathlib import Path

import yaml


ROOT = Path(__file__).resolve().parents[1]


class PackageContract(unittest.TestCase):
    def test_identity_and_files(self):
        package = yaml.safe_load((ROOT / "package.yml").read_text())
        self.assertEqual(package["package"], "cloud.lazycat.app.navidrome")
        self.assertEqual(package["description"], "Navidrome 是一款开源、轻量级的自托管音乐流媒体服务器")
        icon = (ROOT / "icon.png").read_bytes()
        self.assertEqual(icon[:8], b"\x89PNG\r\n\x1a\n")
        self.assertEqual(struct.unpack(">II", icon[16:24]), (512, 512))
        build = yaml.safe_load((ROOT / "lzc-build.yml").read_text())
        self.assertTrue((ROOT / build["contentdir"]).is_dir())

    def test_store_manifest(self):
        manifest = yaml.safe_load((ROOT / "lzc-manifest.yml").read_text())
        app = manifest["application"]
        self.assertEqual(app["subdomain"], "navidrome")
        self.assertTrue(app["multi_instance"])
        self.assertNotIn("oidc_redirect_path", app)
        self.assertEqual(app["public_path"], ["/rest"])
        services = manifest["services"]
        self.assertEqual(set(services), {"navidrome"})
        service = services["navidrome"]
        self.assertTrue(service["image"].startswith("registry.lazycat.cloud/"))
        self.assertIn("/lzcapp/var/navidrome:/data", service["binds"])
        self.assertIn("/lzcapp/run/mnt/home/Music:/music", service["binds"])
        self.assertTrue(all("OIDC" not in x and "PASSWORD" not in x for x in service["environment"]))
