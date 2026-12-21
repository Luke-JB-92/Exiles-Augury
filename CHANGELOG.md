# Changelog

All notable changes. Design decisions behind each one are numbered in [docs/BUILD_NOTES.md](docs/BUILD_NOTES.md).

## 0.20.0 (2026-12-22)

### New

- **Waystone warnings for your build.** Copy a waystone and Augury flags the mods that are dangerous for you: extra elemental damage when that resistance isn't capped, extra chaos damage with low chaos resistance, accuracy against evasion, armour break against armour, evasive monsters against attacks, mana-draining ground against spells, and more. A mod that can kill you marks the map **Danger** in red, so you can reroll it or run another one. It works for any build: Chaos Inoculation skips chaos, minion builds skip what only hurts your own hits, and without saved stats it tells you what to check.
- **Price check from the overlay.** An item worth selling gets a **Price check** button next to the pill, like the Equip? button. A click opens the trade site in your browser with that item's search. The item card in the app has the same button.

### Improved

- **Smarter "price-check it".** Augury now works out each mod's tier from its value and weighs how much buyers want it: skill levels, movement speed, spirit, physical damage and crit count most, then life, resistances, attack and cast speed, energy shield and flat damage. It names the mods that make an item worth a look, for example "T1 30% increased Movement Speed". Magic items with two top mods count too, since crafters buy them as bases. It's a reason to check, not a price. Mods that rarely roll, like chaos resistance, % maximum life on amulets and all attributes on rings, count a bit more.
- **Vendor search only lights up better boots.** Movement speed now counts only rolls above what your boots have, so 10% boots stay dark when you wear 25%.

### Fixed

- **Vendor search lit up items without the stat.** The game searches every line of an item, including "Rarity: Rare", the item class and lines like "Energy Shield: 45". So a search for rarity lit up the whole vendor, and energy shield, evasion, armour, spirit or added physical damage lit up every item of that kind. The search now only matches the item's mods. It also catches two-element resistances ("Fire and Cold Resistances") and "all Elemental Resistances".
- **Waystones are no longer judged like gear.** Copying one said "Disenchant". Now it says to run it, with its tier. Tablets, logbooks, relics and keys say they aren't gear instead of suggesting a vendor action, and anything with a known price above your sell threshold still says sell.

## 0.19.0 (2026-12-20)

### New

- **Each guide has its own loot filter file**, named after the guide ("ExilesAugury - your guide"), so two characters each keep their own. After the update, pick the new name once in game under Options > Game. The old ExilesAugury filter is no longer updated and can be deleted.
- **Strictness for the campaign.** The included NeverSink filter can now be stricter in the campaign too. Only Very Strict hides much there.
- **Release notes in the app.** The update banner has a Release notes button next to Restart now, and the footer shows the version you run with a link to its notes.

### Improved

- **Green borders are no longer on every base of a kind.** Augury highlights the bases your guide names, and in green the best tier of them that drops where you are: before your guide's own can drop, and again once a better one does. From then on the outgrown base is no longer gold. Before, every weapon of your type and every armour piece with your defences was green.
- **The Loot filter tab says what each setting covers**: the area levels of each strictness, and that the points above the example drops change the preview only.

### Fixed

- The app now sends you to Options > Game for the loot filter, where the game has it.

## 0.18.0 (2026-12-19)

