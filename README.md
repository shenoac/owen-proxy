# Owen Proxy

A lightweight, authenticated HTTP proxy providing access to a locally hosted Ollama instance for the KeelWorks AI chatbot.

## Configuration

Owen selects models server-side. The client cannot change the model by including a `model` field in a request.

| Environment variable | Purpose | Default |
|----------------------|---------|---------|
| `OWEN_API_KEY` | Required API key (at least 32 characters) | No default |
| `OWEN_CHAT_MODEL` | Model used by `POST /api/generate` | `qwen2.5:3b` |
| `OWEN_EMBEDDING_MODEL` | Model used by `POST /api/embed` | `qwen3-embedding:0.6b` |

The proxy listens on `127.0.0.1:3001`. Both endpoints require an `x-api-key` header.

To use the default models:

```bash
ollama pull qwen2.5:3b
ollama pull qwen3-embedding:0.6b
```

To select different models, first install them with `ollama pull MODEL_NAME`, then set the environment variables **before starting Owen**:

```bash
export OWEN_CHAT_MODEL="your-installed-chat-model"
export OWEN_EMBEDDING_MODEL="your-installed-embedding-model"
export OWEN_API_KEY="your-existing-secret-key-at-least-32-characters"
node server.js
```

These settings are read on startup. Restart Owen after changing them. If you leave the model variables unset, the existing Qwen defaults remain in use. See `.env.example` for a secret-free configuration template; Owen does not automatically load `.env` files.

## Authentication

All requests require an API key sent in the `x-api-key` header.

The key is configured using the `OWEN_API_KEY` environment variable and must contain at least 32 characters.

**Never commit API keys or credentials to GitHub.**

## Generate a Chat Response

Endpoint:

`POST /api/generate`

Example:

```bash
curl -X POST https://YOUR-NGROK-DOMAIN/api/generate \
  -H "Content-Type: application/json" \
  -H "x-api-key: YOUR_API_KEY" \
  -d '{"prompt": "What is KeelWorks?"}'
```

The proxy forwards the request to Ollama using the configured chat model (`qwen2.5:3b` by default).

## Embeddings

Owen provides an authenticated embedding endpoint.

| Setting | Value |
|---------|-------|
| Endpoint | `POST /api/embed` |
| Default model | `qwen3-embedding:0.6b` |
| Default vector dimensions | 1024 |
| Authentication | `x-api-key` header |

### Installation

Install the default embedding model in Ollama:

```bash
ollama pull qwen3-embedding:0.6b
ollama list
```

### Generate embeddings

Send a POST request to `/api/embed` with an `input` field containing text to embed.

```bash
curl -X POST http://127.0.0.1:3001/api/embed \
  -H "Content-Type: application/json" \
  -H "x-api-key: YOUR_API_KEY" \
  -d '{"input":"Hello KeelWorks"}'
```

The response contains an `embeddings` array with one vector per input. The default `qwen3-embedding:0.6b` model returns 1024-dimensional vectors; **other models may return different dimensions**.

### Integration

The RAG chatbot can access this endpoint through Owen's existing authenticated ngrok tunnel.

**Important:** Use the same embedding model for document ingestion and query embeddings. Switching embedding models requires coordination with the RAG chatbot team and re-embedding stored documents, even when vector dimensions happen to match. A change in dimensions also requires updating the Supabase pgvector schema and related queries. These RAG/database changes are managed separately.

## Security

- Ollama is accessed locally through the proxy.
- The proxy listens on `127.0.0.1:3001`.
- Every request requires API-key authentication.
- External access is provided through an ngrok tunnel.
- Secrets are stored outside the source code.
- Client requests cannot choose which model runs; the operator sets models via environment variables.

## Current Limitations

- Only `POST /api/generate` and `POST /api/embed` are supported.
- Streaming is disabled.
- Request bodies are limited to 100,000 characters.
- Generation and embedding requests time out after 120 seconds.
