import { EditBox, EventTouch, Input, KeyCode, Node, Sprite, input } from "cc";
import { canvasButton, canvasColors, canvasEdit, canvasModal, canvasRows, canvasScroll, canvasText } from "./canvasui";
import { H, W } from "./design";

export type FeedbackResult =
  | { status: "sent"; id: number }
  | { status: "rejected" | "unknown"; message: string };

interface FeedbackOptions {
  snapshot(): string;
  submit(title: string, content: string, operationLog: string): Promise<FeedbackResult>;
  draftKey: string;
  hideTrigger?(): boolean;
}

interface Draft {
  title: string;
  content: string;
  operationLog: string;
  unknown: boolean;
}

const TITLE_LIMIT = 50;
const CONTENT_LIMIT = 500;
const emptyDraft = (): Draft => ({ title: "", content: "", operationLog: "", unknown: false });
const limit = (value: string, maximum: number) => Array.from(value).slice(0, maximum).join("");

function readDraft(key: string): Draft {
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? "null") as Partial<Draft> | null;
    if (stored && typeof stored.title === "string" && typeof stored.content === "string") {
      return {
        title: limit(stored.title, TITLE_LIMIT),
        content: limit(stored.content, CONTENT_LIMIT),
        operationLog: typeof stored.operationLog === "string" ? stored.operationLog : "",
        unknown: stored.unknown === true,
      };
    }
  } catch { /* Storage can be unavailable. */ }
  return emptyDraft();
}

let disposeCurrent: (() => void) | undefined;

