# NodeWorld

[![CI](https://github.com/its-the-vibe/NodeWorld/actions/workflows/ci.yaml/badge.svg?branch=main)](https://github.com/its-the-vibe/NodeWorld/actions/workflows/ci.yaml)

NodeWorld is a local actor-based timed flow graph simulator. It requires Go 1.27.4 or later.

```sh
go run . --config examples/sample.yaml
go run . --config examples/sample.yaml --days 30
go run . --config examples/sample.yaml --days 30 --output result.json
go run . --config examples/sample.yaml --ws localhost:8080
go run . --config examples/sample.yaml --ws localhost:8080 --serve
```

The default config is `examples/sample.yaml`. The synthetic sample shows the YAML schema: nodes have unique IDs, optional labels, kinds and generic `meta`, and an initial integer `level`; links have existing `from` and `to` IDs, nonnegative integer `magnitude`, and `schedule_day` in the range 1 through `cycle_days`. The simulation defaults to a 30-day cycle and one day per second. Speeds must be between 0.001 and 1000 days per second. Use a `*.local.yaml` file for private configuration; these files are ignored by Git.

## City frontend example

`examples/cities.yaml` models an illustrative flow of units around eight cities
worldwide. Each city's initial `level` is its starting inventory, not real-world
data. The same routes run three times per 30-day cycle; the cycle then repeats.
The globe uses numeric `meta.lat` (-90 to 90) and `meta.lon` (-180 to 180)
coordinates in decimal degrees (latitude north and longitude east are
positive). Nodes with missing, non-numeric or out-of-range coordinates remain
in the simulation and client state, but are not drawn; routes require both
endpoints to have valid coordinates. The simulator does not validate these
conventions and `meta` remains generic JSON-compatible metadata.
The globe shows Natural Earth 1:110m land boundaries by default; clear
**Show World map** to show the blank grid instead. The overlay is bundled
locally and is available even when the simulation is disconnected.

With the frontend available in `web/`, start the local server from the repository
root:

```sh
go run . --config examples/cities.yaml --ws localhost:8080 --serve
```

In a second terminal:

```sh
cd web && npm install && npm run dev
```

Open http://localhost:5173. Requires Node.js 20.19+ or 22.12+; run
`npm test` and `npm run build` in `web/` to verify the frontend. `npm run dev`
and `npm run build` create `public/config.json` from the tracked example if it
doesn't already exist, so a clean clone and CI build need no manual setup. To
override it for local development or a deployment build, copy
`public/config.example.json` to `public/config.json` and edit the copy; these
commands preserve an existing override. The production build includes the
runtime file as `dist/config.json`. Vite binds to loopback and reverse proxies
`/ws` to the Go server at localhost:8080, preserving the server's same-origin
check. Keep both servers local only: the Go server has no authentication. Use a
single control surface:
clients share the simulation, but play/pause and speed status changes are not
synchronized across clients. As with other JavaScript clients of the protocol,
integer levels and amounts beyond JavaScript's safe integer range may be rounded.

The web app loads `public/config.json` as runtime configuration. The tracked
`public/config.example.json` is `{}`; set an optional `websocketUrl` in the
local copy to an absolute `ws://` or `wss://` URL to connect elsewhere:

```json
{
  "websocketUrl": "wss://simulation.example.com/ws"
}
```

If `websocketUrl` is missing or empty, the app connects to `/ws` on the current
host, using `wss:` for HTTPS pages and `ws:` otherwise. The file is public and
served to every browser; never put credentials or other secrets in it. A
configured cross-origin WebSocket endpoint must also allow the web app's origin
in the server's WebSocket origin allowlist. If the runtime file is missing or
invalid when served, the app displays a configuration error and does not connect.

## WebSocket server configuration

The WebSocket server is disabled unless `--ws` is supplied or a listen address
is configured. To set server options, copy `config.example.yaml` to
`config.yaml` (git-ignored); set `websocket.listen_address` to a TCP bind
address such as `"127.0.0.1:8080"`. `--ws` overrides the configured address.
With neither set, no listener starts; `--serve` requires one of them. Use
`--origins path` to load server settings from another YAML file. Addresses use
the same `host:port` format as `--ws`, and bind errors are reported at startup.
After setting the address, start the persistent server with `go run . --serve`.

By default the WebSocket server only accepts same-origin connections. To allow
other origins, list exact `scheme://host[:port]` values (no wildcards or paths)
under `websocket.allowed_origins`; requests from other origins are rejected
with 403. A missing file or empty list keeps the same-origin default.

## Docker

Build the image and run the sample interactively or headlessly:

```sh
docker build -t nodeworld .
docker run --rm -it nodeworld
docker run --rm nodeworld --days 30
```

To use your own configuration, mount it read-only and pass its container path:

```sh
docker run --rm -v "$(pwd)/config.local.yaml:/config.yaml:ro" nodeworld --config /config.yaml --days 30
```

For a persistent WebSocket server, listen on all container interfaces and publish the port only on the host's loopback interface:

```sh
docker run --rm -p 127.0.0.1:8080:8080 nodeworld --ws 0.0.0.0:8080 --serve
```

The server has no authentication; restrict access to trusted clients and networks.

### Docker Compose

Build the frontend locally, then start the city simulation and VibeServer:

```sh
cd web && npm install && npm run build && cd ..
docker compose up --build
```

Open http://localhost:5173 or http://127.0.0.1:5173. VibeServer serves the
mounted `web/dist` directory; rebuild the frontend after changing its source.
Compose mounts `web/compose-config.json` over the build's runtime config and
uses `examples/compose-server.yaml` to allow those two frontend origins. The
browser connects directly to the simulator at `127.0.0.1:8080`; both ports are
published only on host loopback. This setup is for local use, not remote
clients. Stop it with `docker compose down`.

The simulation starts paused at day 0. Each step advances the day first, then processes the scheduled links in node configuration order and, for each node, link configuration order. After the last day of the cycle, the next day is 1. Transfers can make a level negative. A transfer that would overflow an int64 level is rejected; earlier transfers in the day remain applied, and playback pauses on an overflow. A flow event reports the source level immediately after the debit and the target level immediately after the credit. Headless output is JSON containing the final `snapshot` and ordered `events`. Metadata must be JSON-compatible.

The REPL supports `step [n]`, `play [days_per_sec]`, `pause`, `reset`, `status`, `node <id>` (including outgoing links), `help [command]`, and `quit`. Use `help` to list commands or `help <command>` for details. `step` also works while playing; it does not change the playback state. `reset` restores day 0 and initial node levels, pauses playback, and preserves the current speed. EOF exits the REPL.

With `--ws`, connect to `/ws` using a WebSocket client. The server runs for the lifetime of the REPL (or headless run). It sends `{"type":"snapshot","snapshot":...}` first, then `day_tick` and `flow_event` messages with `sim_day` and, for flows, `from`, `to`, `amount`, `source_level`, and `target_level`. A reset command returns the simulation to day 0, restores initial node levels, pauses playback, and preserves the current speed; all subscribers receive a fresh snapshot after any previously queued events. Control messages are JSON:

```json
{"type":"step","days":2}
{"type":"resume"}
{"type":"pause"}
{"type":"reset"}
{"type":"set_speed","days_per_sec":5}
```

`step` defaults to one day and accepts up to 10000 days per command. Invalid commands and overflow produce an `error` message. Slow clients are disconnected if their event buffer remains full for one second; reconnect for a fresh snapshot. WebSocket connections use same-origin verification by default. There is no authentication, so bind to localhost unless access is restricted by a trusted network or proxy.

`--serve` (requires `--ws` or `websocket.listen_address`) runs a persistent WebSocket server with no REPL: it does not read stdin, so it keeps running after stdin closes, and exits cleanly on SIGINT or SIGTERM. The simulation starts paused at day 0; clients can step, play, reset and replay it, and reconnecting clients receive the current snapshot. `--serve` without either bind-address source, or combined with `--days` or `--output`, is an error. Without `--serve`, REPL and `--days` behavior is unchanged.

Run `make build`, `make test`, `make vet`, or `make fmt` for common development tasks.
Use `make run ARGS="--days 30"` to pass arguments to the simulator.