- **Prices you type in no longer stay forever.** After a day a price shows as "~35 ex" with its age, and after three days the slot asks you to look it up again. A price also goes when the slot needs other mods than the ones you searched for. If it's still right, press Enter in the field. Prices typed before this version ask once.
- **"Search similar" in the price check finds comparable items.** It now asks for at least 90% of your item's DPS or defences, its total resistance and the mods that set the price, instead of most of its mods at any level. Items below level 60 are compared with ones you can wear about as early. Corrupted items are left out unless yours is corrupted. Minor mods are in the search, unticked, so one click adds them. Bare bases search for the same base and item level.
- **Jewels that help your build are kept until your sockets are filled.** While your guide's tree has more jewel sockets than you, a useful small jewel says "Keep" instead of "Disenchant". Jewel mods of every kind are now weighed on one scale, so the jewel Augury suggests fits your main skill, whatever it is.
- **Every affix on charms and flasks counts**: charges per kill and per second, charges gained, maximum charges, charges per use, duration, recovery rate, recovery on low life or mana, Guard, and life or mana when used (by its share of your pool). With nothing worse, one useful affix is enough for an upgrade. An effect Augury can't score is named instead of ignored.
- **Magic charms you wear are recognised by their type**, so a new charm is compared with the right one. A charm type your guide uses is kept for your next charm slot, and your guide's own unique charm or flask is an upgrade.
- **Verdicts for every class.** Mod weights are now measured in Path of Building on twelve builds covering all classes, instead of one. Critical damage, physical damage reduction and deflection count less; energy shield, "more Spell Damage" and, on jewels, resistances count more.
- **Trap weapons** are compared like any other weapon. Attack skills that need no weapon, or bring their own, now value added damage and attack speed on rings and gloves.
- **A third ring slot** shows in the gear grid and is used in verdicts when your ascendancy or an item gives you one.
- **Runic Ward** on runeforged gear counts as a defence. Energy shield counts with the bonus your passive tree gives it.
- **About 30 keystones and ascendancy passives that change gear** are known, up from 4: Mind Over Matter, Eldritch Battery, Iron Reflexes, Vaal Pact, Avatar of Fire, Hollow Palm Technique, Arcane Archery and more. Gear you can't wear with them is never an upgrade, and mods they make useless don't count.
- **Vendor search** leaves out life with Chaos Inoculation.
- **Maxroll guides without level ranges** now switch stages at the right time: the stage names ("Level 1-22", "Campaign", "Endgame") decide. Before, every such stage started at level 1.
- **The guide's main skill** is the damage skill it is about, not the first gem in the list, so item verdicts and jewel tips no longer follow a block, a warcry or a travel skill.
- **Weapon swaps:** an item your guide uses in another weapon set says "Keep" instead of "Disenchant". A unique your guide wears in the off-hand is an upgrade there, even if your main skill can't attack with it.
- **Passives** are always shown with their real name, and with the weapon set they belong to. A guide stage that lists fewer passives than you have no longer asks for big refunds.
- **Importing files from several guides at once** takes the first guide and says so, instead of mixing them.

## 0.17.0 (2026-12-19)

- **Item verdicts weigh "+ to Level" mods by the real damage your main skill gains**, from Path of Building's data. Levels of skills your main skill isn't don't count. Mods your guide names without a number now count extra, as the ones with a number already did.
- **Runes never count in a comparison**, on any gear: both items are compared without them, and the verdict says what the new one still needs. A rare with less quality than yours is compared at your quality. If yours is still stronger until then, the verdict says "Upgrade later".
- **Two-handed weapons** are compared with your main hand and off-hand together. With two weapons, the new one is compared with the matching one.
- **Weapon damage counts for attack builds only, and spell damage for spell builds only.** Increased damage is weighed against what a build of your level already has, checked in Path of Building. A caster staff is no longer offered to quarterstaff skills.
- **Spirit:** losing spirit that your buffs or minions use weighs much more, with a warning. A sceptre's own 100 spirit counts.
- **Keystones:** life, mana or critical hit mods don't count when Chaos Inoculation, Blood Magic or Resolute Technique makes them useless.
- **Warnings** when a ring, amulet or belt swap drops an attribute that your gear or gems need, and when you'd lose a unique's effect that can't be scored.
- **An item you wear** now says "Equipped" when you copy it, instead of "Sell" or "Keep".
- **Skills that hit with the shield** (Shield Wall, Shield Charge, Resonating Shield, Shield Throw): the shield's armour counts as their damage, the weapon's damage doesn't, and two-handers are ruled out.
- **Two weapons:** damage is compared for both hands together, so one better weapon counts about half. A two-hander has to beat the pair. How much a second weapon adds depends on the skill, and a weapon the skill can't use adds nothing.
- **Block and movement:** shields are compared by their block chance, and the movement speed penalty of body armours and shields counts.
- **Minion builds:** losing spirit in use counts as losing that share of your minions.
- **Loot filter:** quarterstaff builds no longer get caster staves highlighted, and the other way round.
- **Leech** of physical damage counts less for skills that convert it to another type.
- **Close calls** say Keep instead of Disenchant. An upgrade you're too low level for says "Upgrade later", with no Equip prompt.
- **Town reminder:** a button in the app and on the overlay brings Path of Building to the front, or starts it. After the refresh the message goes away by itself after 15 seconds.

