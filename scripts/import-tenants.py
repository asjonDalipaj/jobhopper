#!/usr/bin/env python3
"""Derive board TENANTS from the cached JobHive slices: a reviewable candidate
list, never a registry edit.

Every JobHive row carries the posting URL, and the URL shape names the tenant:
`arrow.wd1.myworkdayjobs.com/ec/...` is `arrow|wd1|ec`, `basf.jobs/...` is the
SuccessFactors feed host, `jobs.lever.co/<token>/...` is the Lever slug. That is
the whole point of this script: discovery stops being a probe and becomes an
import.

    .jobhopper/venv/bin/python scripts/import-tenants.py
    .jobhopper/venv/bin/python scripts/import-tenants.py --ats workday,successfactors

Writes `.jobhopper/exports/board-tenants.json` and `.md`. Nothing is added to
`src/sources/companies.ts` — that stays a reviewed, hand-applied step.
"""

from __future__ import annotations

import argparse
import json
import re
import time
from urllib.parse import parse_qs, unquote, urlsplit
from collections import defaultdict
from pathlib import Path

# The importer and the earlier probe cache the same slices in two places.
CACHES = [Path(".jobhopper/tmp/parquet"), Path(".jobhopper/tmp-e2e/parquet")]
OUT_JSON = Path(".jobhopper/exports/board-tenants.json")
OUT_MD = Path(".jobhopper/exports/board-tenants.md")

DEFAULT_ATS = "workday,successfactors,smartrecruiters,greenhouse,lever,ashby"
REGISTRY = Path("src/sources/companies.ts")

# Same role gate the scan uses, loosely: a candidate tenant is only interesting
# if it advertises software roles in one of the target countries.
SOFTWARE = re.compile(
    r"\b(engineer|developer|software|programmer|devops|sre|site reliability|data (scientist|engineer)|"
    r"machine learning|backend|back end|frontend|front end|full.?stack|mobile|android|ios|architect|"
    r"qa|test automation|platform|cloud|security)\b",
    re.I,
)

# Aggregators and staffing shops that appear as "companies" in ATS slices. A
# tenant is a direct employer; these republish postings and would flood the
# board with agency rows (the 2026-11-06 directness lesson).
AGGREGATORS = {
    "jobgether", "jooble", "careerjet", "adzuna", "whatjobs", "talent.com",
    "jobrapido", "neuvoo", "glassdoor", "indeed", "linkedin", "welcometothejungle",
}

# A bare SuccessFactors host served 404 until the legacy `company=` tenant is
# folded back into the token (see tenant_of).

# A Greenhouse/Ashby board served from a custom domain puts a generic path
# segment where the token should be ("job-boards.greenhouse.io/careers/...").
# Those need the careers-URL fingerprint pass, not a registry entry.
GENERIC_SEGMENTS = {"careers", "company", "jobs", "job", "apply", "en", "home", "openings", "embed"}

HELPERS = {"gh": "greenhouse", "lv": "lever", "as": "ashby", "sr": "smartrecruiters",
           "sf": "successfactors", "wd": "workday", "wk": "workable", "tt": "teamtailor",
           "rc": "recruitee"}


def registry_tokens() -> dict[str, set[str]]:
    """Tokens already registered, per ATS, case-folded."""
    src = REGISTRY.read_text()
    found: dict[str, set[str]] = defaultdict(set)
    for match in re.finditer(r"^\s+(\w{2})\('([^']+)',\s*'([^']+)'", src, re.M):
        helper, _name, token = match.groups()
        ats = HELPERS.get(helper)
        if ats:
            found[ats].add(token.lower())
    # `wd('Ciena', 'ciena', 'wd5', 'Careers')` builds tenant|shard|site itself.
    for match in re.finditer(r"^\s+wd\('([^']+)',\s*'([^']+)',\s*'([^']+)',\s*'([^']+)'\)", src, re.M):
        _name, tenant, shard, site = match.groups()
        found["workday"].add(f"{tenant}|{shard}|{site}".lower())
    return found


