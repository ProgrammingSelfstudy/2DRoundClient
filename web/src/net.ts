// WebSocket transport. The gateway puts the same byte stream as TCP inside binary messages, so frames are cut with FrameParser.
import { decode, encode, type Msg } from "./proto/codec.ts";
import { FrameParser, encodeFrame } from "./proto/frame.ts";
import { recv, send } from "./proto/schema.ts";

export interface Logged {
  t: number;
  dir: "c2s" | "s2c";
  cmd: number;
  size: number;
  msg: Msg | null;
  error?: string;
}

export class GameSocket {
  private ws: WebSocket | null = null;
  private stateListeners = new Set<(state: string) => void>();
  onLog: (e: Logged) => void = () => {};
  onState: (s: string) => void = () => {};
  onFrame: (cmd: number, msg: Msg | null) => void = () => {};

  get isOpen(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  watchState(listener: (state: string) => void): () => void {
    this.stateListeners.add(listener);
    return () => { this.stateListeners.delete(listener); };
  }

  private emitState(state: string) {
    for (const listener of Array.from(this.stateListeners)) listener(state);
    this.onState(state);
  }

  connect(url: string) {
    this.close();
    this.emitState("connecting");
    const parser = new FrameParser();
    const ws = new WebSocket(url);
    ws.binaryType = "arraybuffer";
    // a socket that was replaced or closed by us must not touch the state of the current one
    ws.onopen = () => this.ws === ws && this.emitState("open");
    ws.onclose = e => {
      if (this.ws !== ws) return;
      this.ws = null;
      // 1000 is a normal close; 1005 is what a browser reports when a close arrives without a status code. Neither is a fault.
      this.emitState(e.code === 1000 || e.code === 1005 ? `closed-ok (${e.code})` : `closed (${e.code})`);
    };
    ws.onerror = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      ws.close(1000, "client closed");
      this.emitState("error");
    };
    ws.onmessage = ev => {
      if (this.ws !== ws) return;
      try {
        for (const f of parser.push(new Uint8Array(ev.data as ArrayBuffer))) {
          if (this.ws !== ws) return;
          const fields = recv[f.cmd];
          let msg: Msg | null = null, error: string | undefined;
          if (!fields) error = "no schema for this command";
          else try { msg = decode(fields, f.payload); } catch (e) { error = (e as Error).message; }
          this.onLog({ t: Date.now(), dir: "s2c", cmd: f.cmd, size: f.payload.length, msg, error });
          this.onFrame(f.cmd, msg);
        }
      } catch (e) {
        this.onLog({ t: Date.now(), dir: "s2c", cmd: 0, size: 0, msg: null, error: (e as Error).message });
      }
    };
    this.ws = ws;
  }

  send(cmd: number, msg: Msg = {}) {
    const fields = send[cmd];
    if (!fields) throw new Error(`no send schema for ${cmd}`);
    const payload = encode(fields, msg);
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) throw new Error("not connected");
    this.ws.send(encodeFrame(cmd, payload));
    this.onLog({ t: Date.now(), dir: "c2s", cmd, size: payload.length, msg });
  }

  close() {
    const ws = this.ws;
    if (!ws) return;
    this.ws = null;
    ws.close(1000, "client closed");
    this.emitState("closed-ok (1000)");
  }
}
