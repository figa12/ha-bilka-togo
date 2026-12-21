[![ha-bilka-togo](/BilkaBanner.jpg)]([https://gaggiuino.github.io/#/](https://github.com/figa12/ha-bilka-togo))

# Bilka To Go for Home Assistant

A household shopping list in Home Assistant that feeds [Bilka To Go](https://www.bilkatogo.dk)
orders.

Anyone adds items to the list during the week, usually from a wall display. When the household
decides to order, someone works through the list on a phone. Each item is turned into a
specific Bilka product, chosen with this week's offers in view, and moved into the Bilka
basket. Booking a pickup slot and paying stay in Bilka's own site.

## Cards

The integration serves its cards itself; no dashboard resource needs adding. They are in Danish
or English, following Home Assistant's language; set `language: da` or `language: en` on a card
to choose. The screenshots use made-up products and prices.

### Shopping list card

<img src="https://raw.githubusercontent.com/figa12/ha-bilka-togo/main/docs/images/shopping-list-card.png" width="600" alt="The shopping list card: fields for an item and an amount, suggestions to tap, and the list with a remove button on each row">

```yaml
type: custom:bilka-shopping-list-card
entity: todo.bilka_to_go_shopping_list
autofocus_hash: "#indkob"   # open the keyboard when this Bubble Card pop-up opens
sections: [add, amount, suggestions, list]   # the default: everything
```

Adding, for a wall display: a name, an optional amount, suggestions from known items, and the
list with ✕ and undo. Long-press a suggestion to stop suggesting it.

`sections` picks which parts the card shows, always in the same order: `add` (the name and the
add button), `amount` and `suggestions` (which both need `add`), and `list` (the items, ✕ and
undo). Tick them in the card's editor on the dashboard, or write them in YAML. Leave out
`amount` or `suggestions` if you don't use them, or place the card twice to put adding and the
list in different places:

```yaml
type: custom:bilka-shopping-list-card
sections: [add, suggestions]
```

```yaml
type: custom:bilka-shopping-list-card
sections: [list]
```

To keep the list out of sight until it's wanted, put the list-only card in a third-party
expander card:

```yaml
type: custom:expander-card
cards:
  - type: custom:bilka-shopping-list-card
    sections: [list]
```

### Transfer card

<img src="https://raw.githubusercontent.com/figa12/ha-bilka-togo/main/docs/images/transfer-card.png" width="320" alt="The transfer card on a phone: the basket total on top, and an open item showing products chosen before and search results with prices, offers and organic tags">

```yaml
type: custom:bilka-transfer-card
entity: todo.bilka_to_go_shopping_list
checkout_url: https://www.bilkatogo.dk/kassen   # the default
```

Transferring, for a phone: the basket on top (*Empty basket*, *Checkout*), then the list. Tap an item
for a count, the products chosen for it before and a search of Bilka; tapping a product moves
it. Swipe an item left to delete it; long-press a previously chosen product to forget it.

## Install

1. In *Settings → Marketplace*, choose *Add from link*, add
   `https://github.com/figa12/ha-bilka-togo` as an integration, then install **Bilka To Go**.
   (Before Home Assistant 2026.11: HACS → *Custom repositories*.)
2. Restart Home Assistant.
3. *Settings → Devices & services → Add integration → Bilka To Go*, and sign in with the
   household's Bilka To Go account. The account must have a pickup store chosen on
   bilkatogo.dk. One account can be set up.

## Unofficial

This project is not made, endorsed or supported by Bilka or Salling Group. Bilka publishes no
API. This integration uses the same endpoints bilkatogo.dk's own website uses, so Bilka can
change or break them at any time. It signs in as your own Bilka account and only touches your
basket. It never books a slot, checks out or pays.

The keys in `api.py` are the public ones Bilka embeds in its website. Your Bilka email and
password are entered in Home Assistant and are never stored in this repository.

## Development

```bash
python3 -m venv .venv
.venv/bin/pip install "pytest-homeassistant-custom-component==0.13.365" \
    "home-assistant-frontend==20260826.7"
.venv/bin/python -m pytest
```

The cards have their own tests, which run the real card in jsdom with a stand-in Home Assistant.
Nothing from npm ships with the integration:

```bash
npm install
npm test
```

That version of the test harness pins Home Assistant 2026.9.2, the version the household runs.

## Licence

[MIT](LICENSE)
