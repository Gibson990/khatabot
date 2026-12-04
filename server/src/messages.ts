import type {
  AlternativeLookup,
  Bill,
  BillSummary,
  CatalogAlternative,
  Flag,
  ReorderItem,
  UnmatchedItemHint
} from "./types.js";

/**
 * Verified WhatsApp Cloud API message constraints (from developers.facebook.com).
 * See docs/WHATSAPP-DESIGN.md for source page citations.
 */
export const WHATSAPP_LIMITS = {
  TEXT_BODY_MAX: 4096,
  IMAGE_CAPTION_MAX: 1024,
  IMAGE_MAX_BYTES: 5 * 1024 * 1024,
  IMAGE_ALLOWED_MIME_TYPES: ["image/jpeg", "image/png"] as const,
  BUTTONS_MAX_COUNT: 3,
  BUTTON_TITLE_MAX: 20,
  BUTTON_ID_MAX: 256,
  BUTTON_BODY_MAX: 1024,
  BUTTON_HEADER_TEXT_MAX: 60,
  BUTTON_FOOTER_MAX: 60,
  LIST_BUTTON_TEXT_MAX: 20,
  LIST_BODY_MAX: 4096,
  LIST_HEADER_TEXT_MAX: 60,
  LIST_FOOTER_MAX: 60,
  LIST_MAX_SECTIONS: 10,
  LIST_SECTION_TITLE_MAX: 24,
  LIST_MAX_ROWS: 10,
  LIST_ROW_TITLE_MAX: 24,
  LIST_ROW_DESCRIPTION_MAX: 72,
  LIST_ROW_ID_MAX: 200,
  SERVICE_WINDOW_HOURS: 24,
  MAX_INLINE_FLAGS: 5
} as const;

export type BotMessageActionKind =
  | "cheaper_option_pick"
  | "show_all_flags"
  | "show_all_items"
  | "draft_reorder"
  | "edit_draft"
  | "approve_draft";

export interface BotMessageOptionMeta {
  kind: "cheaper_option";
  billedItem: string;
  optionIndex: number;
  alternative: CatalogAlternative;
  savingsPerUnit: number;
  testCatalogLabel: string;
}

export interface BotMessageInteractiveMeta {
  kind: BotMessageActionKind;
  billedItem?: string;
  alternatives?: CatalogAlternative[];
  totalItems?: number;
  pageIndex?: number;
  totalPages?: number;
}

export interface BotMessageTextMeta {
  kind: "summary" | "flags_list" | "unmatched_notice" | "reorder_draft";
  extraFlagCount?: number;
  flaggedLines?: Array<{
    tag: string;
    item: string;
    detail: string;
    tone: "price_hike" | "missing_usual" | "low_stock" | "all_good";
  }>;
}

export interface BotTextMessage {
  type: "text";
  text: {
    body: string;
    preview_url?: boolean;
  };
  meta?: BotMessageTextMeta;
}

export interface BotImageMessage {
  type: "image";
  image: {
    link: string;
    caption?: string;
  };
  meta?: BotMessageOptionMeta;
}

export interface BotReplyButton {
  type: "reply";
  reply: {
    id: string;
    title: string;
  };
}

export interface BotInteractiveButtonsMessage {
  type: "interactive";
  interactive: {
    type: "button";
    header?: {
      type: "text";
      text: string;
    };
    body: {
      text: string;
    };
    footer?: {
      text: string;
    };
    action: {
      buttons: BotReplyButton[];
    };
  };
  meta?: BotMessageInteractiveMeta;
}

export interface BotListRow {
  id: string;
  title: string;
  description?: string;
}

export interface BotListSection {
  title?: string;
  rows: BotListRow[];
}

export interface BotInteractiveListMessage {
  type: "interactive";
  interactive: {
    type: "list";
    header?: {
      type: "text";
      text: string;
    };
    body: {
      text: string;
    };
    footer?: {
      text: string;
    };
    action: {
      button: string;
      sections: BotListSection[];
    };
  };
  meta?: BotMessageInteractiveMeta;
}

export type BotMessage =
  | BotTextMessage
  | BotImageMessage
  | BotInteractiveButtonsMessage
  | BotInteractiveListMessage;

