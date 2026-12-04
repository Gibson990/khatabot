import { describe, expect, it } from "vitest";
import {
  WHATSAPP_LIMITS,
  buildAnalyzeBotMessages,
  buildDraftBotMessages,
  createImageMessage,
  createListMessage,
  createReplyButtonsMessage,
  createTextMessage,
  toWhatsAppPayload
} from "../src/messages.js";
import type { Bill, CatalogAlternative, Flag } from "../src/types.js";

function makeAlt(index: number, overrides: Partial<CatalogAlternative> = {}): CatalogAlternative {
  return {
    name: "Mustard Oil",
    brand: `Brand ${index}`,
    category: "oils",
    unit: "L",
    price: 135 + index * 3,
    supplier: `Wholesale Depot ${index}`,
    imageUrl: "/catalog/mustard-oil.svg",
    link: `#test-catalog/cat-${index}`,
    source: "Test catalog, synthetic data",
    confidence: "exact",
    savingsPerUnit: 25 - index * 3,
    ...overrides
  };
}

describe("WhatsApp BotMessage limit enforcement", () => {
  it("enforces text message body limit (4096 chars)", () => {
    const oversized = "A".repeat(5000);
    const msg = createTextMessage(oversized);
    expect(msg.type).toBe("text");
    expect(msg.text.body.length).toBe(WHATSAPP_LIMITS.TEXT_BODY_MAX);
    expect(msg.text.body.endsWith("...")).toBe(true);
  });

  it("enforces image message caption limit (1024 chars)", () => {
    const oversizedCaption = "C".repeat(1500);
    const msg = createImageMessage("/catalog/mustard-oil.svg", oversizedCaption);
    expect(msg.type).toBe("image");
    expect(msg.image.caption?.length).toBe(WHATSAPP_LIMITS.IMAGE_CAPTION_MAX);
    expect(msg.image.caption?.endsWith("...")).toBe(true);
  });

  it("enforces interactive reply buttons limits (<=3 buttons, 20-char titles, 256 id, 1024 body, 60 header/footer)", () => {
    const msg = createReplyButtonsMessage({
      header: "H".repeat(90),
      body: "B".repeat(1400),
      footer: "F".repeat(90),
      buttons: [
        { id: "I".repeat(300), title: "Very Long Duplicate Action Title One" },
        { id: "id_2", title: "Very Long Duplicate Action Title Two" },
        { id: "id_3", title: "Short Title Three Extra Chars" },
        { id: "id_4", title: "Fourth Overflow Button" }
      ]
    });

    expect(msg.interactive.type).toBe("button");
    expect(msg.interactive.header?.text.length).toBe(WHATSAPP_LIMITS.BUTTON_HEADER_TEXT_MAX);
    expect(msg.interactive.body.text.length).toBe(WHATSAPP_LIMITS.BUTTON_BODY_MAX);
    expect(msg.interactive.footer?.text.length).toBe(WHATSAPP_LIMITS.BUTTON_FOOTER_MAX);
    expect(msg.interactive.action.buttons).toHaveLength(WHATSAPP_LIMITS.BUTTONS_MAX_COUNT);

    const titles = msg.interactive.action.buttons.map((b) => b.reply.title);
    expect(new Set(titles).size).toBe(titles.length);
    for (const btn of msg.interactive.action.buttons) {
      expect(btn.reply.title.length).toBeLessThanOrEqual(WHATSAPP_LIMITS.BUTTON_TITLE_MAX);
      expect(btn.reply.id.length).toBeLessThanOrEqual(WHATSAPP_LIMITS.BUTTON_ID_MAX);
    }
  });

  it("enforces interactive list limits (<=20 button, <=10 sections, <=10 total rows, <=24 titles, <=72 desc, <=200 id, <=4096 body)", () => {
    const sections = Array.from({ length: 12 }, (_, sIdx) => ({
      title: `Section ${sIdx + 1} Extra Long Title Name`,
      rows: [
        {
          id: `row_${sIdx}_` + "x".repeat(220),
          title: `Row ${sIdx + 1} Product Title Excess Length`,
          description: "D".repeat(100)
        },
        {
          id: `row_${sIdx}_b`,
          title: "Second Row",
          description: "Short desc"
        }
      ]
    }));

    const msg = createListMessage({
      header: "H".repeat(80),
      body: "B".repeat(4500),
      footer: "F".repeat(80),
      button: "Show All Available Items Button",
      sections
    });

    expect(msg.interactive.type).toBe("list");
    expect(msg.interactive.header?.text.length).toBe(WHATSAPP_LIMITS.LIST_HEADER_TEXT_MAX);
    expect(msg.interactive.body.text.length).toBe(WHATSAPP_LIMITS.LIST_BODY_MAX);
    expect(msg.interactive.footer?.text.length).toBe(WHATSAPP_LIMITS.LIST_FOOTER_MAX);
    expect(msg.interactive.action.button.length).toBe(WHATSAPP_LIMITS.LIST_BUTTON_TEXT_MAX);
    expect(msg.interactive.action.sections.length).toBeLessThanOrEqual(WHATSAPP_LIMITS.LIST_MAX_SECTIONS);

    const allRows = msg.interactive.action.sections.flatMap((s) => s.rows);
    expect(allRows).toHaveLength(WHATSAPP_LIMITS.LIST_MAX_ROWS);

    for (const section of msg.interactive.action.sections) {
      expect((section.title ?? "").length).toBeLessThanOrEqual(WHATSAPP_LIMITS.LIST_SECTION_TITLE_MAX);
      for (const row of section.rows) {
        expect(row.id.length).toBeLessThanOrEqual(WHATSAPP_LIMITS.LIST_ROW_ID_MAX);
        expect(row.title.length).toBeLessThanOrEqual(WHATSAPP_LIMITS.LIST_ROW_TITLE_MAX);
        expect((row.description ?? "").length).toBeLessThanOrEqual(
          WHATSAPP_LIMITS.LIST_ROW_DESCRIPTION_MAX
        );
      }
    }
  });

  it("strips client metadata when converting to raw WhatsApp Cloud API payload", () => {
    const img = createImageMessage("/catalog/mustard-oil.svg", "Caption", {
      kind: "cheaper_option",
      billedItem: "Mustard Oil",
      optionIndex: 1,
      alternative: makeAlt(1),
      savingsPerUnit: 22,
      testCatalogLabel: "Test catalog"
    });
    const raw = toWhatsAppPayload(img);
    expect(raw).toEqual({
      type: "image",
      image: {
        link: "/catalog/mustard-oil.svg",
        caption: "Caption"
      }
    });
    expect("meta" in raw).toBe(false);
  });
});

