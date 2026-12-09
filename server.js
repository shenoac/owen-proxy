const http = require("node:http");
const { timingSafeEqual } = require("node:crypto");

const portSetting = process.env.PORT ?? "3001";
const PORT = Number(portSetting);
const HOST = process.env.OWEN_HOST ?? "127.0.0.1";
const API_KEY = process.env.OWEN_API_KEY;
const CHAT_MODEL = process.env.OWEN_CHAT_MODEL || "qwen2.5:3b";
const EMBEDDING_MODEL = process.env.OWEN_EMBEDDING_MODEL || "qwen3-embedding:0.6b";

if (!API_KEY || API_KEY.length < 32) {
  console.error("Set OWEN_API_KEY to a secret of at least 32 characters.");
  process.exit(1);
}

if (!/^\d+$/.test(portSetting) || PORT < 1 || PORT > 65535) {
  console.error("Set PORT to an integer between 1 and 65535.");
  process.exit(1);
}

if (!HOST.trim()) {
  console.error("Set OWEN_HOST to a bind address.");
  process.exit(1);
}

let OLLAMA_BASE_URL;
try {
  const url = new URL(process.env.OWEN_OLLAMA_BASE_URL ?? "http://127.0.0.1:11434");
  if (!["http:", "https:"].includes(url.protocol) ||
      url.username || url.password || /[?#]/.test(url.href)) {
    throw new Error("Invalid Ollama base URL");
  }
  OLLAMA_BASE_URL = url.href.replace(/\/+$/, "");
} catch {
  console.error("Set OWEN_OLLAMA_BASE_URL to an HTTP(S) URL without credentials, a query, or a fragment.");
  process.exit(1);
}

// Ollama treats an omitted tag as :latest.
function normalizeModel(name) {
  return name.slice(name.lastIndexOf("/") + 1).includes(":")
    ? name
    : name + ":latest";
}

async function healthCheck(res) {
  const health = {
    status: "unavailable",
    ollama: "unreachable",
    chat_model_available: false,
    embedding_model_available: false
  };

  try {
    const response = await fetch(`${OLLAMA_BASE_URL}/api/tags`, {
      signal: AbortSignal.timeout(3000)
    });
    if (!response.ok) throw new Error("Ollama tags unavailable");
    const { models } = await response.json();
    if (!Array.isArray(models)) throw new Error("Invalid model list");
    const installed = new Set(models.map(model => model.name)
      .filter(name => typeof name === "string").map(normalizeModel));
    health.ollama = "reachable";
    health.chat_model_available = installed.has(normalizeModel(CHAT_MODEL));
    health.embedding_model_available = installed.has(normalizeModel(EMBEDDING_MODEL));
    if (health.chat_model_available && health.embedding_model_available) {
      health.status = "ok";
    }
  } catch {
    // Do not expose upstream errors or infrastructure details.
  }

  res.writeHead(health.status === "ok" ? 200 : 503, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(health));
}

const server = http.createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    return healthCheck(res);
  }

  const suppliedKey = req.headers["x-api-key"] || "";

  const expected = Buffer.from(API_KEY);
  const actual = Buffer.from(
    typeof suppliedKey === "string" ? suppliedKey : ""
  );

  const authenticated =
    expected.length === actual.length &&
    timingSafeEqual(expected, actual);

  if (!authenticated) {
    res.writeHead(401);
    return res.end("Unauthorized");
  }

  const isGenerate = req.method === "POST" && req.url === "/api/generate";
  const isEmbed = req.method === "POST" && req.url === "/api/embed";

  if (!isGenerate && !isEmbed) {
    res.writeHead(404);
    return res.end("Not found");
  }

  try {
    let body = "";
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 100_000) {
        res.writeHead(413);
        return res.end("Request too large");
      }
    }

    const payload = JSON.parse(body);
    const ollamaEndpoint = isEmbed ? "/api/embed" : "/api/generate";

    const ollamaPayload = isEmbed
      ? {
          model: EMBEDDING_MODEL,
          input: payload.input
        }
      : {
          model: CHAT_MODEL,
          prompt: payload.prompt,
          stream: false
        };

    const response = await fetch(
      `${OLLAMA_BASE_URL}${ollamaEndpoint}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(ollamaPayload),
        signal: AbortSignal.timeout(120_000)
      }
    );

    const result = await response.text();
    res.writeHead(response.status, {
      "Content-Type": "application/json"
    });
    res.end(result);
  } catch (error) {
    console.error(error.message);
    res.writeHead(502);
    res.end("Owen unavailable");
  }
});

server.listen(PORT, HOST, () => {
  const { address, family } = server.address();
  const listenHost = family === "IPv6" ? `[${address}]` : address;
  console.log(`Owen proxy running on http://${listenHost}:${PORT}`);
});
