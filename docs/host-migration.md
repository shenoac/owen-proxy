# Move Owen to another host

Use this guide to prepare a new Mac or Linux host, verify it in isolation, and then move the KeelWorks chatbot's Owen endpoint. Coordinate the production switch with the RAG team and agree on a rollback window before touching the active tunnel.

## 1. Prepare the destination

Install Git, Node.js LTS, curl, OpenSSL, and Ollama. On macOS, open Ollama after installation and leave it running. On Linux, start Ollama using its platform instructions. Install the ngrok agent before the production cutover. [Node.js downloads](https://nodejs.org/en/download/) · [Ollama for macOS](https://docs.ollama.com/macos) · [Ollama for Linux](https://docs.ollama.com/linux) · [ngrok agent setup](https://ngrok.com/docs/gateway/endpoints/agent-cli-quickstart)

```bash
git clone https://github.com/shenoac/owen-proxy.git
cd owen-proxy
node --version
git rev-parse --short HEAD
ollama pull qwen2.5:3b
ollama pull qwen3-embedding:0.6b
ollama list
```

Check out the commit approved for migration before testing. While reviewing PR #11, use `git switch feature/host-portability` to test the draft instead. Record the commit and the model IDs shown by `ollama list` for both hosts.

The current chat model is `qwen2.5:3b`. Keep the same `qwen3-embedding:0.6b` model version used for the stored vectors. Compare the embedding model IDs on both hosts. Matching 1,024-dimensional output alone cannot establish compatibility. Resolve any model mismatch with the RAG team before cutover.

Owen reads settings from its environment at startup. See [the configuration table](../README.md#configuration) and [the example environment](../.env.example). When Ollama and the tunnel agent run on the same host as Owen, use loopback for both services. The default upstream URL is `http://127.0.0.1:11434`.

## 2. Verify the destination in isolation

Run the following in a terminal in the checkout. It starts Owen on port `3002` with a disposable key. The key stays in the test shell and is shared by the test requests and Owen. If port `3002` is already in use, choose another unused port and update both the commands and tunnel target.

```bash
(
  set -e -o pipefail
  export OWEN_API_KEY="$(openssl rand -hex 32)"
  PORT=3002 OWEN_HOST=127.0.0.1 \
    OWEN_OLLAMA_BASE_URL=http://127.0.0.1:11434 \
    OWEN_CHAT_MODEL=qwen2.5:3b OWEN_EMBEDDING_MODEL=qwen3-embedding:0.6b \
    node server.js &
  owen_pid=$!
  trap 'kill "$owen_pid" 2>/dev/null || true' EXIT

  local_url=http://127.0.0.1:3002
  for attempt in 1 2 3 4 5; do
    kill -0 "$owen_pid"
    if curl -fsS --max-time 4 "$local_url/health" >/dev/null 2>&1; then
      break
    fi
    sleep 1
  done

  smoke_test() {
    curl -fsS --max-time 10 "$1/health" |
      node -e 'const h = JSON.parse(require("node:fs").readFileSync(0)); require("node:assert/strict").deepEqual(h, {status:"ok", ollama:"reachable", chat_model_available:true, embedding_model_available:true}); console.log("Health: OK")'
    curl -fsS --max-time 120 "$1/api/generate" \
      -H "x-api-key: $OWEN_API_KEY" -H 'Content-Type: application/json' \
      -d '{"prompt":"Reply with the single word Owen."}' |
      node -e 'const r = JSON.parse(require("node:fs").readFileSync(0)); require("node:assert/strict").ok(r.response?.trim()); console.log("Chat:", r.response.trim())'
    curl -fsS --max-time 120 "$1/api/embed" \
      -H "x-api-key: $OWEN_API_KEY" -H 'Content-Type: application/json' \
      -d '{"input":"Owen migration smoke test"}' |
      node -e 'const [v] = JSON.parse(require("node:fs").readFileSync(0)).embeddings; const a = require("node:assert/strict"); a.equal(v.length, 1024); a.ok(v.every(Number.isFinite)); console.log("Embedding dimensions:", v.length)'
    for route in generate embed; do
      http_status=$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' \
        -X POST -H 'x-api-key: invalid' "$1/api/$route")
      [ "$http_status" = 401 ] || { printf '%s returned HTTP %s\n' "$route" "$http_status" >&2; return 1; }
    done
    printf 'Invalid key: HTTP 401 on both inference routes\n'
  }

  smoke_test "$local_url"
  printf 'Start the test tunnel in a second terminal. Paste its HTTPS URL here, or press Enter to finish locally: '
  IFS= read -r test_url
  if [ -n "$test_url" ]; then
    case "$test_url" in
      https://*) smoke_test "${test_url%/}" ;;
      *) printf 'Use an HTTPS test URL.\n' >&2; exit 1 ;;
    esac
  fi
)
```

Once the local checks pass and the script prompts for a URL, start a temporary tunnel in a second terminal on the destination. Use a separate HTTPS endpoint for testing. Both Macs were verified with a Cloudflare Quick Tunnel. [Cloudflare Quick Tunnel setup](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)

```bash
cloudflared tunnel --protocol http2 --url http://127.0.0.1:3002
```

Paste the generated HTTPS URL into the first terminal. The test should report healthy models, a chat reply, a 1,024-element embedding and HTTP 401 for both invalid-key requests. If the test URL fails to resolve or the client cannot validate its certificate, check `/health` from a second device and retry with a client that can resolve the hostname and validate TLS. The first terminal stops Owen on exit. Press Control-C in the tunnel terminal to close the test URL.

## 3. Provision production settings

Use an approved password manager or secret store to provision `OWEN_API_KEY` and the ngrok agent credential. Keep the existing Owen key for the host move if possible so Render can continue authenticating. If rotating the key, coordinate the Render secret update with the RAG team and keep the previous value available in the secret store until rollback is no longer needed. Keep both credentials out of Git, shell history, screenshots, and shared logs.

For a manual launch, the existing convention is a gitignored `.owen-key` file containing only the key. Provision it with owner-only permissions (`chmod 600 .owen-key`) and run from the checkout:

```bash
PORT=3001 OWEN_HOST=127.0.0.1 \
  OWEN_OLLAMA_BASE_URL=http://127.0.0.1:11434 \
  OWEN_CHAT_MODEL=qwen2.5:3b OWEN_EMBEDDING_MODEL=qwen3-embedding:0.6b \
  OWEN_API_KEY="$(cat .owen-key)" node server.js
```

A service manager can supply the same environment. On Linux with systemd, configure a dedicated service account, set `WorkingDirectory` to the checkout, and use an absolute Node executable path in `ExecStart`. Supply the key through a protected service environment file and keep it outside the checkout. Start Ollama before checking Owen readiness. Manage Owen and the tunnel agent as separate services so the tunnel can move independently of the proxy.

## 4. Cut over and verify

1. Confirm a maintenance window with the RAG team. Record the existing production URL, Render service and setting names, source host, and working commit. Confirm that the old host and its credentials are available for rollback.
2. Start production Owen locally on the destination and check `http://127.0.0.1:3001/health`. Keep the source host ready. Configure the destination ngrok agent with its approved credential and verify the intended hostname and forwarding port.
3. **Keeping the same URL.** Stop the source ngrok endpoint, confirm it is offline, then start the endpoint on the destination with the same hostname and forwarding target on the new host. Keep endpoint pooling disabled so traffic goes to a single host. For a CLI-managed endpoint, the command is `ngrok http http://127.0.0.1:3001 --url "$OWEN_PUBLIC_URL"`, where `OWEN_PUBLIC_URL` is the approved production HTTPS URL. Preserve any existing traffic policy. [ngrok HTTP endpoints](https://ngrok.com/docs/gateway/endpoints/http)
4. **Changing the URL.** Start the destination endpoint on the approved distinct hostname and verify it before changing Render. With the RAG team, update the chatbot service's existing Owen base URL setting and the API key only if it was rotated. Deploy the settings and retain the prior values for rollback. [Render environment variables](https://render.com/docs/configure-environment-variables)
5. From outside the destination host, check production `/health` and run authenticated chat and embedding requests using the production client credential. Confirm 1,024 dimensions and run a representative RAG chatbot query against existing stored vectors. Once the RAG team confirms the new endpoint works, stop any old endpoint still serving the previous URL. Keep the old host ready through the agreed rollback window.

## 5. Roll back

Roll back if public health fails, authenticated inference fails, embeddings are incompatible, or the chatbot cannot retrieve answers as expected.

1. Verify that the source Owen and Ollama are healthy using the source host's local `/health`.
2. For a shared hostname, stop the destination tunnel before starting the source tunnel with its previous settings. For a changed URL, bring the old endpoint back if needed and verify its public health before restoring and deploying the previous Render base URL and key if it changed.
3. Repeat public health, authenticated chat and embedding checks, and a chatbot query. Confirm recovery with the RAG team before shutting down the destination instance.
