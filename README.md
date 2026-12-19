# Partima agent

A personal voice and call agent for Partima Jain. It talks about her skills, experience, projects, education, remote availability, freelance work, and contact details.

The agent answers only from `data/profile.md`.

Live demo: [https://partima-jain.github.io/partima-agent/](https://partima-jain.github.io/partima-agent/)

## Demo

Watch the Loom walkthrough: [Meet Partima, AI Developer at Stulink](https://www.loom.com/share/690b35204ae94cd3bf365e876ad85bd1)

[![Watch the Partima agent demo on Loom](https://cdn.loom.com/sessions/thumbnails/690b35204ae94cd3bf365e876ad85bd1-d1b60bef9084c7dc.gif)](https://www.loom.com/share/690b35204ae94cd3bf365e876ad85bd1)

## What it does

- Browser **call**: press Call agent, hear **Hello**, then **Hi, Partima's agent this side. How can I help you today?**, then speak or type
- Guardrails: answers stay on Partima's profile; off-topic questions and rule-bypass requests are refused
- **Voice** replies with speech synthesis
- **Chat** stays text only
- Optional **Twilio** webhook for a real phone number: `/voice/incoming`

## Run locally

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python3 -m unittest discover -s tests -v
uvicorn server.app:app --reload --port 8787
```

Open [http://127.0.0.1:8787](http://127.0.0.1:8787).

The public page runs in the browser, so Chat, Voice, and the browser call work on GitHub Pages with no API key. The FastAPI service is the local backend version of the same flow.

## Real phone calls

1. Expose this app with ngrok or a host.
2. Buy a Twilio number.
3. Set the number's voice webhook to `https://your-host/voice/incoming`.

The browser call works without Twilio.
