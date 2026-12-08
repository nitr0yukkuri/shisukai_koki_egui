import { useEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent as ReactKeyboardEvent } from "react";
import { Icon } from "../components/Icon";
import {
  ES_BODY_HARD_LIMIT,
  ES_BODY_MAX_LENGTH,
  ES_DOCUMENT_MAX_BYTES,
  ES_DOCUMENT_MAX_FILES,
  ES_KINDS,
  ES_NAME_MAX_LENGTH,
  type EsKind,
  type EsSetSummary,
} from "../shared/types";

const fields: { kind: EsKind; label: string; placeholder: string }[] = [
  { kind: "self_pr", label: "自己PR", placeholder: "経験や強み、仕事で活かしたいこと" },
  { kind: "gakuchika", label: "学生時代に力を入れたこと", placeholder: "取り組み、工夫したこと、結果や学び" },
  { kind: "motivation", label: "志望動機", placeholder: "応募先を選んだ理由や、やってみたいこと" },
  { kind: "career", label: "経歴・学歴・資格", placeholder: "学歴、活動、職歴、資格など" },
];

type FormItems = Record<EsKind, string>;
type Attachment = {
  id: string;
  fileName: string;
  size: number;
  status: "reading" | "done" | "error";
  method?: "text" | "ocr";
  recognizedCharacters?: number;
  warnings?: string[];
  error?: string;
};

function emptyItems(): FormItems {
  return Object.fromEntries(ES_KINDS.map((kind) => [kind, ""])) as FormItems;
}

