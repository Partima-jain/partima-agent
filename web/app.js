const CHIPS = [
  "Tell me about yourself",
  "What are your skills?",
  "Are you looking for a job?",
  "Walk me through your experience",
  "What projects have you built?",
  "How can I contact you?",
  "What did she study?",
];

const state = {
  agent: null,
  history: [],
  onCall: false,
  muted: false,
  voiceBlocked: false,
  speaking: false,
  listening: false,
  lastSpoken: "",
  dropHeard: false,
  holdTalk: false,
  listenAfter: 0,
  startedAt: 0,
  timerId: 0,
  mode: "voice",
  api: location.protocol.startsWith("http") && location.port && location.port !== "5500",
};

const statusEl = document.getElementById("call-status");
const timerEl = document.getElementById("timer");
const transcriptEl = document.getElementById("transcript");
const questionEl = document.getElementById("question");
const errorEl = document.getElementById("error");
const callBtn = document.getElementById("call-btn");
const hangBtn = document.getElementById("hang-btn");
const muteBtn = document.getElementById("mute-btn");
const listenBtn = document.getElementById("listen-btn");

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const recognizer = SpeechRecognition ? new SpeechRecognition() : null;
if (recognizer) {
  recognizer.lang = "en-IN";
  recognizer.interimResults = false;
}

function showError(message) {
  errorEl.hidden = !message;
  errorEl.textContent = message || "";
}

function addBubble(role, text) {
  const bubble = document.createElement("div");
  bubble.className = "bubble " + role;
  bubble.textContent = text;
  transcriptEl.appendChild(bubble);
  transcriptEl.scrollTop = transcriptEl.scrollHeight;
}

const NUMBER_WORDS = {
  zero: "0",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
  ten: "10",
};

function normalizeSpeech(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\b(zero|one|two|three|four|five|six|seven|eight|nine|ten)\b/g, (word) => NUMBER_WORDS[word])
    .replace(/\s+/g, " ")
    .trim();
}

function speechOverlap(leftText, rightText) {
  const left = new Set(normalizeSpeech(leftText).split(" ").filter(Boolean));
  const right = new Set(normalizeSpeech(rightText).split(" ").filter(Boolean));
  if (!left.size || !right.size) return 0;
  let matched = 0;
  left.forEach((token) => {
    if (right.has(token)) matched += 1;
  });
  return matched / Math.min(left.size, right.size);
}

function recentSpoken() {
  const lines = [state.lastSpoken];
  state.history.forEach((item) => {
    if (item.role === "agent") lines.push(item.content);
  });
  return lines.filter(Boolean).slice(-6);
}

function isEcho(said) {
  const heard = normalizeSpeech(said);
  if (!heard) return false;
  return recentSpoken().some((line) => {
    const spoken = normalizeSpeech(line);
    if (!spoken) return false;
    if (spoken.indexOf(heard) !== -1 || heard.indexOf(spoken) !== -1) return true;
    return heard.split(" ").length >= 6 && speechOverlap(heard, spoken) >= 0.72;
  });
}

function stopListening() {
  state.listening = false;
  state.dropHeard = true;
  if (!recognizer) return;
  try { recognizer.abort(); } catch (error) {
    try { recognizer.stop(); } catch (inner) {}
  }
}

function shouldSpeak() {
  return state.onCall || state.mode === "voice";
}

function stopSpeech() {
  state.speaking = false;
  if (window.speechSynthesis) window.speechSynthesis.cancel();
}

function canListen() {
  return Boolean(recognizer) && !state.muted && !state.voiceBlocked && !state.speaking && state.mode !== "chat";
}

function startListening() {
  if (!canListen()) return;
  if (!state.onCall && !state.holdTalk) return;
  const wait = state.listenAfter - Date.now();
  if (wait > 0) {
    window.setTimeout(startListening, wait);
    return;
  }
  try {
    state.dropHeard = false;
    recognizer.start();
    state.listening = true;
    statusEl.textContent = "Listening… ask a question";
  } catch (error) {}
}

