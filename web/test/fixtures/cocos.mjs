import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { runInThisContext } from "node:vm";

const WIDTH = 720, HEIGHT = 1280;
const SCRIPTS = fileURLToPath(new URL("../../../mini/assets/scripts/", import.meta.url));

class Element extends EventTarget {
  constructor(tag = "") { super(); this.tagName = tag.toUpperCase(); }
  appendChild(child) { child.parentNode = this; return child; }
  removeChild(child) { child.parentNode = null; }
  contains(child) {
    for (let element = child; element; element = element.parentNode) if (element === this) return true;
    return false;
  }
  getAttribute() { return null; }
  setAttribute() {}
  focus() {
    if (document.activeElement === this) return;
    document.activeElement?.blur();
    document.activeElement = this;
    this.dispatchEvent(new Event("focus"));
  }
  blur() {
    if (document.activeElement !== this) return;
    document.activeElement = null;
    this.dispatchEvent(new Event("blur"));
  }
  getBoundingClientRect() { return { x: 0, y: 0, width: WIDTH, height: HEIGHT, left: 0, top: 0 }; }
  style = {};
  width = WIDTH;
  height = HEIGHT;
}

class HTMLCanvasElement extends Element {
  constructor() { super("canvas"); }
  getContext() {
    return { fillRect() {}, drawImage() {}, getImageData: (_x, _y, width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }), measureText: text => ({ width: Array.from(text).length * 14 }),
      createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }), putImageData() {} };
  }
}

class HTMLImageElement extends Element { constructor() { super("img"); } }

function installDOM() {
  const elements = { GameDiv: new Element("div"), Cocos3dGameContainer: new Element("div"), GameCanvas: new HTMLCanvasElement() };
  const storage = () => {
    const data = new Map();
    return {
      getItem: key => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, String(value)),
      removeItem: key => data.delete(key),
    };
  };
  elements.GameDiv.appendChild(elements.Cocos3dGameContainer).appendChild(elements.GameCanvas);
  Object.defineProperty(globalThis, "navigator", { value: { userAgent: "Chrome/140.0.0.0", appVersion: "Mac", platform: "MacIntel", language: "en-US" } });
  Object.assign(globalThis, {
    window: globalThis, self: globalThis, HTMLCanvasElement, HTMLImageElement, Image: HTMLImageElement,
    HTMLElement: Element, Element, HTMLVideoElement: class extends Element {},
    location: new URL("file:///fixture/index.html"),
    screen: Object.assign(new EventTarget(), { width: WIDTH, height: HEIGHT, orientation: { type: "portrait-primary" } }),
    innerWidth: WIDTH, innerHeight: HEIGHT, devicePixelRatio: 1,
    sessionStorage: storage(), localStorage: storage(),
    addEventListener() {}, removeEventListener() {}, requestAnimationFrame() {}, cancelAnimationFrame() {},
    document: Object.assign(new EventTarget(), {
      body: new Element("body"), head: new Element("head"), documentElement: new Element("html"), activeElement: null,
      createElement: tag => tag === "canvas" ? new HTMLCanvasElement() : new Element(tag),
      getElementById: id => elements[id], querySelector: () => null, getElementsByTagName: () => [],
    }),
  });
}

async function loadEngine(entry) {
  const modules = new Map();
  let registration;
  globalThis.System = { register(dependencies, declare) { registration = { dependencies, declare }; } };
  async function load(filename) {
    if (modules.has(filename)) return modules.get(filename);
    runInThisContext(readFileSync(filename, "utf8"), { filename });
    const { dependencies, declare } = registration;
    const exports = {};
    modules.set(filename, exports);
    const sibling = name => load(resolve(dirname(filename), name));
    const instance = declare((key, value) => {
      if (typeof key === "object") Object.assign(exports, key);
      else exports[key] = value;
      return value;
    }, { meta: { url: filename }, import: sibling });
    for (const [index, dependency] of dependencies.entries()) instance.setters[index]?.(await sibling(dependency));
    await instance.execute();
    return exports;
  }
  return load(entry);
}

