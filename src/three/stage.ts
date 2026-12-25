/**
 * One canvas, one WebGL context, one loop. A scene ("piece") only says how things stand at a moment;
 * the stage decides when to draw, listens to the finger, and takes everything down again.
 */
import { ACESFilmicToneMapping, WebGLRenderer, type PerspectiveCamera, type Scene } from 'three';
import { free } from './light';

export interface Piece {
  scene: Scene;
  camera: PerspectiveCamera;
  /** Everything as it is `t` seconds in, turned by `turn` radians. */
  frame(t: number, turn: number): void;
  /** Frames the picture for this size, in CSS pixels. */
  fit(width: number, height: number): void;
  /** How fast it turns by itself at this moment, in radians a second */
  idle(t: number): number;
  /** From here on nothing but the slow turning moves: fewer frames will do */
  calm: number;
  /** The moment to show when nothing may move */
  still: number;
  /** It keeps to the clock, because something waits for its end; the others would rather be late than jump */
  strict?: boolean;
  /** Radians for a finger moving across one CSS pixel (0: it cannot be turned) */
  grip?: number;
}

export type Make<P> = (renderer: WebGLRenderer, dark: boolean, props: P) => Piece;

export interface Hooks {
  /** The first frame is on the canvas */
  onShow?: () => void;
  /** It broke, and the canvas is gone. `lost`: the browser took the context back, as phones do when he looks at another app */
  onFail?: (lost: boolean) => void;
}

const CALM_MS = 1000 / 30 - 3;
/** A flick dies out over about this many seconds */
const COAST = 1.1;

let live: Stage | null = null;

export class Stage {
  readonly canvas = document.createElement('canvas');
  readonly renderer: WebGLRenderer;
  readonly piece: Piece;
  host: HTMLElement | null = null;
  private hooks: Hooks = {};
  private still = false;
  private raf = 0;
  private last = 0;
  private t = 0;
  private turn = 0;
  private speed = 0;
  private held: { id: number; x: number; at: number } | null = null;
  private seen = true;
  /** Taken down, by us or by a fault */
  gone = false;
  /** Taken down because the browser took the context back: another try may well work */
  lost = false;
  private undo: (() => void)[] = [];

