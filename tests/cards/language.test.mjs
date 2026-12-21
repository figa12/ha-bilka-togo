import assert from "node:assert/strict";
import { test } from "node:test";
import { Editor, loadPage, settle, standInHass } from "./stand-in.mjs";

const NAME = { da: "Vare", en: "Item" };
const LOADING = { da: "Henter…", en: "Loading…" };

for (const [label, language, option, expected] of [
  ["Danish", "da", undefined, "da"],
  ["British English", "en-GB", undefined, "en"],
  ["a language the cards lack", "nb", undefined, "en"],
  ["the option over Home Assistant", "en", "da", "da"],
  ["Home Assistant when the option is unknown", "da", "xx", "da"],
]) {
  test(`the cards follow ${label}`, async (t) => {
    const window = await loadPage(t);
    const make = (tag) => {
      const card = window.document.createElement(tag);
      card.setConfig(option ? { language: option } : {});
      card.hass = standInHass({ language });
      return card.shadowRoot;
    };
    assert.equal(make("bilka-shopping-list-card").getElementById("name").placeholder, NAME[expected]);
    assert.equal(make("bilka-transfer-card").getElementById("basket").textContent, LOADING[expected]);
  });
}

test("a card on the page changes when the language does, and keeps its items", async (t) => {
  const window = await loadPage(t);
  const card = window.document.createElement("bilka-shopping-list-card");
  card.setConfig({});
  const hass = standInHass({ items: ["mælk"] });
  card.hass = hass;
  window.document.body.append(card);
  await settle();
  card.hass = { ...hass, language: "en" };
  assert.equal(card.shadowRoot.getElementById("add").textContent, "Add");
  assert.ok(card.shadowRoot.querySelector('button[aria-label="Remove mælk"]'));
});

test("the editor follows Home Assistant and keeps what is ticked", async (t) => {
  const window = await loadPage(t);
  const editor = new Editor(window, { sections: ["list"] }, { language: "en" });
  assert.match(editor.element.shadowRoot.textContent, /Shopping list/);
  assert.deepEqual(editor.ticked, ["list"]);
});
