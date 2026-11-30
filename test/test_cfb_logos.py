"""py/cfb_logos.py: run with python3 -m unittest discover -s test -p 'test_*.py'"""
import base64, json, os, sys, tempfile, unittest, urllib.error

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "py"))
import cfb_logos as L  # noqa: E402

PNG = lambda tag: b"\x89PNG\r\n\x1a\n" + tag.encode()
B64 = lambda tag: base64.b64encode(PNG(tag)).decode()


def http_error(url, code):
    return urllib.error.HTTPError(url, code, "x", {}, None)


class Urls(unittest.TestCase):
    def test_team_and_conference_urls_light_and_dark(self):
        self.assertEqual(L.espn_url("254"), "https://a.espncdn.com/combiner/i?img=/i/teamlogos/ncaa/500/254.png&w=120&h=120")
        self.assertEqual(L.espn_url(4, dark=True, kind="ncaa_conf", size=80), "https://a.espncdn.com/combiner/i?img=/i/teamlogos/ncaa_conf/500-dark/4.png&w=80&h=80")
        self.assertEqual((L.team_key("254", True), L.conf_key(4)), ("team/254/dark", "conf/4"))


class Ensure(unittest.TestCase):
    def test_kept_when_the_url_is_the_same_fetched_when_new_or_changed(self):
        bundle = {"team/1": {"url": "u1", "png": B64("one")}, "team/2": {"url": "old", "png": B64("two")}, "team/9": {"url": "u9", "png": B64("gone")}}
        asked = []

        def get(url):
            asked.append(url)
            return PNG(url)
        out, rep = L.ensure(bundle, {"team/1": "u1", "team/2": "u2", "team/3": "u3"}, get)
        self.assertEqual(sorted(asked), ["u2", "u3"])
        self.assertEqual(set(out), {"team/1", "team/2", "team/3"}, "a team no longer wanted is dropped")
        self.assertEqual(out["team/1"]["png"], B64("one"))
        self.assertEqual(sorted(rep["fetched"]), ["team/2", "team/3"])

    def test_a_404_is_no_logo_and_not_asked_again_a_failure_is_asked_again(self):
        def get(url):
            raise http_error(url, 404 if url == "none" else 503)
        out, rep = L.ensure({}, {"a": "none", "b": "down"}, get)
        self.assertEqual(out, {"a": {"url": "none", "png": None}})
        self.assertEqual((rep["none"], rep["failed"]), (["a"], ["b"]))
        _, rep2 = L.ensure(out, {"a": "none"}, lambda u: self.fail("asked again"))
        self.assertEqual(rep2["fetched"] + rep2["failed"], [])

    def test_anything_but_a_png_is_a_failure(self):
        out, rep = L.ensure({}, {"a": "html"}, lambda u: b"<html>blocked</html>")
        self.assertEqual((out, rep["failed"]), ({}, ["a"]))


class BundleAndFiles(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = self.tmp.name

    def tearDown(self):
        self.tmp.cleanup()

    def test_files_named_by_content_and_the_bundle_round_trips(self):
        bundle = {"team/1": {"url": "u1", "png": B64("one")}, "team/1/dark": {"url": "u1d", "png": B64("one")}, "team/2/dark": {"url": "u2d", "png": None}}
        paths = L.write(bundle, self.root)
        self.assertEqual(paths["team/1"], paths["team/1/dark"], "the same image is one file")
        self.assertIsNone(paths["team/2/dark"])
        self.assertRegex(paths["team/1"], r"^logos/[0-9a-f]{16}\.png$")
        with open(os.path.join(self.root, paths["team/1"]), "rb") as f:
            self.assertEqual(f.read(), PNG("one"))
        self.assertEqual(L.load_bundle(os.path.join(self.root, L.BUNDLE)), bundle)

    def test_nothing_published_yet_is_empty_other_failures_raise(self):
        self.assertEqual(L.load_bundle("https://site.example/logos/all.json", lambda u: (_ for _ in ()).throw(http_error(u, 404))), {})
        with self.assertRaises(urllib.error.HTTPError):
            L.load_bundle("https://site.example/logos/all.json", lambda u: (_ for _ in ()).throw(http_error(u, 500)))
        self.assertEqual(L.load_bundle(os.path.join(self.root, "nope.json")), {})

    def test_a_bundle_entry_that_isnt_a_png_or_doesnt_match_its_name_is_dropped(self):
        good = PNG("ok")
        h = L._name(good)
        p = os.path.join(self.root, "b.json")
        with open(p, "w") as f:
            json.dump({"keys": {"a": {"url": "u", "png": "aaaaaaaaaaaaaaaa"}, "b": {"url": "u", "png": "bbbbbbbbbbbbbbbb"}, "c": "junk", "d": {"url": "u", "png": h}, "e": {"url": "u", "png": None}},
                       "pngs": {"aaaaaaaaaaaaaaaa": base64.b64encode(b"<svg onload=x>").decode(), "bbbbbbbbbbbbbbbb": base64.b64encode(good).decode(), h: base64.b64encode(good).decode()}}, f)
        self.assertEqual(set(L.load_bundle(p)), {"d", "e"})

    def test_the_same_image_is_stored_once_in_the_bundle(self):
        L.write({"team/1": {"url": "u1", "png": B64("same")}, "team/1/dark": {"url": "u1d", "png": B64("same")}}, self.root)
        with open(os.path.join(self.root, L.BUNDLE)) as f:
            self.assertEqual(len(json.load(f)["pngs"]), 1)


class Version(unittest.TestCase):
    def test_matches_package_json(self):
        with open(os.path.join(os.path.dirname(__file__), "..", "package.json")) as f:
            self.assertEqual(L.VERSION, json.load(f)["version"], "bump py/cfb_logos.py with package.json and cfb-ui.js")


if __name__ == "__main__":
    unittest.main()