function formatBytes(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function displayFileName(fileName: string): string {
  return fileName.replace(/\.[^.]+$/u, "").trim().slice(0, ES_NAME_MAX_LENGTH);
}

function isSupportedFile(file: File): boolean {
  return /\.(?:pdf|docx|txt|md|png|jpe?g)$/iu.test(file.name);
}

export function EsRegistrationDialog({ close, notify }: {
  close: () => void;
  notify: (message: string) => void;
}) {
  const [name, setName] = useState("");
  const [items, setItems] = useState<FormItems>(emptyItems);
  const [savedSets, setSavedSets] = useState<EsSetSummary[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [loadingSets, setLoadingSets] = useState(true);
  const [loadingSelected, setLoadingSelected] = useState(false);
  const [importing, setImporting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [manualEntry, setManualEntry] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const backdropRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const backdrop = backdropRef.current;
    const background = Array.from(backdrop?.parentElement?.children ?? [])
      .filter((element): element is HTMLElement => element instanceof HTMLElement && element !== backdrop);
    const previousInert = background.map((element) => element.inert);
    background.forEach((element) => { element.inert = true; });
    closeButtonRef.current?.focus();

    return () => {
      background.forEach((element, index) => { element.inert = previousInert[index]; });
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void window.jobuhan.es.list().then((result) => {
      if (cancelled) return;
      if (result.ok) setSavedSets(result.data);
      else setLoadError(result.error.message);
    }).catch(() => {
      if (!cancelled) setLoadError("保存済みの書類を読み込めませんでした。新しい書類は登録できます。");
    }).finally(() => {
      if (!cancelled) setLoadingSets(false);
    });
    return () => { cancelled = true; };
  }, []);

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      if (!saving && !deleting && !importing) close();
      return;
    }
    if (event.key !== "Tab") return;

    const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ));
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (!first || !last) {
      event.preventDefault();
      event.currentTarget.focus();
    } else if (event.shiftKey && (active === first || active === event.currentTarget || !event.currentTarget.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || active === event.currentTarget || !event.currentTarget.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  };

  const chooseSavedSet = async (value: string) => {
    setError("");
    setAttachments([]);
    setManualEntry(false);
    setConfirmingDelete(false);
    setSelectedId(null);
    setName("");
    setItems(emptyItems());
    if (!value) return;

    const id = Number(value);
    if (!Number.isSafeInteger(id) || id <= 0) return;
    setLoadingSelected(true);
    try {
      const result = await window.jobuhan.es.get(id);
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setSelectedId(result.data.id);
      setName(result.data.name);
      setItems({
        ...emptyItems(),
        ...Object.fromEntries(result.data.items.map((item) => [item.kind, item.body])),
      });
    } catch {
      setError("書類を読み込めませんでした。もう一度選び直してください。");
    } finally {
      setLoadingSelected(false);
    }
  };

  const importFiles = async (fileList: FileList | File[]) => {
    if (importing || loadingSelected || saving || deleting) return;
    const selectedFiles = Array.from(fileList);
    if (selectedFiles.length === 0) return;
    const remaining = ES_DOCUMENT_MAX_FILES - attachments.length;
    if (remaining <= 0) {
      setError(`一度に追加できるファイルは${ES_DOCUMENT_MAX_FILES}件までです。`);
      return;
    }
    const files = selectedFiles.slice(0, remaining);
    if (selectedFiles.length > remaining) {
      setError(`追加できるのはあと${remaining}件です。残りのファイルは選び直してください。`);
    } else {
      setError("");
    }

    const ids = files.map((_, index) => `${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}`);
    setAttachments((current) => [...current, ...files.map((file, index): Attachment => ({
      id: ids[index],
      fileName: file.name,
      size: file.size,
      status: "reading",
    }))]);
    setImporting(true);

    let nextItems = { ...items };
    let nameAssigned = false;
    for (let index = 0; index < files.length; index += 1) {
      const file = files[index];
      const attachmentId = ids[index];
      if (!file || !attachmentId) continue;
      try {
        if (!isSupportedFile(file)) {
          throw new Error("PDF、Word、テキスト、PNG、JPGのファイルを選んでください。");
        }
        if (file.size === 0 || file.size > ES_DOCUMENT_MAX_BYTES) {
          throw new Error("ファイルは15MB以下のものを選んでください。");
        }
        const result = await window.jobuhan.es.importDocument({
          fileName: file.name,
          data: new Uint8Array(await file.arrayBuffer()),
        });
        if (!result.ok) throw new Error(result.error.message);

        const warnings = [...result.data.warnings];
        for (const item of result.data.items) {
          if (!item.body.trim()) continue;
          const current = nextItems[item.kind];
          const separator = current.trim() ? "\n\n" : "";
          const available = Math.max(0, ES_BODY_HARD_LIMIT - current.length - separator.length);
          const body = item.body.slice(0, available);
          if (body.length < item.body.length) {
            const label = fields.find((field) => field.kind === item.kind)?.label ?? item.kind;
            warnings.push(`「${label}」の文字数上限に達したため、残りは読み込みませんでした。`);
          }
          if (body) nextItems = { ...nextItems, [item.kind]: `${current}${separator}${body}` };
        }
        setItems(nextItems);
        if (!nameAssigned && selectedId === null && !name.trim()) {
          setName(displayFileName(file.name) || "履歴書・ES");
          nameAssigned = true;
        }
        setAttachments((current) => current.map((attachment) => attachment.id === attachmentId ? {
          ...attachment,
          status: "done",
          method: result.data.method,
          recognizedCharacters: result.data.recognizedCharacters,
          warnings,
        } : attachment));
        setManualEntry(false);
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : "ファイルを読み込めませんでした。";
        setAttachments((current) => current.map((attachment) => attachment.id === attachmentId
          ? { ...attachment, status: "error", error: message }
          : attachment));
      }
    }
    setImporting(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    const cleanName = name.trim();
    if (!cleanName) {
      setError("書類の名前を入力してください。");
      return;
    }
    if (!Object.values(items).some((body) => body.trim())) {
      setError("履歴書・ESの内容を読み込むか、入力してください。");
      return;
    }

    setSaving(true);
    try {
      const result = await window.jobuhan.es.save({
        ...(selectedId === null ? {} : { id: selectedId }),
        name: cleanName,
        items: ES_KINDS.map((kind) => ({ kind, body: items[kind] })),
      });
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      notify("読み取った内容をこの端末に保存しました。元のファイルは保存せず、外部にも送信していません。");
      close();
    } catch {
      setError("書類を保存できませんでした。入力内容を残したまま、もう一度お試しください。");
    } finally {
      setSaving(false);
    }
  };

  const deleteSelected = async () => {
    if (selectedId === null) return;
    setDeleting(true);
    setError("");
    try {
      const result = await window.jobuhan.es.delete(selectedId);
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setSavedSets((current) => current.filter((saved) => saved.id !== selectedId));
      setSelectedId(null);
      setName("");
      setItems(emptyItems());
      setAttachments([]);
      setConfirmingDelete(false);
      notify("書類をこの端末から削除しました。");
    } catch {
      setError("書類を削除できませんでした。もう一度お試しください。");
    } finally {
      setDeleting(false);
    }
  };

  const busy = saving || deleting || importing;
  const showReview = selectedId !== null || manualEntry || attachments.some((attachment) => attachment.status === "done") || Object.values(items).some(Boolean);

  return <div ref={backdropRef} className="dialog-backdrop es-backdrop" role="presentation" onMouseDown={(event) => { if (!busy && event.target === event.currentTarget) close(); }}>
    <form className="es-dialog es-import-dialog" role="dialog" aria-modal="true" aria-labelledby="es-title" onSubmit={save} onKeyDown={handleKeyDown}>
      <button ref={closeButtonRef} className="dialog-close" type="button" onClick={close} disabled={busy} aria-label="閉じる"><Icon name="close" /></button>
      <span className="dialog-kicker">書類の登録</span>
      <h2 id="es-title">履歴書・ESを読み込む</h2>
      <p className="es-dialog-intro">ファイルを追加すると、文章を読み取って内容を項目に分けます。保存前に確認・編集できます。</p>

      {savedSets.length > 0 && <label className="es-dialog-field es-existing-field">保存済みの書類を編集
        <select value={selectedId ?? ""} disabled={loadingSets || loadingSelected || busy} onChange={(event) => { void chooseSavedSet(event.currentTarget.value); }}>
          <option value="">新しい書類を登録</option>
          {savedSets.map((saved) => <option key={saved.id} value={saved.id}>{saved.name}</option>)}
        </select>
      </label>}

      {loadError && <p className="es-dialog-message" role="status">{loadError}</p>}

      <section
        className={`es-dropzone${dragging ? " is-dragging" : ""}${importing ? " is-processing" : ""}`}
        aria-label="履歴書・ESファイルの追加"
        onDragEnter={(event) => { event.preventDefault(); if (!busy) setDragging(true); }}
        onDragOver={(event) => { event.preventDefault(); }}
        onDragLeave={(event) => { if (event.currentTarget === event.target) setDragging(false); }}
        onDrop={(event) => { event.preventDefault(); setDragging(false); void importFiles(event.dataTransfer.files); }}
      >
        <div className="es-dropzone-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m20.5 11.5-8.8 8.8a5 5 0 0 1-7.1-7.1l9.2-9.2a3.3 3.3 0 0 1 4.7 4.7l-9.2 9.2a1.7 1.7 0 0 1-2.4-2.4l8.5-8.5" /></svg>
        </div>
        <div className="es-dropzone-copy">
          <strong>{importing ? "書類を読み込んでいます…" : "履歴書・ESをここにドロップ"}</strong>
          <span>PDF・Word・テキスト・画像に対応。最大4ファイル、各15MBまで。</span>
        </div>
        <button className="es-pick-button" type="button" disabled={busy || loadingSelected} onClick={() => fileInputRef.current?.click()}>
          {importing ? "読み込み中…" : "ファイルを選ぶ"}
        </button>
        <input
          ref={fileInputRef}
          className="es-file-input"
          type="file"
          multiple
          accept=".pdf,.docx,.txt,.md,.png,.jpg,.jpeg"
          disabled={busy || loadingSelected}
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = "";
            void importFiles(files);
          }}
          aria-label="履歴書・ESファイルを選択"
        />
        <small>対応形式：PDF（文字を選択できる形式） / DOCX / TXT / MD / PNG / JPG</small>
      </section>

      <p className="es-local-note"><span aria-hidden="true">●</span> ファイルはこの端末で読み取り、元ファイルは保存しません。読み取った文章だけを端末内に保存し、外部へ送信しません。</p>

      {attachments.length > 0 && <section className="es-attachment-list" aria-label="読み込み状況" aria-live="polite">
        {attachments.map((attachment) => <article className={`es-attachment${attachment.status === "error" ? " has-error" : ""}`} key={attachment.id}>
          <div className="es-attachment-file-icon" aria-hidden="true">{attachment.status === "done" ? "✓" : attachment.status === "error" ? "!" : "…"}</div>
          <div className="es-attachment-copy">
            <strong title={attachment.fileName}>{attachment.fileName}</strong>
            <span>{formatBytes(attachment.size)}{attachment.status === "done" && attachment.method === "ocr" ? " · 画像から文字認識" : attachment.status === "done" ? " · 文章を抽出" : ""}</span>
            {attachment.error && <span className="es-attachment-warning">{attachment.error}</span>}
            {attachment.warnings?.map((warning) => <span className="es-attachment-warning" key={warning}>{warning}</span>)}
          </div>
          <div className="es-attachment-result">
            {attachment.status === "reading" ? "読み取り中" : attachment.status === "done" ? `${attachment.recognizedCharacters?.toLocaleString() ?? 0}文字` : "読取失敗"}
          </div>
          {attachment.status === "error" && <button className="es-attachment-remove" type="button" disabled={busy} onClick={() => setAttachments((current) => current.filter((item) => item.id !== attachment.id))} aria-label={`${attachment.fileName}を一覧から外す`}>×</button>}
        </article>)}
      </section>}

      {selectedId === null && <button className="es-manual-toggle" type="button" disabled={busy} onClick={() => setManualEntry((current) => !current)}>{manualEntry ? "ファイルから読み込む" : "ファイルを使わず、文章を直接入力する"}</button>}

      {showReview && <>
        <div className="es-review-heading">
          <div>
            <span className="dialog-kicker">内容の確認</span>
            <h3>読み込んだ文章を確認</h3>
          </div>
          <span>必要なところは自由に修正できます</span>
        </div>

        <label className="es-dialog-field">書類の名前
          <input required maxLength={ES_NAME_MAX_LENGTH} value={name} disabled={loadingSelected || busy || confirmingDelete} onChange={(event) => { setName(event.currentTarget.value); setError(""); setConfirmingDelete(false); }} placeholder="例：履歴書・ES、応募先の会社名" />
        </label>

        <div className="es-fields-grid">
          {fields.map(({ kind, label, placeholder }) => {
            const recommendedLength = ES_BODY_MAX_LENGTH[kind];
            const value = items[kind];
            return <label key={kind} className="es-dialog-field es-review-field">
              {label}
              <textarea rows={5} maxLength={ES_BODY_HARD_LIMIT} value={value} disabled={loadingSelected || busy || confirmingDelete} onChange={(event) => {
                const nextValue = event.currentTarget.value;
                setItems((current) => ({ ...current, [kind]: nextValue }));
                setError("");
                setConfirmingDelete(false);
              }} placeholder={placeholder} />
              <span className="es-field-count">
                <span className={value.length > recommendedLength ? "is-over-limit" : ""}>{value.length.toLocaleString()} / {recommendedLength.toLocaleString()}文字目安</span>
                <span>最大 {ES_BODY_HARD_LIMIT.toLocaleString()}文字</span>
              </span>
            </label>;
          })}
        </div>
      </>}

      {error && <p className="es-dialog-error" role="alert">{error}</p>}
      {confirmingDelete && selectedId !== null && <div className="es-delete-confirm" role="group" aria-label="書類の削除確認">
        <p>「{name}」をこの端末から削除します。元に戻せません。</p>
        <button className="setting-button" type="button" disabled={deleting} onClick={() => setConfirmingDelete(false)}>キャンセル</button>
        <button className="button es-delete-button" type="button" disabled={deleting} onClick={() => { void deleteSelected(); }}>{deleting ? "削除中…" : "削除する"}</button>
      </div>}
      <div className="es-dialog-actions">
        {selectedId !== null
          ? <button className="button es-delete-button" type="button" disabled={busy || confirmingDelete} onClick={() => setConfirmingDelete(true)}>削除</button>
          : <span />}
        <div className="es-dialog-buttons">
          <button className="setting-button" type="button" disabled={busy} onClick={close}>キャンセル</button>
          <button className="button button-primary" type="submit" disabled={loadingSelected || busy || confirmingDelete || !showReview}>{saving ? "保存中…" : "保存する"}</button>
        </div>
      </div>
    </form>
  </div>;
}
