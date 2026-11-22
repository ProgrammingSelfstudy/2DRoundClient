export const socialStyle = `
.round-social {
  --wood: #2a1b13;
  --panel: #36241a;
  --ink: #fff0d5;
  --muted: #e1c5a5;
  --edge: #8d633d;
  --gold: #efbc72;
  --error: #ffbaa7;
  position: fixed;
  inset: 0;
  z-index: 10900;
  pointer-events: none;
  color: var(--ink);
  color-scheme: dark;
  font: 16px/1.4 "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
}
.round-social [hidden] { display: none !important; }
.round-social button, .round-social input {
  box-sizing: border-box;
  min-height: 44px;
  border: 1px solid var(--edge);
  border-radius: 8px;
  padding: 6px 10px;
  background: var(--panel);
  color: var(--ink);
  font: inherit;
}
.round-social button { cursor: pointer; white-space: nowrap; touch-action: manipulation; }
.round-social button:hover:enabled { background: #68452a; }
.round-social button:disabled { color: var(--muted); opacity: .7; cursor: default; }
.round-social button[aria-pressed="true"], .round-social button.primary {
  color: var(--wood);
  background: var(--gold);
  border-color: var(--gold);
  font-weight: 650;
}
.round-social button[aria-pressed="true"]:hover, .round-social button.primary:hover:enabled { background: #ffda9f; }
.round-social :focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }
.round-social ::selection { color: var(--wood); background: var(--gold); }
.round-social input { width: 100%; min-width: 0; caret-color: var(--gold); }
.round-social input::placeholder { color: var(--muted); opacity: 1; }
.round-social .social-launch {
  position: absolute;
  left: max(calc(env(safe-area-inset-left) + 8px), calc((100vw - 56.25vh) / 2 + 8px));
  bottom: max(calc(env(safe-area-inset-bottom) + 8px), calc(min(29vw, 16.3125vh) + 8px));
  display: flex;
  gap: 6px;
  pointer-events: auto;
}
.round-social .social-launch button { background: var(--wood); font-weight: 600; min-width: 52px; }
.round-social .badge {
  display: inline-block;
  margin-inline-start: 4px;
  padding: 1px 5px;
  border-radius: 12px;
  color: #fff5e5;
  background: #a73524;
  font-size: 12px;
  line-height: 16px;
  font-variant-numeric: tabular-nums;
  vertical-align: 1px;
}
.round-social dialog {
  --top: max(10px, env(safe-area-inset-top));
  --bottom: max(10px, env(safe-area-inset-bottom));
  position: fixed;
  box-sizing: border-box;
  inset: auto 0;
  top: calc(var(--viewport-top, 0px) + (var(--viewport-height, 100vh) + var(--top) - var(--bottom)) / 2);
  transform: translateY(-50%);
  width: min(460px, calc(100vw - 20px), max(320px, calc(56.25vh - 16px)));
  height: min(620px, calc(var(--viewport-height, 100vh) - var(--top) - var(--bottom)));
  max-height: none;
  margin: 0 auto;
  padding: 12px;
  overflow: auto;
  overscroll-behavior: contain;
  color: var(--ink);
  background: var(--wood);
  border: 1px solid var(--edge);
  border-radius: 14px;
  pointer-events: auto;
}
.round-social dialog[open], .round-social .social-view { display: flex; flex-direction: column; gap: 10px; }
.round-social dialog::backdrop { background: rgb(16 10 7 / .72); }
.round-social .social-view { flex: 1; min-height: 0; }
.round-social .social-header, .round-social nav, .round-social form,
.round-social .chat-context, .round-social .social-summary, .round-social .social-actions,
.round-social .social-confirm { display: flex; align-items: center; gap: 6px; }
.round-social .social-header { justify-content: space-between; padding-bottom: 10px; border-bottom: 1px solid var(--edge); }
.round-social button.close { background: transparent; }
.round-social .social-tabs { gap: 4px; }
.round-social .social-tabs button { flex: 1; padding-inline: 3px; font-size: 14px; }
.round-social .social-summary { justify-content: space-between; color: var(--muted); font-size: 13px; }
.round-social .social-summary button { font-size: 14px; }
.round-social .social-scroll {
  min-height: 0;
  flex: 1;
  overflow: auto;
  scrollbar-color: var(--edge) transparent;
  overscroll-behavior: contain;
  padding: 3px;
}
.round-social .person-row { padding: 9px 2px; border-bottom: 1px solid #60462f; }
.round-social .person-row:last-child { border-bottom: 0; }
.round-social .person-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.round-social .person-name { font-weight: 650; overflow-wrap: anywhere; }
.round-social .person-meta, .round-social .empty, .round-social .social-status, .round-social time {
  color: var(--muted);
  font-size: 14px;
}
.round-social .social-actions { flex-wrap: wrap; justify-content: end; }
.round-social .social-actions button { font-size: 14px; }
.round-social .social-extra { margin-top: 6px; }
.round-social .person-row > .conversation {
  width: 100%;
  display: block;
  text-align: start;
  padding: 8px;
  background: transparent;
  border: 0;
}
.round-social .conversation .person-meta { display: block; overflow: hidden; text-overflow: ellipsis; }
.round-social .empty { text-align: center; margin: 20px 6px; }
.round-social .chat-context { justify-content: space-between; }
.round-social .chat-context strong { min-width: 0; flex: 1; overflow-wrap: anywhere; }
.round-social .chat-line { margin-bottom: 11px; }
.round-social .chat-line.mine { text-align: end; }
.round-social .chat-line p { margin: 0; overflow-wrap: anywhere; }
.round-social .chat-line time { margin-inline-start: 7px; font-size: 12px; font-variant-numeric: tabular-nums; }
.round-social .chat-line button {
  min-height: 44px;
  max-width: 100%;
  padding: 0;
  color: var(--gold);
  border: 0;
  background: transparent;
  text-decoration: underline;
  text-underline-offset: 3px;
  white-space: normal;
  overflow-wrap: anywhere;
  text-align: start;
}
.round-social .chat-line button:hover:enabled { background: transparent; color: #ffda9f; }
.round-social .chat-line.mine span { color: var(--gold); }
.round-social .social-count { color: var(--muted); font-size: 12px; min-width: 2ch; text-align: end; }
.round-social .social-confirm { flex-wrap: wrap; padding: 8px; background: var(--panel); border-radius: 8px; }
.round-social .social-confirm span { flex: 1 1 100%; overflow-wrap: anywhere; }
.round-social .social-status { margin: 0; overflow-wrap: anywhere; }
.round-social .social-status:empty { display: none; }
.round-social .social-status[data-error="true"] { color: var(--error); }
.round-social .sr-only { position: absolute; width: 1px; height: 1px; clip-path: inset(50%); overflow: hidden; }
@media (max-width: 360px) {
  .round-social dialog { padding: 9px; }
  .round-social .person-head { flex-wrap: wrap; }
}
`;
