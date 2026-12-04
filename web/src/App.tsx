import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties
} from "react";
import type {
  BotInteractiveListMessage,
  BotMessage
} from "../../server/src/messages";
import type {
  Bill,
  CatalogAlternative,
  ReorderItem
} from "../../server/src/types";
import {
  ApiClientError,
  analyzeBill,
  checkHealth,
  draftReorderMessage,
  extractBillImage,
  fetchSampleBillFile,
  type SampleKey
} from "./api";
import {
  buildDraftWithAlternatives,
  type SelectedAlternative
} from "./draftUpdate";
import { getModeBadge, resolveServerMode, type ServerMode } from "./modeBadge";

const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_FILE_BYTES = 5 * 1024 * 1024;

interface AnalysisContext {
  bill: Bill;
  reorder: ReorderItem[];
  isSampleFlow: boolean;
  selectedByItem: Record<string, SelectedAlternative>;
  skippedItems: Record<string, boolean>;
}

type ChatMessage =
  | {
      id: string;
      sender: "system";
      kind: "system";
      text: string;
    }
  | {
      id: string;
      sender: "bot" | "user";
      kind: "text";
      text: string;
      time: string;
    }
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
      isSampleFlow: boolean;
      expanded: boolean;
      confirmed: boolean;
      time: string;
    }
  | {
      id: string;
      sender: "bot";
      kind: "wa_bot";
      analysisId: string;
      payload: BotMessage;
      time: string;
    }
  | {
      id: string;
      sender: "bot";
      kind: "draft";
      analysisId: string;
      baseDraftText: string;
      baseReorder: ReorderItem[];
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

interface ActiveBottomSheet {
  analysisId: string;
  listMessages: BotInteractiveListMessage[];
  activeIndex: number;
}

function nowTime(): string {
  return new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit"
  });
}

function makeId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function initialMessages(): ChatMessage[] {
  return [
    {
      id: makeId(),
      sender: "system",
      kind: "system",
      text: "Today • Simulated WhatsApp-style chat (not connected to WhatsApp)"
    },
    {
      id: makeId(),
      sender: "bot",
      kind: "text",
      text: "Namaste! Send a supplier bill photo (JPEG, PNG, WebP) or tap a sample bill below to check prices, missing items, and draft your Hinglish reorder.",
      time: nowTime()
    }
  ];
}

function ReadTicks() {
  return (
    <svg
      className="msg-ticks"
      viewBox="0 0 18 11"
      width="16"
      height="10"
      aria-hidden="true"
    >
      <path
        d="M11.6 1.2L5.3 8.1 2.4 5.3 1.3 6.4l4 3.9 7.4-8-1.1-1.1zm4.8 0L10.1 8.1l-.9-.9-1.1 1.1 2 2 7.4-8-1.1-1.1z"
        fill="currentColor"
      />
    </svg>
  );
}

