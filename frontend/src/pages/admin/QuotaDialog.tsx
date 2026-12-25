import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import { Button } from "../../components/ui/Button";
import { Field } from "../../components/ui/Field";
import { Input } from "../../components/ui/Input";
import { panelErrorMessage } from "./panelError";
import { QUOTA_WORDING, formatUsd, parseQuotaInput, quotaInputValue } from "./usageDisplay";

export interface QuotaDialogProps {
  /** Whose limit it is, as the table names them. */
  subjectName: string;
  /** Their own limit, or `null` while the global default applies. */
  override: number | null;
  defaultLimit: number;
  /** Saves the new limit; `null` clears the override. When it throws, the window stays open and says why. */
  onSave: (quota: number | null) => Promise<void>;
  /** The window has closed, whichever way. */
  onClose: () => void;
}

/** The window that sets or clears one project's or one user's own monthly limit. */
export function QuotaDialog({ subjectName, override, defaultLimit, onSave, onClose }: QuotaDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [text, setText] = useState(quotaInputValue(override));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  // The element's own `close()`, on every way out: it gives the focus back to the button that opened it.
  const close = () => dialog.current?.close();

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = parseQuotaInput(text);
    if (parsed.kind === "invalid") {
      // The backend refuses it too (`services/usage.set_monthly_quota`): this is not the only check.
      setError(parsed.reason);
      return;
    }
    const quota = parsed.kind === "clear" ? null : parsed.value;
    // The backend writes an audit record for every save, so an unchanged limit is not sent.
    if (quota === override) return close();

    setError(null);
    setSaving(true);
    try {
      await onSave(quota);
      close();
    } catch (err) {
      setError(panelErrorMessage(err, "한도 변경에 실패했습니다."));
      setSaving(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      // Closes on a click outside too, but not while a save is on its way. A browser that does not know
      // the attribute still closes on Escape.
      closedby={saving ? "none" : "any"}
      onClose={onClose}
      className={
        "m-auto w-[calc(100%-2rem)] max-w-sm rounded-card border border-slate-200 bg-white text-slate-900 " +
        "shadow-card backdrop:bg-slate-950/50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
      }
    >
      <form noValidate onSubmit={handleSubmit} className="p-5">
        <div id={`${id}-title`}>
          <h2 className="text-[15px] font-semibold">월 한도 변경</h2>
          <p className="mt-0.5 text-sm text-slate-600 [overflow-wrap:anywhere] dark:text-slate-400">{subjectName}</p>
        </div>
        <Field
          label="월 한도(USD)"
          htmlFor={`${id}-limit`}
          error={error ?? undefined}
          errorLive
          hint={`비워 두면 ${QUOTA_WORDING.defaultLabel} ${formatUsd(defaultLimit)}를 따릅니다.`}
          className="mt-4"
        >
          <Input
            id={`${id}-limit`}
            inputMode="decimal"
            autoComplete="off"
            value={text}
            readOnly={saving}
            invalid={error !== null}
            onChange={(e) => setText(e.target.value)}
            // Typing right after opening replaces the old limit instead of adding digits to it.
            onFocus={(e) => e.target.select()}
          />
        </Field>
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="secondary" disabled={saving} onClick={close}>
            취소
          </Button>
          <Button type="submit" busy={saving}>
            {saving ? "저장 중..." : "저장"}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
