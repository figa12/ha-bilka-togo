/*
 * Bilka shopping list card: adding to the household's shopping list on the kitchen wall display.
 *
 * Built for one job, done standing at a touch screen: type a name (or tap a known item),
 * optionally an amount, and it is on the list. The list underneath shows what is already there,
 * each row with a ✕ that removes it, and a few seconds to undo.
 *
 * The integration enforces the list's rules (no item twice, amounts joined), so the card only
 * calls the to-do list's own actions. Suggestions come from bilka_togo.known_items: names that
 * have been through a transfer, never just anything someone typed. Long-pressing a suggestion
 * offers to forget it (bilka_togo.forget without a product), for a name that is no longer wanted.
 *
 * No build step: a plain custom element, served by the integration.
 */

const UNDO_SECONDS = 5;
const MAX_SUGGESTIONS = 10;
const LONG_PRESS_MS = 550;
const SECTIONS = ["add", "amount", "suggestions", "list"];
const DEFAULT_ENTITY = "todo.bilka_to_go_shopping_list";

const TEXT = {
  da: {
    name: "Vare",
    amount: "Mængde",
    add: "Tilføj",
    empty: "Indkøbslisten er tom",
    removed: (name) => `«${name}» fjernet`,
    undo: "Fortryd",
    remove: (name) => `Fjern ${name}`,
    forgetQuestion: (name) => `Glem «${name}» som forslag?`,
    forget: "Glem",
    cancel: "Annuller",
    sections: { add: "Tilføj vare", amount: "Mængde", suggestions: "Forslag", list: "Indkøbsliste" },
  },
  en: {
    name: "Item",
    amount: "Amount",
    add: "Add",
    empty: "The shopping list is empty",
    removed: (name) => `“${name}” removed`,
    undo: "Undo",
    remove: (name) => `Remove ${name}`,
    forgetQuestion: (name) => `Stop suggesting “${name}”?`,
    forget: "Forget",
    cancel: "Cancel",
    sections: { add: "Add item", amount: "Amount", suggestions: "Suggestions", list: "Shopping list" },
  },
};

// The card's `language` option if it is set, otherwise the language Home Assistant is shown in.
const languageOf = (config, hass) => {
  if (Object.hasOwn(TEXT, config.language ?? "")) return config.language;
  return /^da\b/.test(hass?.language ?? "") ? "da" : "en";
};

// Thrown errors become Home Assistant's normal card error, so a typo cannot silently hide a part.
function parseSections(sections) {
  if (sections === undefined) return new Set(SECTIONS);
  if (!Array.isArray(sections) || !sections.length) {
    throw new Error(`sections must be a list of: ${SECTIONS.join(", ")}`);
  }
  for (const section of sections) {
    if (!SECTIONS.includes(section)) {
      throw new Error(`sections has an unknown value "${section}". Choose from: ${SECTIONS.join(", ")}`);
    }
  }
  const parsed = new Set(sections);
  if (parsed.size !== sections.length) throw new Error("sections lists a value twice");
  for (const section of ["amount", "suggestions"]) {
    if (parsed.has(section) && !parsed.has("add")) throw new Error(`sections has "${section}", which needs "add"`);
  }
  return parsed;
}

const sameItem = (a, b) =>
  a.split(/\s+/).join(" ").trim().toLowerCase() === b.split(/\s+/).join(" ").trim().toLowerCase();

class BilkaShoppingListCard extends HTMLElement {
  static getConfigElement() {
    return document.createElement("bilka-shopping-list-card-editor");
  }

  static getStubConfig() {
    return { entity: DEFAULT_ENTITY };
  }

  setConfig(config) {
    const sections = parseSections(config.sections);
    this._config = {
      entity: DEFAULT_ENTITY,
      // Open the keyboard when the card's pop-up opens (Bubble Card hash), or on load if true.
      autofocus_hash: null,
      ...config,
    };
    this._sections = sections;
    // Home Assistant can call this again on a card already on the page: keep what it has loaded.
    this._items ??= [];
    this._known ??= [];
    if (!this.shadowRoot) this._build();
    this._setLanguage();
    this._showSections();
  }

