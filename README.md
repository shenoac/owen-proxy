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
| Embedding model | `qwen3-embedding:0.6b` |
| Embedding endpoint | `POST /api/embed` |
| Embedding dimensions | 1024 |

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

Owen provides an authenticated embedding endpoint using
`qwen3-embedding:0.6b`.

| Setting | Value |
|---------|-------|
| Endpoint | `POST /api/embed` |
| Model | `qwen3-embedding:0.6b` |
| Vector dimensions | 1024 |
| Authentication | `x-api-key` header |

### Installation

Install the embedding model in Ollama:

ollama pull qwen3-embedding:0.6b

Verify installation:

ollama list

### Generate embeddings

Send a POST request to `/api/embed` with an `input` field
containing text to embed.

Example:

curl -X POST http://127.0.0.1:3001/api/embed \
  -H "Content-Type: application/json" \
  -H "x-api-key: YOUR_API_KEY" \
  -d '{"input":"Hello KeelWorks"}'

The response contains an `embeddings` array with a
1024-dimensional vector for each input.

The same model must be used for both document embeddings
and query embeddings in the RAG chatbot.

### Integration

The RAG chatbot can access this endpoint through Owen's
existing authenticated ngrok tunnel.

The Supabase pgvector schema must support 1024 dimensions.
This database change is managed separately in the
RAG chatbot repository.

## Security

- Ollama is accessed locally through the proxy.
- The proxy listens on `127.0.0.1:3001`.
- Every request requires API-key authentication.
- External access is provided through an ngrok tunnel.
- Secrets are stored outside the source code.

## Current Limitations

- Only `POST /api/generate` and `POST /api/embed` are supported.
- The chat model is fixed to `qwen2.5:3b`.
- Streaming is disabled.
- Request bodies are limited to 100,000 characters.
- Generation requests time out after 120 seconds.