/**
 * Truncates text cleanly to a maximum character length without overflowing.
 * Rule: trims outer whitespace; when longer than maxLen, slices to (maxLen - 3)
 * and appends "..." (or slices directly if maxLen <= 3).
 */
export function truncateWaText(value: string, maxLen: number): string {
  const clean = value.replace(/\r\n/g, "\n").trim();
  if (maxLen <= 0) return "";
  if (clean.length <= maxLen) return clean;
  if (maxLen <= 3) return clean.slice(0, maxLen);
  return `${clean.slice(0, maxLen - 3)}...`;
}

/** Strips UI-only metadata so the returned object maps 1:1 to a WhatsApp Cloud API payload. */
export function toWhatsAppPayload(message: BotMessage): Record<string, unknown> {
  if (message.type === "text") {
    return { type: "text", text: message.text };
  }
  if (message.type === "image") {
    return { type: "image", image: message.image };
  }
  return { type: "interactive", interactive: message.interactive };
}

export function createTextMessage(
  body: string,
  meta?: BotMessageTextMeta
): BotTextMessage {
  return {
    type: "text",
    text: {
      body: truncateWaText(body, WHATSAPP_LIMITS.TEXT_BODY_MAX)
    },
    ...(meta ? { meta } : {})
  };
}

export function createImageMessage(
  link: string,
  caption?: string,
  meta?: BotMessageOptionMeta
): BotImageMessage {
  const cleanCaption =
    caption !== undefined
      ? truncateWaText(caption, WHATSAPP_LIMITS.IMAGE_CAPTION_MAX)
      : undefined;

  return {
    type: "image",
    image: {
      link: link.trim(),
      ...(cleanCaption ? { caption: cleanCaption } : {})
    },
    ...(meta ? { meta } : {})
  };
}

export function createReplyButtonsMessage(input: {
  body: string;
  header?: string;
  footer?: string;
  buttons: Array<{ id: string; title: string }>;
  meta?: BotMessageInteractiveMeta;
}): BotInteractiveButtonsMessage {
  const usedTitles = new Set<string>();
  const boundedButtons: BotReplyButton[] = input.buttons
    .slice(0, WHATSAPP_LIMITS.BUTTONS_MAX_COUNT)
    .map((btn, idx) => {
      const id = truncateWaText(btn.id || `btn_${idx + 1}`, WHATSAPP_LIMITS.BUTTON_ID_MAX);
      let title = truncateWaText(
        btn.title || `Option ${idx + 1}`,
        WHATSAPP_LIMITS.BUTTON_TITLE_MAX
      );
      if (usedTitles.has(title)) {
        const suffix = ` ${idx + 1}`;
        title = `${truncateWaText(
          title,
          WHATSAPP_LIMITS.BUTTON_TITLE_MAX - suffix.length
        )}${suffix}`;
      }
      usedTitles.add(title);
      return {
        type: "reply",
        reply: { id, title }
      };
    });

  const headerText = input.header
    ? truncateWaText(input.header, WHATSAPP_LIMITS.BUTTON_HEADER_TEXT_MAX)
    : undefined;
  const footerText = input.footer
    ? truncateWaText(input.footer, WHATSAPP_LIMITS.BUTTON_FOOTER_MAX)
    : undefined;

  return {
    type: "interactive",
    interactive: {
      type: "button",
      ...(headerText ? { header: { type: "text", text: headerText } } : {}),
      body: {
        text: truncateWaText(input.body, WHATSAPP_LIMITS.BUTTON_BODY_MAX)
      },
      ...(footerText ? { footer: { text: footerText } } : {}),
      action: {
        buttons: boundedButtons
      }
    },
    ...(input.meta ? { meta: input.meta } : {})
  };
}

