import { useEffect, useRef, useState, type ChangeEvent } from "react";
import type { Bill, Flag, FlagType, ReorderItem } from "../../server/src/types";
import {
  ApiClientError,
  analyzeBill,
  checkHealth,
  createSampleBillFile,
  draftReorderMessage,
  extractBillImage
} from "./api";
import { getModeBadge, resolveServerMode, type ServerMode } from "./modeBadge";

const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_FILE_BYTES = 5 * 1024 * 1024;

type ChatMessage =
  | { id: string; sender: "bot"; kind: "text"; text: string; time: string }
  | {
      id: string;
      sender: "user";
      kind: "upload";
      label: string;
      previewUrl?: string;
      time: string;
    }
  | { id: string; sender: "bot"; kind: "typing"; label: string; time: string }
  | {
      id: string;
      sender: "bot";
      kind: "bill_table";
      bill: Bill;
      confirmed: boolean;
      time: string;
    }
  | {
      id: string;
      sender: "bot";
      kind: "flags";
      flags: Flag[];
      reorder: ReorderItem[];
      time: string;
    }
  | {
      id: string;
      sender: "bot";
      kind: "draft";
      draftText: string;
      editing: boolean;
      approved: boolean;
      time: string;
    }
  | {
      id: string;
      sender: "bot";
      kind: "error";
      text: string;
      canRetry: boolean;
      time: string;
    };

function nowTime(): string {
  return new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit"
  });
}

function makeId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function flagLabel(type: FlagType): string {
  if (type === "price_hike") return "Price hike";
  if (type === "missing_usual") return "Missing usual";
  return "Low stock";
}

function initialGreeting(): ChatMessage {
  return {
    id: makeId(),
    sender: "bot",
    kind: "text",
    text: "Namaste! Send a supplier bill photo (JPEG, PNG, WebP) or tap a sample bill below to check prices, missing items, and draft your Hinglish reorder.",
    time: nowTime()
  };
}

