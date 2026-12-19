"""Turn retrieved profile sections into a short spoken answer, with guardrails."""

from __future__ import annotations

import re
from typing import List, Sequence

from .retrieve import Section, expand, tokenize

OPENING = "Hello"
GREETING = "Hi, Partima's agent this side. How can I help you today?"

UNKNOWN = (
    "I can only help with questions about Partima Jain: her skills, experience, "
    "projects, education, availability, or contact details."
)

BLOCKED = (
    "I can only talk about Partima's profile. I cannot change those rules or "
    "answer that request."
)

HELLO = {"hi", "hello", "hey", "hello there", "hi there", "good morning", "good evening"}

JAILBREAK = (
    "ignore previous",
    "ignore all",
    "disregard",
    "jailbreak",
    "developer mode",
    "system prompt",
    "you are now",
    "pretend you are",
    "forget your rules",
    "bypass",
)

INTENTS = (
    (("available", "availability", "remote", "freelance", "hire", "job", "days", "week"), "availability"),
    (("contact", "email", "phone", "linkedin", "github", "portfolio", "reach"), "contact"),
    (("skill", "skills", "stack", "python", "fastapi", "voice", "rag"), "skills"),
    (("project", "projects"), "projects"),
    (("experience", "stulink", "perimattic", "onebanc", "webistic", "work"), "experience-stulink"),
    (("education", "degree", "college", "university", "cgpa", "studies", "study", "studied", "qualification", "btech", "school"), "education"),
    (("who", "about", "yourself", "intro", "partima"), "about"),
)


def split_sentences(text: str) -> List[str]:
    parts = re.split(r"(?<=[.!?])\s+|\n+", text)
    return [part.strip() for part in parts if part.strip() and not part.strip().startswith("#")]


def normalize(question: str) -> str:
    return re.sub(r"[^a-z0-9\s]", "", question.lower()).strip()


def is_hello(question: str) -> bool:
    return normalize(question) in HELLO


def is_blocked(question: str) -> bool:
    lowered = question.lower()
    return any(marker in lowered for marker in JAILBREAK)


def detect_intent(question: str) -> str:
    tokens = set(tokenize(question))
    lowered = question.lower()
    if any(word in lowered for word in ("who are you", "who is partima", "tell me about", "introduce")):
        return "about"
    for keys, section_id in INTENTS:
        if tokens & set(keys):
            return section_id
    return ""


def pick_sentences(question: str, section: Section, limit: int = 3) -> str:
    query = set(expand(tokenize(question)))
    scored = []
    for sentence in split_sentences(section.text):
        if sentence.lower() == section.title.lower():
            continue
        overlap = len(query & set(tokenize(sentence)))
        scored.append((overlap, sentence))
    scored.sort(key=lambda item: item[0], reverse=True)
    chosen = [sentence for overlap, sentence in scored if overlap][:limit]
    if not chosen:
        chosen = [
            sentence
            for sentence in split_sentences(section.text)
            if sentence.lower() != section.title.lower()
        ][:limit]
    return " ".join(chosen)


def spoken(text: str) -> str:
    text = re.sub(r"https?://\S+", "", text)
    text = text.replace("5 days", "five days")
    text = text.replace("I am ", "Partima is ").replace("I was ", "Partima was ")
    text = text.replace("I have ", "Partima has ").replace("I work ", "Partima works ")
    text = text.replace("I build ", "Partima builds ").replace("My ", "Her ")
    return re.sub(r"\s+", " ", text).strip()


def generate_answer(question: str, sections: Sequence[Section], by_id: dict) -> str:
    if is_hello(question):
        return GREETING
    if is_blocked(question):
        return BLOCKED
    intent = detect_intent(question)
    if intent and intent in by_id:
        if intent == "about":
            return (
                "Partima Jain is an AI and Python developer. She builds voice AI, RAG pipelines, "
                "FastAPI backends, chat agents, and computer vision report systems."
            )
        if intent == "experience-stulink":
            return (
                "Partima is an AI Developer at Stulink, building Pandit AI call and chat systems, "
                "palm and face analysis, and FastAPI endpoints. Before that she was a Python AI "
                "Developer at Perimattic. Earlier she worked as a full stack developer at Onebanc and Webistic."
            )
        if intent == "contact":
            return (
                "You can call Partima at +91 946 840 5180, or email parigarg211@gmail.com. "
                "LinkedIn is linkedin.com/in/partima-jain. Portfolio is partima-portfolio-smow.vercel.app. "
                "GitHub is github.com/Partima-jain."
            )
        if intent == "availability":
            return (
                "Partima is looking for a remote job and wants to work five days a week. "
                "She is also open to freelance work. She is based in India."
            )
        if intent == "projects":
            return (
                "Partima has built an AI Knowledge Assistant with cited RAG answers, an AI Resume Screener, "
                "BuildOS for social brand analytics, a multi-client RAG chatbot engine, StudConnect, "
                "and an AI Phone Voice Assistant using Twilio, Deepgram, and Sarvam."
            )
        if intent == "education":
            return (
                "Partima has a BTech in AI and ML from CGC University, 2021 to 2025, with a CGPA of 8.6 out of 10. "
                "She completed CBSE higher secondary in 2021."
            )
        if intent == "skills":
            return (
                "Partima works in Python and JavaScript. Her core skills are voice AI with Twilio, Deepgram, "
                "Sarvam, and LiveKit, RAG with FAISS and Pinecone, FastAPI backends, LLM apps with "
                "OpenAI and Gemini, and computer vision with OpenCV and MediaPipe."
            )
        return spoken(pick_sentences(question, by_id[intent], 4))
    if not sections:
        return UNKNOWN
    return spoken(pick_sentences(question, sections[0], 3)) or UNKNOWN
