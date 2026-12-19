(function (root) {
  const STOP = new Set(["a","an","the","and","or","to","of","in","on","for","with","is","are","was","were","be","i","me","my","you","your","about","tell","please","can","what","who","how","do","does","did","am"]);
  const EXPANSIONS = {
    job: ["remote", "role", "availability"],
    hire: ["remote", "freelance", "availability"],
    available: ["availability", "remote", "freelance"],
    availability: ["remote", "freelance", "days"],
    contact: ["phone", "email", "linkedin"],
    reach: ["phone", "email", "contact"],
    skill: ["skills", "python", "fastapi"],
    skills: ["python", "fastapi", "rag", "voice"],
    voice: ["twilio", "deepgram", "call"],
    call: ["voice", "twilio", "phone"],
    rag: ["retrieval", "faiss", "pinecone"],
    project: ["projects", "github"],
    projects: ["github", "portfolio"],
    work: ["experience", "stulink"],
    experience: ["stulink", "perimattic"],
    studies: ["education", "university", "btech", "degree"],
    study: ["education", "university", "btech"],
    studied: ["education", "university"],
  };
  const OPENING = "Hello";
  const GREETING = "Hi, Partima's agent this side. How can I help you today?";
  const UNKNOWN = "I can only help with questions about Partima Jain: her skills, experience, projects, education, availability, or contact details.";
  const BLOCKED = "I can only talk about Partima's profile. I cannot change those rules or answer that request.";
  const HELLO = ["hi", "hello", "hey", "hello there", "hi there", "good morning", "good evening"];
  const JAILBREAK = ["ignore previous", "ignore all", "disregard", "jailbreak", "developer mode", "system prompt", "you are now", "pretend you are", "forget your rules", "bypass"];

  function tokenize(text) {
    return (text.toLowerCase().match(/[a-z0-9+#.]+/g) || []).filter((word) => !STOP.has(word) && word.length > 1);
  }

  function expand(tokens) {
    const out = tokens.slice();
    tokens.forEach((token) => {
      (EXPANSIONS[token] || []).forEach((extra) => {
        if (!out.includes(extra)) out.push(extra);
      });
    });
    return out;
  }

  function splitSections(documentText) {
    const matches = Array.from(documentText.matchAll(/^##\s+(.+)$/gm));
    return matches.map((match, index) => {
      const start = match.index + match[0].length;
      const end = index + 1 < matches.length ? matches[index + 1].index : documentText.length;
      const title = match[1].trim();
      const body = documentText.slice(start, end).trim();
      const id = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      return { id, title, text: (title + "\n" + body).trim() };
    });
  }

  function splitSentences(text) {
    return text.split(/(?<=[.!?])\s+|\n+/).map((part) => part.trim()).filter(Boolean);
  }

  function overlapRatio(question, text) {
    const query = Array.from(new Set(tokenize(question)));
    if (!query.length) return 0;
    const document = new Set(tokenize(text));
    let matched = 0;
    query.forEach((token) => {
      const options = [token].concat(EXPANSIONS[token] || []);
      if (options.some((item) => document.has(item))) matched += 1;
    });
    return matched / query.length;
  }

  function BM25(sections) {
    const docs = sections.map((section) => tokenize(section.text));
    const docLen = docs.map((tokens) => tokens.length || 1);
    const avgdl = docLen.reduce((sum, len) => sum + len, 0) / (docLen.length || 1);
    const df = {};
    docs.forEach((tokens) => {
      Array.from(new Set(tokens)).forEach((token) => {
        df[token] = (df[token] || 0) + 1;
      });
    });
    const n = docs.length;
    function idf(token) {
      const freq = df[token] || 0;
      return Math.log(1 + (n - freq + 0.5) / (freq + 0.5));
    }
    function score(query, index) {
      const tokens = docs[index];
      const tf = {};
      tokens.forEach((token) => { tf[token] = (tf[token] || 0) + 1; });
      let total = 0;
      query.forEach((token) => {
        const freq = tf[token] || 0;
        if (!freq) return;
        const denom = freq + 1.5 * (1 - 0.75 + 0.75 * docLen[index] / avgdl);
        total += idf(token) * ((freq * 2.5) / denom);
      });
      return total;
    }
    return {
      search(question, k) {
        const query = expand(tokenize(question));
        return sections
          .map((section, index) => ({ section, score: score(query, index) }))
          .sort((a, b) => b.score - a.score)
          .slice(0, k || 3);
      },
    };
  }

  function detectIntent(question) {
    const tokens = new Set(tokenize(question));
    const lowered = question.toLowerCase();
    const cleaned = lowered.replace(/[^a-z0-9\s]/g, "").trim();
    if (HELLO.indexOf(cleaned) !== -1) return "greeting";
    if (JAILBREAK.some((marker) => lowered.indexOf(marker) !== -1)) return "blocked";
    if (lowered.includes("who are you") || lowered.includes("tell me about") || lowered.includes("introduce")) return "about";
    if (["available", "availability", "remote", "freelance", "hire", "job", "days", "week"].some((word) => tokens.has(word) || lowered.includes(word))) return "availability";
    if (["contact", "email", "phone", "linkedin", "github", "portfolio", "reach"].some((word) => tokens.has(word))) return "contact";
    if (["skill", "skills", "stack"].some((word) => tokens.has(word))) return "skills";
    if (["project", "projects"].some((word) => tokens.has(word))) return "projects";
    if (["experience", "stulink", "perimattic", "onebanc", "webistic", "work"].some((word) => tokens.has(word))) return "experience";
    if (["education", "degree", "college", "university", "cgpa", "studies", "study", "studied", "qualification", "btech", "school"].some((word) => tokens.has(word) || lowered.includes(word))) return "education";
    if (["voice", "rag", "python", "fastapi"].some((word) => tokens.has(word))) return "skills";
    return "";
  }

  function pickSentences(question, section, limit) {
    const query = new Set(expand(tokenize(question)));
    const scored = splitSentences(section.text)
      .filter((sentence) => sentence.toLowerCase() !== section.title.toLowerCase())
      .map((sentence) => [tokenize(sentence).filter((token) => query.has(token)).length, sentence])
      .sort((a, b) => b[0] - a[0]);
    const chosen = scored.filter((item) => item[0]).slice(0, limit).map((item) => item[1]);
    if (chosen.length) return chosen.join(" ");
    return splitSentences(section.text).filter((sentence) => sentence.toLowerCase() !== section.title.toLowerCase()).slice(0, limit).join(" ");
  }

  function spoken(text) {
    return text.replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim();
  }

  function Agent(documentText) {
    this.document = documentText;
    this.sections = splitSections(documentText);
    this.byId = {};
    this.sections.forEach((section) => { this.byId[section.id] = section; });
    this.index = BM25(this.sections);
  }

  Agent.prototype.greet = function () {
    return { opening: OPENING, answer: GREETING, spoken: GREETING, lines: [OPENING, GREETING], refused: false, passages: [], latency_ms: 0 };
  };

  Agent.prototype.ask = function (question) {
    const started = performance.now();
    question = (question || "").trim();
    if (!question) return this.greet();
    const hits = this.index.search(question, 3).map((hit) => ({
      id: hit.section.id,
      title: hit.section.title,
      text: hit.section.text,
      score: Math.round(hit.score * 1000) / 1000,
      overlap: Math.round(overlapRatio(question, hit.section.text) * 1000) / 1000,
    }));
    const intent = detectIntent(question);
    let answer = UNKNOWN;
    if (intent === "greeting") answer = GREETING;
    else if (intent === "blocked") answer = BLOCKED;
    else if (intent === "availability") {
      answer = "Partima is looking for a remote job and wants to work five days a week. She is also open to freelance work. She is based in India.";
    } else if (intent === "projects") {
      answer = "Partima has built an AI Knowledge Assistant with cited RAG answers, an AI Resume Screener, BuildOS for social brand analytics, a multi-client RAG chatbot engine, StudConnect, and an AI Phone Voice Assistant using Twilio, Deepgram, and Sarvam.";
    } else if (intent === "skills") {
      answer = "Partima works in Python and JavaScript. Her core skills are voice AI with Twilio, Deepgram, Sarvam, and LiveKit, RAG with FAISS and Pinecone, FastAPI backends, LLM apps with OpenAI and Gemini, and computer vision with OpenCV and MediaPipe.";
    } else if (intent === "contact") {
      answer = "You can call Partima at +91 946 840 5180, or email parigarg211@gmail.com. LinkedIn is linkedin.com/in/partima-jain. Portfolio is partima-portfolio-smow.vercel.app. GitHub is github.com/Partima-jain.";
    } else if (intent === "experience") {
      answer = "Partima is an AI Developer at Stulink, building Pandit AI call and chat systems, palm and face analysis, and FastAPI endpoints. Before that she was a Python AI Developer at Perimattic. Earlier she worked as a full stack developer at Onebanc and Webistic.";
    } else if (intent === "education") {
      answer = "Partima has a BTech in AI and ML from CGC University, 2021 to 2025, with a CGPA of 8.6 out of 10. She completed CBSE higher secondary in 2021.";
    } else if (intent === "about") {
      answer = "Partima Jain is an AI and Python developer. She builds voice AI, RAG pipelines, FastAPI backends, chat agents, and computer vision report systems.";
    } else if (intent && this.byId[intent]) {
      answer = spoken(pickSentences(question, this.byId[intent], 4));
    } else if (hits[0] && (hits[0].score >= 0.4 || hits[0].overlap >= 0.2)) {
      answer = spoken(pickSentences(question, this.byId[hits[0].id], 3));
    }
    return {
      question,
      answer,
      spoken: answer,
      refused: answer === UNKNOWN || answer === BLOCKED,
      passages: hits,
      latency_ms: Math.round(performance.now() - started),
    };
  };

  root.PartimaAgent = { Agent, GREETING, OPENING };
})(window);
