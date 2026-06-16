import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path


RISK_API_BASE = os.environ.get("RISK_API_BASE", "http://localhost:8080").rstrip("/")
RISK_PROJECT_ID = os.environ.get("RISK_PROJECT_ID", "1")
RISK_TOKEN = os.environ.get("RISK_TOKEN")


def fail(message):
    print(f"Risk platform scan failed: {message}", file=sys.stderr)
    sys.exit(1)


def main():
    if not RISK_TOKEN:
        fail("RISK_TOKEN is required. Login to the hybrid risk platform and set $env:RISK_TOKEN before running this script.")

    requirements_path = Path.cwd() / "requirements.txt"
    if not requirements_path.exists():
        fail(f"requirements.txt was not found in the current folder: {Path.cwd()}")

    content = requirements_path.read_text(encoding="utf-8")
    body = {
        "sourceApp": "python-demo-app",
        "inputType": "requirements_txt",
        "content": content,
    }

    endpoint = f"{RISK_API_BASE}/api/projects/{RISK_PROJECT_ID}/intake-scan"
    payload = json.dumps(body).encode("utf-8")
    request = urllib.request.Request(
        endpoint,
        data=payload,
        method="POST",
        headers={
            "Authorization": f"Bearer {RISK_TOKEN}",
            "Content-Type": "application/json",
        },
    )

    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            response_body = response.read().decode("utf-8")
    except urllib.error.HTTPError as error:
        error_body = error.read().decode("utf-8", errors="replace")
        fail(f"API returned HTTP {error.code}: {error_body}")
    except urllib.error.URLError as error:
        fail(f"Could not connect to {endpoint}: {error.reason}")

    try:
        parsed = json.loads(response_body)
    except json.JSONDecodeError:
        print("Intake scan result:")
        print(response_body)
        return

    print("Intake scan result:")
    print(json.dumps(parsed, indent=2))


if __name__ == "__main__":
    main()
