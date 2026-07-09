# WeApRous: Python Socket Web Framework, Reverse Proxy, and Real-Time Chat

## Project Title & Description

WeApRous is a custom Python-based web stack built around low-level sockets for educational use in CO3093/CO3094 coursework. The project combines:

- A lightweight HTTP framework with decorator-based routing.
- A reverse proxy with host-based virtual routing.
- A real-time chat application that supports HTTP APIs and WebSocket messaging, with WebRTC signaling support.

This repository is designed to demonstrate how core web infrastructure can be implemented from first principles, including request parsing, response generation, static file serving, proxy forwarding, and real-time communication.

## Key Features

- Custom route registration with `@app.route(...)` in the framework core.
- Multi-threaded socket HTTP backend for handling client connections.
- Host-based reverse proxy with routing rules loaded from `config/proxy.conf`.
- Static content serving for HTML, CSS, JS, and images.
- Chat backend APIs for:
  - peer registration and heartbeat
  - peer list discovery
  - broadcast and direct messaging
  - channel and message retrieval
  - WebRTC signal relay and polling
- Dedicated async WebSocket server for real-time messaging, typing events, peer updates, and signaling relay.
- Separate startup entry points for backend, proxy, chat backend, sample app, and websocket service.

## Tech Stack

- Language: Python 3
- Networking/runtime:
  - Python `socket`, `threading`, and `asyncio`
  - `websockets` (external package)
- Framework architecture:
  - Custom framework and adapters in `daemon/`
- Frontend:
  - HTML, CSS, JavaScript
  - Browser-native APIs: Fetch, WebSocket, WebRTC (`RTCPeerConnection`)
- Configuration:
  - Host-to-backend mapping in `config/proxy.conf`

## Prerequisites

Before running this project, ensure the following are available:

1. Python 3.7 or newer
2. `pip` (Python package installer)
3. A terminal/shell environment (macOS/Linux/WSL recommended)

### Python dependencies

Install the required external package:

```bash
pip install websockets
```

Notes:

- No mandatory environment variables were found in the current codebase.
- If you plan to use reverse proxy routing, review and adjust `config/proxy.conf` for your local hostnames/IPs.

## Installation & Setup

### 1. Clone the repository

```bash
git clone <your-repo-url>
cd CO3094-weaprous
```

### 2. Create and activate a virtual environment

```bash
python3 -m venv .venv
source .venv/bin/activate
```

### 3. Install dependencies

```bash
pip install --upgrade pip
pip install websockets
```

### 4. Choose a runtime mode

#### Option A: Core backend + reverse proxy

Start backend service (default `0.0.0.0:9000`):

```bash
python3 start_backend.py
```

Start reverse proxy (default `0.0.0.0:8080`):

```bash
python3 start_proxy.py
```

Optional: run sample app service (default `0.0.0.0:8000`):

```bash
python3 start_sampleapp.py
```

#### Option B: Chat application (HTTP + WebSocket)

Start chat HTTP backend (default `0.0.0.0:8001`):

```bash
python3 start_chatapp.py
```

Start websocket server (default `0.0.0.0:8765`):

```bash
python3 start_websockets.py
```

Open the chat UI in your browser:

- `http://localhost:8001/chatapp.html`

### 5. Useful CLI overrides

All main startup scripts support host/port overrides:

```bash
python3 start_backend.py --server-ip 127.0.0.1 --server-port 9000
python3 start_proxy.py --server-ip 127.0.0.1 --server-port 8080
python3 start_chatapp.py --server-ip 127.0.0.1 --server-port 8001
python3 start_websockets.py --server-ip 127.0.0.1 --server-port 8765
```

### Operational notes

- Proxy behavior depends on `Host` header matching rules in `config/proxy.conf`.
- Existing proxy config values may need adaptation for your local network.
- The chat frontend expects websocket traffic on port `8765`.

## Project Structure

```text
hybridchatapp/
├── start_backend.py          # Launches core HTTP backend (default 9000)
├── start_proxy.py            # Launches reverse proxy (default 8080)
├── start_sampleapp.py        # Launches sample app server (default 8000)
├── start_chatapp.py          # Launches chat HTTP backend (default 8001)
├── start_websockets.py       # Launches websocket server (default 8765)
├── apps/
│   └── sampleApp.py          # Example application routes/logic
├── config/
│   └── proxy.conf            # Host-based proxy routing configuration
├── daemon/
│   ├── weaprous.py           # Core app abstraction and route registration
│   ├── backend.py            # Socket server implementation
│   ├── proxy.py              # Reverse proxy forwarding logic
│   ├── httpadapter.py        # HTTP request adapter and route dispatch
│   ├── request.py            # HTTP request parsing
│   ├── response.py           # HTTP response and static file serving
│   ├── websockets.py         # Async websocket chat/signaling server
│   ├── dictionary.py         # Helper constants/config structures
│   └── utils.py              # Utility functions
├── static/
│   ├── css/
│   │   ├── styles.css        # Global/basic styles
│   │   └── chatapp.css       # Chat UI styles
│   ├── js/
│   │   └── chatapp.js        # Chat frontend logic (HTTP + WS + WebRTC)
│   └── images/               # Static image assets
├── www/
│   ├── index.html            # Landing page
│   ├── login.html            # Login page
│   └── chatapp.html          # Main chat application page
├── cert/                     # Certificate-related assets (if used)
└── db/                       # Data storage folder (if used)
```

---

For coursework usage, you can run each service independently to study request flow, proxy routing, and real-time messaging behavior in isolation.