function speak(text, cancelFirst) {
  return new Promise((resolve) => {
    state.speaking = true;
    state.listenAfter = Date.now() + 1200;
    stopListening();
    state.lastSpoken = text;
    statusEl.textContent = "Agent speaking…";
    if (state.muted || !window.speechSynthesis) {
      resolve();
      return;
    }
    if (cancelFirst !== false) window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-IN";
    const voices = window.speechSynthesis.getVoices();
    const preferred = voices.find((voice) => /en-IN|India|Aditi|Raveena|Veena/i.test(voice.name + voice.lang))
      || voices.find((voice) => /^en/i.test(voice.lang));
    if (preferred) utterance.voice = preferred;
    const finish = () => resolve();
    utterance.onend = finish;
    utterance.onerror = finish;
    window.speechSynthesis.speak(utterance);
  });
}

async function speakLines(lines) {
  state.speaking = true;
  state.listenAfter = Date.now() + 1200;
  stopListening();
  for (let index = 0; index < lines.length; index += 1) {
    await speak(lines[index], index === 0);
  }
  await new Promise((resolve) => window.setTimeout(resolve, 900));
  state.listenAfter = Date.now() + 700;
  state.speaking = false;
}

function formatTime(ms) {
  const total = Math.floor(ms / 1000);
  const minutes = String(Math.floor(total / 60)).padStart(2, "0");
  const seconds = String(total % 60).padStart(2, "0");
  return minutes + ":" + seconds;
}

function tick() {
  timerEl.textContent = formatTime(Date.now() - state.startedAt);
}

async function askBackend(question) {
  if (state.api) {
    try {
      const response = await fetch("/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, history: state.history }),
      });
      if (response.ok) return response.json();
    } catch (error) {
      state.api = false;
    }
  }
  return state.agent.ask(question);
}

async function handleQuestion(question, speakReply) {
  showError("");
  question = (question || "").trim();
  if (!question) return;
  if (isEcho(question) && speakReply) return;
  if (state.speaking && shouldSpeak()) return;
  if (speakReply && shouldSpeak()) {
    state.speaking = true;
    state.listenAfter = Date.now() + 1200;
  }
  stopListening();
  addBubble("user", question);
  state.history.push({ role: "user", content: question });
  const result = await askBackend(question);
  addBubble("agent", result.answer);
  state.history.push({ role: "agent", content: result.answer });
  if (speakReply && shouldSpeak()) {
    await speak(result.spoken || result.answer);
    await new Promise((resolve) => window.setTimeout(resolve, 900));
    state.listenAfter = Date.now() + 700;
  }
  state.speaking = false;
  questionEl.value = "";
  if (state.mode === "chat") {
    statusEl.textContent = "Chat mode";
  } else if (state.onCall) {
    startListening();
    if (!state.listening) statusEl.textContent = "On call. Type a question or tap a prompt.";
  } else {
    statusEl.textContent = "Voice mode. Press Call agent or Hold to talk.";
  }
}

function setMode(mode) {
  state.mode = mode;
  document.getElementById("voice-mode").classList.toggle("primary", mode === "voice");
  document.getElementById("chat-mode").classList.toggle("primary", mode === "chat");
  listenBtn.hidden = mode === "chat";
  if (mode === "chat") {
    state.holdTalk = false;
    if (state.onCall) hangUp();
    stopListening();
    stopSpeech();
    statusEl.textContent = "Chat mode";
    return;
  }
  if (!state.onCall) statusEl.textContent = "Voice mode. Press Call agent or Hold to talk.";
}

