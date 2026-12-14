import { describe, expect, it, vi } from "vitest";
import { makeSwapFixtureBundle, substituteVariables, withEquipmentField } from "./variables.js";
import {
  renderDocumentHtml, renderDocumentHtmlForWord, renderSystemTemplateForEditor,
  type DocumentType,
} from "./render.js";

const { rows } = vi.hoisted(() => ({ rows: vi.fn((): { body: string }[] => []) }));
vi.mock("../db/index.js", () => ({
  db: { select: () => ({ from: () => ({ where: rows }) }) },
}));

const empty = "Дополнительное оборудование не выдавалось.";
const old = '<p style="text-align: justify; font-size: 10pt"><i>' + empty + "</i></p>";
const bundle = () => {
  const b = makeSwapFixtureBundle();
  b.rental.equipment = ["Другая комплектация"];
  b.rental.equipmentJson = [
    { name: "Шлем", free: true, price: 99 },
    { name: "Цепь", free: true, price: 0 },
    { name: "Багажник", free: false, price: 50 },
  ];
  return b;
};

describe("Экипировка из конкретной аренды", () => {
  const types: DocumentType[] = ["contract", "contract_full", "contract_full_intl",
    "contract_ebike", "contract_full_ebike", "act_transfer", "act_return", "act_swap"];
  it.each(types)("%s — печать, Word и повторное сохранение в редакторе", async type => {
    const b = bundle();
    const editor = await renderSystemTemplateForEditor(type);
    expect(editor.match(/data-var="rental.equipment"/g)).toHaveLength(1);
    expect(editor).not.toContain(empty);
    for (const html of [await renderDocumentHtml(type, b), await renderDocumentHtmlForWord(type, b),
      substituteVariables(editor, b)]) {
      expect(html.match(/Шлем, Цепь, Багажник \(50 ₽\/сут\)/g)).toHaveLength(1);
      expect(html).not.toContain(empty);
      expect(html).not.toContain("Другая комплектация");
    }
    b.rental.equipment = [];
    b.rental.equipmentJson = [];
    for (const html of [await renderDocumentHtml(type, b), await renderDocumentHtmlForWord(type, b),
      substituteVariables(editor, b)]) {
      expect(html).toContain(empty);
      expect(html).not.toContain("следующие запасные части");
    }
  });
  it.each(["contract_full", "act_return", "act_swap"] as const)("старый шаблон %s", async type => {
    const b = bundle();
    const body = "<p>Свой текст</p>" + old;
    rows.mockReturnValueOnce([{ body }]).mockReturnValueOnce([{ body }]);
    expect(await renderDocumentHtml(type, b)).toContain("<p>Свой текст</p>");
    const doc = await renderDocumentHtmlForWord(type, b);
    expect(doc).toContain("Шлем, Цепь, Багажник");
    expect(doc).not.toContain(empty);
    const editor = withEquipmentField(type, body);
    expect(withEquipmentField(type, editor)).toBe(editor);
    expect(withEquipmentField("damage", body)).toBe(body);
    expect(withEquipmentField(type, "<p>Если " + empty + "</p>")).not.toContain("data-var");
  });
  it("совместимость со старым списком, без HTML и повторной подстановки", () => {
    const b = bundle();
    b.rental.equipmentJson = [];
    b.rental.equipment = ["Шлем <S> & {{client.name}}"];
    expect(substituteVariables(withEquipmentField("act_transfer", old), b))
      .toContain("Шлем &lt;S&gt; &amp; {{client.name}}");
    b.rental.equipment = [];
    expect(substituteVariables("{{rental.equipment}}", b)).toBe(empty);
  });
});
