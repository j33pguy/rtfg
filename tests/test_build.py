"""Unit tests for tools/build.py. Run: python3 -m unittest discover -s tests"""
from __future__ import annotations

import contextlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

import build  # noqa: E402

GOOD = """\
id: demo
title: Demo
order: 10
entries:
  - id: one
    cmd: "ls -la"
    say: "List everything, dotfiles too."
    ex:
      - "ls -la /tmp"
    tags: [files]
  - id: two
    cmd: "pwd"
    say: "Where am I."
    tags: [nav]
"""


class ContentCase(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self._tmp.name)
        self.content = self.dir / "content"
        self.content.mkdir()
        self.out = self.dir / "pack.json"

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def write(self, name: str, text: str) -> None:
        (self.content / name).write_text(text, encoding="utf-8")

    def run_build(self, *extra: str) -> tuple[int, str]:
        err = io.StringIO()
        with contextlib.redirect_stderr(err), contextlib.redirect_stdout(io.StringIO()):
            code = build.main(["--content", str(self.content), "--out", str(self.out), *extra])
        return code, err.getvalue()

    def assertFails(self, text: str, needle: str, name: str = "demo.yaml") -> None:
        self.write(name, text)
        code, err = self.run_build()
        self.assertEqual(code, 1, err)
        self.assertIn(needle, err)
        self.assertFalse(self.out.exists(), "must not write a pack when content is invalid")


class TestValid(ContentCase):
    def test_good_content_builds(self) -> None:
        self.write("demo.yaml", GOOD)
        code, err = self.run_build()
        self.assertEqual(code, 0, err)
        pack = json.loads(self.out.read_text())
        self.assertEqual(pack["schema"], 1)
        self.assertRegex(pack["version"], r"^[0-9a-f]{8}$")
        self.assertEqual([e["id"] for e in pack["categories"][0]["entries"]], ["one", "two"])
        self.assertNotIn("ex", pack["categories"][0]["entries"][1])

    def test_version_is_deterministic_and_content_sensitive(self) -> None:
        self.write("demo.yaml", GOOD)
        self.run_build()
        v1 = json.loads(self.out.read_text())["version"]
        self.run_build()
        self.assertEqual(v1, json.loads(self.out.read_text())["version"])
        self.write("demo.yaml", GOOD.replace("Where am I.", "Where am I?"))
        self.run_build()
        self.assertNotEqual(v1, json.loads(self.out.read_text())["version"])

    def test_categories_sorted_by_order(self) -> None:
        self.write("demo.yaml", GOOD)
        self.write("aaa.yaml", GOOD.replace("id: demo", "id: aaa").replace("order: 10", "order: 20"))
        self.run_build()
        self.assertEqual([c["id"] for c in json.loads(self.out.read_text())["categories"]], ["demo", "aaa"])

    def test_documentation_hosts_allowed(self) -> None:
        ok = GOOD.replace('"pwd"', '"ssh admin@192.0.2.10 -p 22"').replace('"Where am I."', '"Log in to host.example.com."')
        self.write("demo.yaml", ok)
        self.assertEqual(self.run_build()[0], 0)


class TestLimits(ContentCase):
    def test_title_max(self) -> None:
        self.assertFails(GOOD.replace("title: Demo", "title: " + "T" * 21), "title is 21 chars")

    def test_cmd_max(self) -> None:
        self.assertFails(GOOD.replace('"pwd"', '"' + "p" * 61 + '"'), "cmd is 61 chars")

    def test_say_max(self) -> None:
        self.assertFails(GOOD.replace('"Where am I."', '"' + "w" * 91 + '"'), "say is 91 chars")

    def test_ex_line_max(self) -> None:
        self.assertFails(GOOD.replace('"ls -la /tmp"', '"' + "x" * 49 + '"'), "ex[0] is 49 chars")

    def test_ex_lines_max(self) -> None:
        many = '"a"\n      - "b"\n      - "c"\n      - "d"'
        self.assertFails(GOOD.replace('"ls -la /tmp"', many), "ex has 4 lines")

    def test_card_limit(self) -> None:
        # With today's field limits the card check cannot trip (max 328 chars); it is a backstop
        # for render changes. Line fit on the 576x288 display is tested in app/test/screens.test.ts.
        self.assertLess(build.CARD_MAX, 400)
        entry = {"cmd": "c" * 60, "say": "s" * 90, "ex": ["e" * 48] * 3}
        self.assertLessEqual(len(build.render_card("t" * 20, 99, 99, entry)), build.CARD_MAX)

    def test_card_too_long_is_rejected(self) -> None:
        old = build.CARD_MAX
        build.CARD_MAX = 20
        try:
            self.assertFails(GOOD, "rendered card is")
        finally:
            build.CARD_MAX = old


