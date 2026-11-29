/**
 * Tales of the Valiant: Vanguard — table automation (1.3.0, Foundry v14 / dnd5e 6.x).
 *
 * Runs on the active GM's client unless noted. Without a GM connected, the turn-based automation and the banner
 * clean-up don't run; everything still works by hand from the features' activities.
 *
 *   Turns      Born Leader (Authority at the start of an adjacent ally's turn, Community at the end), Battlefield
 *              Vigor, Surgeon's Standard reminder, Stirring Sign and Banner of Coordination at the start of each
 *              ally's turn, and the War Banner's 1-minute limit.
 *   Banners    Planting places a region on the map (a 15-foot circle, 30 feet with Banner Improvements). Banner of
 *              Mercy, Black Flag, Lucky Colors and Surgeon's Standard apply their effect to allies inside it as they
 *              move in and out. The banner ends when you plant another (Double Standard keeps two), when you are
 *              incapacitated (unless you have Flag Bearer), when you move more than 120 feet away, after 1 minute,
 *              when combat ends, or when the region is deleted. Banner of Mercy also ends at 0 hit points.
 *   Rolls      Lucky Colors gains a point when a creature in range misses an attack or fails a save (once per turn
 *              for each creature). Battlefield Resolve regains uses on initiative and on a natural 20. Inspiring
 *              Leadership and Comrade in Arms end after the creature's first attack.
 *   Limits     Stratagems per turn (setting), and free plants for Flag Bearer and Double Standard's second banner.
 */

const MODULE_ID = "tov-vanguard";

/** Plant activities: activity id → banner data. */
const BANNERS = {
  cd031e87450ec1b1: { kind: "mercy", label: "Banner of Mercy", effect: "e43f4224c911d679", mode: "aura" },
  fb182a803427fc59: { kind: "blackFlag", label: "Black Flag", effect: "e7dd767c94091af6", mode: "aura" },
  "6f60ada1763fb055": { kind: "lucky", label: "Lucky Colors", effect: "ae10f7c94e120c8f", mode: "aura" },
  ec24f863988a6cb9: { kind: "surgeon", label: "Surgeon's Standard", effect: "88e5c5e0b3ef1e50", mode: "aura" },
  "214a6c89b03ea61f": { kind: "stirring", label: "Stirring Sign", effect: "7929681d2836193e", mode: "turnStart" },
  "9b9da020917b1a15": { kind: "coordination", label: "Banner of Coordination", effect: "09f6ddfff2579245",
    mode: "turnStart" }
};
const MERCY_ABSORB = "aedd7fe9f9121291";

/** Born Leader effects: [item identifier, effect id]. The Valiant Commander version replaces the 1st-level one. */
const LEADER = {
  authority: { base: ["born-leader-authority", "6c78af4f31a85ee7"],
    valiant: ["valiant-commander-authority", "dbf788fb1711ac77"] },
  community: { base: ["born-leader-community", "34cfe32104eaad3c"],
    valiant: ["valiant-commander-community", "2cd8672a51552d53"] }
};

/* -------------------------------------------- */
/*  Settings                                    */
/* -------------------------------------------- */

Hooks.once("init", () => {
  game.settings.register(MODULE_ID, "bannerRegions", {
    name: "Place War Banners on the map",
    hint: "Planting a banner places a region on the map and applies banner effects to allies inside it. Turn off to "
      + "go back to applying banner effects from the chat card.",
    scope: "world", config: true, type: Boolean, default: true
  });
  game.settings.register(MODULE_ID, "turnAutomation", {
    name: "Automate start- and end-of-turn features",
    hint: "Born Leader, Battlefield Vigor, Stirring Sign, Banner of Coordination, and the banner's 1-minute limit. "
      + "Needs a GM connected.",
    scope: "world", config: true, type: Boolean, default: true
  });
  game.settings.register(MODULE_ID, "stratagemLimit", {
    name: "Stratagems per turn",
    hint: "One stratagem on your turn (two with Manifold Tactic, no limit with Enduring Art).",
    scope: "world", config: true, type: String, default: "block",
    choices: { block: "Block extra stratagems", warn: "Warn only", off: "Don't check" }
  });
});

/* -------------------------------------------- */
/*  Helpers                                     */
/* -------------------------------------------- */

