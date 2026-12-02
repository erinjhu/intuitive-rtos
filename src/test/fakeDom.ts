/** The smallest DOM that the Webview scripts need, for tests that run them without a browser. */

export interface FakeEvent {
  key?: string;
  preventDefault(): void;
  target?: FakeElement;
}

export class FakeElement {
  children: FakeElement[] = [];
  attributes = new Map<string, string>();
  listeners = new Map<string, (event: FakeEvent) => void>();
  hidden = false;
  className = '';
  textContent = '';
  title = '';
  type = '';

  constructor(readonly tag: string) {}

  append(...nodes: FakeElement[]): void {
    this.children.push(...nodes);
  }

  prepend(...nodes: FakeElement[]): void {
    this.children.unshift(...nodes);
  }

  replaceChildren(...nodes: FakeElement[]): void {
    this.children = nodes;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  toggleAttribute(): void {}

  addEventListener(type: string, listener: (event: FakeEvent) => void): void {
    this.listeners.set(type, listener);
  }

  /** Calls the listener for `type`, as the browser would. */
  dispatch(type: string, event: Partial<FakeEvent> = {}): void {
    this.listeners.get(type)?.({ preventDefault() {}, target: this, ...event });
  }

  click(): void {
    this.dispatch('click');
  }

  /** `class` is kept as an attribute, which is how SVG elements carry it. */
  get classes(): Set<string> {
    return new Set((this.attributes.get('class') ?? this.className).split(/\s+/).filter(Boolean));
  }

  get classList() {
    const write = (classes: Set<string>): void => {
      this.attributes.set('class', [...classes].join(' '));
    };
    return {
      add: (name: string) => write(this.classes.add(name)),
      remove: (name: string) => {
        const classes = this.classes;
        classes.delete(name);
        write(classes);
      },
      toggle: (name: string, force?: boolean) => {
        const classes = this.classes;
        if (force ?? !classes.has(name)) {
          classes.add(name);
        } else {
          classes.delete(name);
        }
        write(classes);
      },
      contains: (name: string) => this.classes.has(name),
    };
  }

  all(): FakeElement[] {
    return this.children.flatMap((child) => [child, ...child.all()]);
  }

  buttons(): FakeElement[] {
    return this.all().filter((node) => node.tag === 'button');
  }
}

export const fakeDocument = {
  createElement: (tag: string) => new FakeElement(tag),
  createElementNS: (_namespace: string, tag: string) => new FakeElement(tag),
  querySelectorAll: () => [],
};
