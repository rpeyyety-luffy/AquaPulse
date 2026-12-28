"""3D view: loads only local files, is display-only, and the bundle has every part it uses."""
import re
import unittest

from helpers import read


def code_only(src):
    """The JavaScript without // comment lines."""
    return "\n".join(l for l in src.splitlines() if not l.strip().startswith("//"))


class Farm3DTests(unittest.TestCase):
    def test_page_has_3d_section_loaded_lazily(self):
        html = read("index.html")
        self.assertIn('id="farm3d"', html)
        for hook in ('class="f3-canvas"', 'class="f3-labels"', 'data-f3="play"', 'data-f3="reset"', 'data-f3="parts"'):
            self.assertIn(hook, html)
        app = read("app.js")
        self.assertIn("import('./farm3d.js')", app)
        self.assertIn("aquapulse:state", app)

    def test_only_local_code_no_cdn(self):
        src = read("farm3d.js")
        imports = re.findall(r"from\s+'([^']+)'", src)
        self.assertEqual(imports, ["./vendor/three-bundle.js"])
        self.assertNotRegex(src, r"https?://")

    def test_display_only_never_calls_server_or_waters(self):
        src = code_only(read("farm3d.js"))
        for bad in ("fetch(", "XMLHttpRequest", "sendBeacon", "api/", "WebSocket"):
            self.assertNotIn(bad, src)

    def test_labels_use_text_not_html_from_server(self):
        src = read("farm3d.js")
        # innerHTML is only used for a fixed template; server text goes through textContent
        for m in re.finditer(r"innerHTML\s*=\s*([^;]+);", src):
            self.assertRegex(m.group(1).strip(), r"^'[^'$`]*'$")
        self.assertIn("textContent = z ? z.name", src)

    def test_bundle_exports_everything_the_scene_imports_and_has_license(self):
        src = read("farm3d.js")
        names = [n.strip() for n in re.search(r"import \{(.*?)\} from", src, re.S).group(1).split(",") if n.strip()]
        bundle = read("vendor/three-bundle.js")
        tail = bundle[bundle.rindex("export{"):]
        for n in names:
            self.assertRegex(tail, r"\bas %s\b|[{,]%s[,}]" % (n, n), "%s missing from vendor bundle" % n)
        self.assertIn("SPDX-License-Identifier: MIT", bundle[:300])
        self.assertIn("MIT License", read("vendor/THREE-LICENSE.txt"))

    def test_works_offline_and_served_locally(self):
        sw = read("sw.js")
        self.assertIn("'farm3d.js'", sw)
        self.assertIn("'vendor/three-bundle.js'", sw)
        self.assertIn('"farm3d.js"', read("tools/local_server.py"))


if __name__ == "__main__":
    unittest.main()