const isGM = () => game.users.activeGM?.isSelf ?? false;
const itemBy = (actor, id) => actor?.items?.find(i => i.system.identifier === id) ?? null;
const has = (actor, id) => !!itemBy(actor, id);
const bannerFlag = region => region?.flags?.[MODULE_ID]?.banner ?? null;

/** Serial queue so overlapping hooks don't race each other. */
let queue = Promise.resolve();
function enqueue(fn) {
  queue = queue.then(fn).catch(err => console.error(`${MODULE_ID} |`, err));
  return queue;
}

function isConscious(actor) {
  const hp = actor?.system.attributes?.hp;
  if ( hp && (hp.value <= 0) ) return false;
  return !(actor.statuses?.has("incapacitated") || actor.statuses?.has("unconscious"));
}

function turnKey(combat) {
  return combat ? `${combat.id}.${combat.round}.${combat.turn}` : null;
}

/** A grid-measuring helper for the token's scene. */
function gridFor(scene) {
  return (scene?.grid?.measurePath ? scene.grid : null) ?? ((canvas.scene === scene) ? canvas.grid : null);
}

function tokenCenter(token) {
  const grid = gridFor(token.parent);
  const sx = grid?.sizeX ?? grid?.size ?? 100;
  const sy = grid?.sizeY ?? grid?.size ?? 100;
  return { x: token.x + ((token.width * sx) / 2), y: token.y + ((token.height * sy) / 2), elevation: token.elevation };
}

/** Distance in feet between the nearest edges of two tokens on the same scene, or null if it can't be measured. */
function tokenDistance(a, b) {
  if ( !a || !b || (a.parent !== b.parent) ) return null;
  const grid = gridFor(a.parent);
  if ( !grid ) return null;
  try {
    if ( grid.type !== CONST.GRID_TYPES.GRIDLESS ) {
      let best = Infinity;
      for ( const p of a.getOccupiedGridSpaceOffsets() ) {
        for ( const q of b.getOccupiedGridSpaceOffsets() ) {
          const d = grid.measurePath([grid.getCenterPoint(p), grid.getCenterPoint(q)]).distance;
          if ( d < best ) best = d;
        }
      }
      if ( Number.isFinite(best) ) return best;
    }
    const d = grid.measurePath([tokenCenter(a), tokenCenter(b)]).distance;
    return Math.max(0, d - (((a.width + b.width) / 2) * grid.distance) + grid.distance);
  } catch(err) {
    return null;
  }
}

function pointDistance(scene, a, b) {
  const grid = gridFor(scene);
  try { return grid ? grid.measurePath([a, b]).distance : null; } catch(err) { return null; }
}

function regionCenter(region) {
  const b = region.bounds;
  if ( b ) return { x: b.x + (b.width / 2), y: b.y + (b.height / 2) };
  const s = region.shapes?.[0];
  return s ? { x: s.x, y: s.y } : null;
}

function inRegion(region, token) {
  if ( region.tokens?.has?.(token) ) return true;
  try { return region.testPoint(tokenCenter(token)); } catch(err) { return false; }
}

function activeTokens(actor, scene) {
  return actor.getActiveTokens(false, true).filter(t => !scene || (t.parent === scene));
}

function bannersOf(actor) {
  const out = [];
  for ( const scene of game.scenes ) {
    for ( const region of scene.regions ) if ( bannerFlag(region)?.actor === actor.uuid ) out.push(region);
  }
  return out;
}

async function chat(actor, content, { whisperOwners=false }={}) {
  const data = { speaker: ChatMessage.getSpeaker({ actor }), content: `<p>${content}</p>` };
  if ( whisperOwners ) {
    data.whisper = game.users.filter(u => u.isGM || actor.testUserPermission(u, "OWNER")).map(u => u.id);
  }
  return ChatMessage.create(data);
}

/**
 * Apply a copy of an item's effect to an actor, resolving the item owner's values (proficiency, Charisma).
 * @param {Item} item
 * @param {string} effectId
 * @param {Actor} actor
 * @param {object} [flags]      Module flags to store on the copy.
 * @param {object} [overrides]  Data merged into the copy.
 */