export function mountFeedback(parent: Node, options: FeedbackOptions) {
  disposeCurrent?.();
  const dialog = canvasModal(parent, "feedback", 636, 658);
  const { panel } = dialog;
  canvasText(panel, "heading", "游戏反馈", -46, 278, 468, 52, 34);
  canvasButton(panel, "close", "关闭", 242, 278, 88, 50, close);
  const titleLabel = canvasText(panel, "title_label", "标题", -148, 204, 272, 38);
  const titleCount = canvasText(panel, "title_count", "", 235, 204, 98, 38, 22, canvasColors.muted);
  const title = canvasEdit(panel, "title", "简要描述问题", 0, 150, 564, 58, { limit: TITLE_LIMIT * 2 });
  const contentLabel = canvasText(panel, "content_label", "发生的问题", -148, 88, 272, 38);
  const contentCount = canvasText(panel, "content_count", "", 235, 88, 98, 38, 22, canvasColors.muted);
  const content = canvasEdit(panel, "content", "说明发生了什么，怎样能再次遇到", 0, -5, 564, 130,
    { multiline: true, limit: CONTENT_LIMIT * 2 });
  const details = canvasButton(panel, "operation_log", "查看本次附带的操作记录", 0, -112, 564, 54, viewLog);
  const status = canvasText(panel, "status", "", 0, -188, 564, 84, 25, canvasColors.muted);
  const copy = canvasButton(panel, "copy", "复制草稿", -185, -273, 184, 62, () => { void copyDraft(); });
  const startNew = canvasButton(panel, "new", "新建反馈", 0, -273, 172, 62, newDraft);
  const send = canvasButton(panel, "submit", "提交反馈", 185, -273, 188, 62, () => { void submit(); }, true);
  const trigger = canvasButton(parent, "feedback_trigger", "反馈", -W / 2 + 28, 0, 56, 82, () => { if (!dragged) open(); });
  const fields = [titleLabel.node, titleCount.node, title.node, contentLabel.node, contentCount.node, content.node, details.node];
  let extra: ReturnType<typeof canvasModal> | undefined;
  let draft = readDraft(options.draftKey);
  let state: "editing" | "sending" | "rejected" | "unknown" | "sent" = draft.unknown ? "unknown" : "editing";
  let confirmNew = false;
  let disposed = false;

  const hasText = () => Boolean(draft.title || draft.content);
  const persist = () => {
    try {
      if (hasText() || draft.unknown) localStorage.setItem(options.draftKey, JSON.stringify(draft));
      else localStorage.removeItem(options.draftKey);
    } catch { /* The current form still holds the draft. */ }
  };
  const message = (text: string, error = false) => {
    status.string = text;
    status.color = error ? canvasColors.error : canvasColors.muted;
  };
  const counters = () => {
    titleCount.string = Array.from(title.string).length + " / " + TITLE_LIMIT;
    contentCount.string = Array.from(content.string).length + " / " + CONTENT_LIMIT;
  };
  const render = () => {
    const editable = state === "editing" || state === "rejected";
    const sent = state === "sent";
    fields.forEach(field => { field.active = !sent; });
    title.enabled = content.enabled = editable;
    send.button.interactable = state !== "sending";
    send.node.active = state !== "unknown" && !sent;
    send.label.string = state === "sending" ? "提交中…" : state === "rejected" ? "重试提交" : "提交反馈";
    copy.node.active = (state === "unknown" || state === "rejected") && hasText();
    startNew.node.active = state === "unknown";
    startNew.label.string = confirmNew ? "清空并新建" : "新建反馈";
    counters();
  };
  const showDraft = () => {
    title.string = draft.title;
    content.string = draft.content;
    title.node.getComponent(Sprite)!.color = content.node.getComponent(Sprite)!.color = canvasColors.panel;
    render();
  };
  const begin = () => {
    draft = emptyDraft();
    state = "editing";
    confirmNew = false;
    message("");
    try { draft.operationLog = options.snapshot(); } catch { /* Feedback remains available. */ }
    showDraft();
  };
  function open() {
    if (disposed || dialog.root.active) return;
    if (state === "sent" || (state === "editing" && !hasText())) begin();
    else {
      showDraft();
      if (state === "unknown" && !status.string) message("上次反馈可能已经送达。可先复制草稿并核对。", true);
    }
    dialog.show(true);
    updateTrigger();
  }
  function closeExtra() {
    extra?.root.destroy();
    extra = undefined;
  }
  function close() {
    closeExtra();
    title.blur();
    content.blur();
    dialog.show(false);
    confirmNew = false;
    render();
    updateTrigger();
  }
  function viewLog() {
    closeExtra();
    const detail = extra = canvasModal(parent, "feedback_log", 636, 672);
    canvasText(detail.panel, "heading", "操作记录", -48, 281, 464, 52, 32);
    canvasButton(detail.panel, "close", "返回", 242, 281, 88, 50, closeExtra);
    canvasText(detail.panel, "help", "仅包含近期游戏操作，用于排查反馈的问题。", 0, 222, 564, 48, 22, canvasColors.muted);
    const scroll = canvasScroll(detail.panel, "log", 0, -39, 564, 454);
    canvasRows(scroll, (draft.operationLog || "暂无操作记录").split("\n").map(text => ({ text })));
    detail.show(true);
  }
  function bindEdit(field: EditBox, key: "title" | "content", maximum: number) {
    field.node.on(EditBox.EventType.TEXT_CHANGED, () => {
      if (!field.enabled) return;
      const value = limit(field.string, maximum);
      if (value !== field.string) field.string = value;
      draft[key] = value;
      field.node.getComponent(Sprite)!.color = canvasColors.panel;
      counters();
      persist();
    });
  }
  bindEdit(title, "title", TITLE_LIMIT);
  bindEdit(content, "content", CONTENT_LIMIT);
  title.node.on(EditBox.EventType.EDITING_RETURN, () => content.focus());

  async function copyDraft() {
    const value = [draft.title, draft.content, draft.operationLog && "操作记录\n" + draft.operationLog].filter(Boolean).join("\n\n");
    try {
      await navigator.clipboard.writeText(value);
      if (!disposed && dialog.root.active) message("草稿已复制。");
    } catch {
      if (disposed || !dialog.root.active) return;
      closeExtra();
      const detail = extra = canvasModal(parent, "feedback_copy", 636, 532);
      canvasText(detail.panel, "heading", "请选中文字后手动复制。", -50, 208, 456, 54, 28);
      canvasButton(detail.panel, "close", "返回", 242, 208, 88, 50, closeExtra);
      const field = canvasEdit(detail.panel, "draft", "", 0, -27, 564, 366, { multiline: true, limit: value.length });
      field.string = value;
      detail.show(true);
      field.focus();
    }
  }
  function newDraft() {
    if (!confirmNew) {
      confirmNew = true;
      message("新建会清空当前草稿。需要保留时请先复制。", true);
      render();
      return;
    }
    begin();
    persist();
  }
  async function submit() {
    if (state !== "editing" && state !== "rejected") return;
    draft.title = limit(title.string, TITLE_LIMIT);
    draft.content = limit(content.string, CONTENT_LIMIT);
    persist();
    const invalid = !draft.title.trim() ? title : !draft.content.trim() ? content : null;
    if (invalid) {
      invalid.node.getComponent(Sprite)!.color = canvasColors.line;
      message(invalid === title ? "请输入标题。" : "请输入发生的问题。", true);
      invalid.focus();
      return;
    }
    if (navigator.onLine === false) {
      state = "rejected";
      message("网络已断开。草稿已保留，联网后可以重试。", true);
      render();
      return;
    }
    title.blur();
    content.blur();
    state = "sending";
    message("正在提交反馈…");
    // A reload during a request must not turn an unknown submission into a safe retry.
    draft.unknown = true;
    persist();
    render();
    let result: FeedbackResult;
    try {
      result = await options.submit(draft.title.trim(), draft.content.trim(), draft.operationLog);
    } catch {
      result = { status: "unknown", message: "暂时无法确认反馈是否送达。" };
    }
    if (disposed) return;
    if (result.status === "sent") {
      draft = emptyDraft();
      state = "sent";
      message("反馈已提交，编号 #" + result.id + "。");
    } else {
      draft.unknown = result.status === "unknown";
      state = result.status;
      message(result.message || (draft.unknown ? "暂时无法确认反馈是否送达。" : "提交失败，请重试。"), true);
    }
    persist();
    showDraft();
  }

  const edgeKey = "2dround.feedback.edgeTop";
  let edgeTop = 0.45;
  try {
    const saved = Number(localStorage.getItem(edgeKey));
    if (saved > 0 && saved < 1) edgeTop = saved;
  } catch { /* Storage unavailable: keep the default. */ }
  let displacement = 0;
  let dragged = false;
  const clamp = (position: number) => Math.max(0.12, Math.min(0.79, position));
  function updateTrigger() {
    trigger.node.active = !dialog.root.active && !(options.hideTrigger?.() ?? false);
    trigger.node.setPosition(-W / 2 + 28, H * (0.5 - clamp(edgeTop)), 0);
  }
  trigger.node.on(Node.EventType.TOUCH_START, () => { displacement = 0; dragged = false; });
  trigger.node.on(Node.EventType.TOUCH_MOVE, (event: EventTouch) => {
    const dy = event.getUIDelta().y;
    displacement += dy;
    if (!dragged && Math.abs(displacement) < 12) return;
    edgeTop = clamp(edgeTop - (dragged ? dy : displacement) / H);
    dragged = true;
    updateTrigger();
  });
  const savePosition = () => {
    if (!dragged) return;
    try { localStorage.setItem(edgeKey, String(edgeTop)); } catch { /* Position is a convenience only. */ }
  };
  trigger.node.on(Node.EventType.TOUCH_END, savePosition);
  trigger.node.on(Node.EventType.TOUCH_CANCEL, savePosition);
  const escape = (event: { keyCode: KeyCode }) => {
    if (event.keyCode !== KeyCode.ESCAPE) return;
    if (extra) closeExtra();
    else if (dialog.root.active) close();
  };
  input.on(Input.EventType.KEY_DOWN, escape);
  updateTrigger();
  const triggerTimer = setInterval(updateTrigger, 250);
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    clearInterval(triggerTimer);
    input.off(Input.EventType.KEY_DOWN, escape);
    closeExtra();
    dialog.root.destroy();
    trigger.node.destroy();
    if (disposeCurrent === dispose) disposeCurrent = undefined;
  };
  parent.once(Node.EventType.NODE_DESTROYED, dispose);
  disposeCurrent = dispose;
  return { open, dispose };
}
