# Owen Proxy

A lightweight, authenticated HTTP proxy providing access to a locally hosted Ollama instance for the KeelWorks AI chatbot.

## Configuration

| Setting | Value |
|---------|-------|
| Chat model | `qwen2.5:3b` |
| Local proxy port | `3001` |
| Authentication | API key |
| Authentication header | `x-api-key` |
| Chat endpoint | `POST /api/generate` |
| Embeddings | Not yet configured |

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

The proxy forwards the request to Ollama using `qwen2.5:3b`.

## Embeddings

Ollama supports embeddings, but the proxy currently only exposes text generation.

Planned improvements:

- Install a dedicated embedding model.
- Add an authenticated embedding endpoint.
- Document the embedding model and vector dimensions.
- Support document ingestion into Supabase pgvector.

## Security

- Ollama is accessed locally through the proxy.
- The proxy listens on `127.0.0.1:3001`.
- Every request requires API-key authentication.
- External access is provided through an ngrok tunnel.
- Secrets are stored outside the source code.

## Current Limitations

- Only `POST /api/generate` is supported.
- The chat model is fixed to `qwen2.5:3b`.
- Streaming is disabled.
- Request bodies are limited to 100,000 characters.
- Generation requests time out after 120 seconds.