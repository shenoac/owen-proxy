const http = require("node:http");
const { timingSafeEqual } = require("node:crypto");

const PORT = 3001;
const API_KEY = process.env.OWEN_API_KEY;
const CHAT_MODEL = process.env.OWEN_CHAT_MODEL || "qwen2.5:3b";
const EMBEDDING_MODEL = process.env.OWEN_EMBEDDING_MODEL || "qwen3-embedding:0.6b";

if (!API_KEY || API_KEY.length < 32) {
  console.error("Set OWEN_API_KEY to a secret of at least 32 characters.");
  process.exit(1);
}

const server = http.createServer(async (req, res) => {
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
      `http://127.0.0.1:11434${ollamaEndpoint}`,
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

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Owen proxy running on http://127.0.0.1:${PORT}`);
});