def tenant_of(ats: str, url: str) -> str | None:
    """Registry token implied by a posting URL, or None when the shape is unknown."""
    if not url or "://" not in url:
        return None
    split = urlsplit(url)
    host = split.netloc.lower()
    rest = f"{split.path}?{split.query}" if split.query else split.path
    parts = [p for p in split.path.split("/") if p]
    # Workday puts a locale before the site: /en-US/abbottcareers/job/...
    if ats == "workday" and len(parts) > 1 and re.fullmatch(r"[a-z]{2}-[A-Z]{2}", parts[0]):
        parts = parts[1:]

    if ats == "workday":
        m = re.match(r"([a-z0-9-]+)\.(wd\d+)\.myworkdayjobs\.com", host)
        return f"{m.group(1)}|{m.group(2)}|{parts[0]}" if m and parts else None
    if ats == "successfactors":
        # Legacy Recruiting Management URLs carry the tenant in `company=`, and the
        # bare host answers 404 without it. The adapter accepts a full career URL.
        if "company=" in rest and re.search(r"successfactors\.(com|eu)$", host):
            query = parse_qs(rest.split("?", 1)[1] if "?" in rest else "")
            tenant = (query.get("company") or [""])[0]
            if tenant:
                return f"https://{host}/career?company={tenant}"
        # `<tenant>.jobs`, `<tenant>.successfactors.eu`, or a custom host.
        return host
    if ats in ("greenhouse", "lever", "ashby", "smartrecruiters", "workable", "teamtailor", "recruitee"):
        return parts[0] if parts else None
    return None


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--ats", default=DEFAULT_ATS)
    parser.add_argument("--countries", default="IT,ES,NL")
    args = parser.parse_args()

    try:
        import duckdb  # type: ignore
    except ImportError:
        print("duckdb missing. Use .jobhopper/venv/bin/python.", flush=True)
        return 2

    con = duckdb.connect()
    countries = [c.strip().upper() for c in args.countries.split(",") if c.strip()]
    placeholders = ",".join(["?"] * len(countries))
    registered = registry_tokens()

    tenants: dict[tuple[str, str], dict] = {}
    per_ats: dict[str, dict] = {}
    for ats in [a.strip() for a in args.ats.split(",") if a.strip()]:
        path = next((c / f"{ats}.parquet" for c in CACHES if (c / f"{ats}.parquet").exists()), None)
        if not path:
            print(f"  {ats}: no cached slice in {', '.join(str(c) for c in CACHES)}", flush=True)
            per_ats[ats] = {"rows": 0, "error": "missing slice"}
            continue
        rows = con.execute(
            f"SELECT company, title, url, country_iso FROM read_parquet(?) "
            f"WHERE upper(country_iso) IN ({placeholders})",
            [str(path), *countries],
        ).fetchall()

        seen_here: set[str] = set()
        software_rows = 0
        unknown_shape = 0
        for company, title, url, _country in rows:
            if not SOFTWARE.search(title or ""):
                continue
            software_rows += 1
            token = tenant_of(ats, url or "")
            if token:
                token = unquote(token)
                bare = token.split("|")[0].lower()
                # Aggregators can hide in a host ("jobs.jobrapido.com"), so match
                # any label, not the whole token.
                labels = set(re.split(r"[.|]", bare))
                if labels & AGGREGATORS or any(bare.endswith("." + a) for a in AGGREGATORS):
                    continue
                if bare in GENERIC_SEGMENTS:
                    continue
            if not token:
                unknown_shape += 1
                continue
            # Case matters in a token: a Workday site id can be
            # `External_Career_Page`, and lowercasing it 404s the board. The
            # registry lookup is case-folded, the emitted token is not.
            key = (ats, token)
            if key in tenants:
                tenants[key]["postings"] += 1
                continue
            is_registered = token.lower() in registered.get(ats, set())
            tenants[key] = {
                "ats": ats,
                "token": token,
                "company": company,
                "postings": 1,
                "registered": is_registered,
            }
            seen_here.add(token)
        per_ats[ats] = {
            "rows": len(rows),
            "software_rows": software_rows,
            "tenants": len(seen_here),
            "unknown_url_shape": unknown_shape,
            "registered": sum(1 for k, v in tenants.items() if k[0] == ats and v["registered"]),
        }
        print(f"  {ats}: {len(rows)} rows, {software_rows} software, {len(seen_here)} tenants", flush=True)

    candidates = sorted(tenants.values(), key=lambda t: (-t["postings"], t["ats"], t["token"]))
    new = [c for c in candidates if not c["registered"]]
    payload = {
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "countries": countries,
        "per_ats": per_ats,
        "total_tenants": len(candidates),
        "new_tenants": len(new),
        "candidates": candidates,
    }
    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    OUT_JSON.write_text(json.dumps(payload, ensure_ascii=False, indent=1))

    lines = [
        "# Board tenant candidates",
        "",
        f"Generated {payload['generated_at']} from the JobHive slices for "
        f"{', '.join(countries)} (software titles only).",
        "",
        "| ATS | rows | software rows | tenants | already registered | new |",
        "|---|---|---|---|---|---|",
    ]
    for ats, stats in per_ats.items():
        if "error" in stats:
            lines.append(f"| {ats} | — | — | — | — | — |")
            continue
        new_count = stats["tenants"] - stats["registered"]
        lines.append(
            f"| {ats} | {stats['rows']} | {stats['software_rows']} | {stats['tenants']} | "
            f"{stats['registered']} | {new_count} |"
        )
    lines += ["", f"**{len(new)} new tenants** (of {len(candidates)} seen).", ""]
    by_ats: dict[str, list[dict]] = defaultdict(list)
    for candidate in new:
        by_ats[candidate["ats"]].append(candidate)
    for ats, items in sorted(by_ats.items()):
        lines += [f"## {ats} ({len(items)} new)", "", "| company | token | postings |", "|---|---|---|"]
        for item in items[:80]:
            lines.append(f"| {item['company']} | `{item['token']}` | {item['postings']} |")
        if len(items) > 80:
            lines.append(f"| … | *{len(items) - 80} more in the JSON* | |")
        lines.append("")
    OUT_MD.write_text("\n".join(lines))

    print(f"\n{len(new)} new tenants of {len(candidates)} seen -> {OUT_JSON} / {OUT_MD}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
