#!/usr/bin/env python3
"""Validate content/*.yaml and write dist/pack.json.

Usage:
  python3 tools/build.py            validate and write dist/pack.json
  python3 tools/build.py --check    validate; exit 1 if dist/pack.json is stale

Stdlib + PyYAML only. Fails loudly: every problem is listed, then exit 1.
"""
from __future__ import annotations

import argparse
import hashlib
import ipaddress
import json
import re
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
CONTENT_DIR = ROOT / "content"
PACK_PATH = ROOT / "dist" / "pack.json"

SCHEMA = 1
TITLE_MAX = 20
CMD_MAX = 60
SAY_MAX = 90
EX_LINES_MAX = 3
EX_LINE_MAX = 48
CARD_MAX = 399  # rendered card must be < 400 chars
ENTRIES_MAX = 99  # keeps the "n/N" header short
CATEGORIES_MAX = 20  # one Home list row each
ID_RE = re.compile(r"[a-z0-9-]+")  # used with fullmatch
TAG_RE = re.compile(r"[a-z0-9-]+")

CATEGORY_KEYS = {"id", "title", "order", "entries"}
ENTRY_KEYS = {"id", "cmd", "say", "ex", "tags"}
ENTRY_REQUIRED = {"id", "cmd", "say", "tags"}

# Hosts: only documentation names/ranges may appear (RFC 2606 / RFC 5737).
IPV4_RE = re.compile(r"(?<![\d.])(\d{1,3}(?:\.\d{1,3}){3})(?![\d.])")
HOST_RE = re.compile(
    r"(?<![\w.-])((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+"
    r"(?:com|net|org|io|dev|co|us|uk|de|fr|ru|cn|jp|tv|edu|gov|ai|xyz|cloud|local|lan|internal|corp|home))(?![\w-])",
    re.IGNORECASE,
)
# Whatever follows "scheme://" or "user@" is a host, whatever its TLD. (vim "@a" / "10@a" is not.)
URL_HOST_RE = re.compile(r"(?:://|(?<![\w.<>-])[A-Za-z_<][\w.<>-]*@)\[?([A-Za-z0-9.:-]+)")
IPV6_RE = re.compile(r"(?<![\w:])((?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4})(?![\w:])", re.IGNORECASE)
PLACEHOLDER_HOSTS = {"localhost"}
ALLOWED_HOST_SUFFIXES = ("example.com", "example.net", "example.org")
DOC_NETS = [ipaddress.ip_network(n) for n in ("192.0.2.0/24", "198.51.100.0/24", "203.0.113.0/24", "2001:db8::/32")]
ALLOWED_IPS = {"127.0.0.1", "0.0.0.0", "255.255.255.0", "255.255.255.255"}


class ContentError(Exception):
    pass


class UniqueKeyLoader(yaml.SafeLoader):
    """SafeLoader that rejects duplicate mapping keys (PyYAML keeps the last one silently)."""


def _unique_mapping(loader: UniqueKeyLoader, node: yaml.MappingNode, deep: bool = False) -> dict:
    seen = set()
    for key_node, _ in node.value:
        key = loader.construct_object(key_node, deep=deep)
        if key in seen:
            raise yaml.constructor.ConstructorError(None, None, f"duplicate key {key!r}", key_node.start_mark)
        seen.add(key)
    return loader.construct_mapping(node, deep=deep)


UniqueKeyLoader.add_constructor(yaml.resolver.BaseResolver.DEFAULT_MAPPING_TAG, _unique_mapping)


def render_card(cat_title: str, n: int, total: int, entry: dict) -> str:
    """The card text as the app shows it. Keep in sync with app/src/card.ts."""
    lines = [f"{cat_title}  {n}/{total}", "", entry["cmd"], entry["say"]]
    ex = entry.get("ex") or []
    if ex:
        lines.append("")
        lines.extend(ex)
    return "\n".join(lines)


def is_printable_ascii(s: str) -> bool:
    return all(0x20 <= ord(c) <= 0x7E for c in s)