describe("WhatsApp BotMessage builders for bills, long bills, and cheaper options", () => {
  it("caps long bill flags at 5 lines + '+N more', chunks list messages to <=10 rows, and emits Show all + Draft reorder buttons", () => {
    const bill: Bill = {
      supplier: "Sharma Wholesale",
      date: "2026-12-04",
      items: Array.from({ length: 20 }, (_, i) => ({
        name: `Kirana Item ${i + 1}`,
        qty: 5,
        unit: "kg",
        unit_price: 50 + i
      }))
    };

    const flags: Flag[] = Array.from({ length: 7 }, (_, i) => ({
      type: "price_hike",
      item: `Kirana Item ${i + 1}`,
      detail: `Rs ${50 + i}/kg (+10% vs avg)`
    }));

    const botMessages = buildAnalyzeBotMessages({
      bill,
      flags,
      reorder: [{ item: "Sugar", qty: 20, unit: "kg" }],
      alternatives: [],
      unmatched: [],
      summary: { totalItems: 20, attentionCount: 7, normalCount: 13 }
    });

    expect(botMessages[0]?.type).toBe("text");
    if (botMessages[0]?.type === "text") {
      expect(botMessages[0].text.body).toContain("7 items need attention, 13 look normal");
    }

    const flagsTextMsg = botMessages[1];
    expect(flagsTextMsg?.type).toBe("text");
    if (flagsTextMsg?.type === "text") {
      expect(flagsTextMsg.meta?.flaggedLines).toHaveLength(5);
      expect(flagsTextMsg.text.body).toContain("+2 more");
    }

    const listMessages = botMessages.filter(
      (m) => m.type === "interactive" && m.interactive.type === "list"
    );
    expect(listMessages.length).toBeGreaterThanOrEqual(2);
    for (const lm of listMessages) {
      if (lm.type === "interactive" && lm.interactive.type === "list") {
        const totalRows = lm.interactive.action.sections.reduce(
          (sum, s) => sum + s.rows.length,
          0
        );
        expect(totalRows).toBeLessThanOrEqual(10);
      }
    }

    const actionButtons = botMessages.find(
      (m) =>
        m.type === "interactive" &&
        m.interactive.type === "button" &&
        m.meta?.kind === "draft_reorder"
    );
    expect(actionButtons).toBeDefined();
    if (actionButtons?.type === "interactive" && actionButtons.interactive.type === "button") {
      expect(actionButtons.interactive.action.buttons.map((b) => b.reply.title)).toEqual([
        "Show all",
        "Draft reorder"
      ]);
    }
  });

  it("formats cheaper options as per-option image messages with Test catalog caption plus interactive picker", () => {
    const bill: Bill = {
      supplier: "Sharma Wholesale",
      date: "2026-12-04",
      items: [{ name: "Mustard Oil", qty: 10, unit: "L", unit_price: 163 }]
    };

    const twoOptionMessages = buildAnalyzeBotMessages({
      bill,
      flags: [{ type: "price_hike", item: "Mustard Oil", detail: "Rs 163/L (+13.5%)" }],
      reorder: [{ item: "Mustard Oil", qty: 10, unit: "L" }],
      alternatives: [
        {
          item: "Mustard Oil",
          billedPrice: 163,
          matched: true,
          confidence: "exact",
          alternatives: [makeAlt(1), makeAlt(2)]
        }
      ],
      unmatched: [],
      summary: { totalItems: 1, attentionCount: 1, normalCount: 0 }
    });

    const imageMsgs = twoOptionMessages.filter((m) => m.type === "image");
    expect(imageMsgs).toHaveLength(2);
    for (const img of imageMsgs) {
      if (img.type === "image") {
        expect(img.image.caption).toContain("Test catalog");
        expect(img.image.caption).toContain("Save Rs");
        expect(img.image.caption).toContain("Wholesale Depot");
      }
    }

    const pickerBtn = twoOptionMessages.find(
      (m) =>
        m.type === "interactive" &&
        m.interactive.type === "button" &&
        m.meta?.kind === "cheaper_option_pick"
    );
    expect(pickerBtn).toBeDefined();
    if (pickerBtn?.type === "interactive" && pickerBtn.interactive.type === "button") {
      expect(pickerBtn.interactive.action.buttons.map((b) => b.reply.title)).toEqual([
        "Use option 1",
        "Use option 2",
        "Skip"
      ]);
    }

    const draftMsgs = buildDraftBotMessages("Namaste Sharma Wholesale ji,\n- Mustard Oil: 10 L");
    expect(draftMsgs).toHaveLength(2);
    expect(draftMsgs[0]?.type).toBe("text");
    expect(draftMsgs[1]?.type).toBe("interactive");
  });
});
