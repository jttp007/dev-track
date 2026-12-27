import { CircleAlert, CircleCheck } from 'lucide-react';
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';

type Show = (message: string, tone?: 'ok' | 'error') => void;
const Context = createContext<Show>(() => {});
export const useToast = () => useContext(Context);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<{ id: number; message: string; tone: 'ok' | 'error' }[]>([]);
  const next = useRef(0);
  const show = useCallback<Show>((message, tone = 'ok') => {
    const id = next.current++;
    setItems((all) => [...all.slice(-2), { id, message, tone }]);
    setTimeout(() => setItems((all) => all.filter((t) => t.id !== id)), tone === 'error' ? 8000 : 4000);
  }, []);
  return (
    <Context value={show}>
      {children}
      <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-3 bottom-4 z-50 flex flex-col items-center gap-2">
        {items.map((t) => (
          <p key={t.id} className="flex max-w-[60ch] items-center gap-2.5 rounded-control border border-border bg-raised px-4 py-2.5 shadow-[0_12px_32px_#060a1399]">
            {t.tone === 'ok' ? <CircleCheck className="size-4 shrink-0 text-success" aria-hidden /> : <CircleAlert className="size-4 shrink-0 text-danger" aria-hidden />}
            {t.message}
          </p>
        ))}
      </div>
    </Context>
  );
}