async function applyCopy(item, effectId, actor, flags={}, overrides={}) {
  const effect = item?.effects.get(effectId);
  if ( !effect || !actor ) return null;
  const data = effect.toObject();
  delete data._id;
  Object.assign(data, { transfer: false, disabled: false });
  foundry.utils.setProperty(data, "system.origin", { item: item.uuid });
  data.system.changes = await ActiveEffect.implementation.forApplication(data.system.changes, item, actor);
  const start = ActiveEffect.implementation.getEffectStart?.();
  if ( start ) data.start = start;
  data.flags ??= {};
  data.flags[MODULE_ID] = { ...(data.flags[MODULE_ID] ?? {}), ...flags };
  foundry.utils.mergeObject(data, overrides);
  const [created] = await actor.createEmbeddedDocuments("ActiveEffect", [data]);
  return created;
}

async function removeCopies(actor, test) {
  const ids = actor.effects.filter(e => test(e.flags?.[MODULE_ID] ?? {})).map(e => e.id);
  if ( ids.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", ids);
}

async function regainStratagems(actor, amount, reason) {
  const pool = itemBy(actor, "stratagems");
  const spent = pool?.system.uses?.spent ?? 0;
  const regained = Math.min(spent, amount);
  if ( !regained ) return;
  await pool.update({ "system.uses.spent": spent - regained });
  await chat(actor, `<strong>${reason}:</strong> ${actor.name} regains ${regained} use${regained === 1 ? "" : "s"} `
    + "of Stratagems.");
}

/* -------------------------------------------- */
/*  Planting: free uses, stratagem limit         */
/* -------------------------------------------- */

Hooks.on("dnd5e.preUseActivity", (activity, usageConfig) => {
  const actor = activity.actor;
  if ( !actor ) return;
  const banner = BANNERS[activity.id];

  if ( banner ) {
    if ( !game.settings.get(MODULE_ID, "bannerRegions") ) {
      usageConfig.create = { ...(usageConfig.create || {}), measuredTemplate: false };
    }
    // Flag Bearer: unlimited plants. Double Standard: the second banner of the same turn is free.
    const combat = game.combat;
    const second = has(actor, "double-standard") && combat?.started
      && bannersOf(actor).filter(r => bannerFlag(r).turn === turnKey(combat)).length === 1;
    if ( has(actor, "flag-bearer") || second ) {
      if ( usageConfig.consume !== false ) usageConfig.consume = { ...(usageConfig.consume ?? {}), resources: false };
    }
    return;
  }

  // Stratagems per turn.
  if ( activity.item.getFlag(MODULE_ID, "pool") !== "stratagems" ) return;
  const mode = game.settings.get(MODULE_ID, "stratagemLimit");
  const combat = game.combat;
  if ( (mode === "off") || !combat?.started || (combat.combatant?.actor !== actor) ) return;
  const limit = has(actor, "epic-boon-enduring-art") ? Infinity : has(actor, "manifold-tactic") ? 2 : 1;
  const used = actor.getFlag(MODULE_ID, "stratagemTurn");
  const count = (used?.key === turnKey(combat)) ? used.count : 0;
  if ( count < limit ) return;
  const msg = `${actor.name} has already used ${count} stratagem${count === 1 ? "" : "s"} this turn.`;
  if ( mode === "block" ) {
    ui.notifications.warn(`${msg} (Change this in the module settings.)`);
    return false;
  }
  ui.notifications.warn(msg);
});

Hooks.on("dnd5e.postUseActivity", (activity) => {
  const actor = activity.actor;
  if ( !actor?.isOwner || (activity.item.getFlag(MODULE_ID, "pool") !== "stratagems") ) return;
  const combat = game.combat;
  if ( !combat?.started || (combat.combatant?.actor !== actor) ) return;
  const used = actor.getFlag(MODULE_ID, "stratagemTurn");
  const key = turnKey(combat);
  const count = (used?.key === key) ? used.count + 1 : 1;
  actor.setFlag(MODULE_ID, "stratagemTurn", { key, count });
});

/* -------------------------------------------- */
/*  Planting: the region (placing client)        */
/* -------------------------------------------- */

Hooks.on("dnd5e.preCreateMeasuredTemplate", (activity, config) => {
  if ( !BANNERS[activity.id] || !has(activity.actor, "banner-improvements") ) return;
  for ( const shape of config.shapes ?? [] ) if ( Number.isFinite(shape.size) ) shape.size *= 2;
});

Hooks.on("dnd5e.createMeasuredTemplate", (activity, regionData) => {
  const banner = BANNERS[activity.id];
  if ( !banner ) return;
  const actor = activity.actor;
  const token = activity.getUsageToken?.() ?? activeTokens(actor, canvas.scene)[0];
  const combat = game.combat;
  for ( const data of regionData ) {
    data.name = `${banner.label} (${actor.name})`;
    foundry.utils.setProperty(data, `flags.${MODULE_ID}.banner`, {
      kind: banner.kind,
      mode: banner.mode,
      actor: actor.uuid,
      item: activity.item.uuid,
      effect: banner.effect,
      disposition: token?.disposition ?? actor.prototypeToken?.disposition ?? CONST.TOKEN_DISPOSITIONS.FRIENDLY,
      combat: combat?.started ? combat.id : null,
      round: combat?.started ? combat.round : null,
      turn: turnKey(combat)
    });
  }
});

/* -------------------------------------------- */
/*  Planting: the region (GM)                    */
/* -------------------------------------------- */

Hooks.on("createRegion", (region) => {
  if ( !isGM() || !bannerFlag(region) ) return;
  enqueue(() => onBannerCreated(region));
});

async function onBannerCreated(region) {
  const flag = bannerFlag(region);
  const actor = fromUuidSync(flag.actor);
  if ( !actor ) return;

  // One banner at a time; Double Standard keeps two planted on the same turn.
  const others = bannersOf(actor).filter(r => r !== region);
  const pair = has(actor, "double-standard") && (others.length === 1) && flag.turn
    && (bannerFlag(others[0]).turn === flag.turn) && !bannerFlag(others[0]).paired;
  if ( pair ) {
    await others[0].setFlag(MODULE_ID, "banner.paired", true);
    await region.setFlag(MODULE_ID, "banner.paired", true);
  } else {
    for ( const other of others ) await other.delete();
  }

  if ( flag.mode !== "aura" ) return;
  const effectUuid = `${flag.item}.ActiveEffect.${flag.effect}`;
  const [behavior] = await region.createEmbeddedDocuments("RegionBehavior", [{
    name: flag.kind === "mercy" ? "Banner of Mercy" : region.name,
    type: "dnd5e.applyActiveEffect",
    system: { effects: [effectUuid], dispositions: [flag.disposition] }
  }]);

  // Allies already standing in range when the banner is planted.
  await new Promise(r => setTimeout(r, 750));
  if ( !behavior || !region.parent?.regions.has(region.id) ) return;
  const item = fromUuidSync(flag.item);
  const effect = item?.effects.get(flag.effect);
  if ( !effect ) return;
  for ( const token of region.parent.tokens ) {
    const target = token.actor;
    if ( !target || (token.disposition !== flag.disposition) || !inRegion(region, token) ) continue;
    if ( target.effects.some(e => e.origin === behavior.uuid) ) continue;
    const data = effect.toObject();
    delete data._id;
    Object.assign(data, { transfer: false, disabled: false });
    data.system.origin = { behavior: behavior.uuid, item: flag.item };
    data.system.changes = await ActiveEffect.implementation.forApplication(data.system.changes, item, target);
    await target.createEmbeddedDocuments("ActiveEffect", [data]);
  }
}

/** Ending a banner: remove everything it applied, and empty Lucky Colors. */
Hooks.on("deleteRegion", (region) => {
  if ( !isGM() || !bannerFlag(region) ) return;
  enqueue(() => onBannerDeleted(region));
});

async function onBannerDeleted(region) {
  const flag = bannerFlag(region);
  for ( const token of region.parent?.tokens ?? [] ) {
    const actor = token.actor;
    if ( !actor ) continue;
    const ids = actor.effects.filter(e => (e.origin?.startsWith?.(region.uuid))
      || (e.flags?.[MODULE_ID]?.region === region.uuid)).map(e => e.id);
    if ( ids.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", ids);
  }
  const actor = fromUuidSync(flag.actor);
  if ( (flag.kind === "lucky") && actor && !bannersOf(actor).some(r => bannerFlag(r).kind === "lucky") ) {
    const item = fromUuidSync(flag.item);
    if ( item ) await item.update({ "system.uses.spent": item.system.uses.max ?? 99 });
  }
}

async function endBanners(actor, test, reason) {
  const regions = bannersOf(actor).filter(r => test(bannerFlag(r)));
  if ( !regions.length ) return;
  for ( const region of regions ) await region.delete();
  await chat(actor, `<strong>War Banner</strong> ends (${reason}).`);
}

/** Incapacitated vanguard. */
function checkIncapacitated(actor) {
  if ( !actor || !isGM() || isConscious(actor) || has(actor, "flag-bearer") ) return;
  if ( !bannersOf(actor).length ) return;
  enqueue(() => endBanners(actor, () => true, `${actor.name} is incapacitated`));
}
Hooks.on("updateActor", actor => checkIncapacitated(actor));
Hooks.on("createActiveEffect", effect => checkIncapacitated(effect.parent instanceof Actor ? effect.parent : null));

/** More than 120 feet away. */
Hooks.on("updateToken", (token, changed) => {
  if ( !isGM() || (!("x" in changed) && !("y" in changed)) ) return;
  const actor = token.actor;
  if ( !actor ) return;
  const regions = bannersOf(actor).filter(r => r.parent === token.parent);
  if ( !regions.length ) return;
  setTimeout(() => enqueue(async () => {
    const far = regions.filter(r => {
      const center = regionCenter(r);
      const d = center ? pointDistance(token.parent, tokenCenter(token), center) : null;
      return (d !== null) && (d > 120);
    });
    if ( far.length ) await endBanners(actor, f => far.some(r => bannerFlag(r) === f), "more than 120 feet away");
  }), 500);
});

/** Banner of Mercy at 0 hit points. */
Hooks.on("updateItem", (item, changed) => {
  if ( !isGM() || (item.system.identifier !== "war-banner") ) return;
  if ( !foundry.utils.hasProperty(changed, `system.activities.${MERCY_ABSORB}.uses.spent`) ) return;
  const absorb = item.system.activities.get(MERCY_ABSORB);
  const max = absorb?.uses?.max ?? 0;
  if ( !max || ((absorb.uses.spent ?? 0) < max) ) return;
  const actor = item.actor;
  enqueue(() => endBanners(actor, f => f.kind === "mercy", "the Banner of Mercy is destroyed"));
});

/** Combat ends. */
Hooks.on("deleteCombat", (combat) => {
  if ( !isGM() ) return;
  enqueue(async () => {
    for ( const scene of game.scenes ) {
      const regions = scene.regions.filter(r => bannerFlag(r)?.combat === combat.id);
      for ( const region of regions ) await region.delete();
    }
  });
});

/* -------------------------------------------- */
/*  Turns                                       */
/* -------------------------------------------- */

Hooks.on("updateCombat", (combat, changed) => {
  if ( !isGM() || !combat.started || (!("turn" in changed) && !("round" in changed)) ) return;
  if ( !game.settings.get(MODULE_ID, "turnAutomation") ) return;
  const prev = combat.previous;
  const ended = prev?.combatantId ? combat.combatants.get(prev.combatantId) : null;
  const started = combat.combatant;
  const moved = (prev?.round !== combat.round) || (prev?.turn !== combat.turn);
  enqueue(async () => {
    if ( ended && moved ) await onTurnEnd(combat, ended);
    if ( started ) await onTurnStart(combat, started);
  });
});

/** Vanguards on a scene with a given feature. */
function vanguardTokens(scene, identifier) {
  return scene.tokens.filter(t => t.actor && has(t.actor, identifier));
}

async function bornLeader(kind, combat, combatant) {
  const token = combatant.token;
  const ally = combatant.actor;
  if ( !token || !ally ) return;
  const { base, valiant } = LEADER[kind];
  for ( const vt of vanguardTokens(token.parent, base[0]) ) {
    const vanguard = vt.actor;
    if ( (vanguard === ally) || !isConscious(vanguard) || (vt.disposition !== token.disposition) ) continue;
    const d = tokenDistance(vt, token);
    if ( (d === null) || (d > 5) ) continue;
    const [identifier, effectId] = has(vanguard, valiant[0]) ? valiant : base;
    const source = `${kind}:${vanguard.uuid}`;
    await removeCopies(ally, f => f.source === source);
    await applyCopy(itemBy(vanguard, identifier), effectId, ally, { source });
  }
}

async function onTurnStart(combat, combatant) {
  const token = combatant.token;
  const actor = combatant.actor;
  if ( !token || !actor ) return;

  // Born Leader: Authority.
  await bornLeader("authority", combat, combatant);

  // Banners that act when a creature starts its turn in range.
  for ( const region of token.parent.regions ) {
    const flag = bannerFlag(region);
    if ( (flag?.mode !== "turnStart") || (token.disposition !== flag.disposition) || !inRegion(region, token) ) continue;
    const item = fromUuidSync(flag.item);
    if ( !item ) continue;
    await removeCopies(actor, f => f.region === region.uuid);
    if ( flag.kind === "stirring" ) {
      await applyCopy(item, flag.effect, actor, { region: region.uuid });
    } else if ( flag.kind === "coordination" ) {
      const others = token.parent.tokens.filter(t => (t !== token) && t.actor && (t.disposition === flag.disposition)
        && inRegion(region, t)).length;
      const bonus = Math.min(others, item.actor?.system.attributes?.prof ?? 0);
      if ( bonus > 0 ) await applyCopy(item, flag.effect, actor, { region: region.uuid }, {
        name: `Banner of Coordination (+${bonus})`,
        duration: { value: null, units: "rounds", expiry: "targetStart" },
        system: { changes: [{ key: "system.rolls.attack.bonus", value: String(bonus), type: "add", phase: "initial",
          priority: null }] }
      });
    }
  }

  // The vanguard's own turn.
  for ( const region of bannersOf(actor) ) {
    const flag = bannerFlag(region);
    if ( (flag.combat === combat.id) && Number.isFinite(flag.round) && (combat.round >= flag.round + 10) ) {
      await endBanners(actor, f => f === flag, "1 minute has passed");
    }
  }
  if ( bannersOf(actor).some(r => bannerFlag(r).kind === "surgeon") ) {
    const prof = actor.system.attributes?.prof ?? 0;
    await chat(actor, `<strong>Surgeon's Standard:</strong> target up to ${prof} creatures in range and use `
      + "<em>Surgeon's Standard: Start of Turn</em>.", { whisperOwners: true });
  }
  if ( has(actor, "battlefield-vigor") ) {
    const hp = actor.system.attributes.hp;
    if ( (hp.value > 0) && (hp.value < (hp.max / 2)) ) {
      const amount = Math.max(2, (actor.system.attributes.prof ?? 0) + (actor.system.abilities.con?.mod ?? 0));
      const value = Math.min(hp.max, hp.value + amount);
      await actor.update({ "system.attributes.hp.value": value });
      await chat(actor, `<strong>Battlefield Vigor:</strong> ${actor.name} regains ${value - hp.value} hit points.`);
    }
  }
}

async function onTurnEnd(combat, combatant) {
  // Authority lasts until the end of the ally's turn.
  const actor = combatant.actor;
  if ( actor ) await removeCopies(actor, f => f.source?.startsWith("authority:"));
  await bornLeader("community", combat, combatant);
}

/* -------------------------------------------- */
/*  Rolls                                       */
/* -------------------------------------------- */

Hooks.on("dnd5e.rollInitiative", (actor) => {
  if ( !actor?.isOwner || !has(actor, "battlefield-resolve") ) return;
  const pool = itemBy(actor, "stratagems");
  const { spent=0, max=0 } = pool?.system.uses ?? {};
  if ( !max || (spent < max) ) return;
  const cha = actor.system.abilities.cha?.mod ?? 0;
  regainStratagems(actor, Math.max(1, Math.floor(cha / 2)), "Battlefield Resolve");
});

Hooks.on("createChatMessage", (message) => {
  if ( !isGM() || !["attack", "save", "damage"].includes(message.type) ) return;
  enqueue(() => onRollMessage(message));
});

function naturalRoll(roll) {
  return roll?.d20?.total ?? roll?.dice?.[0]?.total ?? null;
}

async function onRollMessage(message) {
  const actor = message.getAssociatedActor?.();
  if ( !actor ) return;
  const roll = message.rolls?.[0];

  // Inspiring Leadership and Comrade in Arms: the first attack only.
  if ( message.type === "attack" ) {
    const del = [];
    for ( const effect of actor.effects ) {
      const use = effect.flags?.[MODULE_ID]?.firstAttack;
      if ( !use ) continue;
      if ( use === "delete" || effect.flags[MODULE_ID].attacked ) del.push(effect.id);
      else if ( use === "keepDamage" ) {
        const changes = effect.toObject().system.changes.filter(c => c.key !== "system.rolls.attack.mode");
        await effect.update({ "system.changes": changes, [`flags.${MODULE_ID}.attacked`]: true });
      }
    }
    if ( del.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", del);
  } else if ( message.type === "damage" ) {
    const del = actor.effects.filter(e => e.flags?.[MODULE_ID]?.attacked).map(e => e.id);
    if ( del.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", del);
    return;
  }

  // Battlefield Resolve: a natural 20 on an attack roll or save.
  if ( has(actor, "battlefield-resolve") && (naturalRoll(roll) === 20) ) {
    await regainStratagems(actor, 1, "Battlefield Resolve");
  }

  // Lucky Colors: a miss or a failed save in range.
  let failed = false;
  if ( message.type === "attack" ) {
    failed = (message.system.evaluatedTargets ?? []).some(t => (t.ac !== null) && t.isMiss);
  } else if ( message.type === "save" ) {
    failed = !!roll?.isFailure;
  }
  if ( failed ) await luckyColors(message, actor);
}

async function luckyColors(message, actor) {
  const token = message.getAssociatedToken?.() ?? activeTokens(actor)[0];
  if ( !token ) return;
  const combat = game.combat;
  const key = turnKey(combat?.started ? combat : null);
  for ( const region of token.parent.regions ) {
    const flag = bannerFlag(region);
    if ( (flag?.kind !== "lucky") || (token.disposition !== flag.disposition) || !inRegion(region, token) ) continue;
    const seen = flag.luck?.key === key ? (flag.luck.ids ?? []) : [];
    if ( key && seen.includes(actor.uuid) ) continue;
    const item = fromUuidSync(flag.item);
    const spent = item?.system.uses?.spent ?? 0;
    if ( !item || (spent <= 0) ) continue;
    await item.update({ "system.uses.spent": spent - 1 });
    if ( key ) await region.setFlag(MODULE_ID, "banner.luck", { key, ids: [...seen, actor.uuid] });
    const points = (item.system.uses.max ?? 0) - (spent - 1);
    await chat(item.actor ?? actor, `<strong>Lucky Colors</strong> gains 1 luck point from ${token.name} `
      + `(${points} total).`);
  }
}

/* -------------------------------------------- */
/*  Migration of existing characters (GM)        */
/* -------------------------------------------- */

/**
 * Characters built with 1.2.0 or earlier keep their old copies of the features. Bring the parts the automation
 * depends on up to date: banner placement on the Plant activities, and the first-attack flags.
 */
const PLANT_ITEMS = {
  "war-banner": ["cd031e87450ec1b1", "fb182a803427fc59"],
  "lucky-colors": ["6f60ada1763fb055"],
  "war-banner-surgeons-standard": ["ec24f863988a6cb9"],
  "war-banner-stirring-sign": ["214a6c89b03ea61f"],
  "war-banner-banner-of-coordination": ["9b9da020917b1a15"]
};
const FIRST_ATTACK = {
  "inspiring-leadership": { c4908cd6f36db111: "delete" },
  "comrade-in-arms": { d2a93503df7c6e8f: "keepDamage", cc212126a0ddbb34: "delete" }
};
const TEMPLATE = { count: "1", contiguous: false, stationary: true, type: "circle", size: "15", units: "ft" };

Hooks.once("ready", async () => {
  if ( !isGM() ) return;
  let migrated = 0;
  for ( const actor of game.actors ) {
    for ( const item of actor.items ) {
      const id = item.system.identifier;
      const plants = PLANT_ITEMS[id];
      if ( plants ) {
        const update = {};
        for ( const aid of plants ) {
          const activity = item.system.activities?.get(aid);
          if ( !activity || activity.target?.template?.type ) continue;
          update[`system.activities.${aid}.target.template`] = TEMPLATE;
          update[`system.activities.${aid}.target.prompt`] = true;
        }
        if ( !foundry.utils.isEmpty(update) ) { await item.update(update); migrated++; }
      }
      const flags = FIRST_ATTACK[id];
      if ( flags ) {
        const updates = Object.entries(flags)
          .filter(([eid]) => item.effects.get(eid) && !item.effects.get(eid).getFlag(MODULE_ID, "firstAttack"))
          .map(([eid, value]) => ({ _id: eid, [`flags.${MODULE_ID}.firstAttack`]: value }));
        if ( updates.length ) { await item.updateEmbeddedDocuments("ActiveEffect", updates); migrated++; }
      }
    }
  }
  if ( migrated ) ui.notifications.info(`Tales of the Valiant: Vanguard updated ${migrated} feature`
    + `${migrated === 1 ? "" : "s"} on existing characters for 1.3.0.`);
});
