export interface ToastMessage {
  id: number;
  text: string;
  tone: 'ok' | 'err' | 'info';
}

type Listener = (items: ToastMessage[]) => void;

let seq = 1;
let queue: ToastMessage[] = [];
const listeners = new Set<Listener>();

function emit() {
  const snap = [...queue];
  listeners.forEach((fn) => fn(snap));
}

/** 触发轻量全局 Toast 提示 */
export function showToast(text: string, tone: ToastMessage['tone'] = 'ok'): void {
  const id = seq++;
  queue = [...queue.slice(-2), { id, text, tone }];
  emit();
  window.setTimeout(() => {
    queue = queue.filter((t) => t.id !== id);
    emit();
  }, 2600);
}

export function subscribeToast(fn: Listener): () => void {
  listeners.add(fn);
  fn([...queue]);
  return () => listeners.delete(fn);
}