function stubRendering(cc, onSpineComplete) {
  const skipRendering = () => {};
  for (const component of [cc.Label, cc.Sprite]) {
    for (const hook of ["__preload", "onEnable", "onDisable", "onDestroy", "_flushAssembler", "updateMaterial"]) {
      component.prototype[hook] = skipRendering;
    }
  }
  cc.Label.prototype.updateRenderData = function () {
    this.node.getComponent(cc.UITransform).setContentSize(this.string.length * this.fontSize, this.lineHeight);
  };
  // Keep the engine's mask hit tests while skipping creation of its stencil renderer.
  cc.Mask.prototype._changeRenderType = skipRendering;
  Object.defineProperty(cc.Mask.prototype, "spriteFrame", {
    get() { return this.fixtureStencil ?? null; },
    set(frame) { this.fixtureStencil = frame; },
  });
  class Graphics extends cc.Component {
    rect() {} roundRect() {} circle() {} ellipse() {}
    moveTo() {} lineTo() {} bezierCurveTo() {} quadraticCurveTo() {}
    close() {} fill() {} stroke() {} clear() {}
  }
  class Skeleton extends cc.Component { findAnimation() { return null; } }
  if (onSpineComplete) Skeleton.prototype.setCompleteListener = function (listener) { onSpineComplete(this.node, listener); };
  return { ...cc, Graphics, sp: { ...cc.sp, Skeleton } };
}

function looseArraySpread(typescript) {
  return context => {
    const { factory } = context;
    const visit = node => {
      node = typescript.visitEachChild(node, visit, context);
      if (!typescript.isArrayLiteralExpression(node) || !node.elements.some(typescript.isSpreadElement)) return node;
      const parts = node.elements.map(element => typescript.isSpreadElement(element)
        ? element.expression : factory.createArrayLiteralExpression([element]));
      return factory.createCallExpression(factory.createPropertyAccessExpression(factory.createArrayLiteralExpression(), "concat"),
        undefined, parts);
    };
    return source => typescript.visitNode(source, visit);
  };
}

