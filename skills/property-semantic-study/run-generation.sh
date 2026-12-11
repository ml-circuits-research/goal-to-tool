#!/usr/bin/env bash
# Run under tools/gpu-run.sh. The shell owns precisely the launched server PID.
set -euo pipefail
runner=${1:?llama-server executable required}
study=${2:?study data directory required}
port=${3:-18973}
variant=${4:-free}
case "$variant" in
    free) manifest_digest=38aabfe92facc934219a82095271245be1df76e14ddbe23be9350dc0e79b459c; options=() ;;
    constrained) manifest_digest=ebdeae0f4c4df4f7caf0acf689de31ae45495375e857c236b8692328dcf9287a; options=(--constrained) ;;
    *) echo "Expected free or constrained generation" >&2; exit 2 ;;
esac
scope=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
if [[ ! "$port" =~ ^[0-9]+$ ]]; then
    echo "Expected a numeric local port" >&2
    exit 2
fi
(cd "$study" && sha256sum -c - <<HASHES
$manifest_digest  source.json
d7efb072e7724d25048a4fda0a3e10b04bdef5d06b1403a1c93bd9f1240a63c8  qwen2.5-1.5b-q8_0.gguf
HASHES
)
if curl --noproxy '*' -s --max-time 1 "http://127.0.0.1:$port/health" >/dev/null; then
    echo "Another local server is listening on port $port" >&2
    exit 1
fi
"$runner" -m "$study/qwen2.5-1.5b-q8_0.gguf" --host 127.0.0.1 --port "$port" -ngl 99 -c 16384 -np 16 -t 4 >>"$study/qwen-server.log" 2>&1 &
server_pid=$!
trap 'kill "$server_pid" 2>/dev/null || true; wait "$server_pid" || true' EXIT
echo "$server_pid" >"$study/qwen-server.pid"
for retries in {1..100}; do
    if curl --noproxy '*' -fsS "http://127.0.0.1:$port/health" >/dev/null 2>&1; then break; fi
    kill -0 "$server_pid"
    sleep 1
done
python3 "$scope/generate.py" "$study/source.json" "$study/questions.jsonl" --port "$port" "${options[@]}" >>"$study/generate.log" 2>&1
