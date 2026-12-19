"""Split the profile into sections and rank them with BM25."""

from __future__ import annotations

import math
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Sequence, Tuple

ROOT = Path(__file__).resolve().parent.parent
PROFILE_PATH = ROOT / "data" / "profile.md"

STOP = {
    "a", "an", "the", "and", "or", "to", "of", "in", "on", "for", "with", "is",
    "are", "was", "were", "be", "i", "me", "my", "you", "your", "about", "tell",
    "please", "can", "what", "who", "how", "do", "does", "did", "am",
}

EXPANSIONS = {
    "job": ["remote", "role", "availability"],
    "hire": ["remote", "freelance", "availability"],
    "available": ["availability", "remote", "freelance"],
    "availability": ["remote", "freelance", "days"],
    "contact": ["phone", "email", "linkedin"],
    "reach": ["phone", "email", "contact"],
    "skill": ["skills", "python", "fastapi"],
    "skills": ["python", "fastapi", "rag", "voice"],
    "voice": ["twilio", "deepgram", "call"],
    "call": ["voice", "twilio", "phone"],
    "rag": ["retrieval", "faiss", "pinecone"],
    "project": ["projects", "github"],
    "projects": ["github", "portfolio"],
    "work": ["experience", "stulink"],
    "experience": ["stulink", "perimattic"],
    "studies": ["education", "university", "btech", "degree"],
    "study": ["education", "university", "btech"],
    "studied": ["education", "university"],
}


def tokenize(text: str) -> List[str]:
    words = re.findall(r"[a-z0-9+#.]+", text.lower())
    return [word for word in words if word not in STOP and len(word) > 1]


def expand(tokens: Sequence[str]) -> List[str]:
    out = list(tokens)
    for token in tokens:
        for extra in EXPANSIONS.get(token, []):
            if extra not in out:
                out.append(extra)
    return out


@dataclass
class Section:
    id: str
    title: str
    text: str


def load_profile(path: Path = PROFILE_PATH) -> str:
    return path.read_text(encoding="utf-8")


def split_sections(document: str) -> List[Section]:
    matches = list(re.finditer(r"^##\s+(.+)$", document, flags=re.M))
    if not matches:
        return [Section("profile", "Profile", document.strip())]
    sections = []
    for index, match in enumerate(matches):
        start = match.end()
        end = matches[index + 1].start() if index + 1 < len(matches) else len(document)
        title = match.group(1).strip()
        body = document[start:end].strip()
        slug = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")
        sections.append(Section(slug, title, title + "\n" + body))
    return sections


class BM25:
    def __init__(self, sections: Sequence[Section]) -> None:
        self.sections = list(sections)
        self.docs = [tokenize(section.text) for section in self.sections]
        self.doc_len = [len(tokens) or 1 for tokens in self.docs]
        self.avgdl = sum(self.doc_len) / (len(self.doc_len) or 1)
        self.df: Dict[str, int] = {}
        for tokens in self.docs:
            for token in set(tokens):
                self.df[token] = self.df.get(token, 0) + 1
        self.n = len(self.docs)
        self.k1 = 1.5
        self.b = 0.75

    def idf(self, token: str) -> float:
        freq = self.df.get(token, 0)
        return math.log(1 + (self.n - freq + 0.5) / (freq + 0.5))

    def score(self, query: Sequence[str], index: int) -> float:
        tokens = self.docs[index]
        if not tokens or not query:
            return 0.0
        tf: Dict[str, int] = {}
        for token in tokens:
            tf[token] = tf.get(token, 0) + 1
        total = 0.0
        for token in query:
            freq = tf.get(token, 0)
            if not freq:
                continue
            denom = freq + self.k1 * (1 - self.b + self.b * self.doc_len[index] / self.avgdl)
            total += self.idf(token) * (freq * (self.k1 + 1) / denom)
        return total

    def search(self, question: str, k: int = 3) -> List[Tuple[Section, float]]:
        query = expand(tokenize(question))
        ranked = [
            (section, self.score(query, index))
            for index, section in enumerate(self.sections)
        ]
        ranked.sort(key=lambda item: item[1], reverse=True)
        return ranked[:k]


def overlap_ratio(question: str, text: str) -> float:
    query = set(tokenize(question))
    if not query:
        return 0.0
    document = set(tokenize(text))
    matched = 0
    for token in query:
        options = {token, *EXPANSIONS.get(token, [])}
        if options & document:
            matched += 1
    return matched / len(query)
