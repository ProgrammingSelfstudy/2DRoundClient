import { Node, UITransform } from "cc";
import { attempt, type App } from "./app";
import type { ArenaCombat } from "./arenacombat";
import { ARENA_COMBAT } from "./arenadata";
import { canvasButton, canvasChoice, canvasColors, canvasModal, canvasScroll, canvasText } from "./canvasui";
import type { FormationFeature } from "./formation";
import { uiNode } from "./moduleui";
import type { Msg } from "./shared/proto/codec";
import { trialPanel, trialSections, type TrialControl, type TrialPanelActions, type TrialSection } from "./trialpanels";
import { solidSprite } from "./ui";

const READ_TRIAL = 60726, ACT_TRIAL = 60727;

export function trialHubFeature(app: App, combat: ArenaCombat, formation: FormationFeature,
  openTrials: () => void, goGuild: () => void, order: TrialPanelActions["order"]) {
  let section: TrialSection = "legend", data: unknown, argument = 0, slot = 1, alt = false;
  let generation = 0, busy = false, error = "";
  let dialog: Node | undefined;
  const visible = () => !!page.ready()?.root.activeInHierarchy;

  const page = app.windows.define("popup", async parent => {
    const w = canvasModal(parent, "h5_trial_hub", 650, 986);
    const title = canvasText(w.panel, "title", "", -52, 441, 463, 54, 36);
    canvasButton(w.panel, "close", "关闭", 252, 441, 96, 52, close);
    const summary = canvasText(w.panel, "summary", "", 0, 376, 590, 45, 29, canvasColors.accent);
    const detail = canvasText(w.panel, "detail", "", 0, 329, 590, 49, 21, canvasColors.muted);
    const controls = uiNode(w.panel, "controls", 0, 251, 590, 90);
    const list = canvasScroll(w.panel, "trial_rows", 0, -98, 600, 584);
    const refresh = canvasButton(w.panel, "refresh", "刷新", -229, -447, 143, 54, () => attempt(app, load));
    canvasButton(w.panel, "trials", "进阶历练", 212, -447, 169, 54, openTrials);

    function guard(control: TrialControl) {
      return () => { if (!busy && visible()) control.run(); };
    }

    function draw() {
      if (!visible()) return;
      title.string = trialSections[section].title;
      refresh.button.interactable = !busy;
      const offset = list.offset();
      list.clear();
      for (const n of controls.children.slice()) n.destroy();
      if (!data || error) {
        summary.string = error || "正在读取…";
        detail.string = error ? "可以刷新重试。" : "";
        return;
      }
      const a: TrialPanelActions = {
        select(id) { argument = id; slot = 1; list.scrollTo(0); attempt(app, load); },
        changeTab() { alt = !alt; list.scrollTo(0); draw(); },
        slot(pos) { slot = pos; list.scrollTo(0); draw(); },
        heroPicker(items, selected) {
          const pick = canvasChoice(controls, parent, "trial_heroes", "英雄", 0, 23, 578, 50, value => a.select(Number(value)));
          pick.setChoices(items.map(h => ({ value: String(h.id), label: `${h.name} · ${h.star} 星` })), String(selected));
          pick.button.interactable = !busy;
        },
        prepare(kind) { attempt(app, () => formation.open(undefined, { kind, isOpen: visible })); },
        submit(target, choice = 0, season = 0) { attempt(app, () => action(target, choice, season)); },
        request(command, body, confirm) {
          if (confirm) ask(confirm, () => attempt(app, () => mutate(command, body)));
          else attempt(app, () => mutate(command, body));
        },
        territory(id, stage) { attempt(app, () => territory(id, stage)); },
        replay(id) { attempt(app, () => replay(id)); },
        order, goGuild,
      };
      const model = trialPanel(section, data, a, alt, slot);
      summary.string = model.summary;
      detail.string = model.detail ?? "";
      const all = model.controls ?? [];
      const listTop = section === "talents" && all.length ? 194 : all.length ? 205 : 286;
      const listBottom = -390;
      list.node.getComponent(UITransform)!.setContentSize(600, listTop - listBottom);
      list.node.setPosition(0, (listTop + listBottom) / 2, 0);
      const width = Math.floor(582 / Math.max(1, all.length));
      all.forEach((c, i) => {
        const button = canvasButton(controls, c.id, c.name, (i - (all.length - 1) / 2) * width,
          section === "talents" ? -29 : 0, Math.min(284, width - 8), 48, guard(c), c.primary);
        button.setEnabled(!busy && !c.disabled);
      });
      let y = 0;
      let index = 0;
      for (const row of model.rows ?? []) {
        const actions = row.buttons ?? [];
        const buttonsBelow = actions.length > 1 || (row.detail?.includes("\n") && actions.length > 0);
        const height = buttonsBelow ? 152 : row.detail?.includes("\n") ? 112 : 86;
        const node = uiNode(list.content, row.id, 300, -y - height / 2, 590, height - 5);
        solidSprite(node, index++ % 2 ? canvasColors.panel : canvasColors.paper);
        const textWidth = actions.length && !buttonsBelow ? 392 : 542;
        const x = -275 + textWidth / 2;
        canvasText(node, "name", row.title, x, height / 2 - 25, textWidth, 38, 25);
        if (row.detail) canvasText(node, "detail", row.detail, x, height / 2 - (row.detail.includes("\n") ? 70 : 58),
          textWidth, row.detail.includes("\n") ? 53 : 31, 20, canvasColors.muted);
        const buttonW = buttonsBelow ? Math.floor(552 / actions.length) : 145;
        actions.forEach((c, i) => {
          const button = canvasButton(node, c.id, c.name, buttonsBelow ? (i - (actions.length - 1) / 2) * buttonW : 209,
            buttonsBelow ? -height / 2 + 28 : 0, buttonW - 8, 48,
            () => { if (list.moved() <= 12) guard(c)(); }, c.primary);
          button.setEnabled(!busy && !c.disabled, !!c.primary && !!c.disabled);
        });
        y += height;
      }
      if (!y && model.empty) {
        canvasText(list.content, "empty", model.empty, 299, -60, 551, 74, 24, canvasColors.muted);
        y = 106;
      }
      list.resize(y);
      list.scrollTo(offset);
    }
    return { ...w, draw, resetOffset: () => { list.clear(); list.scrollTo(0); } };
  }, w => w.show(false));

  function close() {
    generation++;
    dialog?.destroy(); dialog = undefined;
    data = undefined;
    busy = false;
    page.hide();
  }

  function ask(message: string, run: () => void) {
    if (dialog || !visible()) return;
    const w = canvasModal(app.windows.layer("popup"), "confirm_trial_action", 578, 266);
    dialog = w.root;
    const hide = () => { dialog?.destroy(); dialog = undefined; };
    canvasText(w.panel, "message", message, 0, 43, 500, 127, 24);
    canvasButton(w.panel, "cancel", "取消", -124, -77, 211, 52, hide);
    canvasButton(w.panel, "confirm", "确认", 124, -77, 211, 52, () => { hide(); run(); }, true);
    w.show(true);
  }

  function requireSuccess(reply: Msg) {
    if (Number(reply.code ?? reply.result) !== 1) throw new Error(String(reply.msg || "服务器未确认操作"));
  }

  async function refresh(at: number) {
    const reply = await app.session.request(READ_TRIAL, { kind: trialSections[section].kind, argument }, READ_TRIAL);
    if (at !== generation) return;
    requireSuccess(reply);
    data = JSON.parse(String(reply.data));
    error = "";
  }

  async function load() {
    if (!visible() || busy) return;
    const at = generation;
    busy = true;
    error = "";
    page.ready()?.draw();
    try { await app.ensureConnected(); if (at === generation) await refresh(at); }
    catch (e) { if (at === generation) error = (e as Error).message; }
    finally { if (at === generation) { busy = false; page.ready()?.draw(); } }
  }

  async function perform(fn: (at: number) => Promise<void>) {
    if (!visible() || busy) return;
    const at = generation;
    busy = true;
    page.ready()?.draw();
    try {
      await app.ensureConnected();
      if (at === generation) await fn(at);
    } finally {
      if (at === generation) {
        try { await refresh(at); }
        catch (e) { error = (e as Error).message; }
      }
      if (at === generation) {
        busy = false;
        page.ready()?.draw();
      }
    }
    if (at === generation) void app.session.request(25810, {}, 25810).catch(() => {});
  }

  async function mutate(command: number, body: Msg) {
    await perform(async () => {
      const reply = await app.session.request(command, body, command);
      requireSuccess(reply);
      app.toast(String(reply.msg || "操作成功"));
    });
  }

  function replay(id: number) {
    return combat.replay(id, app.store.role.srvId, undefined, visible, ARENA_COMBAT, false);
  }

  async function action(target: number, choice: number, season: number) {
    await perform(async at => {
      const reply = await app.session.request(ACT_TRIAL, { kind: trialSections[section].kind, season, target, choice }, ACT_TRIAL);
      requireSuccess(reply);
      if (at !== generation) return;
      if (section === "peak-predictions") {
        app.toast("竞猜已保存");
      } else {
        const result = JSON.parse(String(reply.data)) as { replay: number; won: boolean; perfect: boolean };
        if (result.replay) await replay(result.replay);
        if (at === generation) app.toast(result.perfect ? "完美通关" : result.won ? "挑战获胜" : "挑战落败");
      }
    });
  }

  async function territory(id: number, stage: number) {
    await perform(async () => {
      const result = await combat.play({ expected: 25, end: 20006, replay: false, isCurrent: visible,
        skip: () => true, request: () => app.session.request(25001, { type: id, boss_id: stage, formation_type: 0,
          pos_info: [], hallows_id: 0 }, 25001) });
      if (result) app.toast(Number(result.result) === 1 ? "领地挑战获胜" : "领地挑战落败");
    });
  }

  return {
    async open(next: TrialSection) {
      close();
      const at = generation;
      section = next; argument = 0; slot = 1; alt = false; error = "";
      const w = await page.front();
      if (at !== generation) return;
      w.resetOffset();
      w.show(true);
      await load();
    },
    close,
  };
}