export default function App() {
  const [messages, setMessages] = useState<ChatMessage[]>(() =>
    initialMessages()
  );
  const [analysesById, setAnalysesById] = useState<
    Record<string, AnalysisContext>
  >({});
  const [activeSheet, setActiveSheet] = useState<ActiveBottomSheet | null>(
    null
  );
  const [busy, setBusy] = useState(false);
  const [serverMode, setServerMode] = useState<ServerMode>("demo");
  const [activeSupplier, setActiveSupplier] = useState("Sharma Wholesale");
  const [demoNotice, setDemoNotice] = useState<string | null>(null);
  const [footerHeight, setFooterHeight] = useState(156);

  const lastRetryRef = useRef<(() => Promise<void>) | null>(null);
  const objectUrlsRef = useRef<string[]>([]);
  const timelineEndRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLElement | null>(null);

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
    const el = composerRef.current;
    if (!el) return;

    const updateHeight = () => {
      const measured = Math.ceil(el.getBoundingClientRect().height);
      if (measured > 0) {
        setFooterHeight(measured);
      }
    };

    updateHeight();
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(updateHeight);
      observer.observe(el);
      return () => observer.disconnect();
    }
    window.addEventListener("resize", updateHeight);
    return () => window.removeEventListener("resize", updateHeight);
  }, []);

  useEffect(() => {
    timelineEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length]);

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
    sampleHint?: SampleKey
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
          isSampleFlow: Boolean(sampleHint),
          expanded: bill.items.length < 10,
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
        new Error(
          "Wrong file type. Please upload a JPEG, PNG, or WebP bill photo."
        )
      );
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      pushError(
        new Error(
          "Image is larger than 5 MB. Please choose a smaller photo."
        )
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

  async function handleSampleClick(sampleKey: SampleKey) {
    if (busy) return;
    const labels: Record<SampleKey, string> = {
      bill1: "Sample bill 1 (Oil hike, no sugar)",
      bill2: "Sample bill 2 (Low sugar, cheaper oil)",
      bill3: "Sample bill 3 (All clear)",
      "blurry-bill": "Blurry sample bill (unreadable rows)"
    };
    setDemoNotice(null);
    const { file, previewUrl } = await fetchSampleBillFile(sampleKey);
    setMessages((prev) => [
      ...prev,
      {
        id: makeId(),
        sender: "user",
        kind: "upload",
        label: labels[sampleKey],
        previewUrl,
        time: nowTime()
      }
    ]);
    void runExtract(file, sampleKey);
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
          idx === index ? { ...item, [field]: num, unreadable: false } : item
        );
        return { ...m, bill: { ...m.bill, items: nextItems } };
      })
    );
  }

  async function handleConfirmBill(
    msgId: string,
    bill: Bill,
    isSampleFlow = false
  ) {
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
        label: "Comparing with past bills...",
        time: nowTime()
      }
    ]);

    try {
      const supplierName = bill.supplier?.trim() || "Sharma Wholesale";
      const normalizedBill: Bill = { ...bill, supplier: supplierName };
      const analysis = await analyzeBill(normalizedBill);
      const analysisId = makeId();

      setAnalysesById((prev) => ({
        ...prev,
        [analysisId]: {
          bill: normalizedBill,
          reorder: analysis.reorder,
          isSampleFlow,
          selectedByItem: {},
          skippedItems: {}
        }
      }));

      const stamp = nowTime();
      const botBubbles: ChatMessage[] = (analysis.botMessages ?? []).map(
        (payload) => ({
          id: makeId(),
          sender: "bot",
          kind: "wa_bot",
          analysisId,
          payload,
          time: stamp
        })
      );

      setMessages((prev) => [
        ...prev.filter((m) => m.kind !== "typing"),
        ...botBubbles
      ]);
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId && m.kind === "bill_table"
            ? { ...m, confirmed: false }
            : m
        )
      );
      pushError(err, () => handleConfirmBill(msgId, bill, isSampleFlow));
    } finally {
      setBusy(false);
    }
  }

  function toggleTableExpanded(msgId: string) {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId && m.kind === "bill_table"
          ? { ...m, expanded: !m.expanded }
          : m
      )
    );
  }

  function applyCheaperOptionChoice(
    analysisId: string,
    billedItem: string,
    alternative: CatalogAlternative | null
  ) {
    const ctx = analysesById[analysisId];
    if (!ctx) return;

    const billItem = ctx.bill.items.find(
      (i) => i.name.trim().toLowerCase() === billedItem.trim().toLowerCase()
    );
    const qty = billItem && billItem.qty > 0 ? billItem.qty : 1;
    const unit = billItem?.unit || alternative?.unit || "unit";

    const nextSelected = { ...ctx.selectedByItem };
    const nextSkipped = { ...ctx.skippedItems };
    if (alternative) {
      nextSelected[billedItem] = { billedItem, qty, unit, alternative };
      delete nextSkipped[billedItem];
    } else {
      delete nextSelected[billedItem];
      nextSkipped[billedItem] = true;
    }

    setAnalysesById((prev) => ({
      ...prev,
      [analysisId]: {
        ...ctx,
        selectedByItem: nextSelected,
        skippedItems: nextSkipped
      }
    }));

    const nextSelections = Object.values(nextSelected);
    setMessages((prev) => [
      ...prev.map((m) => {
        if (m.kind !== "draft" || m.analysisId !== analysisId || m.approved) {
          return m;
        }
        return {
          ...m,
          draftText: buildDraftWithAlternatives(
            m.baseDraftText,
            m.baseReorder,
            nextSelections
          )
        };
      }),
      {
        id: makeId(),
        sender: "user",
        kind: "text",
        text: alternative
          ? `Use ${alternative.name} (${alternative.supplier} @ ₹${alternative.price}/${alternative.unit})`
          : `Skip cheaper options for ${billedItem}`,
        time: nowTime()
      }
    ]);
  }

  async function handleDraftReorder(analysisId: string) {
    if (busy) return;
    const ctx = analysesById[analysisId];
    if (!ctx) return;

    setBusy(true);
    clearTypingAndErrors();
    setMessages((prev) => [
      ...prev,
      {
        id: makeId(),
        sender: "user",
        kind: "text",
        text: "Draft reorder",
        time: nowTime()
      },
      {
        id: makeId(),
        sender: "bot",
        kind: "typing",
        label: "Drafting Hinglish reorder...",
        time: nowTime()
      }
    ]);

    try {
      const supplierName = ctx.bill.supplier?.trim() || "Sharma Wholesale";
      const baseDraft = await draftReorderMessage(
        ctx.reorder,
        supplierName,
        ctx.isSampleFlow
      );
      const selections = Object.values(ctx.selectedByItem);
      const finalDraft = buildDraftWithAlternatives(
        baseDraft,
        ctx.reorder,
        selections
      );

      setMessages((prev) => [
        ...prev.filter((m) => m.kind !== "typing"),
        {
          id: makeId(),
          sender: "bot",
          kind: "draft",
          analysisId,
          baseDraftText: baseDraft,
          baseReorder: ctx.reorder,
          draftText: finalDraft,
          editing: false,
          approved: false,
          time: nowTime()
        }
      ]);
    } catch (err) {
      pushError(err, () => handleDraftReorder(analysisId));
    } finally {
      setBusy(false);
    }
  }

  function openListSheetForAnalysis(
    analysisId: string,
    preferMsg?: BotInteractiveListMessage
  ) {
    const allListsForAnalysis = messages
      .filter(
        (m): m is Extract<ChatMessage, { kind: "wa_bot" }> =>
          m.kind === "wa_bot" &&
          m.analysisId === analysisId &&
          m.payload.type === "interactive" &&
          m.payload.interactive.type === "list"
      )
      .map((m) => m.payload as BotInteractiveListMessage);

    const listMessages = preferMsg
      ? preferMsg.meta?.kind === "cheaper_option_pick"
        ? [preferMsg]
        : allListsForAnalysis.filter(
            (l) => l.meta?.kind !== "cheaper_option_pick"
          )
      : allListsForAnalysis.filter(
          (l) => l.meta?.kind !== "cheaper_option_pick"
        );

    if (listMessages.length === 0 && preferMsg) {
      setActiveSheet({
        analysisId,
        listMessages: [preferMsg],
        activeIndex: 0
      });
      return;
    }

    if (listMessages.length === 0) return;

    const initialIdx = preferMsg
      ? Math.max(
          0,
          listMessages.findIndex((l) => l === preferMsg)
        )
      : 0;

    setActiveSheet({
      analysisId,
      listMessages,
      activeIndex: initialIdx
    });
  }

  function handleBottomSheetRowSelect(rowId: string) {
    if (!activeSheet) return;
    const currentList = activeSheet.listMessages[activeSheet.activeIndex];
    if (
      currentList?.meta?.kind === "cheaper_option_pick" &&
      currentList.meta.billedItem
    ) {
      const billedItem = currentList.meta.billedItem;
      const alts = currentList.meta.alternatives ?? [];
      if (rowId.startsWith("skip_opt_")) {
        applyCheaperOptionChoice(activeSheet.analysisId, billedItem, null);
      } else {
        const match = /^use_opt_(\d+)_/.exec(rowId);
        const idx = match ? Number(match[1]) - 1 : -1;
        const alt = idx >= 0 ? alts[idx] ?? null : null;
        if (alt) {
          applyCheaperOptionChoice(activeSheet.analysisId, billedItem, alt);
        }
      }
    }
    setActiveSheet(null);
  }

  function handleReplyButtonClick(
    analysisId: string,
    payload: Extract<BotMessage, { type: "interactive" }> & {
      interactive: { type: "button" };
    },
    btnId: string
  ) {
    if (busy) return;
    const meta = payload.meta;
    if (meta?.kind === "cheaper_option_pick" && meta.billedItem) {
      const billedItem = meta.billedItem;
      const alts = meta.alternatives ?? [];
      if (btnId.startsWith("skip_opt_")) {
        applyCheaperOptionChoice(analysisId, billedItem, null);
        return;
      }
      const match = /^use_opt_(\d+)_/.exec(btnId);
      const idx = match ? Number(match[1]) - 1 : -1;
      const chosen = idx >= 0 ? alts[idx] : undefined;
      if (chosen) {
        applyCheaperOptionChoice(analysisId, billedItem, chosen);
      }
      return;
    }

    if (btnId === "action_show_all") {
      openListSheetForAnalysis(analysisId);
      return;
    }

    if (btnId === "action_draft_reorder") {
      void handleDraftReorder(analysisId);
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
        sender: "system",
        kind: "system",
        text: "Marked as approved — demo only, nothing was sent"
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
    setActiveSheet(null);
    setAnalysesById({});
    setDemoNotice(null);
    setActiveSupplier("Sharma Wholesale");
    setMessages(initialMessages());
  }

  const modeBadge = getModeBadge(serverMode);
  const modeSubtitle =
    serverMode === "offline"
      ? `${activeSupplier} • Server offline`
      : serverMode === "live"
        ? `${activeSupplier} • Live Gemini mode`
        : `${activeSupplier} • Demo mode`;

  const shellStyle = {
    "--footer-height": `${footerHeight}px`
  } as CSSProperties;

  return (
    <div className="viewport-stage">
      <div className="device-frame">
        <div className="device-top-bar" aria-hidden="true">
          <span className="device-speaker" />
          <span className="device-camera" />
        </div>

        <div className="chat-shell" style={shellStyle}>
          <header className="chat-header">
            <div className="header-left">
              <div className="header-avatar" aria-hidden="true">
                KB
              </div>
              <div className="header-title-wrap">
                <div className="header-title-row">
                  <h1 className="header-title">KhataBot</h1>
                  <span className={modeBadge.className} data-testid="mode-badge">
                    {modeBadge.label}
                  </span>
                </div>
                <span className="header-subtitle">{modeSubtitle}</span>
              </div>
            </div>
            {messages.length > 2 && (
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
              if (msg.kind === "system") {
                return (
                  <div key={msg.id} className="system-pill-row">
                    <div className="system-pill">{msg.text}</div>
                  </div>
                );
              }

              if (msg.kind === "text") {
                return (
                  <div key={msg.id} className={`bubble-row ${msg.sender}`}>
                    <div className={`bubble bubble-tailed ${msg.sender}`}>
                      <div className="bubble-body-text">{msg.text}</div>
                      <span className="bubble-time">
                        {msg.time}
                        {msg.sender === "user" && <ReadTicks />}
                      </span>
                    </div>
                  </div>
                );
              }

              if (msg.kind === "upload") {
                return (
                  <div key={msg.id} className="bubble-row user">
                    <div className="bubble bubble-tailed bubble-media user">
                      {msg.previewUrl ? (
                        <div className="wa-media-box wa-media-box--photo">
                          <img
                            src={msg.previewUrl}
                            alt={`Uploaded bill ${msg.label}`}
                            className="wa-media-img wa-media-img--photo"
                          />
                        </div>
                      ) : (
                        <div className="sample-pill">{msg.label}</div>
                      )}
                      {msg.previewUrl && (
                        <div className="wa-media-caption">{msg.label}</div>
                      )}
                      <span className="bubble-time">
                        {msg.time}
                        <ReadTicks />
                      </span>
                    </div>
                  </div>
                );
              }

              if (msg.kind === "typing") {
                return (
                  <div key={msg.id} className="bubble-row bot">
                    <div className="bubble bubble-tailed bot">
                      <div className="typing-dots" aria-label={msg.label}>
                        <span />
                        <span />
                        <span />
                      </div>
                      <div className="typing-label">{msg.label}</div>
                    </div>
                  </div>
                );
              }

              if (msg.kind === "bill_table") {
                const isLongBill = msg.bill.items.length >= 10;
                const visibleIndexes =
                  !isLongBill || msg.expanded
                    ? msg.bill.items.map((_, idx) => idx)
                    : msg.bill.items
                        .map((it, idx) => ({ it, idx }))
                        .filter(({ it, idx }) => it.unreadable || idx < 4)
                        .map(({ idx }) => idx);

                return (
                  <div key={msg.id} className="bubble-row bot">
                    <div className="bubble bubble-tailed bubble-wide bot">
                      <div className="bill-meta">
                        <strong>{msg.bill.supplier}</strong>
                        <span>
                          {msg.bill.date} ({msg.bill.items.length} items)
                        </span>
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
                            {visibleIndexes.map((idx) => {
                              const item = msg.bill.items[idx]!;
                              return (
                                <tr key={`${item.name}-${idx}`}>
                                  <td>
                                    <div className="item-name-cell">
                                      {item.name}
                                    </div>
                                    <div
                                      className={`item-unit-cell${item.unreadable ? " item-unit-cell--warn" : ""}`}
                                    >
                                      {item.unreadable
                                        ? `${item.unit} • could not read`
                                        : item.unit}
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
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                      {isLongBill && (
                        <button
                          type="button"
                          className="show-all-btn"
                          onClick={() => toggleTableExpanded(msg.id)}
                        >
                          {msg.expanded
                            ? "Hide extra rows"
                            : `Show all items (${msg.bill.items.length})`}
                        </button>
                      )}
                      {!msg.confirmed && (
                        <div className="btn-row">
                          <button
                            type="button"
                            className="btn btn-primary"
                            disabled={busy}
                            onClick={() =>
                              void handleConfirmBill(
                                msg.id,
                                msg.bill,
                                msg.isSampleFlow
                              )
                            }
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

              if (msg.kind === "wa_bot") {
                const { payload, analysisId } = msg;
                const ctx = analysesById[analysisId];

                if (payload.type === "text") {
                  const flaggedLines = payload.meta?.flaggedLines;
                  const extraFlagCount = payload.meta?.extraFlagCount ?? 0;

                  if (flaggedLines && flaggedLines.length > 0) {
                    return (
                      <div key={msg.id} className="bubble-row bot">
                        <div className="bubble bubble-tailed bubble-wide bot">
                          <div className="flag-list">
                            {flaggedLines.map((line, idx) => (
                              <div
                                key={`${line.item}-${idx}`}
                                className={`flag-card ${line.tone}`}
                              >
                                <div className="flag-tag">{line.tag}</div>
                                <div className="flag-title">{line.item}</div>
                                <div className="flag-detail">{line.detail}</div>
                              </div>
                            ))}
                            {extraFlagCount > 0 && (
                              <div className="extra-flags-pill">
                                +{extraFlagCount} more items need attention
                              </div>
                            )}
                          </div>
                          <span className="bubble-time">{msg.time}</span>
                        </div>
                      </div>
                    );
                  }

                  const isSummary = payload.meta?.kind === "summary";
                  return (
                    <div key={msg.id} className="bubble-row bot">
                      <div className="bubble bubble-tailed bot">
                        <div
                          className={
                            isSummary ? "summary-bubble-text" : "bubble-body-text"
                          }
                        >
                          {payload.text.body}
                        </div>
                        <span className="bubble-time">{msg.time}</span>
                      </div>
                    </div>
                  );
                }

                if (payload.type === "image") {
                  const meta = payload.meta;
                  const isSelected =
                    meta &&
                    ctx?.selectedByItem[meta.billedItem]?.alternative.name ===
                      meta.alternative.name &&
                    ctx?.selectedByItem[meta.billedItem]?.alternative.supplier ===
                      meta.alternative.supplier;

                  return (
                    <div key={msg.id} className="bubble-row bot">
                      <div
                        className={`bubble bubble-tailed bubble-media bot${isSelected ? " bubble-media--selected" : ""}`}
                      >
                        <div className="wa-media-box wa-media-box--catalog">
                          <img
                            src={payload.image.link}
                            alt={meta?.alternative.name ?? "Catalog option"}
                            className="wa-media-img wa-media-img--catalog"
                          />
                        </div>
                        {payload.image.caption && (
                          <div className="wa-media-caption">
                            {meta ? (
                              <>
                                <div className="wa-caption-head">
                                  <strong>
                                    Option {meta.optionIndex}: {meta.alternative.name}
                                  </strong>
                                  <span className="test-catalog-tag">
                                    {meta.testCatalogLabel}
                                  </span>
                                </div>
                                <div className="wa-caption-sub">
                                  {meta.alternative.brand} • {meta.alternative.unit} •{" "}
                                  {meta.alternative.supplier}
                                </div>
                                <div className="wa-caption-price-row">
                                  <span className="wa-caption-price">
                                    ₹{meta.alternative.price}/{meta.alternative.unit}
                                  </span>
                                  <span className="wa-caption-saving">
                                    Save Rs {meta.savingsPerUnit} per unit
                                  </span>
                                </div>
                                <div className="wa-caption-note">
                                  Test catalog, synthetic data
                                </div>
                              </>
                            ) : (
                              payload.image.caption
                            )}
                          </div>
                        )}
                        <span className="bubble-time">{msg.time}</span>
                      </div>
                    </div>
                  );
                }

                if (
                  payload.type === "interactive" &&
                  payload.interactive.type === "button"
                ) {
                  const { interactive } = payload;
                  const meta = payload.meta;
                  return (
                    <div key={msg.id} className="bubble-row bot">
                      <div className="interactive-stack">
                        <div className="bubble bubble-tailed bubble-interactive-body bot">
                          {interactive.header?.text && (
                            <div className="interactive-header">
                              {interactive.header.text}
                            </div>
                          )}
                          <div className="bubble-body-text">
                            {interactive.body.text}
                          </div>
                          {interactive.footer?.text && (
                            <div className="interactive-footer">
                              {interactive.footer.text}
                            </div>
                          )}
                          <span className="bubble-time">{msg.time}</span>
                        </div>
                        <div className="quick-reply-group">
                          {interactive.action.buttons.map((btn) => {
                            let isChosen = false;
                            if (
                              meta?.kind === "cheaper_option_pick" &&
                              meta.billedItem &&
                              ctx
                            ) {
                              if (btn.reply.id.startsWith("skip_opt_")) {
                                isChosen = Boolean(ctx.skippedItems[meta.billedItem]);
                              } else {
                                const m = /^use_opt_(\d+)_/.exec(btn.reply.id);
                                const idx = m ? Number(m[1]) - 1 : -1;
                                const alt = idx >= 0 ? meta.alternatives?.[idx] : undefined;
                                const sel = ctx.selectedByItem[meta.billedItem]?.alternative;
                                isChosen = Boolean(
                                  alt &&
                                    sel &&
                                    sel.name === alt.name &&
                                    sel.supplier === alt.supplier
                                );
                              }
                            }

                            return (
                              <button
                                key={btn.reply.id}
                                type="button"
                                className={`wa-quick-reply-btn${isChosen ? " wa-quick-reply-btn--selected" : ""}`}
                                disabled={busy}
                                onClick={() =>
                                  handleReplyButtonClick(
                                    analysisId,
                                    payload as Extract<
                                      BotMessage,
                                      { type: "interactive" }
                                    > & { interactive: { type: "button" } },
                                    btn.reply.id
                                  )
                                }
                              >
                                {isChosen ? `✓ ${btn.reply.title}` : btn.reply.title}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  );
                }

                if (
                  payload.type === "interactive" &&
                  payload.interactive.type === "list"
                ) {
                  const { interactive } = payload;
                  return (
                    <div key={msg.id} className="bubble-row bot">
                      <div className="interactive-stack">
                        <div className="bubble bubble-tailed bubble-interactive-body bot">
                          {interactive.header?.text && (
                            <div className="interactive-header">
                              {interactive.header.text}
                            </div>
                          )}
                          <div className="bubble-body-text">
                            {interactive.body.text}
                          </div>
                          {interactive.footer?.text && (
                            <div className="interactive-footer">
                              {interactive.footer.text}
                            </div>
                          )}
                          <span className="bubble-time">{msg.time}</span>
                        </div>
                        <div className="quick-reply-group">
                          <button
                            type="button"
                            className="wa-list-trigger-btn"
                            disabled={busy}
                            onClick={() =>
                              openListSheetForAnalysis(
                                analysisId,
                                payload as BotInteractiveListMessage
                              )
                            }
                          >
                            <span aria-hidden="true">☰</span>{" "}
                            {interactive.action.button}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                }

                return null;
              }

              if (msg.kind === "draft") {
                return (
                  <div key={msg.id} className="bubble-row bot">
                    <div className="interactive-stack interactive-stack--wide">
                      <div className="bubble bubble-tailed bubble-wide bot">
                        <strong>WhatsApp Reorder Draft</strong>
                        {msg.editing ? (
                          <textarea
                            aria-label="Edit Hinglish reorder draft"
                            className="draft-textarea"
                            value={msg.draftText}
                            onChange={(e) =>
                              updateDraftText(msg.id, e.target.value)
                            }
                          />
                        ) : (
                          <div className="draft-preview">{msg.draftText}</div>
                        )}
                        {msg.approved && (
                          <div className="approved-pill">Approved</div>
                        )}
                        <span className="bubble-time">{msg.time}</span>
                      </div>

                      {!msg.approved && (
                        <div className="quick-reply-group quick-reply-group--split">
                          <button
                            type="button"
                            className="wa-quick-reply-btn"
                            onClick={() => toggleEditDraft(msg.id)}
                          >
                            {msg.editing ? "Done editing" : "Edit"}
                          </button>
                          <button
                            type="button"
                            className="wa-quick-reply-btn wa-quick-reply-btn--primary"
                            onClick={() => approveDraft(msg.id)}
                          >
                            Approve
                          </button>
                        </div>
                      )}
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
            <div ref={timelineEndRef} className="timeline-end-anchor" />
          </main>

          <footer ref={composerRef} className="composer">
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
                  onClick={() => void handleSampleClick("bill1")}
                >
                  Try sample bill 1
                </button>
                <button
                  type="button"
                  className="sample-btn"
                  disabled={busy}
                  onClick={() => void handleSampleClick("bill2")}
                >
                  Try sample bill 2
                </button>
                <button
                  type="button"
                  className="sample-btn"
                  disabled={busy}
                  onClick={() => void handleSampleClick("bill3")}
                >
                  Try sample bill 3
                </button>
                <button
                  type="button"
                  className="sample-btn"
                  disabled={busy}
                  onClick={() => void handleSampleClick("blurry-bill")}
                >
                  Try a blurry bill
                </button>
              </div>
            </div>
            <div className="app-footer">
              Simulated WhatsApp-style chat, not connected to WhatsApp. Drafts only.
            </div>
          </footer>

          {activeSheet && (
            <div
              className="bottom-sheet-backdrop"
              role="dialog"
              aria-modal="true"
              aria-label={
                activeSheet.listMessages[activeSheet.activeIndex]?.interactive
                  .header?.text ?? "Options list"
              }
              onClick={() => setActiveSheet(null)}
            >
              <div
                className="bottom-sheet"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="bottom-sheet-handle" aria-hidden="true" />
                <div className="bottom-sheet-header">
                  <strong>
                    {activeSheet.listMessages[activeSheet.activeIndex]
                      ?.interactive.header?.text ?? "List options"}
                  </strong>
                  <button
                    type="button"
                    className="bottom-sheet-close"
                    onClick={() => setActiveSheet(null)}
                  >
                    Close
                  </button>
                </div>

                {activeSheet.listMessages.length > 1 && (
                  <div className="bottom-sheet-tabs">
                    {activeSheet.listMessages.map((lm, idx) => (
                      <button
                        key={`sheet-tab-${idx}`}
                        type="button"
                        className={`sheet-tab-btn${idx === activeSheet.activeIndex ? " sheet-tab-btn--active" : ""}`}
                        onClick={() =>
                          setActiveSheet((curr) =>
                            curr ? { ...curr, activeIndex: idx } : null
                          )
                        }
                      >
                        {lm.interactive.action.button}
                      </button>
                    ))}
                  </div>
                )}

                <div className="bottom-sheet-body">
                  {activeSheet.listMessages[
                    activeSheet.activeIndex
                  ]?.interactive.action.sections.map((section, sIdx) => (
                    <div key={`sec-${sIdx}`} className="sheet-section">
                      {section.title && (
                        <div className="sheet-section-title">
                          {section.title}
                        </div>
                      )}
                      {section.rows.map((row) => (
                        <button
                          key={row.id}
                          type="button"
                          className="sheet-row-btn"
                          onClick={() => handleBottomSheetRowSelect(row.id)}
                        >
                          <span className="sheet-row-title">{row.title}</span>
                          {row.description && (
                            <span className="sheet-row-desc">
                              {row.description}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
