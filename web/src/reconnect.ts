import { LoginRejectedError } from "./login.ts";
import type { Session } from "./session.ts";

export type ConnectionState = "connected" | "disconnected" | "reconnecting" | "login-required" | "kicked";

// Owns liveness and recovery for one entered role. Only rejoin and its reads
// run during recovery. Pending gameplay requests belong to the old socket.
export class Reconnect {
  private state: ConnectionState = "connected";
  private recovery?: Promise<void>;
  private probe?: Promise<void>;
  private timer: ReturnType<typeof setInterval>;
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
    this.unwatch = session.sock.watchState(state => {
      if (this.state === "connected" && (state === "error" || state.startsWith("closed"))) {
        this.setState("disconnected");
      }
    });
    this.unkick = session.on(10310, m => {
      this.setState("kicked", String(m.msg || "服务器已断开本次连接。"));
      session.close();
    });
    this.timer = setInterval(() => { void this.check(); }, 30000);
    if (!session.sock.isOpen) this.setState("disconnected");
  }

  private setState(state: ConnectionState, message?: string) {
    this.state = state;
    this.changed(state, message);
  }

  ensureConnected = (): Promise<void> => {
    if (this.disposed || this.state === "login-required") return Promise.reject(new Error("请重新登录"));
    if (this.recovery) return this.recovery;
    if (this.state === "connected" && this.session.sock.isOpen) return Promise.resolve();
    // A server kick can be caused by another open tab. Require a deliberate retry.
    if (this.state === "kicked") return Promise.reject(new Error("请手动重新连接"));
    this.recovery = Promise.resolve().then(async () => {
      try {
        if (this.disposed) throw new Error("游戏已关闭");
        await this.rejoin();
        if (!this.session.sock.isOpen || this.disposed) throw new Error("游戏连接已断开");
        this.setState("connected");
      } catch (error) {
        this.session.close();
        if (!this.disposed && this.state !== "kicked") {
          if (error instanceof LoginRejectedError) this.setState("login-required", error.message);
          else this.setState("disconnected", "连接未恢复，请检查网络后重试。");
        }
        throw error;
      }
    }).finally(() => { this.recovery = undefined; });
    this.setState("reconnecting");
    return this.recovery;
  };

  retry = (): Promise<void> => {
    if (this.state === "kicked") this.state = "disconnected";
    return this.ensureConnected();
  };

  private check(): Promise<void> {
    if (this.disposed || this.state !== "connected" || !this.foreground()) return Promise.resolve();
    if (!this.probe) {
      this.probe = this.session.request(1169, {}, 1169, 5000).then(() => {}).catch(() => {
        if (!this.disposed && this.state === "connected" && this.foreground()) this.disconnect();
      }).finally(() => { this.probe = undefined; });
    }
    return this.probe;
  }

  // A browser may still report OPEN after suspension or a network switch.
  resume = async () => {
    if (this.disposed || !this.foreground()) return;
    await this.check();
    if (this.state === "disconnected" && this.foreground()) await this.ensureConnected().catch(() => {});
  };

  disconnect = () => {
    if (this.state === "connected") this.setState("disconnected");
    this.session.close();
  };

  dispose() {
    this.disposed = true;
    clearInterval(this.timer);
    this.unwatch();
    this.unkick();
    this.session.close();
  }
}
