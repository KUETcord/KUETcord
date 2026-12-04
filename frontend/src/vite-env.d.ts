/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** REST base, e.g. https://kuetcord-backend.onrender.com/api/v1. Defaults to same-origin /api/v1. */
  readonly VITE_API_BASE_URL?: string;
  /** Full STOMP WebSocket URL, e.g. wss://kuetcord-backend.onrender.com/ws/websocket. */
  readonly VITE_WS_URL?: string;
  /** WebSocket base, e.g. wss://kuetcord-backend.onrender.com/ws (the /websocket suffix is added). */
  readonly VITE_WS_BASE_URL?: string;
  /** 'true' turns demo / preview mode on in a production build (off by default). */
  readonly VITE_ENABLE_DEMO_MODE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