export function createListMessage(input: {
  body: string;
  button: string;
  header?: string;
  footer?: string;
  sections: Array<{
    title?: string;
    rows: Array<{ id: string; title: string; description?: string }>;
  }>;
  meta?: BotMessageInteractiveMeta;
}): BotInteractiveListMessage {
  let remainingRows = WHATSAPP_LIMITS.LIST_MAX_ROWS;
  const boundedSections: BotListSection[] = [];

  for (const section of input.sections.slice(0, WHATSAPP_LIMITS.LIST_MAX_SECTIONS)) {
    if (remainingRows <= 0) break;
    const takeRows = section.rows.slice(0, remainingRows);
    if (takeRows.length === 0) continue;

    remainingRows -= takeRows.length;
    const boundedRows: BotListRow[] = takeRows.map((row, idx) => {
      const description = row.description
        ? truncateWaText(row.description, WHATSAPP_LIMITS.LIST_ROW_DESCRIPTION_MAX)
        : undefined;
      return {
        id: truncateWaText(row.id || `row_${idx + 1}`, WHATSAPP_LIMITS.LIST_ROW_ID_MAX),
        title: truncateWaText(
          row.title || `Item ${idx + 1}`,
          WHATSAPP_LIMITS.LIST_ROW_TITLE_MAX
        ),
        ...(description ? { description } : {})
      };
    });

    const sectionTitle = section.title
      ? truncateWaText(section.title, WHATSAPP_LIMITS.LIST_SECTION_TITLE_MAX)
      : undefined;

    boundedSections.push({
      ...(sectionTitle ? { title: sectionTitle } : {}),
      rows: boundedRows
    });
  }

  const headerText = input.header
    ? truncateWaText(input.header, WHATSAPP_LIMITS.LIST_HEADER_TEXT_MAX)
    : undefined;
  const footerText = input.footer
    ? truncateWaText(input.footer, WHATSAPP_LIMITS.LIST_FOOTER_MAX)
    : undefined;

  return {
    type: "interactive",
    interactive: {
      type: "list",
      ...(headerText ? { header: { type: "text", text: headerText } } : {}),
      body: {
        text: truncateWaText(input.body, WHATSAPP_LIMITS.LIST_BODY_MAX)
      },
      ...(footerText ? { footer: { text: footerText } } : {}),
      action: {
        button: truncateWaText(
          input.button || "View list",
          WHATSAPP_LIMITS.LIST_BUTTON_TEXT_MAX
        ),
        sections: boundedSections
      }
    },
    ...(input.meta ? { meta: input.meta } : {})
  };
}

function formatFlagLineTitle(type: Flag["type"]): string {
  if (type === "price_hike") return "Price hike";
  if (type === "missing_usual") return "Missing usual";
  return "Low stock";
}

function computeSavings(alt: CatalogAlternative, billedPrice: number): number {
  if (typeof alt.savingsPerUnit === "number") return alt.savingsPerUnit;
  return Math.max(0, Number((billedPrice - alt.price).toFixed(2)));
}

/**
 * Builds the WhatsApp-native BotMessage array for an analyzed bill:
 * 1. Short summary text
 * 2. Up to 5 flagged lines (+ "+N more" if overflow)
 * 3. Per-option image messages for cheaper alternatives + reply buttons / list picker
 * 4. "Show all" / "Draft reorder" quick replies and chunked <=10-row list messages for long bills
 */