export default function App() {
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    initialGreeting()
  ]);
  const [busy, setBusy] = useState(false);
  const [serverMode, setServerMode] = useState<ServerMode>("demo");
  const [activeSupplier, setActiveSupplier] = useState("Sharma Wholesale");
  const [demoNotice, setDemoNotice] = useState<string | null>(null);
  const lastRetryRef = useRef<(() => Promise<void>) | null>(null);
  const objectUrlsRef = useRef<string[]>([]);
  const timelineEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    checkHealth()
      .then((res) => {
        setServerMode(resolveServerMode(res));
      })
      .catch(() => {
        setServerMode("offline");
      });
  }, []);

  useEffect(() => {
    timelineEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    return () => {
      for (const url of objectUrlsRef.current) {
        URL.revokeObjectURL(url);
      }
    };
  }, []);

  function clearTypingAndErrors() {
    setMessages((prev) =>
      prev.filter((m) => m.kind !== "typing" && m.kind !== "error")
    );
  }

  function pushError(err: unknown, retryAction?: () => Promise<void>) {
    lastRetryRef.current = retryAction ?? null;
    let text = "Something went wrong. Please retry.";
    if (err instanceof ApiClientError) {
      if (err.code === "OFFLINE") {
        setServerMode("offline");
      }
      text =
        err.code === "RATE_LIMITED"
          ? `${err.message} (limit: 10 requests/min)`
          : err.message;
    } else if (err instanceof Error && err.message) {
      text = err.message;
    }

    setMessages((prev) => [
      ...prev.filter((m) => m.kind !== "typing"),
      {
        id: makeId(),
        sender: "bot",
        kind: "error",
        text,
        canRetry: Boolean(retryAction),
        time: nowTime()
      }
    ]);
  }

  async function runExtract(
    file: File,
    sampleHint?: string
  ): Promise<void> {
    setBusy(true);
    clearTypingAndErrors();
    setMessages((prev) => [
      ...prev,
      {
        id: makeId(),
        sender: "bot",
        kind: "typing",
        label: "Reading bill...",
        time: nowTime()
      }
    ]);

    try {
      const { bill: rawBill, demoNotice: notice } = await extractBillImage(
        file,
        sampleHint
      );
      const resolvedSupplier = rawBill.supplier?.trim() || "Sharma Wholesale";
      const bill: Bill = { ...rawBill, supplier: resolvedSupplier };
      setActiveSupplier(resolvedSupplier);
      setDemoNotice(notice ?? null);
      setServerMode((curr) => (curr === "offline" ? "demo" : curr));
      setMessages((prev) => [
        ...prev.filter((m) => m.kind !== "typing"),
        {
          id: makeId(),
          sender: "bot",
          kind: "bill_table",
          bill,
          confirmed: false,
          time: nowTime()
        }
      ]);
    } catch (err) {
      pushError(err, () => runExtract(file, sampleHint));
    } finally {
      setBusy(false);
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || busy) return;

    if (!ALLOWED_TYPES.has(file.type)) {
      pushError(
        new Error("Wrong file type. Please upload a JPEG, PNG, or WebP bill photo.")
      );
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      pushError(
        new Error("Image is larger than 5 MB. Please choose a smaller photo.")
      );
      return;
    }

    const previewUrl = URL.createObjectURL(file);
    objectUrlsRef.current.push(previewUrl);

    setDemoNotice(null);
    setMessages((prev) => [
      ...prev,
      {
        id: makeId(),
        sender: "user",
        kind: "upload",
        label: file.name,
        previewUrl,
        time: nowTime()
      }
    ]);

    void runExtract(file);
  }

  function handleSampleClick(sampleNum: 1 | 2 | 3) {
    if (busy) return;
    const labels: Record<1 | 2 | 3, string> = {
      1: "Sample bill 1 (Oil hike, no sugar)",
      2: "Sample bill 2 (Low sugar, missing staples)",
      3: "Sample bill 3 (Full restock)"
    };
    setDemoNotice(null);
    const file = createSampleBillFile(sampleNum);
    setMessages((prev) => [
      ...prev,
      {
        id: makeId(),
        sender: "user",
        kind: "upload",
        label: labels[sampleNum],
        time: nowTime()
      }
    ]);
    void runExtract(file, `bill${sampleNum}`);
  }

  function updateBillField(
    msgId: string,
    index: number,
    field: "qty" | "unit_price",
    rawValue: string
  ) {
    const num = Number(rawValue);
    if (Number.isNaN(num) || num < 0) return;

    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== msgId || m.kind !== "bill_table") return m;
        const nextItems = m.bill.items.map((item, idx) =>
          idx === index ? { ...item, [field]: num } : item
        );
        return { ...m, bill: { ...m.bill, items: nextItems } };
      })
    );
  }

  async function handleConfirmBill(msgId: string, bill: Bill) {
    if (busy) return;
    setBusy(true);
    clearTypingAndErrors();

    setMessages((prev) => [
      ...prev.map((m) =>
        m.id === msgId && m.kind === "bill_table"
          ? { ...m, confirmed: true }
          : m
      ),
      {
        id: makeId(),
        sender: "bot",
        kind: "typing",
        label: "Comparing with past bills & drafting reorder...",
        time: nowTime()
      }
    ]);

    try {
      const supplierName = bill.supplier?.trim() || "Sharma Wholesale";
      const analysis = await analyzeBill({ ...bill, supplier: supplierName });
      const draft = await draftReorderMessage(analysis.reorder, supplierName);

      setMessages((prev) => [
        ...prev.filter((m) => m.kind !== "typing"),
        {
          id: makeId(),
          sender: "bot",
          kind: "flags",
          flags: analysis.flags,
          reorder: analysis.reorder,
          time: nowTime()
        },
        {
          id: makeId(),
          sender: "bot",
          kind: "draft",
          draftText: draft,
          editing: false,
          approved: false,
          time: nowTime()
        }
      ]);
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId && m.kind === "bill_table"
            ? { ...m, confirmed: false }
            : m
        )
      );
      pushError(err, () => handleConfirmBill(msgId, bill));
    } finally {
      setBusy(false);
    }
  }

  function toggleEditDraft(msgId: string) {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId && m.kind === "draft"
          ? { ...m, editing: !m.editing }
          : m
      )
    );
  }

  function updateDraftText(msgId: string, text: string) {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId && m.kind === "draft" ? { ...m, draftText: text } : m
      )
    );
  }

  function approveDraft(msgId: string) {
    setMessages((prev) => [
      ...prev.map((m) =>
        m.id === msgId && m.kind === "draft"
          ? { ...m, editing: false, approved: true }
          : m
      ),
      {
        id: makeId(),
        sender: "bot",
        kind: "text",
        text: "Marked as approved (demo, nothing was sent)",
        time: nowTime()
      }
    ]);
  }

  function handleReset() {
    if (busy) return;
    for (const url of objectUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    objectUrlsRef.current = [];
    lastRetryRef.current = null;
    setDemoNotice(null);
    setActiveSupplier("Sharma Wholesale");
    setMessages([initialGreeting()]);
  }

  const modeBadge = getModeBadge(serverMode);
  const modeSubtitle =
    serverMode === "offline"
      ? `${activeSupplier} • Server offline`
      : serverMode === "live"
        ? `${activeSupplier} • Live Gemini mode`
        : `${activeSupplier} • Demo mode`;

  return (
    <div className="chat-shell">
      <header className="chat-header">
        <div className="header-title-wrap">
          <div className="header-title-row">
            <h1 className="header-title">KhataBot</h1>
            <span className={modeBadge.className} data-testid="mode-badge">
              {modeBadge.label}
            </span>
          </div>
          <span className="header-subtitle">{modeSubtitle}</span>
        </div>
        {messages.length > 1 && (
          <button
            type="button"
            className="header-reset-btn"
            onClick={handleReset}
            disabled={busy}
          >
            New bill
          </button>
        )}
      </header>

      {demoNotice && (
        <div className="demo-notice-banner" role="status">
          {demoNotice}
        </div>
      )}

      <main className="chat-timeline" aria-live="polite">
        {messages.map((msg) => {
          if (msg.kind === "text") {
            return (
              <div key={msg.id} className={`bubble-row ${msg.sender}`}>
                <div className={`bubble ${msg.sender}`}>
                  <div>{msg.text}</div>
                  <span className="bubble-time">{msg.time}</span>
                </div>
              </div>
            );
          }

          if (msg.kind === "upload") {
            return (
              <div key={msg.id} className="bubble-row user">
                <div className="bubble user">
                  {msg.previewUrl ? (
                    <img
                      src={msg.previewUrl}
                      alt={`Uploaded bill ${msg.label}`}
                      className="bill-thumb"
                    />
                  ) : (
                    <div className="sample-pill">{msg.label}</div>
                  )}
                  {msg.previewUrl && <div>{msg.label}</div>}
                  <span className="bubble-time">{msg.time}</span>
                </div>
              </div>
            );
          }

          if (msg.kind === "typing") {
            return (
              <div key={msg.id} className="bubble-row bot">
                <div className="bubble bot">
                  <div className="typing-dots" aria-label={msg.label}>
                    <span />
                    <span />
                    <span />
                  </div>
                  <div style={{ fontSize: "0.82rem", color: "var(--wa-muted)" }}>
                    {msg.label}
                  </div>
                </div>
              </div>
            );
          }

          if (msg.kind === "bill_table") {
            return (
              <div key={msg.id} className="bubble-row bot">
                <div className="bubble bot" style={{ width: "100%" }}>
                  <div className="bill-meta">
                    <strong>{msg.bill.supplier}</strong>
                    <span>{msg.bill.date}</span>
                  </div>
                  <div className="items-table-wrap">
                    <table className="items-table">
                      <thead>
                        <tr>
                          <th>Item</th>
                          <th>Qty</th>
                          <th>Rate (₹)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {msg.bill.items.map((item, idx) => (
                          <tr key={`${item.name}-${idx}`}>
                            <td>
                              <div>{item.name}</div>
                              <div
                                style={{
                                  fontSize: "0.72rem",
                                  color: "var(--wa-muted)"
                                }}
                              >
                                {item.unit}
                              </div>
                            </td>
                            <td>
                              <input
                                type="number"
                                min={0}
                                step="any"
                                aria-label={`${item.name} quantity`}
                                className="cell-input"
                                value={item.qty}
                                disabled={msg.confirmed || busy}
                                onChange={(e) =>
                                  updateBillField(
                                    msg.id,
                                    idx,
                                    "qty",
                                    e.target.value
                                  )
                                }
                              />
                            </td>
                            <td>
                              <input
                                type="number"
                                min={0}
                                step="any"
                                aria-label={`${item.name} price`}
                                className="cell-input"
                                value={item.unit_price}
                                disabled={msg.confirmed || busy}
                                onChange={(e) =>
                                  updateBillField(
                                    msg.id,
                                    idx,
                                    "unit_price",
                                    e.target.value
                                  )
                                }
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {!msg.confirmed && (
                    <div className="btn-row">
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={busy}
                        onClick={() => void handleConfirmBill(msg.id, msg.bill)}
                      >
                        Check prices &amp; stock
                      </button>
                    </div>
                  )}
                  <span className="bubble-time">{msg.time}</span>
                </div>
              </div>
            );
          }

          if (msg.kind === "flags") {
            return (
              <div key={msg.id} className="bubble-row bot">
                <div className="bubble bot" style={{ width: "100%" }}>
                  <strong>Bill check vs last 7 weeks</strong>
                  <div className="flag-list">
                    {msg.flags.length === 0 ? (
                      <div className="flag-card all_good">
                        <div className="flag-title">All clear</div>
                        <div className="flag-detail">
                          Prices and quantities match your usual orders.
                        </div>
                      </div>
                    ) : (
                      msg.flags.map((flag, idx) => (
                        <div
                          key={`${flag.type}-${flag.item}-${idx}`}
                          className={`flag-card ${flag.type}`}
                        >
                          <div className="flag-tag">{flagLabel(flag.type)}</div>
                          <div className="flag-title">{flag.item}</div>
                          <div className="flag-detail">{flag.detail}</div>
                        </div>
                      ))
                    )}
                  </div>
                  <span className="bubble-time">{msg.time}</span>
                </div>
              </div>
            );
          }

          if (msg.kind === "draft") {
            return (
              <div key={msg.id} className="bubble-row bot">
                <div className="bubble bot" style={{ width: "100%" }}>
                  <strong>WhatsApp Reorder Draft</strong>
                  {msg.editing ? (
                    <textarea
                      aria-label="Edit Hinglish reorder draft"
                      className="draft-textarea"
                      value={msg.draftText}
                      onChange={(e) => updateDraftText(msg.id, e.target.value)}
                    />
                  ) : (
                    <div className="draft-preview">{msg.draftText}</div>
                  )}

                  {msg.approved ? (
                    <div className="approved-pill">Approved</div>
                  ) : (
                    <div className="btn-row">
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => toggleEditDraft(msg.id)}
                      >
                        {msg.editing ? "Done editing" : "Edit"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => approveDraft(msg.id)}
                      >
                        Approve
                      </button>
                    </div>
                  )}
                  <span className="bubble-time">{msg.time}</span>
                </div>
              </div>
            );
          }

          return (
            <div key={msg.id} className="bubble-row bot">
              <div className="bubble error-bubble">
                <div>{msg.text}</div>
                {msg.canRetry && lastRetryRef.current && (
                  <div className="btn-row">
                    <button
                      type="button"
                      className="btn btn-danger"
                      disabled={busy}
                      onClick={() => void lastRetryRef.current?.()}
                    >
                      Retry
                    </button>
                  </div>
                )}
                <span className="bubble-time">{msg.time}</span>
              </div>
            </div>
          );
        })}
        <div ref={timelineEndRef} />
      </main>

      <footer className="composer">
        <div className="composer-actions">
          <label
            className={`upload-label${busy ? " disabled" : ""}`}
            htmlFor="bill-upload-input"
          >
            Upload bill photo
          </label>
          <input
            id="bill-upload-input"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden-file-input"
            disabled={busy}
            onChange={handleFileChange}
          />
          <div className="sample-row">
            <button
              type="button"
              className="sample-btn"
              disabled={busy}
              onClick={() => handleSampleClick(1)}
            >
              Try sample bill 1
            </button>
            <button
              type="button"
              className="sample-btn"
              disabled={busy}
              onClick={() => handleSampleClick(2)}
            >
              Try sample bill 2
            </button>
            <button
              type="button"
              className="sample-btn"
              disabled={busy}
              onClick={() => handleSampleClick(3)}
            >
              Try sample bill 3
            </button>
          </div>
        </div>
        <div className="app-footer">
          Demo with synthetic data. Drafts only, nothing is sent.
        </div>
      </footer>
    </div>
  );
}