class TestAsciiAndIds(ContentCase):
    def test_non_ascii_rejected(self) -> None:
        self.assertFails(GOOD.replace("Where am I.", "Where am I…"), "non-printable-ASCII")

    def test_tab_rejected(self) -> None:
        self.assertFails(GOOD.replace('"pwd"', '"a\\tb"'), "non-printable-ASCII")

    def test_leading_space_rejected(self) -> None:
        self.assertFails(GOOD.replace('"ls -la /tmp"', '"  ls"'), "leading/trailing whitespace")

    def test_bad_entry_id(self) -> None:
        self.assertFails(GOOD.replace("id: two", "id: Two_2"), "must match [a-z0-9-]+")

    def test_duplicate_entry_id(self) -> None:
        self.assertFails(GOOD.replace("id: two", "id: one"), "duplicate id in category")

    def test_category_id_must_match_file(self) -> None:
        self.assertFails(GOOD, "must match the file name", name="other.yaml")

    def test_duplicate_order(self) -> None:
        self.write("aaa.yaml", GOOD.replace("id: demo", "id: aaa"))
        self.assertFails(GOOD, "order values are not unique")

    def test_unknown_and_missing_keys(self) -> None:
        self.assertFails(GOOD.replace("    tags: [nav]", "    tag: [nav]"), "missing keys ['tags']")
        self.assertFails(GOOD.replace("order: 10", "order: 10\ncolor: red"), "unknown keys ['color']")

    def test_id_with_trailing_newline_rejected(self) -> None:
        self.assertFails(GOOD.replace("  - id: two", '  - id: "two\\n"'), "must match [a-z0-9-]+")

    def test_duplicate_yaml_key_rejected(self) -> None:
        self.assertFails(GOOD.replace('    say: "Where am I."', '    say: "Where am I."\n    say: "again"'), "duplicate key 'say'")

    def test_same_entry_id_in_two_categories_is_fine(self) -> None:
        self.write("demo.yaml", GOOD)
        self.write("aaa.yaml", GOOD.replace("id: demo", "id: aaa").replace("order: 10", "order: 20"))
        self.assertEqual(self.run_build()[0], 0)


class TestHosts(ContentCase):
    def test_real_ip_rejected(self) -> None:
        self.assertFails(GOOD.replace('"pwd"', '"ping 8.8.8.8"'), "real-looking IP '8.8.8.8'")

    def test_private_ip_rejected(self) -> None:
        self.assertFails(GOOD.replace('"pwd"', '"ssh 10.0.0.5"'), "real-looking IP")

    def test_real_host_rejected(self) -> None:
        self.assertFails(GOOD.replace('"ls -la /tmp"', '"git clone https://github.com/x/y"'), "real-looking host 'github.com'")

    def test_any_tld_after_scheme_or_at_rejected(self) -> None:
        self.assertFails(GOOD.replace('"pwd"', '"curl https://evil.example.ru/x"'), "real-looking host 'evil.example.ru'")
        self.assertFails(GOOD.replace('"pwd"', '"ssh deploy@prod-db-01"'), "real-looking host 'prod-db-01'")
        self.assertFails(GOOD.replace('"pwd"', '"curl foo.tv"'), "real-looking host 'foo.tv'")

    def test_ipv6_rejected_unless_documentation(self) -> None:
        self.assertFails(GOOD.replace('"pwd"', '"ping -6 2606:4700::1111"'), "real-looking IPv6")
        self.write("demo.yaml", GOOD.replace('"pwd"', '"ping -6 2001:db8::1 ::1"'))
        self.assertEqual(self.run_build()[0], 0)

    def test_placeholders_and_localhost_allowed(self) -> None:
        self.write("demo.yaml", GOOD.replace('"pwd"', '"ssh <user>@<host>; curl http://localhost:8080"'))
        self.assertEqual(self.run_build()[0], 0, self.run_build()[1])

    def test_filenames_are_not_hosts(self) -> None:
        self.write("demo.yaml", GOOD.replace('"pwd"', '"vim nginx.conf notes.txt ./deploy.sh x.app; qa q @a 10@a @@"'))
        self.assertEqual(self.run_build()[0], 0)

    def test_times_are_not_ipv6(self) -> None:
        self.write("demo.yaml", GOOD.replace('"pwd"', '"at 12:30:00 or 1:2:3"'))
        self.assertEqual(self.run_build()[0], 0)


class TestStale(ContentCase):
    def test_check_passes_when_current(self) -> None:
        self.write("demo.yaml", GOOD)
        self.run_build()
        self.assertEqual(self.run_build("--check")[0], 0)

    def test_check_fails_when_stale(self) -> None:
        self.write("demo.yaml", GOOD)
        self.run_build()
        self.write("demo.yaml", GOOD.replace("Where am I.", "Where am I now."))
        code, err = self.run_build("--check")
        self.assertEqual(code, 1)
        self.assertIn("is stale", err)

    def test_check_fails_when_missing(self) -> None:
        self.write("demo.yaml", GOOD)
        self.assertEqual(self.run_build("--check")[0], 1)


class TestRepoContent(unittest.TestCase):
    def test_committed_pack_is_current(self) -> None:
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(build.main(["--check"]), 0)

    def test_seed_categories_present(self) -> None:
        pack = json.loads(build.PACK_PATH.read_text())
        ids = {c["id"] for c in pack["categories"]}
        seed = {"bash", "files", "text", "proc", "net", "ssh", "git", "tmux", "vim", "docker", "sys"}
        self.assertLessEqual(seed, ids)


if __name__ == "__main__":
    unittest.main()
