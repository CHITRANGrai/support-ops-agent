"""One chat completion against a hosted, OpenAI-compatible model.

No API key is sent. The base URL is a public inference endpoint.
"""

from __future__ import annotations

import json
import time
import urllib.error
import urllib.request

ENDPOINT = "https://text.pollinations.ai/openai/v1/chat/completions"


def complete(instruction: str) -> tuple[str, str]:
    body = json.dumps(
        {
            "model": "openai",
            "messages": [
                {
                    "role": "system",
                    "content": "You write short support replies. Follow the instruction exactly.",
                },
                {"role": "user", "content": instruction},
            ],
            "temperature": 0,
        }
    ).encode()
    request = urllib.request.Request(
        ENDPOINT,
        data=body,
        headers={"Content-Type": "application/json"},
    )
    for attempt in range(8):
        try:
            with urllib.request.urlopen(request, timeout=90) as response:
                payload = json.loads(response.read().decode())
            break
        except urllib.error.HTTPError as error:
            if error.code in {402, 429} and attempt < 7:
                time.sleep(46)
                continue
            if error.code in {500, 502, 503, 504} and attempt < 7:
                time.sleep(15)
                continue
            raise
    text = payload["choices"][0]["message"]["content"].strip()
    return text, str(payload.get("model", "hosted"))