## 0.16.1 (2026-12-18)

- **Trade searches find more.** They now include instant buyout listings; before, they only showed sellers who were online for in-person trades. With 4 or more wanted mods an item needs most of them, not all. Searches for gear you want to wear leave out items above your level. Weapons and off hands search their own category.
- **Fixed:** evasion, armour, accuracy, attack speed and spirit searches could look for a version of the mod that the item type can't have. Searches for magic flasks and charms used the full item name.
- **Crafting steps** show the currency's picture again.
- **Prices you type in** can also be in Transmutation or Augmentation Orbs, for the early campaign.

## 0.16.0 (2026-12-18)

- New look for every tab and the in-game overlay: an engraved star chart with gold frames. The gear grid now grows and shrinks with the window.
- Prices in the gear grid. Each slot that needs work shows what closing the gap takes: a sure craft with its cost, a rough chance per orb, or the price to buy. Uniques use live poe.ninja prices. Rares have no public price feed, so you open the trade search and type in the cheapest one you saw, in the currency it was listed for. Its worth follows the live rates.
- Price check on the Crafting tab: what the pasted item is worth now, what a finished one costs, and how likely it is to craft it yourself, with one line on whether to buy or craft.
- The stage path and your core build (passives, ascendancy, main skill, support gems) are on top of Augury, Crafting and Tree.
- "Before the next stage, do" is one list of the next six steps, gear included, with prices.
- Settings > About has a button to check for a new version.
- Slots that meet the guide are marked green in the gear grid.
- Fixed: the "Equip?" prompt in game kept the slot of the first item it was shown for, and Yes did nothing for later items.

## 0.15.2 (2026-12-18)

- Loot filter: the game no longer rejects the filter when a guide gives a unique's own name as its base (for example "Hyrri's Ire"). Augury now writes only real base names.
- Item verdicts: when both items have a stat, the line shows both totals, for example "loses 26% cold res (10% vs your 36%)". An all-resistances ring compared with a cold ring no longer looks like it only adds lightning.

## 0.15.1 (2026-12-18)

- Installed copies update themselves again. Since 0.14.0 they only offered a download link, because the app looked for the old uninstaller name.

## 0.15.0 (2026-12-18)

- New Loot filter tab (off by default). Augury writes ExilesAugury.filter into the game's filter folder: NeverSink's filter (included) or a filter you already use, with Augury's highlights on top. It marks your guide's bases and the bases of its uniques, its flasks and charms, armour with your defence type, weapons your main skill can use, uncut skill gems at your gem level, runes that suit your gear and jewels in your colour. Each campaign stage gets its own rules by area level, so you pick the filter once and don't reload it while you level.
- Maps get a stricter NeverSink filter than the campaign: Strict in tiers 1-10 and Very Strict from tier 11 by default, both adjustable.
- Drop preview: labels, font sizes, beams, minimap icons, sound marks and hidden drops as the game draws them. A lever moves between early campaign, late campaign, endgame and late endgame, and each drop names the rule that decides its look.
- Item looks: search any item the filter knows and give it your own colours, size, minimap icon, beam and sound, or hide it. You can also pick a look the filter already uses, found by words like "red beam" or "star". Your looks win over every other rule.
- "Check for update" fetches the newest NeverSink filters from the NeverSink GitHub repository. You can install them or go back to the version that came with the app.
- Item verdicts pick the right vendor action: SALVAGE for sockets and quality, DISENCHANT for magic, rare and unique items (with the shard you get), VENDOR for the rest. Rings, amulets, belts, flasks, charms and jewels are never sent to the salvage bench.
- Low-value currency and gems say KEEP instead of SALVAGE.

## 0.14.1 (2026-12-17)

- Mod weights in item and jewel verdicts are checked against Path of Building's own DPS and life numbers. The ones that were off are fixed: small "increased" damage mods count less, "Gain % as extra damage" and flat accuracy count more.
- Jewel targets weigh each mod by how high it rolls on a jewel, which picks a better jewel colour and better mods for your build.

## 0.14.0 (2026-12-17)