  constructor(make: (renderer: WebGLRenderer) => Piece) {
    // Only one context is alive at a time: phones allow few of them, and each holds a lot of memory.
    live?.fail();
    // three.js logs an error of its own before it throws, and a phone without WebGL is no error here.
    const gl = this.canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'default' });
    if (!gl) throw new Error('no WebGL');
    this.renderer = new WebGLRenderer({ canvas: this.canvas, context: gl });
    live = this;
    try {
      this.renderer.toneMapping = ACESFilmicToneMapping;
      this.renderer.setClearColor(0, 0);
      this.piece = make(this.renderer);
    } catch (e) {
      this.dispose();
      throw e;
    }
    const lost = (e: Event) => {
      e.preventDefault();
      this.lost = true;
      this.fail();
    };
    this.canvas.addEventListener('webglcontextlost', lost);
    this.undo.push(() => this.canvas.removeEventListener('webglcontextlost', lost));
  }

  /** Compiles the shaders ahead of time, off the main thread where the browser can. */
  async ready(): Promise<void> {
    const { renderer: r, piece } = this;
    // Without the extension compileAsync only warns about it and compiles on the spot all the same.
    if (r.extensions.has('KHR_parallel_shader_compile')) await r.compileAsync(piece.scene, piece.camera);
    else r.compile(piece.scene, piece.camera);
  }

  /** Puts it on the page. `settled`: without its entrance, as if it had been standing there for a while. */
  attach(host: HTMLElement, hooks: Hooks, still: boolean, settled = still) {
    if (this.gone) throw new Error('stage is gone');
    this.host = host;
    this.hooks = hooks;
    this.still = still;
    host.append(this.canvas);
    this.size();

    const listen = (on: EventTarget, type: string, f: (e: never) => void) => {
      on.addEventListener(type, f as EventListener);
      this.undo.push(() => on.removeEventListener(type, f as EventListener));
    };
    const sized = new ResizeObserver(() => this.guard(() => this.size() && this.draw()));
    sized.observe(host);
    const watched = new IntersectionObserver((all) => {
      this.seen = all[all.length - 1].isIntersecting;
      this.wake();
    });
    watched.observe(host);
    this.undo.push(() => sized.disconnect(), () => watched.disconnect());
    listen(document, 'visibilitychange', () => this.wake());

    if (this.piece.grip) {
      listen(host, 'pointerdown', (e: PointerEvent) => {
        if (this.held || (e.pointerType === 'mouse' && e.button)) return;
        this.held = { id: e.pointerId, x: e.clientX, at: e.timeStamp };
        this.speed = 0;
        this.wake();
      });
      listen(window, 'pointermove', (e: PointerEvent) => {
        const h = this.held;
        if (!h || h.id !== e.pointerId) return;
        const by = (e.clientX - h.x) * this.piece.grip!;
        const dt = Math.max(0.004, (e.timeStamp - h.at) / 1000);
        this.turn += by;
        // Averaged over a few moves: a single one is too jumpy to throw with.
        this.speed += (Math.max(-14, Math.min(14, by / dt)) - this.speed) * 0.35;
        this.held = { id: h.id, x: e.clientX, at: e.timeStamp };
        if (this.still) this.guard(() => this.draw());
      });
      const let_go = (e: PointerEvent) => {
        if (this.held?.id !== e.pointerId) return;
        // Held still before letting go: no throw.
        if (e.type === 'pointercancel' || e.timeStamp - this.held.at > 90) this.speed = 0;
        this.held = null;
      };
      listen(window, 'pointerup', let_go);
      listen(window, 'pointercancel', let_go);
    }

    this.guard(() => {
      if (settled) this.jump(this.piece.still);
      else this.draw(0);
      this.hooks.onShow?.();
      this.wake();
    });
  }

  private guard(f: () => unknown) {
    if (this.gone) return;
    try {
      f();
    } catch {
      this.fail();
    }
  }

  private size(): boolean {
    const w = this.host?.clientWidth ?? 0;
    const h = this.host?.clientHeight ?? 0;
    if (!w || !h) return false;
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setSize(w, h, false);
    this.piece.fit(w, h);
    return true;
  }

  draw(t = this.t) {
    this.t = t;
    this.piece.frame(t, this.turn);
    this.renderer.render(this.piece.scene, this.piece.camera);
  }

  private wake() {
    const run = !this.gone && !!this.host && !this.still && this.seen && !document.hidden;
    if (run && !this.raf) {
      this.last = 0;
      this.raf = requestAnimationFrame(this.tick);
    } else if (!run && this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
  }

  private tick = (now: number) => {
    this.raf = requestAnimationFrame(this.tick);
    if (!this.last) this.last = now - 16;
    const { piece } = this;
    const idle = piece.idle(this.t);
    const calm = this.t > piece.calm && !this.held && Math.abs(this.speed - idle) < 0.25;
    if (calm && now - this.last < CALM_MS) return;
    const dt = Math.min(piece.strict ? 0.25 : 0.05, (now - this.last) / 1000);
    this.last = now;
    if (!this.held) {
      this.speed += (idle - this.speed) * (1 - Math.exp(-dt / COAST));
      this.turn += this.speed * dt;
    }
    this.guard(() => this.draw(this.t + dt));
  };

  /** Something broke: take the canvas away and let the page show its flat version. */
  fail() {
    if (this.gone) return;
    const told = this.hooks.onFail;
    this.dispose();
    told?.(this.lost);
  }

  dispose() {
    if (this.gone) return;
    this.gone = true;
    if (live === this) live = null;
    cancelAnimationFrame(this.raf);
    this.undo.forEach((f) => f());
    this.canvas.remove();
    if (this.piece) {
      this.piece.scene.environment?.dispose();
      free(this.piece.scene);
    }
    this.renderer.dispose();
    // Without this the browser keeps the context until it collects the canvas, and complains after sixteen.
    if (!this.renderer.getContext().isContextLost()) this.renderer.forceContextLoss();
  }

  /** Jump to a moment, as if it had been watched up to there: for the still picture, and for photographs. */
  jump(t: number) {
    this.turn = 0;
    this.speed = 0;
    const dt = 1 / 60;
    for (let s = 0; s < t; s += dt) {
      this.speed += (this.piece.idle(s) - this.speed) * (1 - Math.exp(-dt / COAST));
      this.turn += this.speed * dt;
    }
    this.draw(t);
  }
}