async function startCall() {
  if (!state.agent) await bootAgent();
  setMode("voice");
  state.onCall = true;
  state.startedAt = Date.now();
  callBtn.hidden = true;
  hangBtn.hidden = false;
  muteBtn.hidden = false;
  timerEl.hidden = false;
  statusEl.textContent = "Calling…";
  tick();
  state.timerId = window.setInterval(tick, 500);
  window.setTimeout(async () => {
    if (!state.onCall) return;
    statusEl.textContent = "On call with Partima's agent";
    const greeting = state.api
      ? await askBackend("")
      : state.agent.greet();
    const lines = greeting.lines || [greeting.opening, greeting.answer].filter(Boolean);
    for (const line of lines) addBubble("agent", line);
    await speakLines(lines);
    if (state.onCall) startListening();
    else statusEl.textContent = "Ask a question by typing";
    if (!recognizer || state.voiceBlocked) statusEl.textContent = "Ask a question by typing";
  }, 900);
}

function hangUp() {
  state.onCall = false;
  state.holdTalk = false;
  window.clearInterval(state.timerId);
  stopListening();
  stopSpeech();
  callBtn.hidden = false;
  hangBtn.hidden = true;
  muteBtn.hidden = true;
  timerEl.hidden = true;
  statusEl.textContent = "Call ended";
}

async function bootAgent() {
  const profile = await fetch("profile.md").then((response) => response.text());
  state.agent = new window.PartimaAgent.Agent(profile);
}

async function boot() {
  await bootAgent();
  try {
    const health = await fetch("/health").then((response) => response.json());
    state.api = health.status === "ok";
  } catch (error) {
    state.api = false;
  }

  const chips = document.getElementById("chips");
  CHIPS.forEach((label) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", () => handleQuestion(label, shouldSpeak()));
    chips.appendChild(button);
  });

  document.getElementById("ask-form").addEventListener("submit", (event) => {
    event.preventDefault();
    handleQuestion(questionEl.value, shouldSpeak()).catch((error) => showError(error.message));
  });
  callBtn.addEventListener("click", () => startCall().catch((error) => showError(error.message)));
  hangBtn.addEventListener("click", hangUp);
  muteBtn.addEventListener("click", () => {
    state.muted = !state.muted;
    muteBtn.textContent = state.muted ? "Unmute mic" : "Mute mic";
    if (state.muted) {
      stopListening();
      if (window.speechSynthesis) window.speechSynthesis.cancel();
      state.speaking = false;
    } else if (state.onCall) {
      startListening();
    }
  });
  listenBtn.addEventListener("click", () => {
    if (state.mode === "chat") return;
    if (!recognizer) {
      showError("Speech recognition is not available in this browser. Type your question instead.");
      return;
    }
    if (state.speaking) return;
    state.holdTalk = true;
    startListening();
  });
  document.getElementById("voice-mode").addEventListener("click", () => setMode("voice"));
  document.getElementById("chat-mode").addEventListener("click", () => setMode("chat"));

  if (recognizer) {
    recognizer.onresult = (event) => {
      const said = event.results[0][0].transcript;
      if (state.dropHeard || state.speaking || Date.now() < state.listenAfter || isEcho(said)) return;
      if (state.mode === "chat") return;
      if (!state.onCall && !state.holdTalk) return;
      state.holdTalk = false;
      handleQuestion(said, true).catch((error) => showError(error.message));
    };
    recognizer.onerror = (event) => {
      if (event.error === "aborted" || event.error === "no-speech") return;
      state.voiceBlocked = true;
      state.listening = false;
      showError("Mic could not start. Type a question or tap a prompt.");
      if (state.mode === "chat") statusEl.textContent = "Chat mode";
      else if (state.onCall) statusEl.textContent = "On call. Type a question or tap a prompt.";
      else statusEl.textContent = "Voice mode. Press Call agent or type a question.";
    };
    recognizer.onend = () => {
      state.listening = false;
      if (!state.onCall || !canListen()) return;
      const wait = Math.max(0, state.listenAfter - Date.now());
      window.setTimeout(() => {
        if (state.onCall && canListen()) startListening();
      }, wait);
    };
  }

  setMode("voice");
  addBubble("agent", "Use Chat for text replies, or press Call agent for a spoken call.");
}

boot().catch((error) => showError(error.message));
