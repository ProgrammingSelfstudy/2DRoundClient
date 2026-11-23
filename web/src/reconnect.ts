import { LoginRejectedError } from "./login.ts";
import type { Session } from "./session.ts";

export type ConnectionState = "connected" | "reconnecting" | "login-required";

const FIRST_RETRY = 1000;
const MAX_RETRY = 15000;

// Owns liveness and recovery for one entered role. Only rejoin and its reads
// run during recovery. Pending gameplay requests belong to the old socket.
export class Reconnect {
  private state: ConnectionState = "connected";
  private restoring = false;
  private probe?: Promise<void>;
  private heartbeat: ReturnType<typeof setInterval>;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private delay = FIRST_RETRY;
  private unwatch: () => void;
  private unkick: () => void;
  private disposed = false;
  private readonly session: Session;
  private readonly rejoin: () => Promise<void>;
  private readonly foreground: () => boolean;
  private readonly changed: (state: ConnectionState, message?: string) => void;

  constructor(
    session: Session,
    rejoin: () => Promise<void>,
    foreground: () => boolean,
    changed: (state: ConnectionState, message?: string) => void,
  ) {
    this.session = session;
    this.rejoin = rejoin;
    this.foreground = foreground;
    this.changed = changed;
    this.unwatch = session.onDisconnect(() => { if (this.state === "connected") this.disconnect(); });
    this.unkick = session.on(10310, msg => this.requireLogin(String(msg.msg || "服务器已断开本次登录。")));
    this.heartbeat = setInterval(() => { void this.check(); }, 30000);
    const kick = session.last.get(10310);
    if (kick) this.requireLogin(String(kick.msg || "服务器已断开本次登录。"));
    else if (!session.sock.isOpen) this.disconnect();
  }

  private setState(state: ConnectionState, message?: string) {
    this.state = state;
    this.changed(state, message);
  }

  ensureConnected = async (): Promise<void> => {
    if (!this.ready) throw new Error(this.state === "login-required" ? "请重新登录" : "连接未恢复，请稍后重试");
  };

  get ready(): boolean {
    return !this.disposed && this.state === "connected" && this.session.sock.isOpen;
  }

  private schedule() {
    if (this.disposed || this.state !== "reconnecting" || !this.foreground() || this.restoring || this.retryTimer !== undefined) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      if (this.foreground() && !this.disposed && this.state === "reconnecting") void this.restore();
    }, this.delay);
  }

  private cancelRetry() {
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
  }

  private async restore() {
    this.restoring = true;
    try {
      await this.rejoin();
      if (this.disposed || this.state !== "reconnecting") return;
      if (!this.session.sock.isOpen) throw new Error("not connected");
      this.delay = FIRST_RETRY;
      this.setState("connected");
    } catch (error) {
      if (this.disposed || this.state !== "reconnecting") return;
      if (error instanceof LoginRejectedError) this.requireLogin(error.message);
      else {
        this.session.close();
        this.delay = Math.min(this.delay * 2, MAX_RETRY);
      }
    } finally {
      this.restoring = false;
      this.schedule();
    }
  }

  private requireLogin(message: string) {
    if (this.disposed || this.state === "login-required") return;
    this.cancelRetry();
    clearInterval(this.heartbeat);
    this.setState("login-required", message);
    this.session.close();
  }

  private check(): Promise<void> {
    if (this.disposed || this.state !== "connected" || !this.foreground()) return Promise.resolve();
    if (!this.session.sock.isOpen) {
      this.disconnect();
      return Promise.resolve();
    }
    if (!this.probe) {
      this.probe = this.session.request(1169, {}, 1169, 5000).then(() => {}).catch(() => {
        if (!this.disposed && this.state === "connected" && this.foreground()) this.disconnect();
      }).finally(() => { this.probe = undefined; });
    }
    return this.probe;
  }

  // A browser may still report OPEN after suspension or a network switch.
  resume = (): Promise<void> => {
    if (this.disposed || !this.foreground()) {
      this.cancelRetry();
      return Promise.resolve();
    }
    this.schedule();
    return this.check();
  };

  disconnect = () => {
    if (this.disposed || this.state === "login-required") return;
    if (this.state === "connected") this.setState("reconnecting");
    if (!this.foreground()) this.cancelRetry();
    this.session.close();
    this.schedule();
  };

  dispose() {
    this.disposed = true;
    clearInterval(this.heartbeat);
    this.cancelRetry();
    this.unwatch();
    this.unkick();
    this.session.close();
  }
}