def host_problems(text: str) -> list[str]:
    problems = []
    for ip in IPV4_RE.findall(text):
        try:
            addr = ipaddress.ip_address(ip)
        except ValueError:
            continue  # not an address (e.g. a version number like 1.2.3.400)
        if ip in ALLOWED_IPS or addr.is_loopback or any(addr in n for n in DOC_NETS):
            continue
        problems.append(f"real-looking IP {ip!r} (use 192.0.2.x)")
    for ip in IPV6_RE.findall(text):
        try:
            addr = ipaddress.ip_address(ip)
        except ValueError:
            continue  # e.g. a time like 12:30:00
        if addr.is_loopback or addr.is_unspecified or any(addr in n for n in DOC_NETS):
            continue
        problems.append(f"real-looking IPv6 {ip!r} (use 2001:db8::/32)")
    hosts = set(HOST_RE.findall(text))
    for h in URL_HOST_RE.findall(text):
        h = h.rstrip(".:").split(":")[0] if h.count(":") <= 1 else ""  # host[:port]; IPv6 handled above
        if h and not IPV4_RE.fullmatch(h):
            hosts.add(h)
    for host in sorted(hosts):
        h = host.lower()
        if h in PLACEHOLDER_HOSTS or h in ALLOWED_HOST_SUFFIXES or h.endswith(tuple("." + s for s in ALLOWED_HOST_SUFFIXES)):
            continue
        problems.append(f"real-looking host {host!r} (use example.com)")
    return problems


def check_text(where: str, field: str, value, limit: int, errors: list[str]) -> None:
    if not isinstance(value, str) or not value.strip():
        errors.append(f"{where}: {field} must be a non-empty string")
        return
    if not is_printable_ascii(value):
        bad = sorted({c for c in value if not 0x20 <= ord(c) <= 0x7E})
        errors.append(f"{where}: {field} has non-printable-ASCII chars {bad!r}")
    if len(value) > limit:
        errors.append(f"{where}: {field} is {len(value)} chars (max {limit})")
    if value != value.strip():
        errors.append(f"{where}: {field} has leading/trailing whitespace (G2 drops leading spaces)")
    for p in host_problems(value):
        errors.append(f"{where}: {field} {p}")


def validate_entry(where: str, entry, errors: list[str]) -> None:
    if not isinstance(entry, dict):
        errors.append(f"{where}: entry must be a mapping")
        return
    missing = ENTRY_REQUIRED - entry.keys()
    extra = entry.keys() - ENTRY_KEYS
    if missing:
        errors.append(f"{where}: missing keys {sorted(missing)}")
    if extra:
        errors.append(f"{where}: unknown keys {sorted(extra)}")
    eid = entry.get("id")
    if not isinstance(eid, str) or not ID_RE.fullmatch(eid):
        errors.append(f"{where}: id {eid!r} must match [a-z0-9-]+")
    check_text(where, "cmd", entry.get("cmd"), CMD_MAX, errors)
    check_text(where, "say", entry.get("say"), SAY_MAX, errors)
    if "ex" in entry:
        ex = entry["ex"]
        if not isinstance(ex, list) or not ex:
            errors.append(f"{where}: ex must be a non-empty list of lines (or omitted)")
        else:
            if len(ex) > EX_LINES_MAX:
                errors.append(f"{where}: ex has {len(ex)} lines (max {EX_LINES_MAX})")
            for i, line in enumerate(ex):
                check_text(where, f"ex[{i}]", line, EX_LINE_MAX, errors)
    tags = entry.get("tags")
    if not isinstance(tags, list) or not tags or not all(isinstance(t, str) and TAG_RE.fullmatch(t) for t in tags):
        errors.append(f"{where}: tags must be a non-empty list of [a-z0-9-]+ strings")


