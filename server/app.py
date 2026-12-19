"""Personal voice and call agent for Partima Jain."""

from __future__ import annotations

from pathlib import Path
from typing import List, Optional
from xml.sax.saxutils import escape

from fastapi import FastAPI, Form, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from agent.pipeline import VoiceAgent

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"

app = FastAPI(title="Partima Jain Voice Agent", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)
agent = VoiceAgent()


class AskRequest(BaseModel):
    question: str = Field("", max_length=500)
    history: Optional[List[dict]] = None


def twiml(body: str) -> Response:
    xml = '<?xml version="1.0" encoding="UTF-8"?><Response>{0}</Response>'.format(body)
    return Response(content=xml, media_type="application/xml")


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "agent": "partima-voice"}


@app.get("/profile")
def profile() -> dict:
    return {"document": agent.document, "name": "Partima Jain"}


@app.post("/ask")
def ask(payload: AskRequest) -> dict:
    return agent.ask(payload.question, history=payload.history)


@app.post("/voice/incoming")
async def voice_incoming() -> Response:
    greeting = agent.greet()
    opening = escape(greeting["opening"])
    intro = escape(greeting["spoken"])
    return twiml(
        "<Say voice=\"Polly.Aditi\">{0}</Say>"
        "<Pause length=\"1\"/>"
        "<Say voice=\"Polly.Aditi\">{1}</Say>"
        "<Gather input=\"speech\" action=\"/voice/handle\" method=\"POST\" speechTimeout=\"auto\">"
        "<Say voice=\"Polly.Aditi\">Please ask a question after the tone.</Say>"
        "</Gather>"
        "<Say voice=\"Polly.Aditi\">I did not hear a question. Goodbye.</Say>".format(opening, intro)
    )


@app.post("/voice/handle")
async def voice_handle(SpeechResult: str = Form(""), request: Request = None) -> Response:
    result = agent.ask(SpeechResult)
    spoken = escape(result["spoken"])
    return twiml(
        "<Say voice=\"Polly.Aditi\">{0}</Say>"
        "<Gather input=\"speech\" action=\"/voice/handle\" method=\"POST\" speechTimeout=\"auto\">"
        "<Say voice=\"Polly.Aditi\">You can ask another question, or hang up.</Say>"
        "</Gather>".format(spoken)
    )


@app.get("/")
def index() -> FileResponse:
    return FileResponse(WEB / "index.html")


app.mount("/", StaticFiles(directory=str(WEB), html=True), name="web")