export async function cocosFixture({ engineDir, typescriptPath, releaseDir, designOrigin = false, battleScene, onSpineComplete }) {
  installDOM();
  const cc = await loadEngine(resolve(engineDir, "cc.js"));
  // Web HMD input polls for Director on import. Let its real timer clear before tests install mock clocks.
  await delay(50);
  cc.TweenSystem.instance ??= new cc.TweenSystem();
  cc.game.container = document.getElementById("Cocos3dGameContainer");
  let visibleHeight = HEIGHT;
  cc.view.getVisibleSize = () => new cc.Size(WIDTH, visibleHeight);
  function setVisibleHeight(height) {
    visibleHeight = height;
    cc.view.emit("design-resolution-changed");
  }
  const engine = stubRendering(cc, onSpineComplete);
  const typescript = createRequire(import.meta.url)(resolve(typescriptPath));
  const manifest = JSON.parse(readFileSync(resolve(releaseDir, "manifest.web.json"), "utf8"));
  const files = new Map(Object.values(manifest.files).map(meta => [`/cdn/f/${meta.hash.slice(0, 2)}/${meta.hash}.${meta.ext}`, meta]));
  globalThis.fetch = async url => {
    if (url.startsWith("/loginapi/")) return Response.json({ cdn_base: "/cdn", release: { version: manifest.version, manifest_url: "/manifest.web.json" } });
    if (url === "/manifest.web.json") return Response.json(manifest);
    assert.ok(files.has(url), `Unexpected fixture request: ${url}`);
    return new Response(readFileSync(resolve(releaseDir, url.slice("/cdn/".length))));
  };
  cc.assetManager.loadRemote = (url, _options, done) => {
    const meta = files.get(url);
    assert.ok(meta, `Missing image in fixture: ${url}`);
    const image = Object.assign(new HTMLImageElement(), { width: meta.w, height: meta.h, src: url, complete: true });
    done(null, new cc.ImageAsset(image));
  };
  cc.builtinResMgr.init();

  const modules = new Map();
  function loadSource(filename) {
    if (modules.has(filename)) return modules.get(filename);
    if (battleScene && filename === resolve(SCRIPTS, "battlescene.ts")) {
      return { buildBattleScene: async (parent, mode, units) => battleScene(cc, parent, mode, units) };
    }
    if (filename === resolve(SCRIPTS, "spine.ts")) return {
      spineData: async () => ({}), setModel() {}, playSpine() {},
      async spineNode(_path, _name, parent) {
        const node = new cc.Node("spine");
        node.layer = parent.layer;
        parent.addChild(node);
        return { node, setAnimation() {}, setToSetupPose() {} };
      },
    };
    const { outputText } = typescript.transpileModule(readFileSync(filename, "utf8"), {
      fileName: filename, compilerOptions: { module: typescript.ModuleKind.CommonJS, target: typescript.ScriptTarget.ES2020 },
      transformers: { before: [looseArraySpread(typescript)] },
    });
    const exports = {};
    modules.set(filename, exports);
    const source = runInThisContext(`(function(require, exports) {${outputText}\n})`, { filename });
    source(name => name === "cc" ? engine : loadSource(resolve(dirname(filename), `${name}.ts`)), exports);
    return exports;
  }
  const load = name => loadSource(resolve(SCRIPTS, `${name}.ts`));
  await load("cdn").loadRelease();
  const scene = new cc.Scene("fixture");
  const offsetX = designOrigin ? 0 : WIDTH / 2, offsetY = designOrigin ? 0 : HEIGHT / 2;
  const camera = {
    visibility: cc.Layers.Enum.UI_2D, priority: 0, systemWindowId: 0,
    screenToWorld(output, point) { output.set(point.x - offsetX, point.y - offsetY, 0); },
  };
  scene._renderScene = { cameras: [camera] };
  cc.director._root = { batcher2D: { getFirstRenderCamera: () => camera } };
  cc.director._scene = scene;
  scene._updateScene();
  scene._activeInHierarchy = true;
  const canvas = new cc.Node("Canvas");
  canvas.layer = cc.Layers.Enum.UI_2D;
  canvas.setPosition(WIDTH / 2 - offsetX, HEIGHT / 2 - offsetY, 0);
  scene.addChild(canvas);

  let touchId = 0;
  function gesture({ x, y }, steps) {
    const touch = new cc.Touch(x + offsetX + steps[0][1], y + offsetY + steps[0][2], ++touchId);
    for (const [type, dx, dy] of steps) {
      touch.setTouchInfo(touchId, x + offsetX + dx, y + offsetY + dy);
      const event = new cc.EventTouch([touch], true, type);
      event.touch = touch;
      cc.input._emitEvent(event);
    }
  }
  function tap(node, startX = 0, endX = startX) {
    gesture(node.worldPosition, [[cc.Input.EventType.TOUCH_START, startX, 0], [cc.Input.EventType.TOUCH_END, endX, 0]]);
  }
  function center(node) {
    const { width, height, anchorX, anchorY } = node.getComponent(cc.UITransform);
    return node.getComponent(cc.UITransform).convertToWorldSpaceAR(new cc.Vec3((.5 - anchorX) * width, (.5 - anchorY) * height));
  }
  function tapAt(x, y) {
    gesture({ x, y }, [[cc.Input.EventType.TOUCH_START, 0, 0], [cc.Input.EventType.TOUCH_END, 0, 0]]);
  }
  function tapCenter(node) {
    const { x, y } = center(node);
    tapAt(x, y);
  }
  function swipe(node, x, y) {
    gesture(center(node), [[cc.Input.EventType.TOUCH_START, 0, 0], [cc.Input.EventType.TOUCH_MOVE, x, y], [cc.Input.EventType.TOUCH_END, x, y]]);
  }
  function wheel(node, deltaY) {
    const { x, y } = center(node);
    const event = new cc.EventMouse(cc.Input.EventType.MOUSE_WHEEL, false);
    event.setLocation(x + offsetX, y + offsetY);
    event.setScrollData(0, deltaY);
    cc.input._emitEvent(event);
  }
  async function settle() {
    for (let frame = 0; frame < 4; frame++) {
      await new Promise(resolve => setImmediate(resolve));
      cc.CCObject._deferredDestroy();
    }
  }
  function bounds(node) {
    const ut = node.getComponent(cc.UITransform);
    const rect = new cc.Rect(-ut.width * ut.anchorX, -ut.height * ut.anchorY, ut.width, ut.height);
    rect.transformMat4(node.worldMatrix);
    return { left: rect.xMin, bottom: rect.yMin, right: rect.xMax, top: rect.yMax };
  }
  function assertInside(node, view, tolerance = .05) {
    const cell = bounds(node), clip = bounds(view);
    assert.ok(cell.left >= clip.left - tolerance && cell.right <= clip.right + tolerance
      && cell.bottom >= clip.bottom - tolerance && cell.top <= clip.top + tolerance,
    `${node.name} ${JSON.stringify(cell)} is outside ${view.name} ${JSON.stringify(clip)}`);
  }
  return { cc: engine, canvas, load, tap, tapAt, tapCenter, swipe, wheel, settle, bounds, assertInside, setVisibleHeight };
}

export function findActive(root, name) {
  if (!root.activeInHierarchy) return undefined;
  if (root.name === name) return root;
  for (const child of root.children) {
    const found = findActive(child, name);
    if (found) return found;
  }
  return undefined;
}
