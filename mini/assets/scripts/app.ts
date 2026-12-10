// What every feature of the game works with once the player is logged in: the connection, the player's data, the windows.
import type { GameplaySession } from "./shared/session";
import type { Store } from "./store";
import type { Windows } from "./windows";
import type { OperationLog } from "./operationlog";
import { actionErrorMessage } from "./polishstate";

export interface App {
  session: GameplaySession;
  store: Store;
  windows: Windows;
  log: OperationLog;
  query: URLSearchParams; // the page's own ?key=value, for the dev conveniences
  openFeedback?(): void;
  reopenOrder?(orderNo: string): Promise<string>;
  toast(text: string): void;
  ensureConnected(): Promise<void>;
}

// run what a tap started; what goes wrong (the server did not answer, a file did not load) is told to the player instead of being lost
export function attempt(app: App, f: () => Promise<unknown>): void {
  const failed = (e: unknown) => {
    app.log.record("actionFailed");
    console.warn(e);
    app.toast(actionErrorMessage(e));
  };
  try { void f().catch(failed); } catch (e) { failed(e); }
}