export function buildAnalyzeBotMessages(params: {
  bill: Bill;
  flags: Flag[];
  reorder: ReorderItem[];
  alternatives: AlternativeLookup[];
  unmatched: UnmatchedItemHint[];
  summary: BillSummary;
}): BotMessage[] {
  const { bill, flags, alternatives, unmatched, summary } = params;
  const messages: BotMessage[] = [];

  const unreadableRows = bill.items.filter((item) => item.unreadable);
  const allAlertLines: Array<{
    tag: string;
    item: string;
    detail: string;
    tone: "price_hike" | "missing_usual" | "low_stock";
  }> = [
    ...unreadableRows.map((row) => ({
      tag: "Could not read",
      item: row.name,
      detail: "Enter qty and rate manually in the bill table.",
      tone: "missing_usual" as const
    })),
    ...flags.map((f) => ({
      tag: formatFlagLineTitle(f.type),
      item: f.item,
      detail: f.detail,
      tone: f.type
    }))
  ];

  const isLongBill = bill.items.length >= 10;
  const attentionWord = summary.attentionCount === 1 ? "item needs" : "items need";
  const summaryText = isLongBill
    ? `Bill check (${bill.supplier}): ${summary.attentionCount} ${attentionWord} attention, ${summary.normalCount} look normal.`
    : allAlertLines.length === 0
      ? `Bill check (${bill.supplier}): All clear — prices and quantities match your usual orders.`
      : `Bill check (${bill.supplier}): ${summary.attentionCount} ${attentionWord} attention.`;

  messages.push(
    createTextMessage(summaryText, {
      kind: "summary"
    })
  );

  if (allAlertLines.length > 0) {
    const visibleAlerts = allAlertLines.slice(0, WHATSAPP_LIMITS.MAX_INLINE_FLAGS);
    const extraCount = Math.max(0, allAlertLines.length - visibleAlerts.length);
    const bodyLines = visibleAlerts.map(
      (line) => `• ${line.tag}: ${line.item} — ${line.detail}`
    );
    if (extraCount > 0) {
      bodyLines.push(`+${extraCount} more`);
    }

    messages.push(
      createTextMessage(bodyLines.join("\n"), {
        kind: "flags_list",
        extraFlagCount: extraCount,
        flaggedLines: visibleAlerts
      })
    );

    if (extraCount > 0) {
      const remaining = allAlertLines.slice(WHATSAPP_LIMITS.MAX_INLINE_FLAGS);
      for (let start = 0; start < remaining.length; start += WHATSAPP_LIMITS.LIST_MAX_ROWS) {
        const chunk = remaining.slice(start, start + WHATSAPP_LIMITS.LIST_MAX_ROWS);
        messages.push(
          createListMessage({
            header: "Remaining flagged items",
            body: `Showing remaining ${chunk.length} flagged item(s) not listed above.`,
            button: start === 0 ? "Show all flags" : `Flags ${start + 1}-${start + chunk.length}`,
            sections: [
              {
                title: "Flagged items",
                rows: chunk.map((alert, idx) => ({
                  id: `flag_${start + idx}`,
                  title: `${alert.item}`,
                  description: `${alert.tag}: ${alert.detail}`
                }))
              }
            ],
            meta: {
              kind: "show_all_flags"
            }
          })
        );
      }
    }
  } else {
    messages.push(
      createTextMessage("All clear — no price hikes or missing staples found.", {
        kind: "flags_list",
        flaggedLines: [
          {
            tag: "All clear",
            item: bill.supplier,
            detail: "Prices and quantities match your usual orders.",
            tone: "all_good"
          }
        ]
      })
    );
  }

  const emittedUnmatchedItems = new Set<string>();
  for (const lookup of alternatives) {
    if (!lookup.matched) {
      emittedUnmatchedItems.add(lookup.item.toLowerCase());
      const parts = [
        `${lookup.item}: ${lookup.notice ?? "No match found, you can search it yourself or add the supplier"}`
      ];
      if (lookup.oftenNotFound) {
        parts.push(`Often not found: ${lookup.item}`);
      }
      messages.push(
        createTextMessage(parts.join("\n"), { kind: "unmatched_notice" })
      );
      continue;
    }

    if (lookup.alternatives.length === 0) {
      messages.push(
        createTextMessage(
          `No cheaper options found below Rs ${lookup.billedPrice} for ${lookup.item} (Test catalog).`,
          { kind: "unmatched_notice" }
        )
      );
      continue;
    }

    const shownOptions = lookup.alternatives.slice(0, 3);
    shownOptions.forEach((alt, idx) => {
      const savings = computeSavings(alt, lookup.billedPrice);
      const optionNum = idx + 1;
      const caption = [
        `Option ${optionNum}: ${alt.name} (${alt.brand}, ${alt.unit})`,
        `Supplier: ${alt.supplier}`,
        `Price: Rs ${alt.price}/${alt.unit} • Save Rs ${savings} per unit`,
        "Test catalog, synthetic data"
      ].join("\n");

      messages.push(
        createImageMessage(alt.imageUrl, caption, {
          kind: "cheaper_option",
          billedItem: lookup.item,
          optionIndex: optionNum,
          alternative: alt,
          savingsPerUnit: savings,
          testCatalogLabel: "Test catalog"
        })
      );
    });

    if (shownOptions.length <= 2) {
      const buttons = shownOptions.map((_, idx) => ({
        id: `use_opt_${idx + 1}_${lookup.item}`,
        title: `Use option ${idx + 1}`
      }));
      buttons.push({
        id: `skip_opt_${lookup.item}`,
        title: "Skip"
      });
      messages.push(
        createReplyButtonsMessage({
          body: `Cheaper options for ${lookup.item} (Test catalog):`,
          footer: "Test catalog, synthetic data",
          buttons,
          meta: {
            kind: "cheaper_option_pick",
            billedItem: lookup.item,
            alternatives: shownOptions
          }
        })
      );
    } else {
      messages.push(
        createListMessage({
          header: "Cheaper options",
          body: `Pick a Test catalog option for ${lookup.item}:`,
          footer: "Test catalog, synthetic data",
          button: "Use option / Skip",
          sections: [
            {
              title: "Available options",
              rows: [
                ...shownOptions.map((alt, idx) => ({
                  id: `use_opt_${idx + 1}_${lookup.item}`,
                  title: `Use option ${idx + 1}`,
                  description: `${alt.supplier} • Rs ${alt.price}/${alt.unit} (Save Rs ${computeSavings(alt, lookup.billedPrice)})`
                })),
                {
                  id: `skip_opt_${lookup.item}`,
                  title: "Skip",
                  description: `Keep current bill price for ${lookup.item}`
                }
              ]
            }
          ],
          meta: {
            kind: "cheaper_option_pick",
            billedItem: lookup.item,
            alternatives: shownOptions
          }
        })
      );
    }
  }

  const repeatedHints = unmatched.filter(
    (u) => u.repeated && !emittedUnmatchedItems.has(u.item.toLowerCase())
  );
  if (repeatedHints.length > 0) {
    messages.push(
      createTextMessage(
        repeatedHints.map((h) => `Often not found: ${h.item}`).join("\n"),
        { kind: "unmatched_notice" }
      )
    );
  }

  if (isLongBill || allAlertLines.length > WHATSAPP_LIMITS.MAX_INLINE_FLAGS) {
    const totalPages = Math.ceil(bill.items.length / WHATSAPP_LIMITS.LIST_MAX_ROWS);
    for (let page = 0; page < totalPages; page += 1) {
      const start = page * WHATSAPP_LIMITS.LIST_MAX_ROWS;
      const chunk = bill.items.slice(start, start + WHATSAPP_LIMITS.LIST_MAX_ROWS);
      const isFirst = page === 0;
      const buttonLabel = isFirst
        ? `Show all items (${bill.items.length})`
        : `Items ${start + 1}-${start + chunk.length}`;

      messages.push(
        createListMessage({
          header: isFirst ? "All bill items" : `Bill items ${start + 1}-${start + chunk.length}`,
          body: isFirst
            ? `${bill.items.length} items read from ${bill.supplier}. Tap below to inspect items ${start + 1}-${start + chunk.length}.`
            : `Items ${start + 1}-${start + chunk.length} of ${bill.items.length}.`,
          button: buttonLabel,
          sections: [
            {
              title: `Items ${start + 1}-${start + chunk.length}`,
              rows: chunk.map((item, idx) => ({
                id: `bill_item_${start + idx}`,
                title: item.name,
                description: item.unreadable
                  ? "Could not read qty/rate"
                  : `${item.qty} ${item.unit} @ Rs ${item.unit_price}`
              }))
            }
          ],
          meta: {
            kind: "show_all_items",
            totalItems: bill.items.length,
            pageIndex: page,
            totalPages
          }
        })
      );
    }
  }

  const nextButtons =
    allAlertLines.length > WHATSAPP_LIMITS.MAX_INLINE_FLAGS || isLongBill
      ? [
          { id: "action_show_all", title: "Show all" },
          { id: "action_draft_reorder", title: "Draft reorder" }
        ]
      : [{ id: "action_draft_reorder", title: "Draft reorder" }];

  messages.push(
    createReplyButtonsMessage({
      body: "Ready to prepare your Hinglish reorder message?",
      buttons: nextButtons,
      meta: {
        kind: "draft_reorder"
      }
    })
  );

  return messages;
}

/** Builds WhatsApp-native BotMessage array for a generated reorder draft. */
export function buildDraftBotMessages(draftText: string): BotMessage[] {
  return [
    createTextMessage(draftText, { kind: "reorder_draft" }),
    createReplyButtonsMessage({
      body: "Review your draft before approving (demo only, nothing is sent).",
      buttons: [
        { id: "draft_edit", title: "Edit" },
        { id: "draft_approve", title: "Approve" }
      ],
      meta: { kind: "approve_draft" }
    })
  ];
}
