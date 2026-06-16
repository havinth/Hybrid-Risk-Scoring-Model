# Hybrid Risk Local Agent

The local Risk Agent connects dependency metadata from software folders to the Hybrid Risk Platform. It runs as a standalone desktop-style web dashboard at `http://localhost:7788`.

The agent does not attack applications, execute source code, or inspect private source files. It reads supported dependency metadata files and sends them to the platform using a project-scoped `risk_agent_...` token.

## Supported Files

The agent recursively checks the configured watch folder for all supported files. It skips dependency/build folders such as `node_modules`, `.git`, `dist`, `build`, `coverage`, and virtual environment folders.

1. `package.json`
2. `package-lock.json`
3. `npm-shrinkwrap.json`
4. `requirements.txt`
5. `bom.json`
6. `cyclonedx.json`
7. `osv.json`
8. `advisory.json`
9. `ghsa.json`

`package.json` is sent as `package_json`, `requirements.txt` is sent as `requirements_txt`, SBOM/lock file inputs are sent as `cyclonedx_json`, and OSV/GitHub advisory files are sent as `osv_json`. `package-lock.json` and `npm-shrinkwrap.json` are converted locally into a CycloneDX-style component list before submission, so locked transitive npm dependencies are scanned too. OSV-shaped JSON is also detected inside any `.json` file in the watched folder and routed as advisory evidence.

## Install

```powershell
cd C:\Users\havin\Downloads\hybrid-risk-app\risk-agent
npm install
```

## Start the Agent

```powershell
npm start
```

Open the local agent UI:

```text
http://localhost:7788
```

The platform backend must also be running at the URL configured in the agent, usually:

```text
http://localhost:8080
```

## Keep the Agent Running After Login

Install the Windows startup watchdog:

```powershell
cd C:\Users\havin\Downloads\hybrid-risk-app\risk-agent
npm run install:startup
```

This starts a hidden watchdog process and installs a startup entry for the current Windows user. The watchdog checks `http://localhost:7788/api/status`; if the agent is down, it starts it again. Logs are written to:

```text
risk-agent\logs
```

To remove the startup entry:

```powershell
npm run uninstall:startup
```

## Configure the Agent

1. In the Hybrid Risk Platform, open `http://localhost:5173/app/agents`.
2. Create an agent and copy the token immediately.
3. Open the local agent UI at `http://localhost:7788`.
4. Paste the `risk_agent_...` token into `Agent Token`.
5. Set `Risk Platform API URL` to `http://localhost:8080`.
6. Set `Source App Name`, for example `DVNA`.
7. Set `Machine Name`, or keep the detected local machine name.
8. Set `Watch Folder` to the local source folder that contains dependency metadata.
9. Set `Scan Interval Seconds`, for example `60`.
10. Click `Save Config`.

Do not paste a browser URL such as a DVNA app URL into `Watch Folder`. Use the local source folder that contains `package.json`, `requirements.txt`, `bom.json`, or `cyclonedx.json`.

Example DVNA source folder:

```text
C:\Users\havin\Downloads\Vulnerbel-app\dvna\dvna-master
```

## Test the Connection

1. Confirm the backend API is running.
2. In the local agent UI, click `Test Connection`.
3. The header status should change to `Agent Connected`.
4. The `Last Heartbeat` card should show the accepted heartbeat timestamp.
5. The Recent Activity card should show `Heartbeat accepted by platform`.

## Run a Manual Scan

1. Confirm the watch folder contains at least one supported dependency file.
2. Click `Scan Now`.
3. The `Supported Files` card should show every detected file, such as `package.json` and `package-lock.json`.
4. The `Last Scan Result` card should show `Scan submitted successfully` or a safe failure message.
5. Recent Activity should show the submitted scan event.

Manual scans submit every detected supported file to the backend, even when a file hash is unchanged.
Scheduled scans also submit every detected supported file by default. To restore the old hash-based scheduled skip behavior, set `skipUnchangedScheduledScans` to `true` in `risk-agent/config.json`.

## Optional Scheduled Scan Skipping

Scheduled scans can skip submission per file when the dependency metadata file has not changed.

1. Set `skipUnchangedScheduledScans` to `true` in `risk-agent/config.json`.
2. Save a valid config with `Scan Interval Seconds` set to a short value such as `60`.
3. Click `Scan Now` once to store the current file hash.
4. Leave the dependency files unchanged.
5. Wait for the next scheduled interval.
6. Confirm the `Last Scan Result` card shows `No dependency changes detected` with the `Skipped` badge.
7. Confirm Recent Activity shows messages like `No dependency changes detected in package.json. Scan skipped.`

The agent stores the last submitted file path, SHA256 hash, and submit time in:

```text
risk-agent/config.json
```

## Confirm the Platform Shows the Agent Online

1. Open the platform Agents page:

```text
http://localhost:5173/app/agents
```

2. Confirm the agent shows `Online`.
3. Confirm `lastSeenAt`, `machineName`, and `sourceApp` are populated.
4. After a scan, confirm `lastScanAt` and scan counts update where the platform displays them.

## Local API Routes

The local agent serves these routes:

- `GET /`
- `GET /api/config`
- `POST /api/config`
- `POST /api/test-connection`
- `POST /api/scan-now`
- `GET /api/status`

## Token Handling

- The config form accepts the full token locally.
- The setup token input is masked by default and can be shown only inside that input.
- Status cards display only a masked token.
- Logs do not print the full token.
- `risk-agent/config.json` is ignored by git.

## Common Errors

- `Invalid agent token`: create a new agent token and paste it exactly.
- `Agent token must start with risk_agent_`: use the platform-generated agent token.
- `No supported dependency metadata file found`: choose a folder containing `package.json`, `package-lock.json`, `requirements.txt`, `bom.json`, `cyclonedx.json`, `osv.json`, `advisory.json`, or `ghsa.json`.
- `content must include at least one package.json dependency section`: the selected `package.json` has no supported dependency fields.
- `fetch failed`: verify the platform backend is running at the configured API URL.
- Agent appears offline: heartbeat is older than the platform online threshold or the local agent is not running.

## Known Limitations

- The dashboard has no separate local user authentication; it is intended for local machine use.
- The bell, avatar, and profile menu are visual dashboard controls only.
- The UI does not browse for folders; paste the Windows folder path manually.
- The agent only reads the first supported dependency metadata file found in the configured order.
