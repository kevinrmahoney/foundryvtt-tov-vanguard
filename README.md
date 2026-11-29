# Tales of the Valiant: Vanguard Class (Foundry VTT module)

The Vanguard class from *Tales of the Valiant Player's Guide 2* for the dnd5e system, with all three subclasses (Bulwark, Herald, Marshal), all 14 stratagems, and every class feature from 1st to 20th level.

**Requires:** Foundry VTT v14 and the dnd5e system 6.0 or newer.

## Install
1. Unzip so you have a folder named `tov-vanguard` (with `module.json` inside it).
2. Put that folder in your Foundry `Data/modules/` directory.
3. Restart Foundry, open your world, and enable **Tales of the Valiant: Vanguard Class** under *Manage Modules*.
4. Open the **Vanguard (ToV)** compendium and drag *Vanguard* onto a character sheet. Level-up prompts walk you through Born Leader, stratagems, subclass, and boons.

## How it plays at the table
- **Stratagems** is a pool of uses (Charisma modifier; regains on a long rest, and on a short rest from 5th level onward). Each stratagem you learn is its own feature and spends from the pool automatically.
- **War Banner** is a pool of plants (proficiency bonus per long rest). Banner of Mercy and Black Flag live on it; Lucky Colors and your subclass banner are separate features that also spend from it. Planting a Banner of Mercy refills its hit points, which are tracked on the *Absorb Damage* activity. Planting Lucky Colors sets its luck points (the counter on that feature) to your Charisma modifier.
- **Buffs that land on allies** (Authority, Community, Raise Guard, Bolster, Safeguard, Inspiring Leadership, and others): target the ally's token, use the activity, then click the effect on the chat card to apply it. Bonuses that come from your stats (proficiency bonus, Charisma) use *your* numbers even on the ally.
- Effects expire on their own at the right point in the turn order (for example, "until the start of your next turn").
- **Allies are tokens with the same disposition as the vanguard's token** (normally Friendly).

## Automation (1.3.0)
Needs a GM connected for everything except the stratagem limit, Banner Improvements' size, and Battlefield Resolve's initiative refill. The GM can switch parts off in the module settings.
- **Banners on the map.** A *Plant* activity asks you to place the banner (a 15-foot circle, 30 feet with Banner Improvements). Banner of Mercy, Black Flag, Lucky Colors, and Surgeon's Standard apply their effect to allies inside it as they move in and out. Stirring Sign and Banner of Coordination apply at the start of each ally's turn in range. The banner ends by itself when you plant another (Double Standard keeps two from the same turn), are incapacitated (not with Flag Bearer), move more than 120 feet away, after 1 minute, when combat ends, or when Banner of Mercy runs out of hit points. Delete the region to dismiss it.
- **Turns.** Born Leader (Authority at the start of an adjacent ally's turn, Community at the end), Battlefield Vigor, and a Surgeon's Standard reminder.
- **Rolls.** Lucky Colors gains a point when a creature in range misses an attack against a targeted creature or fails a save against a DC (once per turn for each). Battlefield Resolve refills on initiative and on a natural 20. Inspiring Leadership and Comrade in Arms end after the ally's next attack.
- **Limits.** Stratagems per turn are enforced (block, warn, or off). Flag Bearer's plants and Double Standard's second banner don't spend a use.

## What stays manual
Black Flag's reroll; Close Ranks' immunity to critical hits; Flank Position's advantage; Surround's speed reduction; Stand Together's bonus; Multiattack (same as Extra Attack in dnd5e); Stirring Sign's extra attack; Intercept and Regroup; Bastion of Defense's advantage and resistance against area damage; Unwavering Resolve; and whether a creature can see the banner (walls clip the banner's area). Each of these features has a Foundry Note telling you what to do.

**House rules in this version:** Lucky Colors stands alone with its own banner luck points (it gains 1 when a creature in range misses an attack or fails a save, once per turn for each creature; spend 1 point for +1 or 3 points to reroll the d20, up to 5 per roll) instead of using the ToV Luck rules; Improvement is the standard ability score increase or feat; Support Action's third option is Shove, with optional Weapon Mastery (two weapons) if your DM allows it.

Multiclassing into vanguard grants no armor or weapon proficiencies, because the book doesn't define any.

## Not for redistribution
This conversion uses summarized rules text and is intended for your own table. Keep the book handy for the exact wording.

## Changes in 1.2.0
Feature text now follows the book more closely: Banner of Mercy (no action required; attacks that target a specific creature, not area of effect attacks or spells), War Banner (dismissing it takes no action; it doesn't count as an item), Stratagems (one stratagem on your turn), and Unwavering Resolve (the bonus applies to checks, not saves, to end frightened or charmed). Lucky Colors adds the 3-point reroll, the once-per-turn limit, and the book's spending restrictions.

## Changes in 1.3.0
Table automation for Foundry v14 / dnd5e 6.0.6: banners on the map, start- and end-of-turn features, Lucky Colors and Battlefield Resolve triggers, Inspiring Leadership clean-up, and the stratagem limit. Foundry v14 only.