- **Exile Sherpa is now Exile's Augury.** Another Path of Exile tool already used the old name. Your settings, guide and character move over by themselves, and the update installs over the old version. The main tab is now called Augury.
- Item verdicts count damage for your main skill: "% increased Cold / Fire / Lightning / Chaos / Elemental / Projectile / Attack / Melee Damage", damage with your weapon type, and "Gain % of Damage as Extra". Each skill counts the damage types it uses.
- Item verdicts also count a weapon's own critical damage bonus, "% more Spell Damage" on caster weapons, and flat armour and evasion on rings, amulets and belts.
- A non-upgrade now lists what it would gain next to what it would lose.
- Every item mod now counts in verdicts, for every build type: accuracy, extra arrows and projectiles, leech, recoup, mana regeneration, stun threshold, block, maximum resistances, deflection, ailments, curses, minion and ally mods, totems, traps, warcries, grenades, flask and charm mods and more. Each is weighed by whether your build uses it and how high it rolled. Jewels use the same rules.

## 0.13.2 (2026-12-17)

- Overlay: the "Equip? Yes / No" card also shows for charm and flask upgrades.

## 0.13.1 (2026-12-17)

- Overlay: when a copied item is an upgrade, a green arrow (with the gain when the verdict has a percentage) appears next to the item with "Equip? Yes / No". Yes saves the item as equipped in that slot, like the gear check, so the coach stays current without a new PoB export. You still equip it in game yourself.
- Overlay: with the inventory grid set up (inventory frames), the item pill sits in the empty bar under the inventory, right of the gold count.

## 0.13.0 (2026-12-17)

