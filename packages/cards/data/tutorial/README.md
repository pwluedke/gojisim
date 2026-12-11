# Tutorial scripts (#624)

One JSON file per script (`<id>.json`), in the format of `TutorialScript` in
`packages/engine/src/tutorial.ts`: the seed, the player's starter deck (`esd01` or `esd02`) and
seat, the first player, and every decision of the game in order. Each step names its move by what a
player sees (type, card number, zone or option), with the coach's text, what to highlight and the
Comprehensive Rules number it teaches.

`packages/engine/test/tutorial.test.ts` plays every script here from setup to the player's win, and
fails if a step stops being legal after a card data or rules change.
