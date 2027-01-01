"""Deterministic relevance pre-filter: decides which parsed blocks are worth sending to the model. No LLM.

A block is kept when it matches the topic: a mode keyword (multilingual, accent- and case-insensitive), or a
unit together with an air/cabin-class term (a bare "passager.km" is also a train unit), or any number on a row
of a sheet whose name matches the topic. Rows about the excluded sub-topic (air freight) are dropped. Everything else is dropped with a named reason, counted per
sheet/page so the stage log can show why."""
from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field

from evidence.normalize import Block

# Air-travel emission factors, FR + EN. Mode terms are enough alone.
DEFAULT_TOPIC_KEYWORDS: tuple[str, ...] = (
    "flight", "flights", "avion", "avions", "aerien", "aerienne", "aviation", "airline", "aircraft", "aeronef",
    "haul", "court-courrier", "moyen-courrier", "long-courrier", "radiative forcing", "forcage radiatif",
)
# A unit alone is not air (trains also use passenger.km); it counts with an air/cabin term.
UNIT_KEYWORDS: tuple[str, ...] = ("passenger.km", "passager.km", "passenger km", "passager km", "pkm", "p.km")
AIR_CABIN_KEYWORDS: tuple[str, ...] = ("air", "economy", "business class", "first class", "premium economy",
                                       "classe affaires", "premiere classe", "classe economique")
# Air FREIGHT is a different topic: a row that is about cargo/tonne.km is dropped even if it says "avion".
EXCLUDE_KEYWORDS: tuple[str, ...] = ("cargo", "fret", "freight", "freighting", "marchandises", "tonne.km", "t.km", "tkm")


def fold(text: str) -> str:
    """Lower-case and strip accents: "Aérien" -> "aerien"."""
    return "".join(c for c in unicodedata.normalize("NFKD", text.casefold()) if not unicodedata.combining(c))


def _pattern(terms) -> re.Pattern[str]:
    # Terms match whole words ("air" does not match "repair" or "chair").
    alts = "|".join(re.escape(fold(t)) for t in sorted(set(terms), key=len, reverse=True))
    return re.compile(rf"(?<![a-z0-9])(?:{alts})(?![a-z0-9])") if alts else re.compile(r"(?!x)x")


@dataclass
class Topic:
    name: str = "air-travel"
    strong: tuple[str, ...] = DEFAULT_TOPIC_KEYWORDS
    units: tuple[str, ...] = UNIT_KEYWORDS
    context: tuple[str, ...] = AIR_CABIN_KEYWORDS
    exclude: tuple[str, ...] = EXCLUDE_KEYWORDS

    @classmethod
    def from_settings(cls, settings: dict | None) -> "Topic":
        """`topic_keywords` (run settings) replaces all default lists: each keyword then matches alone."""
        kw = [k.strip() for k in (settings or {}).get("topic_keywords") or [] if isinstance(k, str) and k.strip()]
        return cls(name="custom" if kw else "air-travel", strong=tuple(kw) if kw else DEFAULT_TOPIC_KEYWORDS,
                   units=() if kw else UNIT_KEYWORDS, context=() if kw else AIR_CABIN_KEYWORDS,
                   exclude=() if kw else EXCLUDE_KEYWORDS)


@dataclass
class Selection:
    kept: list[int]                                   # block indices to send, in document order
    stats: dict = field(default_factory=dict)         # { total, kept, dropped, by_sheet, by_rule }


def _place(b: Block) -> str:
    r = b.ref
    return r.get("sheet") or (f"page {r['page']}" if "page" in r else "document")


def select_blocks(blocks: list[Block], topic: Topic | None = None) -> Selection:
    topic = topic or Topic()
    strong, units, ctx = _pattern(topic.strong), _pattern(topic.units), _pattern(topic.context)
    excl = _pattern(topic.exclude)
    sheet_topic: dict[str, bool] = {}
    kept: list[int] = []
    by_sheet: dict[str, dict[str, int]] = {}
    by_rule: dict[str, int] = {}

    def count(place: str, verdict: str, rule: str) -> None:
        by_sheet.setdefault(place, {"kept": 0, "dropped": 0})[verdict] += 1
        by_rule[f"{verdict}:{rule}"] = by_rule.get(f"{verdict}:{rule}", 0) + 1

    for i, b in enumerate(blocks):
        place, text = _place(b), fold(b.text)
        if place not in sheet_topic:
            name = fold(place)
            sheet_topic[place] = bool(strong.search(name) or ctx.search(name))
        hit = strong.search(text)
        if (x := excl.search(text)) and (hit or units.search(text)):
            count(place, "dropped", f"excluded:{x.group(0)}")
        elif hit:
            kept.append(i); count(place, "kept", f"keyword:{hit.group(0)}")
        elif (u := units.search(text)) and ctx.search(text):
            kept.append(i); count(place, "kept", f"unit+air-term:{u.group(0)}")
        elif sheet_topic[place] and re.search(r"\d", text):
            kept.append(i); count(place, "kept", "topic-sheet-numeric")
        else:
            count(place, "dropped", "no-topic-match")
    return Selection(kept, {"total": len(blocks), "kept": len(kept), "dropped": len(blocks) - len(kept),
                            "by_sheet": by_sheet, "by_rule": dict(sorted(by_rule.items(), key=lambda kv: -kv[1]))})
