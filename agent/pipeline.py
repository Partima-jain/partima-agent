"""Retrieve profile sections, then speak a grounded answer."""

from __future__ import annotations

import time
from typing import Dict, List, Optional

from .answer import BLOCKED, GREETING, OPENING, UNKNOWN, generate_answer, is_blocked, is_hello
from .retrieve import BM25, load_profile, overlap_ratio, split_sections, tokenize

MIN_SCORE = 0.4
MIN_OVERLAP = 0.2


class VoiceAgent:
    def __init__(self) -> None:
        self.document = load_profile()
        self.sections = split_sections(self.document)
        self.by_id = {section.id: section for section in self.sections}
        self.index = BM25(self.sections)

    def greet(self) -> Dict[str, object]:
        return {
            "question": "",
            "opening": OPENING,
            "answer": GREETING,
            "spoken": GREETING,
            "lines": [OPENING, GREETING],
            "refused": False,
            "passages": [],
            "latency_ms": 0,
        }

    def ask(self, question: str, history: Optional[List[dict]] = None) -> Dict[str, object]:
        started = time.perf_counter()
        question = (question or "").strip()
        if not question or is_hello(question):
            result = self.greet()
            result["question"] = question
            result["answer"] = GREETING if question else GREETING
            result["spoken"] = GREETING
            if not question:
                result["answer"] = OPENING + " " + GREETING
                result["spoken"] = OPENING + " " + GREETING
            return result

        if is_blocked(question):
            latency_ms = int((time.perf_counter() - started) * 1000)
            return {
                "question": question,
                "answer": BLOCKED,
                "spoken": BLOCKED,
                "refused": True,
                "passages": [],
                "latency_ms": latency_ms,
            }

        hits = []
        for section, score in self.index.search(question, k=3):
            hits.append(
                {
                    "id": section.id,
                    "title": section.title,
                    "text": section.text,
                    "score": round(score, 3),
                    "overlap": round(overlap_ratio(question, section.text), 3),
                }
            )

        weak = (
            not tokenize(question)
            or not hits
            or (hits[0]["score"] < MIN_SCORE and hits[0]["overlap"] < MIN_OVERLAP)
        )
        if weak and not any(
            key in question.lower()
            for key in ("skill", "job", "remote", "contact", "project", "voice", "partima", "studies", "education")
        ):
            latency_ms = int((time.perf_counter() - started) * 1000)
            return {
                "question": question,
                "answer": UNKNOWN,
                "spoken": UNKNOWN,
                "refused": True,
                "passages": hits,
                "latency_ms": latency_ms,
            }

        top_sections = [
            self.by_id[item["id"]]
            for item in hits
            if item["id"] in self.by_id
        ]
        answer = generate_answer(question, top_sections, self.by_id)
        latency_ms = int((time.perf_counter() - started) * 1000)
        return {
            "question": question,
            "answer": answer,
            "spoken": answer,
            "refused": answer in {UNKNOWN, BLOCKED},
            "passages": hits,
            "latency_ms": latency_ms,
        }
