import { useState, type FormEvent } from 'react';
import { AlertTriangle, HelpCircle, X } from 'lucide-react';
import { NativeModalDialog } from './NativeModalDialog';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  requireReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  busy?: boolean;
  onConfirm: (reason?: string) => void | Promise<void>;
  onCancel: () => void;
}

/**
 * Commercial-grade native `<dialog>` confirmation modal replacing browser `window.confirm()`
 * and `window.prompt()` across the entire PMS.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = '確認',
  cancelLabel = '取消',
  tone = 'primary',
  requireReason = false,
  reasonLabel = '操作原因',
  reasonPlaceholder = '請簡要填寫原因（將留存於備註紀錄）…',
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!open) {
    return null;
  }

  const isWorking = busy || submitting;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (requireReason && !reason.trim()) {
      return;
    }
    try {
      setSubmitting(true);
      await onConfirm(requireReason ? reason.trim() : undefined);
      setReason('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <NativeModalDialog
      labelledBy="confirm-dialog-title"
      maxWidth={440}
      dismissible={!isWorking}
      onClose={onCancel}
    >
      <form className="modal-card confirm-dialog-card" onSubmit={handleSubmit}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span
              className={`confirm-dialog-icon ${
                tone === 'danger' ? 'is-danger' : 'is-primary'
              }`}
              aria-hidden="true"
            >
              {tone === 'danger' ? (
                <AlertTriangle size={18} />
              ) : (
                <HelpCircle size={18} />
              )}
            </span>
            <h3 id="confirm-dialog-title" className="modal-title">
              {title}
            </h3>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label="關閉確認視窗"
            disabled={isWorking}
            onClick={onCancel}
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ paddingTop: 14, paddingBottom: 16 }}>
          <p className="confirm-dialog-desc">{description}</p>

          {requireReason && (
            <div className="field-group" style={{ marginTop: 14 }}>
              <label htmlFor="confirm-reason-input" className="field-label">
                {reasonLabel} <span className="required">*</span>
              </label>
              <input
                id="confirm-reason-input"
                type="text"
                className="input"
                value={reason}
                placeholder={reasonPlaceholder}
                autoFocus
                required
                onChange={(e) => setReason(e.target.value)}
              />
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={isWorking}
            onClick={onCancel}
          >
            {cancelLabel}
          </button>
          <button
            type="submit"
            className={`btn ${tone === 'danger' ? 'btn-danger' : 'btn-primary'}`}
            disabled={isWorking || (requireReason && !reason.trim())}
          >
            {isWorking ? '處理中…' : confirmLabel}
          </button>
        </div>
      </form>
    </NativeModalDialog>
  );
}