def validate_category(path_name: str, data, errors: list[str]) -> None:
    where = path_name
    if not isinstance(data, dict):
        errors.append(f"{where}: top level must be a mapping")
        return
    missing = CATEGORY_KEYS - data.keys()
    extra = data.keys() - CATEGORY_KEYS
    if missing:
        errors.append(f"{where}: missing keys {sorted(missing)}")
    if extra:
        errors.append(f"{where}: unknown keys {sorted(extra)}")
    cid = data.get("id")
    if not isinstance(cid, str) or not ID_RE.fullmatch(cid):
        errors.append(f"{where}: id {cid!r} must match [a-z0-9-]+")
    elif Path(path_name).stem != cid:
        errors.append(f"{where}: id {cid!r} must match the file name")
    check_text(where, "title", data.get("title"), TITLE_MAX, errors)
    order = data.get("order")
    if not isinstance(order, int) or isinstance(order, bool):
        errors.append(f"{where}: order must be an integer")
    entries = data.get("entries")
    if not isinstance(entries, list) or not entries:
        errors.append(f"{where}: entries must be a non-empty list")
        return
    if len(entries) > ENTRIES_MAX:
        errors.append(f"{where}: {len(entries)} entries (max {ENTRIES_MAX})")
    seen: set[str] = set()
    for i, entry in enumerate(entries):
        ewhere = f"{where} entry[{i}]"
        if isinstance(entry, dict) and isinstance(entry.get("id"), str):
            ewhere = f"{where} {entry['id']}"
            if entry["id"] in seen:
                errors.append(f"{ewhere}: duplicate id in category")
            seen.add(entry["id"])
        validate_entry(ewhere, entry, errors)
    title = data.get("title") if isinstance(data.get("title"), str) else ""
    for n, entry in enumerate(entries, 1):
        if not isinstance(entry, dict) or not all(isinstance(entry.get(k), str) for k in ("cmd", "say")):
            continue
        card = render_card(title, n, len(entries), entry)
        if len(card) > CARD_MAX:
            errors.append(f"{where} {entry.get('id')}: rendered card is {len(card)} chars (max {CARD_MAX})")


def load_categories(content_dir: Path) -> list[dict]:
    files = sorted(content_dir.glob("*.yaml"))
    if not files:
        raise ContentError(f"no content/*.yaml files in {content_dir}")
    errors: list[str] = []
    categories = []
    for f in files:
        try:
            data = yaml.load(f.read_text(encoding="utf-8"), Loader=UniqueKeyLoader)  # noqa: S506 - safe loader subclass
        except (yaml.YAMLError, UnicodeDecodeError) as e:
            errors.append(f"{f.name}: cannot parse: {e}")
            continue
        validate_category(f.name, data, errors)
        categories.append(data)
    if not errors:
        ids = [c["id"] for c in categories]
        orders = [c["order"] for c in categories]
        if len(set(ids)) != len(ids):
            errors.append("category ids are not unique")
        if len(set(orders)) != len(orders):
            errors.append("category order values are not unique")
        if len(categories) > CATEGORIES_MAX:
            errors.append(f"{len(categories)} categories (max {CATEGORIES_MAX})")
    if errors:
        raise ContentError("\n".join(errors))
    return sorted(categories, key=lambda c: c["order"])


def build_pack(categories: list[dict]) -> dict:
    cats = []
    for c in categories:
        entries = []
        for e in c["entries"]:
            out = {"id": e["id"], "cmd": e["cmd"], "say": e["say"]}
            if e.get("ex"):
                out["ex"] = list(e["ex"])
            out["tags"] = list(e["tags"])
            entries.append(out)
        cats.append({"id": c["id"], "title": c["title"], "order": c["order"], "entries": entries})
    body = json.dumps(cats, sort_keys=True, separators=(",", ":")).encode()
    version = hashlib.sha256(body).hexdigest()[:8]
    return {"schema": SCHEMA, "version": version, "categories": cats}


def serialize(pack: dict) -> str:
    return json.dumps(pack, indent=1, ensure_ascii=True) + "\n"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--check", action="store_true", help="fail if dist/pack.json is stale")
    ap.add_argument("--content", type=Path, default=CONTENT_DIR)
    ap.add_argument("--out", type=Path, default=PACK_PATH)
    args = ap.parse_args(argv)
    try:
        pack = build_pack(load_categories(args.content))
    except ContentError as e:
        print(f"content invalid:\n{e}", file=sys.stderr)
        return 1
    text = serialize(pack)
    n = sum(len(c["entries"]) for c in pack["categories"])
    if args.check:
        current = args.out.read_text(encoding="utf-8") if args.out.exists() else ""
        if current != text:
            print(f"{args.out} is stale: run python3 tools/build.py and commit it", file=sys.stderr)
            return 1
        print(f"ok: {len(pack['categories'])} categories, {n} entries, pack {pack['version']} is current")
        return 0
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(text, encoding="utf-8")
    print(f"wrote {args.out.relative_to(ROOT) if args.out.is_relative_to(ROOT) else args.out}: "
          f"{len(pack['categories'])} categories, {n} entries, pack {pack['version']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