- Tree tab and overlay map: passives you took that the guide's current stage doesn't use show red, and the Tree tab names them ("Attribute ×4") so you know what to refund, for example when the endgame stage respecs the campaign tree.
- Passive map (Tree tab and overlay): when the guide jumps to another part of the tree, the map stays zoomed in on the next node instead of zooming out to fit the far step before or after it.
- Crafting tab: rune advice. For an item with rune sockets, a step names the rune that helps most: each Lesser/normal/Greater rune your level allows is put in the item and scored like an item verdict (weapon DPS, defences, resistances up to the cap, stats your guide's item has). Soul cores and named runes only when you counted one with Ctrl+C. It also names the best of the runes you counted. Guides don't name runes (Maxroll .build files have no gear), so this is rule-based. Rune data from Path of Building (MIT).

## 0.12.2 (2026-12-16)

- Crafting tab: a step that marks, removes or upgrades a mod frames that mod on the item card with its step number, and names it by its text instead of the affix name (plain Ctrl+C in game shows no names).
- Crafting tab: bows get the right tiers again (the two-hander ladders were counted too, so "Adds 7 to 12 Physical Damage" showed T14 instead of T7). Mods follow the game rule that the first matching base tag decides, including tags with weight 0.
- Crafting tab: with plain Ctrl+C, a second line with the same stat (like "69% increased Physical Damage" next to a hybrid "increased Physical Damage + Accuracy") stays its own mod instead of joining the hybrid.

## 0.12.1 (2026-12-16)

- Crafting tab: hybrid mods (two lines, one prefix or suffix, like "Flea's": evasion and life) show both lines in one slot with the right name and tier, on every item type, whether copied with Ctrl+C or Ctrl+Alt+C. Plain Ctrl+C used to count them as two mods.

## 0.12.0 (2026-12-16)

- Jewels: Sherpa works out the jewel your build wants (colour and 2 + 2 mods from your main skill, weapon and armour) and judges copied jewels against it and your socketed jewels: EQUIP for a free socket or a better jewel, CRAFT BASE, SELL or SALVAGE. Socketed jewels and the guide's unique jewels are read from Path of Building. Empty jewel sockets show up as a "Before the next stage" step.
- Crafting tab: jewel plans with 2 + 2 mod slots.
- Craft bases: campaign drops count down to your level − 5 (was your level + 3).
- Quivers, gloves, rings and amulets: attack speed and crit now count in the verdict, and the reason lists the damage change per element.

## 0.11.1 (2026-12-16)

- Passive map: labels no longer cover the ringed next node (most visible on the small overlay map).

## 0.11.0 (2026-12-16)

- New Tree tab: the guide's passive path in allocation order. Nodes tick off as you allocate them in game (read from Client.txt), and a map shows the area around your next node.
- Overlay: smaller bar and rows, and a minimum size so text doesn't cramp. A "Passive" button in its header switches the card to the passive map, and the card has a "Next node" row.
- Copied items now show in their own pill next to the overlay, coloured by verdict (EQUIP, SELL, CRAFT, SALVAGE). The pill hides after 15 seconds; a new copy restarts the timer.
- The overlay switches to the passive map when you press the game's passive tree key (P by default, set in Settings), and back with it or Esc. On the map the card grows to at least 440 x 320.
- Tree tab: click a later step to see the path up to it.
- Fixed: an "EPIPE" error box could appear when closing the app.

## 0.10.23 (2026-12-17)

- Guide page: the "Check an item" box is gone. Ctrl+C on an item in game does the same.

## 0.10.22 (2026-12-16)

- Updates show as a banner under the header (Restart now, or Download for the portable zip) instead of a small footer link.

## 0.10.21 (2026-12-16)

- Crafting tab: "Plan an item you wear" is a small gear doll with the same coloured borders as the Sherpa tab, instead of a row of buttons.

## 0.10.20 (2026-12-16)

- Updates: the installed app checks GitHub Releases on start and every 6 hours, downloads a new version in the background and installs it on restart (banner since 0.10.22). The portable zip shows a link to the new release instead.

## 0.10.19 (2026-12-16)

- Permanent bonuses: the 1.0 log only records skill books, not stat rewards like resistances, Spirit or life. The card now lists those with a checkbox: tick the ones you already have (saved per character).

## 0.10.18 (2026-12-16)

- Windows installer next to the portable zip: per-user (no admin rights), choice of folder, Start menu and desktop shortcuts, settings kept on uninstall.

## 0.10.17 (2026-12-16)

- Overlay background opacity setting (30–100%). Text and borders stay solid; a soft shadow keeps text readable when see-through.
- README, DEVELOPING, CONTRIBUTING and issue templates for the public repo.

## 0.10.16 (2026-12-16)

- Permanent bonuses are read from the 1.0 log wording ("You have received …"), and each skill book counts once. The card names the quests whose reward is missing.
- Flasks and charms are gear doll slots: coloured border, tooltip and slot details against the guide.

## 0.10.15 (2026-12-16)

- CRAFT BASE for good starting items, not only the guide's exact base: same defence type or weapon class, a base at least as strong as yours, and a high enough item level.
- Repo prepared for public release: README, `docs/` folder, font licences.

## 0.10.14 (2026-12-16)

- Overlay redesign, "item first": a fresh Ctrl+C shows as a coloured verdict band, guide steps are one short line each, one text size and a solid background.
- Town reminder to refresh your PoB.

## 0.10.8 – 0.10.13 (2026-12-16)

- Flasks and charms judged on their own numbers: recovery, uses per fill, guide charm types or a general order.
- Crafting: Greater and Perfect orbs, bones, Perfect Essences, Omen of Light, Forgemarks, alloys, fluxes, catalysts, Catalysing Exaltation, and Vaal Orbs on uniques.
- Verdicts: guide stats weigh more, a warning when a swap drops a capped resistance, Giant's Blood and weapons your other skills can't use, KEEP for currency and guide skill gems.

## 0.10.0 – 0.10.7 (2026-12-15)

- Crafting tab: the item drawn like in game with prefix and suffix tiers, planned mods and a counted currency path.
- Crafting steps on slot details and copied items.
- Verdicts understand weapon types the main skill needs, quivers and shields, guide bases, attack damage, and the campaign resistance penalty.
- The .exe has the Sherpa logo.

## 0.6.0 – 0.9.0 (2026-12-14 – 2026-12-15)

- Equipment panel laid out like the game's, with missing mods per slot and a vendor search string.
- Free-moving, resizable overlay panel.
- Live passive tree from Client.txt; Maxroll guide passives mapped to PoB nodes.
- Campaign bonus list for all six acts of 1.0.
- Inventory frames (experimental, off by default).

## 0.4.0 – 0.5.3 (2026-12-14)

- Path of Building watcher: save in PoB and the character updates.
- Gear check with Ctrl+C; overlay shortcuts.
- Clipboard read once per Ctrl+C, as GGG's overlay rule asks.
- Warning when the game runs as administrator, which hides Ctrl+C from Sherpa.

## 0.3.0 (2026-12-14)

- Maxroll `.build` guide import.
- New main window: stage path, gear doll, slot details, item strip.
- In-game overlay.

## 0.1.0 – 0.2.0 (2026-12-14)

- First version: PoB code import, gap ranking, item verdicts, poe.ninja prices, Client.txt reading.
