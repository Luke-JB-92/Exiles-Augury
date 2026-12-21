# <img src="apps/desktop/build-resources/icon-64.png" width="32" alt=""> Exile's Augury

[![Latest release](https://img.shields.io/github/v/release/Luke-JB-92/Exiles-Augury?style=flat-square)](https://github.com/Luke-JB-92/Exiles-Augury/releases/latest)
[![Licence: AGPL-3.0](https://img.shields.io/badge/licence-AGPL--3.0-blue?style=flat-square)](LICENSE)
![Windows](https://img.shields.io/badge/platform-Windows-lightgrey?style=flat-square)

A read-only desktop coach for **Path of Exile 2**. You load the guide you follow, and Augury compares your character with it. It tells you what to do next, which gear slot to fix first, what that costs, and what to do with any item you copy in game.

**[Download for Windows](https://github.com/Luke-JB-92/Exiles-Augury/releases/latest)** · [Website](https://luke-jb-92.github.io/Exiles-Augury/) · [VirusTotal scan of the 0.20.0 installer](https://www.virustotal.com/gui/file/485445f60f8728ee714e8234c502459eced4e049ebbcbae586cb1ff7ae39d65e)

![Pressing Ctrl+C on items in game: a ring gets Equip because it adds 62% cold resistance, a plain Sapphire Ring gets Craft, a weak ring gets Disenchant](docs/img/demo.gif)

The only official download is this repo's [Releases](https://github.com/Luke-JB-92/Exiles-Augury/releases) page. Copies from anywhere else aren't official and may be malicious.

## Showcase

![Main window: the stage path, a gear grid with each slot coloured against the guide and priced, and the list of next steps](docs/img/augury.png)

*The main window: where you are in the guide, your gear against it, what each gap costs to close, and what to do before the next stage.*

| Crafting tab | Tree tab |
| --- | --- |
| ![Crafting tab: a ring with its prefix and suffix tiers, a price check, and the next currency steps with their odds](docs/img/crafting.png) | ![Tree tab: the guide's passive path ticked off on the left, a map around the next node on the right](docs/img/tree.png) |
| The item you're crafting: what it's worth, what a finished one costs, and the next currency steps | The guide's passive path, ticked off as you allocate, and where your next node is |

| Loot filter: drop preview | Loot filter: item looks |
| --- | --- |
| ![Loot filter tab: drops in the late endgame with their labels, beams and minimap icons](docs/img/lootfilter.png) | <img src="docs/img/lootlooks.png" width="330" alt="Item looks: Divine Orb selected, with its preview and its colours, size, minimap icon, beam and sound"> |
| What drops look like at each point of the game, and which rule decides each look | Search any item and give it your own look, or hide it |

| In-game overlay | Overlay on the passive map |
| --- | --- |
| ![Overlay: a town reminder, the next step and the gear slot to fix first](docs/img/overlay.png) | ![Overlay switched to the passive map: the next node ringed, the path to take in gold](docs/img/overlay-map.png) |
| Your next step and the gear slot to fix first, on top of the game | Press the game's passive tree key and it shows where your next node is |

Each Ctrl+C gets a pill coloured by verdict, for 15 seconds:

![Item pill: Equip, Storm Spiral, Ring 2: fills the cold resistance gap and adds 68 life](docs/img/pill.png)

*All screenshots use demo data in offline mode, so you see drawings where the app shows item pictures. The character, the passive path and the typed prices are made up.*

## Features

- **Follows your guide.** Import a guide as Maxroll planner `.build` exports (one file per stage) or Path of Building codes. Augury picks the stage that fits your level (from the stage names if the guide gives no levels; you can change them) and shows the path from one stage to the next, with how much of the core build you have: passives, ascendancy, main skill and support gems.
- **Ranks what to do next.** It covers missing resistances and life, missed permanent bonuses (named by quest), ascendancy trials, missing skill and support gems, gem levels and passives. The next six steps are one list, gear included, with the most urgent first. The game's log doesn't record stat rewards (resistances, Spirit, life), so you tick those off once and Augury remembers them per character.
- **Shows your gear against the guide.** A gear grid, flasks and charms included, marks each slot as a survival gap (red), missing guide mods (amber) or on target (green). It grows and shrinks with the window.
- **Prices each gap.** A slot that needs work shows what closing the gap takes:
  - the cost, when a craft works every time;
  - a rough chance per orb ("1 in 19") when it takes luck. The game hides how common each mod is, so Augury counts every mod the same;
  - the price to buy it. Uniques use live [poe.ninja](https://poe.ninja) prices. Rares have no public price feed, so Augury opens a trade search (instant buyout and in person) for the stats you need, on items you can already wear. You type in the cheapest one you saw, in the currency it was listed for. Its worth follows the live rates. After a day the price shows its age, and after three days Augury asks you to look it up again.
- **Vendor search.** A search string with what this stage still misses: strict (only the guide's mods) or broad (any useful stat for levelling). Paste it into a vendor window's search box and matching items light up. It only matches item mods, not headers or base stats, and asks for more movement speed than your boots have.
- **Checks items you copy.** Hover an item in game and press Ctrl+C. Augury answers **Equip**, **Sell**, **Craft**, **Salvage**, **Disenchant**, **Vendor** or **Keep**, with the reasons. An item you already wear says **Equipped**. A waystone lists the mods that are dangerous for your build, and says **Danger** when one of them can kill you. An item worth selling names its best mods with their tier and gets a **Price check** button, in the app and next to the overlay pill, that opens its search on the trade site in your browser.
  - It looks at what the guide wants in that slot, the resistance caps, your weapon type and your other skills.
  - Both items are compared without their runes and at the same quality. Skill levels and weapon damage count by what they add to your main skill, from Path of Building's data.
  - Two-handed weapons are compared with your main hand and off-hand together. Shields count their block chance, and their armour when your main skill hits with the shield.
  - Mod values were measured in Path of Building on builds of every class. About 30 keystones and ascendancy passives that change what gear does are taken into account.
  - Items your guide uses in another weapon set are kept. Weapon swaps aren't compared.
  - It also recognises good bases to craft on.
  - Items you don't need get the vendor action that pays: salvage for sockets and quality, disenchant for magic, rare and unique items (with the shard you get), vendor for the rest.
  - Flasks and charms are judged on their own numbers, every affix included.
  - On the overlay, an upgrade gets a green arrow and "Equip? Yes / No". Yes updates your gear in Augury without a new PoB export (you still equip it in game yourself). An item worth selling gets "Sell? Price check" instead, which opens its trade search in your browser.
  - Jewels are judged against the jewel your build wants. Guides don't name jewels, so Augury picks the colour and mods from your main skill, weapon and armour. It also compares them with the jewels you have socketed in Path of Building, and keeps useful ones until your sockets are filled.
- **Plans crafts and checks prices.** For the item you copied, the Crafting tab shows what it's worth now, what a finished one costs and how likely you are to craft it yourself, with one line on whether to buy or craft. "Search similar" opens a trade search for items with about the same damage or defences, resistances and key mods. Below that it lays out currency steps toward the guide's mods for a base you own, using PoE2 1.0 rules: essences, omens, alloys, fluxes, catalysts and Vaal Orbs on uniques. Jewels get their own plans with 2 prefix and 2 suffix slots. Items with rune sockets get the rune that helps your build most.
- **Follows the passive tree with you.** The Tree tab lists the guide's nodes in allocation order and ticks them off as you allocate them in game. A map shows where your next node sits; click a later step to see the path up to it. Passives you took that the guide's stage doesn't use show red, so you know what to refund.
- **Loot filter (optional, off by default).** Augury writes a filter for your guide into the game's filter folder, one file per guide: [NeverSink's filter](https://github.com/NeverSinkDev/NeverSink-Filter-for-PoE2) (included) or a filter you already use, with your guide's bases, uniques, flasks, gems, runes and jewel colour highlighted on top. Your guide's bases are gold; the best tier of them that drops where you are, before yours can drop or once it's outgrown, is green. Each campaign stage gets its own rules, and you choose how strict the filter is in the campaign, in early maps and in late maps. A preview shows drops with their labels, beams and minimap icons at four points of the game, and names the rule behind each look. You can give any item your own look or hide it, and update the NeverSink filters from inside the app.
- **Overlay (optional).** A small, click-through card on top of the game. It shows your next step, the gear slot to fix first and your next passive node. Press the game's passive tree key (P) and it switches to a map of that node. Items you copy get a pill coloured by verdict that hides after 15 seconds. When you reach town, it reminds you to update your Path of Building, with a button that brings it to the front. You can set its size and how see-through it is.
- **Inventory frames (experimental, off by default).** Mark your inventory grid once, and each item you Ctrl+C there gets a frame coloured by verdict while the inventory is open. No screen reading: Augury uses the cursor position at your key press.

## Fair play: what Augury reads and what it doesn't

Augury follows [GGG's rules for third-party tools](https://www.pathofexile.com/developer/docs#policies):

- It reads **the clipboard**, once per Ctrl+C you press, and **the game's `Client.txt` log** (level, zone, town, quest rewards).
- If you point it at your **Path of Building** save, it reads that too. The "Open PoB" button only switches to that window (or starts the program).
- It **never** sends keys or mouse input to the game, reads game memory or game files, or uses the GGG API.
- The only files it writes for the game are its loot filters (`ExilesAugury - <guide>.filter`) in the game's filter folder, and only while the loot filter is on.
- Online, it fetches prices from [poe.ninja](https://poe.ninja) and item pictures from GGG's public image server. Offline mode in Settings turns both off. The loot filter's "Check for update" button fetches NeverSink's filters from GitHub only when you press it. On start and every 6 hours it also checks GitHub Releases for a new version.

## Getting started

1. From [Releases](https://github.com/Luke-JB-92/Exiles-Augury/releases/latest), download one of these:
   - **Installer:** `Exiles-Augury-Setup-<version>.exe`. It installs for your user only (no admin rights), adds Start menu and desktop shortcuts, and uninstalls from Windows Settings > Apps. Your settings stay when you uninstall. It updates itself: new versions download in the background and install when you restart. Settings > About checks for one right away.
   - **Portable:** `Exiles-Augury-<version>-win-x64.zip`. Unzip it anywhere and run `Exiles Augury.exe`. It tells you when a new version is out, but you download it yourself.
2. In **Guide**, import your guide's `.build` files or PoB codes.
3. In **Settings**, paste your character's PoB code, or point Augury at your saved PoB build so it updates whenever you save there.
4. Play in **windowed fullscreen** if you want the overlay.
5. Optional: turn on the filter in **Loot filter**, then pick "ExilesAugury - your guide's name" in game under Options > Game. After a change, press the reload button next to it.

| Key | Action |
| --- | --- |
| Ctrl+C on an item | Item verdict |
| Ctrl+Shift+S | Overlay on/off |
| Ctrl+Shift+D | Open or close the overlay card |
| Ctrl+Shift+G | Gear check: then Ctrl+C each equipped item to update the gear grid without PoB |
| Ctrl+1 to Ctrl+4 | Switch tabs in the main window |

## FAQ

**Windows SmartScreen warns about the app.**
The app isn't code-signed. Click "More info", then "Run anyway". Each release's installer is checked on VirusTotal (link at the top; the SHA-256 is in `SHA256SUMS.txt` on the release). For 0.20.0, none of the 67 scanners flag it. Rising flagged 0.17.0 and 0.19.0 with `Trojan.Kryptik@AI.84`, a label from its AI model. The source is all here, and you can build it yourself (see [DEVELOPING.md](DEVELOPING.md)).

**Can I get banned for using it?**
Augury does only what GGG's tool rules allow: it reads the clipboard once per key press and reads the game's log file. It never touches the game itself. No third-party tool can promise anything on GGG's behalf, though.

**Ctrl+C does nothing.**
If Path of Exile 2 runs as administrator, Windows hides its key presses from other programs. Run the game normally, or run Augury as administrator too. Augury shows a warning when it detects this.

**The overlay doesn't show over the game.**
Use windowed fullscreen. Exclusive fullscreen draws over every other window.

**Where are my settings?**
In `%APPDATA%\Exile's Augury`. `diagnostics.log` in the same folder helps with bug reports.

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

## Contributing

Bug reports and ideas are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). To build from source and learn the code layout, see [DEVELOPING.md](DEVELOPING.md).

## Notice

This product isn't affiliated with or endorsed by Grinding Gear Games in any way. Path of Exile is a trademark of Grinding Gear Games. Game data and item pictures are © Grinding Gear Games.

## Acknowledgments

- [Path of Building Community (PoE2)](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2): item, tree and gem data (MIT)
- [Exiled Exchange 2](https://github.com/Kvan7/Exiled-Exchange-2): trade stat ids and item picture links (MIT)
- [NeverSink's filter for PoE2](https://github.com/NeverSinkDev/NeverSink-Filter-for-PoE2): the base loot filter (MIT)
- [poe.ninja](https://poe.ninja): prices
- [libuiohook](https://github.com/kwhat/libuiohook) via [uiohook-napi](https://github.com/SnosMe/uiohook-napi): noticing Ctrl+C
- [Path of Levelling 2](https://github.com/Kami-Guru/path-of-levelling-2): Client.txt format reference

Full list and licence texts: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Licence

[AGPL-3.0-or-later](LICENSE).
