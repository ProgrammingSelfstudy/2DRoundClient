import { Director, Node, Sprite, SpriteFrame, Texture2D, UIOpacity, UITransform, Vec3, director, view } from "cc";
import { H, W } from "./design";

// The expanded field shot keeps the original 540 × 960 picture at (270, 20).
// Its single ground contact at (235, 840) is the pivot, in coordinates from the top.
const width = 864, height = 1536, contactX = 505, contactY = 860;

export function piercingScene(root: Node, roles: Node, aim: Vec3, facing: number, signal: AbortSignal) {
  // This layer is behind the original formation. Fighters, HP bars and death markers stay in roles.
  const shot = new Node("piercing_scene");
  shot.layer = roles.layer;
  shot.active = false;
  roles.parent!.addChild(shot);
  shot.setSiblingIndex(roles.getSiblingIndex());
  const shotSpace = shot.addComponent(UITransform);
  const opacity = shot.addComponent(UIOpacity);
  const picture = new Node("piercing_pag");
  picture.layer = shot.layer;
  shot.addChild(picture);
  const rect = picture.addComponent(UITransform);
  rect.setAnchorPoint(contactX / width, 1 - contactY / height);
  const sprite = picture.addComponent(Sprite);
  sprite.sizeMode = Sprite.SizeMode.CUSTOM;
  const texture = new Texture2D();
  const frame = new SpriteFrame();
  frame.packable = false;
  const rootSpace = root.getComponent(UITransform)!, roleSpace = roles.getComponent(UITransform)!;
  const controls = root.parent?.getChildByName("preview_controls");
  let hadControls = false, mounted = false, closed = false;

  function fit() {
    const size = view.getVisibleSize();
    const ratio = root.worldScale.x / shot.worldScale.x;
    const center = shotSpace.convertToNodeSpaceAR(rootSpace.convertToWorldSpaceAR(new Vec3(W / 2, H / 2)));
    const target = shotSpace.convertToNodeSpaceAR(roleSpace.convertToWorldSpaceAR(aim));
    const halfW = size.width * ratio / 2, halfH = size.height * ratio / 2;
    // Use the widest framing that still covers the portrait screen with its pivot fixed on the target.
    const portraitHalfW = Math.min(halfW, halfH * W / H);
    const dx = target.x - center.x, dy = target.y - center.y;
    const scale = Math.max(
      (portraitHalfW + dx * facing) / contactX, (portraitHalfW - dx * facing) / (width - contactX),
      (halfH - dy) / contactY, (halfH + dy) / (height - contactY));
    picture.setPosition(target);
    picture.setScale(scale * facing, scale, 1);
  }

  function mount(canvas: HTMLCanvasElement) {
    texture.reset({ width: canvas.width, height: canvas.height, format: Texture2D.PixelFormat.RGBA8888 });
    frame.texture = texture;
    sprite.spriteFrame = frame;
    rect.setContentSize(width, height);
    if (controls) { hadControls = controls.active; controls.active = false; }
    fit();
    view.on("design-resolution-changed", fit);
    shot.active = true;
    mounted = true;
  }

  function close() {
    if (closed) return;
    closed = true;
    signal.removeEventListener("abort", close);
    if (mounted) {
      view.off("design-resolution-changed", fit);
      if (controls?.isValid) controls.active = hadControls;
    }
    if (shot.isValid) { shot.removeFromParent(); shot.destroy(); }
    frame.destroy();
    texture.destroy();
  }
  signal.addEventListener("abort", close);
  return {
    draw(canvas: HTMLCanvasElement, fadeOut: number) {
      if (closed) return;
      const first = !mounted;
      if (first) mount(canvas);
      texture.uploadData(canvas);
      opacity.opacity = Math.round(255 * (1 - fadeOut));
      if (first) return new Promise<void>(resolve => {
        const ready = () => {
          director.off(Director.EVENT_AFTER_DRAW, ready);
          signal.removeEventListener("abort", ready);
          resolve();
        };
        director.once(Director.EVENT_AFTER_DRAW, ready);
        signal.addEventListener("abort", ready, { once: true });
      });
    },
    close,
  };
}
