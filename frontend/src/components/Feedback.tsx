import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';

type NotificationType = 'success' | 'error';

export interface ConfirmOptions {
  msg: string;
  onConfirm: () => void | Promise<void>;
  confirmLabel?: string;
  title?: string;
}

interface FeedbackApi {
  notify: (msg: string, type?: NotificationType) => void;
  confirm: (options: ConfirmOptions) => void;
}

const FeedbackContext = createContext<FeedbackApi | null>(null);

export function useFeedback(): FeedbackApi {
  const ctx = useContext(FeedbackContext);
  if (!ctx) throw new Error('useFeedback precisa estar dentro de <FeedbackProvider>');
  return ctx;
}

/** Notificações (toast) e diálogo de confirmação, disponíveis para toda a aplicação. */
export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [notification, setNotification] = useState<{ msg: string; type: NotificationType; key: number } | null>(null);
  const [dialog, setDialog] = useState<ConfirmOptions | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const notify = useCallback((msg: string, type: NotificationType = 'success') => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setNotification({ msg, type, key: Date.now() });
    timerRef.current = setTimeout(() => setNotification(null), 3500);
  }, []);

  const api = useMemo<FeedbackApi>(() => ({ notify, confirm: setDialog }), [notify]);
  const closeDialog = useCallback(() => setDialog(null), []);

  return (
    <FeedbackContext.Provider value={api}>
      {children}
      {notification && (
        <div key={notification.key} role="status" aria-live="polite" className={`toast toast-${notification.type}`}>
          {notification.type === 'success' ? <CheckCircle2 size={17} /> : <AlertTriangle size={17} />}
          {notification.msg}
        </div>
      )}
      {dialog && <ConfirmDialog options={dialog} onClose={closeDialog} />}
    </FeedbackContext.Provider>
  );
}

function ConfirmDialog({ options, onClose }: { options: ConfirmOptions; onClose: () => void }) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-backdrop modal-backdrop-top" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-msg">
        <div className="confirm-dialog-header">
          <AlertTriangle size={24} aria-hidden="true" />
          <h3 id="confirm-title">{options.title ?? 'Confirmação'}</h3>
        </div>
        <p id="confirm-msg">{options.msg}</p>
        <div className="confirm-dialog-actions">
          <button ref={cancelRef} type="button" className="btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className="btn-danger"
            onClick={() => {
              onClose();
              options.onConfirm();
            }}
          >
            {options.confirmLabel ?? 'Confirmar'}
          </button>
        </div>
      </div>
    </div>
  );
}
