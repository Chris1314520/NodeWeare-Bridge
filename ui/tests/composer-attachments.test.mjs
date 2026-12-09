// Exercise the real attachment hook and the same tray Remove button used by Composer.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const entry = fileURLToPath(new URL('../src/components/chat/composer/useAttachments.ts', import.meta.url));
const slot = '__nodeweareAttachmentTest';
const accessor = `globalThis.${slot}`;
const stubs = {
  react: `export const useState = (...v) => ${accessor}.hooks.useState(...v);
    export const useRef = (...v) => ${accessor}.hooks.useRef(...v);
    export const useCallback = fn => fn; export const useEffect = () => {};
    export default { createElement: (type, props, ...children) => ({ type, props, children }) };`,
  'lucide-react': 'export const AlertCircle = "alert", FileText = "file", X = "x";',
  '../../../lib/api': `export const api = { uploadAttachment: (...v) => ${accessor}.upload(...v),
    deleteAttachment: (...v) => ${accessor}.remove(...v) };`,
  '../../../lib/i18n': 'export const format = (template, values) => template.replace(/\\{(\\w+)\\}/g, (_, key) => values[key]);',
  '../../../state/store': `export const useStore = () => ${accessor}.store;`,
};
const out = await build({ root, configFile: false, logLevel: 'silent',
  ssr: { noExternal: ['react', 'lucide-react'] },
  build: { ssr: entry, write: false, minify: false },
  plugins: [{ name: 'mock-attachment-ui-boundaries', enforce: 'pre',
    resolveId(id) { if (Object.hasOwn(stubs, id)) return '\0attachment-stub:' + id; },
    load(id) { if (id.startsWith('\0attachment-stub:')) return stubs[id.slice('\0attachment-stub:'.length)]; },
    async transform(code, id) {
      if (!id.endsWith('/composer/useAttachments.ts')) return;
      // Optional archived source is used for proving the regression without changing the working tree.
      const baseline = process.env.NWB_ATTACHMENT_TEST_BASELINE;
      const source = baseline ? await readFile(baseline, 'utf8') : code;
      return source + '\nexport { AttachmentTray } from "./AttachmentTray";';
    },
  }],
});
const bundle = out.output.find(file => file.type === 'chunk' && file.isEntry).code;
const { useAttachments, AttachmentTray } = await import('data:text/javascript;base64,' + Buffer.from(bundle).toString('base64'));

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function findButton(node) {
  if (Array.isArray(node)) return node.map(findButton).find(Boolean);
  if (!node || typeof node !== 'object') return;
  if (node.type === 'button' && node.props.className === 'att-remove') return node;
  return findButton(node.props?.children ?? node.children);
}
function mount(t) {
  const slots = [];
  let cursor = 0;
  const captured = { readers: [], calls: [], deletes: [], toasts: [] };
  const original = Object.getOwnPropertyDescriptor(globalThis, 'FileReader');
  globalThis.FileReader = class DelayedFileReader {
    readAsDataURL(file) { captured.readers.push(this); }
    finish() { this.result = 'data:application/octet-stream;base64,eA=='; this.onload(); }
  };
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'FileReader', original);
    else delete globalThis.FileReader;
    delete globalThis[slot];
  });
  globalThis[slot] = {
    hooks: {
      useState(initial) {
        const i = cursor++;
        if (i >= slots.length) slots[i] = initial;
        return [slots[i], next => { slots[i] = typeof next === 'function' ? next(slots[i]) : next; }];
      },
      useRef(initial) {
        const i = cursor++;
        if (i >= slots.length) slots[i] = { current: initial };
        return slots[i];
      },
    },
    store: { t: { attachTooMany: 'Too many', attachTooBig: 'Too big: {name}', attachFailed: 'Failed: {name}',
      attachRemove: 'Remove {name}', attachAdd: 'Attach', attachUploading: 'Uploading' },
      actions: { toast: (...v) => captured.toasts.push(v) } },
    upload(conversationId, input) {
      const response = deferred();
      captured.calls.push({ conversationId, input, response });
      return response.promise;
    },
    async remove(id) { captured.deletes.push(id); },
  };
  const render = () => { cursor = 0; return useAttachments('conversation'); };
  const add = () => render().add([{ name: 'sample.txt', size: 1, type: 'text/plain' }]);
  const button = () => {
    const files = render();
    const remove = findButton(AttachmentTray({ items: files.items, onRemove: files.remove }));
    assert.equal(remove.props['aria-label'], 'Remove sample.txt');
    return remove;
  };
  const arrive = (index = 0) => captured.calls[index].response.resolve({ attachment: { id: 'att_uploaded', kind: 'file' } });
  return { ...captured, render, add, clickRemove: () => button().props.onClick(), arrive };
}

test('Remove on a reading attachment prevents any upload', async (t) => {
  const s = mount(t);
  s.add();
  s.clickRemove();
  s.readers[0].finish();
  await setImmediate();
  assert.deepEqual(s.calls, []);
  assert.deepEqual(s.render().items, []);
});

test('Remove during upload cleans up its unused result without restoring the chip', async (t) => {
  const s = mount(t);
  s.add();
  s.readers[0].finish();
  await setImmediate();
  assert.equal(s.calls.length, 1);
  s.clickRemove();
  s.arrive();
  await setImmediate();
  assert.deepEqual(s.deletes, ['att_uploaded']);
  assert.deepEqual(s.render().items, []);
  assert.deepEqual(s.toasts, []);
});

test('Removed attachment failure stays quiet; a retained failure is still visible', async (t) => {
  const s = mount(t);
  s.add();
  s.readers[0].finish();
  await setImmediate();
  s.clickRemove();
  s.calls[0].response.reject(new Error('mock failure'));
  await setImmediate();
  assert.deepEqual(s.toasts, []);
  s.add();
  s.readers[1].finish();
  await setImmediate();
  s.calls[1].response.reject(new Error('mock failure'));
  await setImmediate();
  assert.equal(s.render().items[0].status, 'error');
  assert.equal(s.toasts.length, 1);
});

test('Successful send clears the chip without deleting its message attachment', async (t) => {
  const s = mount(t);
  s.add();
  s.readers[0].finish();
  await setImmediate();
  s.arrive();
  await setImmediate();
  assert.deepEqual(s.render().readyIds, ['att_uploaded']);
  s.render().clear();
  assert.deepEqual(s.render().items, []);
  assert.deepEqual(s.deletes, []);
});