/**
 * Lightweight ES2019-ES2022 runtime polyfills for older Android System WebView
 * builds (Chromium 70-92 on Android 8-11 devices without Google Play updates).
 * Imported first in src/main.ts so top-level module initializers can rely on them.
 */

const g = (typeof globalThis !== 'undefined'
  ? globalThis
  : typeof window !== 'undefined'
    ? window
    : typeof self !== 'undefined'
      ? self
      : {}) as Record<string, unknown>;

if (typeof globalThis === 'undefined' && typeof window !== 'undefined') {
  (window as unknown as Record<string, unknown>).globalThis = window;
}

if (typeof Object.hasOwn !== 'function') {
  Object.defineProperty(Object, 'hasOwn', {
    value: function hasOwn(obj: object, prop: PropertyKey): boolean {
      return obj != null && Object.prototype.hasOwnProperty.call(obj, prop);
    },
    writable: true,
    configurable: true,
  });
}

if (typeof Object.fromEntries !== 'function') {
  Object.defineProperty(Object, 'fromEntries', {
    value: function fromEntries<T = unknown>(entries: Iterable<readonly [PropertyKey, T]>): Record<string, T> {
      const out: Record<string, T> = {};
      for (const pair of entries) {
        if (pair != null) {
          out[String(pair[0])] = pair[1];
        }
      }
      return out;
    },
    writable: true,
    configurable: true,
  });
}

if (typeof String.prototype.replaceAll !== 'function') {
  Object.defineProperty(String.prototype, 'replaceAll', {
    value: function replaceAll(this: string, search: string | RegExp, replacement: string | ((...args: unknown[]) => string)): string {
      const str = String(this);
      if (search instanceof RegExp) {
        if (!search.global) {
          throw new TypeError('String.prototype.replaceAll called with a non-global RegExp');
        }
        return str.replace(search, replacement as string);
      }
      const needle = String(search);
      if (needle === '') {
        if (typeof replacement === 'function') {
          let res = replacement('', 0, str);
          for (let i = 0; i < str.length; i++) {
            res += str[i] + replacement('', i + 1, str);
          }
          return res;
        }
        return replacement + str.split('').join(replacement) + replacement;
      }
      if (typeof replacement === 'function') {
        const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return str.replace(new RegExp(escaped, 'g'), replacement as (...args: string[]) => string);
      }
      return str.split(needle).join(String(replacement));
    },
    writable: true,
    configurable: true,
  });
}

if (typeof Array.prototype.at !== 'function') {
  Object.defineProperty(Array.prototype, 'at', {
    value: function at<T>(this: T[], index: number): T | undefined {
      const len = this.length >>> 0;
      const n = Math.trunc(index) || 0;
      const k = n >= 0 ? n : len + n;
      if (k < 0 || k >= len) return undefined;
      return this[k];
    },
    writable: true,
    configurable: true,
  });
}

if (typeof String.prototype.at !== 'function') {
  Object.defineProperty(String.prototype, 'at', {
    value: function at(this: string, index: number): string | undefined {
      const str = String(this);
      const len = str.length;
      const n = Math.trunc(index) || 0;
      const k = n >= 0 ? n : len + n;
      if (k < 0 || k >= len) return undefined;
      return str.charAt(k);
    },
    writable: true,
    configurable: true,
  });
}

if (typeof Promise.allSettled !== 'function') {
  Promise.allSettled = function allSettled<T>(
    values: Iterable<T | PromiseLike<T>>
  ): Promise<PromiseSettledResult<Awaited<T>>[]> {
    const arr = Array.from(values);
    return Promise.all(
      arr.map((item) =>
        Promise.resolve(item).then(
          (value) => ({ status: 'fulfilled' as const, value: value as Awaited<T> }),
          (reason: unknown) => ({ status: 'rejected' as const, reason })
        )
      )
    );
  };
}

if (typeof Element !== 'undefined' && typeof Element.prototype.replaceChildren !== 'function') {
  const replaceChildrenImpl = function replaceChildren(this: ParentNode, ...nodes: (Node | string)[]): void {
    while (this.firstChild) {
      this.removeChild(this.firstChild);
    }
    if (nodes.length > 0 && typeof this.append === 'function') {
      this.append(...nodes);
    }
  };
  Object.defineProperty(Element.prototype, 'replaceChildren', {
    value: replaceChildrenImpl,
    writable: true,
    configurable: true,
  });
  if (typeof DocumentFragment !== 'undefined' && typeof DocumentFragment.prototype.replaceChildren !== 'function') {
    Object.defineProperty(DocumentFragment.prototype, 'replaceChildren', {
      value: replaceChildrenImpl,
      writable: true,
      configurable: true,
    });
  }
}

void g;