  // A getter as well as a setter: dashboard plugins (UIX) read a card's hass back, and Home
  // Assistant turns any error while handing hass over into a bare "Configuration error".
  get hass() {
    return this._hass;
  }

  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    if (this._config) this._setLanguage();
    if (first) {
      this._subscribe();
      this._loadKnown();
    }
  }

  connectedCallback() {
    this._onLocation = () => this._maybeFocus();
    window.addEventListener("location-changed", this._onLocation);
    window.addEventListener("hashchange", this._onLocation);
    this._subscribe();
    this._maybeFocus();
  }

  disconnectedCallback() {
    window.removeEventListener("location-changed", this._onLocation);
    window.removeEventListener("hashchange", this._onLocation);
    this._unsubscribe();
  }

  getCardSize() {
    const has = (section) => this._sections.has(section);
    return Math.max(
      1,
      (has("add") ? 1 : 0) + (has("suggestions") ? 1 : 0) + (has("list") ? Math.min(this._items.length, 8) : 0),
    );
  }

  _build() {
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>
        :host {
          --bilka-primary: var(--md-sys-color-primary, var(--primary-color));
          --bilka-on-primary: var(--md-sys-color-on-primary, var(--text-primary-color, #fff));
          --bilka-surface: var(--md-sys-color-surface-container-high, var(--secondary-background-color));
          --bilka-outline: var(--md-sys-color-outline-variant, var(--divider-color));
          display: block;
          color: var(--primary-text-color);
        }
        [hidden] { display: none !important; }
        form { display: flex; gap: 12px; padding: 4px 0 12px; }
        input {
          font: inherit; font-size: 22px; color: inherit;
          background: var(--bilka-surface);
          border: 2px solid transparent; border-radius: 16px;
          height: 64px; padding: 0 20px; box-sizing: border-box; min-width: 0;
        }
        input:focus { outline: none; border-color: var(--bilka-primary); }
        input::placeholder { color: var(--secondary-text-color); }
        /* The name gets the room: on a narrow pop-up the amount shrinks first. */
        #name { flex: 3 1 0; }
        #amount { flex: 1 1 0; min-width: 110px; max-width: 170px; }
        button { font: inherit; cursor: pointer; border: none; -webkit-tap-highlight-color: transparent; }
        #add {
          flex: 0 0 auto; height: 64px; padding: 0 28px; border-radius: 16px;
          font-size: 20px; font-weight: 500;
          background: var(--bilka-primary); color: var(--bilka-on-primary);
        }
        #add:disabled { opacity: .4; cursor: default; }
        #chips { display: flex; flex-wrap: wrap; gap: 10px; padding-bottom: 16px; }
        #chips:empty { display: none; }
        .chip {
          height: 48px; padding: 0 20px; border-radius: 24px; font-size: 19px;
          background: transparent; color: inherit; border: 1px solid var(--bilka-outline);
        }
        .chip.on-list { opacity: .55; }
        .chip { user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
        .forget {
          display: flex; align-items: center; gap: 10px; height: 48px; padding: 0 6px 0 20px;
          border-radius: 24px; font-size: 19px; border: 1px solid var(--md-sys-color-error, #c62828);
        }
        .forget button { height: 38px; padding: 0 16px; border-radius: 19px; font-size: 18px;
          background: transparent; color: inherit; }
        .forget .yes { background: var(--md-sys-color-error, #c62828); color: #fff; font-weight: 500; }
        ul { list-style: none; margin: 0; padding: 0; }
        li {
          display: flex; align-items: center; gap: 16px;
          min-height: 64px; padding: 0 4px 0 8px;
          border-top: 1px solid var(--bilka-outline);
        }
        li:first-child { border-top: none; }
        .item { flex: 1 1 auto; font-size: 22px; overflow-wrap: anywhere; }
        .amount { color: var(--secondary-text-color); font-size: 19px; margin-left: 10px; }
        .remove {
          flex: 0 0 56px; height: 56px; border-radius: 28px; background: transparent;
          color: var(--secondary-text-color); font-size: 26px; line-height: 56px;
        }
        .remove:active { background: var(--bilka-surface); }
        #empty { color: var(--secondary-text-color); font-size: 20px; padding: 16px 8px; }
        #undo {
          display: none; align-items: center; justify-content: space-between; gap: 16px;
          margin-top: 12px; padding: 0 8px 0 20px; min-height: 64px; border-radius: 16px;
          background: var(--md-sys-color-inverse-surface, #333);
          color: var(--md-sys-color-inverse-on-surface, #fff); font-size: 20px;
        }
        #undo.shown { display: flex; }
        #undo button {
          height: 48px; padding: 0 20px; border-radius: 24px; font-size: 20px; font-weight: 500;
          background: transparent; color: var(--md-sys-color-inverse-primary, var(--bilka-primary));
        }
      </style>
      <form autocomplete="off">
        <input id="name" enterkeyhint="done" autocapitalize="none" autocorrect="off" spellcheck="false">
        <input id="amount" enterkeyhint="done" autocapitalize="none" autocorrect="off" spellcheck="false">
        <button id="add" type="submit" disabled></button>
      </form>
      <div id="chips"></div>
      <div id="items">
        <ul id="list"></ul>
        <div id="empty"></div>
        <div id="undo"><span id="undo-text"></span><button id="undo-button" type="button"></button></div>
      </div>
    `;
    const $ = (id) => root.getElementById(id);
    this._name = $("name");
    this._amount = $("amount");
    this._addButton = $("add");

    root.querySelector("form").addEventListener("submit", (event) => {
      event.preventDefault();
      this._add(this._name.value, this._amount.value);
    });
    this._name.addEventListener("input", () => {
      this._addButton.disabled = !this._name.value.trim();
      this._renderChips();
    });
    $("undo-button").addEventListener("click", () => this._undo());
  }

  _setLanguage() {
    const text = TEXT[languageOf(this._config, this._hass)];
    if (this._t === text) return;
    this._t = text;
    this._name.placeholder = text.name;
    this._amount.placeholder = text.amount;
    this._addButton.textContent = text.add;
    this.shadowRoot.getElementById("empty").textContent = text.empty;
    this.shadowRoot.getElementById("undo-button").textContent = text.undo;
    this._renderList();
  }

  _showSections() {
    const root = this.shadowRoot;
    root.querySelector("form").hidden = !this._sections.has("add");
    this._amount.hidden = !this._sections.has("amount");
    if (this._amount.hidden) this._amount.value = "";
    root.getElementById("chips").hidden = !this._sections.has("suggestions");
    root.getElementById("items").hidden = !this._sections.has("list");
  }

  async _subscribe() {
    if (!this._hass || this._subscription || !this.isConnected) return;
    // The card can leave the page while the answer is on its way (an expander closing), and come
    // back: only the newest subscription counts, and an outdated one is ended when it arrives.
    const subscription = (this._subscription = {});
    try {
      const unsub = await this._hass.connection.subscribeMessage(
        (message) => {
          if (this._subscription !== subscription) return;
          this._items = message.items.filter((item) => item.status === "needs_action");
          this._renderList();
          this._renderChips();
        },
        { type: "todo/item/subscribe", entity_id: this._config.entity },
      );
      if (this._subscription === subscription) subscription.unsub = unsub;
      else unsub();
    } catch (err) {
      if (this._subscription === subscription) this._subscription = undefined;
      console.error("bilka-shopping-list-card: could not follow the list", err);
    }
  }

  _unsubscribe() {
    this._subscription?.unsub?.();
    this._subscription = undefined;
  }

  async _loadKnown() {
    try {
      const result = await this._hass.callWS({
        type: "call_service",
        domain: "bilka_togo",
        service: "known_items",
        service_data: {},
        return_response: true,
      });
      this._known = result.response.items || [];
    } catch (err) {
      this._known = [];
    }
    this._renderChips();
  }

  async _add(name, amount) {
    name = name.trim();
    if (!name) return;
    const data = { item: name };
    if (amount.trim()) data.description = amount.trim();
    this._name.value = "";
    this._amount.value = "";
    this._addButton.disabled = true;
    this._renderChips();
    try {
      await this._hass.callService("todo", "add_item", data, { entity_id: this._config.entity });
    } catch (err) {
      // Put the text back so nothing typed is lost.
      this._name.value = name;
      this._amount.value = amount;
      this._addButton.disabled = false;
      console.error("bilka-shopping-list-card: could not add", err);
      return;
    }
    this._name.focus();
  }

  async _remove(item) {
    const index = this._items.findIndex((i) => i.uid === item.uid);
    const previous = index > 0 ? this._items[index - 1].uid : null;
    await this._hass.callService(
      "todo", "remove_item", { item: item.uid }, { entity_id: this._config.entity },
    );
    this._showUndo({ name: item.summary, amount: item.description || "", previous });
  }

  _showUndo(removed) {
    this._removed = removed;
    const bar = this.shadowRoot.getElementById("undo");
    this.shadowRoot.getElementById("undo-text").textContent = this._t.removed(removed.name);
    bar.classList.add("shown");
    clearTimeout(this._undoTimer);
    this._undoTimer = setTimeout(() => {
      bar.classList.remove("shown");
      this._removed = undefined;
    }, UNDO_SECONDS * 1000);
  }

  async _undo() {
    const removed = this._removed;
    if (!removed) return;
    this._removed = undefined;
    clearTimeout(this._undoTimer);
    this.shadowRoot.getElementById("undo").classList.remove("shown");
    const data = { item: removed.name };
    if (removed.amount) data.description = removed.amount;
    await this._hass.callService("todo", "add_item", data, { entity_id: this._config.entity });
    // Put it back where it was: wait for the list to show it, then move it.
    const restored = await this._waitFor((items) => items.find((i) => sameItem(i.summary, removed.name)));
    if (!restored) return;
    const move = { type: "todo/item/move", entity_id: this._config.entity, uid: restored.uid };
    if (removed.previous && this._items.some((i) => i.uid === removed.previous)) {
      move.previous_uid = removed.previous;
    }
    if (move.previous_uid || this._items[0]?.uid !== restored.uid) {
      try { await this._hass.callWS(move); } catch (err) { /* staying at the end is fine */ }
    }
  }

  _waitFor(find, timeout = 2000) {
    return new Promise((resolve) => {
      const started = Date.now();
      const check = () => {
        const found = find(this._items);
        if (found || Date.now() - started > timeout) resolve(found);
        else setTimeout(check, 50);
      };
      check();
    });
  }

  _renderList() {
    if (!this.shadowRoot) return;
    const list = this.shadowRoot.getElementById("list");
    this.shadowRoot.getElementById("empty").style.display = this._items.length ? "none" : "";
    list.replaceChildren(
      ...this._items.map((item) => {
        const row = document.createElement("li");
        const label = document.createElement("span");
        label.className = "item";
        label.textContent = item.summary;
        if (item.description) {
          const amount = document.createElement("span");
          amount.className = "amount";
          amount.textContent = item.description;
          label.append(amount);
        }
        const remove = document.createElement("button");
        remove.className = "remove";
        remove.type = "button";
        remove.textContent = "✕";
        remove.setAttribute("aria-label", this._t.remove(item.summary));
        remove.addEventListener("click", () => this._remove(item));
        row.append(label, remove);
        return row;
      }),
    );
  }

  _renderChips() {
    if (!this.shadowRoot) return;
    const typed = this._name.value.trim().toLowerCase();
    const starts = [];
    const contains = [];
    for (const name of this._known) {
      const lower = name.toLowerCase();
      if (!typed || lower.startsWith(typed)) starts.push(name);
      else if (lower.includes(typed)) contains.push(name);
    }
    const shown = [...starts, ...contains].slice(0, MAX_SUGGESTIONS);
    this.shadowRoot.getElementById("chips").replaceChildren(
      ...shown.map((name) => (name === this._forgetting ? this._forgetChip(name) : this._chip(name))),
    );
  }

  _chip(name) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chip";
    if (this._items.some((item) => sameItem(item.summary, name))) chip.classList.add("on-list");
    chip.textContent = name;
    // One tap adds it, with whatever amount is typed; a long press offers to forget it.
    let timer;
    let start;
    let pressed = false;
    const cancel = () => clearTimeout(timer);
    chip.addEventListener("contextmenu", (event) => event.preventDefault());
    chip.addEventListener("pointerdown", (event) => {
      start = [event.clientX, event.clientY];
      pressed = false;
      timer = setTimeout(() => {
        pressed = true;
        this._forgetting = name;
        this._renderChips();
      }, LONG_PRESS_MS);
    });
    chip.addEventListener("pointermove", (event) => {
      if (start && Math.hypot(event.clientX - start[0], event.clientY - start[1]) > 10) cancel();
    });
    chip.addEventListener("pointerup", cancel);
    chip.addEventListener("pointercancel", cancel);
    chip.addEventListener("click", () => {
      if (!pressed) this._add(name, this._amount.value);
    });
    return chip;
  }

  _forgetChip(name) {
    const box = document.createElement("div");
    box.className = "forget";
    const question = document.createElement("span");
    question.textContent = this._t.forgetQuestion(name);
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = this._t.cancel;
    cancel.addEventListener("click", () => {
      this._forgetting = undefined;
      this._renderChips();
    });
    const yes = document.createElement("button");
    yes.type = "button";
    yes.className = "yes";
    yes.textContent = this._t.forget;
    yes.addEventListener("click", () => this._forget(name));
    box.append(question, cancel, yes);
    return box;
  }

  async _forget(name) {
    this._forgetting = undefined;
    try {
      await this._hass.callWS({
        type: "call_service",
        domain: "bilka_togo",
        service: "forget",
        service_data: { item: name },
        return_response: true,
      });
      this._known = this._known.filter((known) => known !== name);
    } catch (err) {
      console.error("bilka-shopping-list-card: could not forget", err);
    }
    this._renderChips();
  }

  _maybeFocus() {
    if (!this._sections?.has("add")) return;
    const hash = this._config.autofocus_hash;
    if (hash === true || (hash && window.location.hash === hash)) {
      // Names that became known in a transfer since the last opening.
      if (this._hass) this._loadKnown();
      // Let the pop-up finish opening before the keyboard comes up.
      setTimeout(() => this._name?.focus(), 350);
    }
  }
}

/*
 * The card's settings in Home Assistant's card editor: which sections it shows, saved as the same
 * `sections` a YAML config would hold. Only valid choices can be made: amount and suggestions
 * need add, and the last part left stays.
 */
class BilkaShoppingListCardEditor extends HTMLElement {
  setConfig(config) {
    this._sections = parseSections(config.sections);
    this._config = config;
    this._setLanguage();
    this._show();
  }

  get hass() {
    return this._hass;
  }

  set hass(hass) {
    this._hass = hass;
    if (this._config && this._setLanguage()) this._show();
  }

  /** Build the labels again if the language changed; returns whether it did. */
  _setLanguage() {
    const language = languageOf(this._config, this._hass);
    if (this._language === language) return false;
    this._build(language);
    return true;
  }

  _build(language) {
    this._language = language;
    const root = this.shadowRoot || this.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>
        :host { display: block; color: var(--primary-text-color); }
        label { display: flex; align-items: center; gap: 12px; min-height: 48px; cursor: pointer; }
        input { width: 20px; height: 20px; margin: 0; accent-color: var(--primary-color); }
        label.locked { color: var(--disabled-text-color, var(--secondary-text-color)); cursor: default; }
      </style>
    `;
    this._boxes = {};
    for (const section of SECTIONS) {
      const label = document.createElement("label");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.name = section;
      box.addEventListener("change", () => this._changed(section, box.checked));
      label.append(box, TEXT[language].sections[section]);
      root.append(label);
      this._boxes[section] = box;
    }
  }

  _show() {
    const has = (section) => this._sections.has(section);
    const locked = {
      add: !has("list"),
      amount: !has("add"),
      suggestions: !has("add"),
      list: !has("add"),
    };
    for (const section of SECTIONS) {
      const box = this._boxes[section];
      box.checked = has(section);
      box.disabled = locked[section];
      box.parentElement.classList.toggle("locked", locked[section]);
    }
  }

  _changed(section, shown) {
    const sections = new Set(this._sections);
    if (shown) {
      sections.add(section);
    } else {
      sections.delete(section);
      if (section === "add") {
        sections.delete("amount");
        sections.delete("suggestions");
      }
    }
    const { sections: _, ...config } = this._config;
    // Everything shown is the default, and needs nothing in the card's config.
    if (sections.size < SECTIONS.length) config.sections = SECTIONS.filter((s) => sections.has(s));
    this._sections = sections;
    this._config = config;
    this._show();
    const event = new Event("config-changed", { bubbles: true, composed: true });
    event.detail = { config };
    this.dispatchEvent(event);
  }
}

// Home Assistant's own script swaps in another custom element registry when it runs (a polyfill
// for scoped registries), and this module can run before it does. A card defined in the
// browser's registry then is invisible to Home Assistant, which waits for it forever and shows
// a bare "Configuration error". So define once Home Assistant's own element exists, in
// whichever registry is current by then.
customElements.whenDefined("home-assistant").then(() => {
  if (!customElements.get("bilka-shopping-list-card-editor")) customElements.define("bilka-shopping-list-card-editor", BilkaShoppingListCardEditor);
  if (!customElements.get("bilka-shopping-list-card")) customElements.define("bilka-shopping-list-card", BilkaShoppingListCard);
});
window.customCards = window.customCards || [];
window.customCards.push({
  type: "bilka-shopping-list-card",
  name: "Bilka shopping list",
  description: "Add to the household's shopping list from a wall display.",
});
