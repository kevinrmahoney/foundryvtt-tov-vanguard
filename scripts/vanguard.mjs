/**
 * Tales of the Valiant: Vanguard — helper script.
 *
 * Plain dnd5e can't point one item's activity at another item's uses until both are on an actor,
 * so this script does two small jobs:
 *   1. Links each stratagem (and each extra banner option) to the character's shared pool item,
 *      so using a stratagem spends a Stratagems use and planting a banner spends a War Banner use.
 *   2. Runs simple follow-up actions after certain activities (regaining Stratagems uses,
 *      refilling the Banner of Mercy's hit points and resetting Lucky Colors' luck points when a new
 *      banner is planted).
 */

const MODULE_ID = "tov-vanguard";

Hooks.once("init", () => {
  const subtypes = CONFIG.DND5E?.featureTypes?.class?.subtypes;
  if ( subtypes ) {
    subtypes.stratagem ??= "Stratagem";
    subtypes.warBanner ??= "War Banner";
  }
});

/* -------------------------------------------- */
/*  Pool linking                                */
/* -------------------------------------------- */

/**
 * Build the update that points an item's item-use consumption at its pool.
 * Targets that are blank (or that point at an item no longer on the actor) are relinked. If the item lists
 * `linkActivities`, only those activities are linked; the rest keep spending the item's own uses.
 * @param {Item} item
 * @param {Item} pool
 * @returns {object|null}
 */
function buildLinkUpdate(item, pool) {
  const update = {};
  const only = item.getFlag(MODULE_ID, "linkActivities");
  for ( const activity of item.system.activities ?? [] ) {
    if ( only && !only.includes(activity.id) ) continue;
    const targets = activity.toObject().consumption?.targets ?? [];
    let changed = false;
    for ( const target of targets ) {
      if ( target.type !== "itemUses" ) continue;
      if ( target.target && item.actor.items.has(target.target) ) continue;
      target.target = pool.id;
      changed = true;
    }
    if ( changed ) update[`system.activities.${activity.id}.consumption.targets`] = targets;
  }
  return foundry.utils.isEmpty(update) ? null : update;
}

/**
 * Link every pooled item on an actor to its pool.
 * @param {Actor} actor
 */
async function linkActor(actor) {
  if ( !actor?.isOwner ) return;
  const updates = [];
  for ( const item of actor.items ) {
    const poolId = item.getFlag(MODULE_ID, "pool");
    if ( !poolId ) continue;
    const pool = actor.items.find(i => i.system.identifier === poolId);
    if ( !pool ) continue;
    const update = buildLinkUpdate(item, pool);
    if ( update ) updates.push({ _id: item.id, ...update });
  }
  if ( updates.length ) await actor.updateEmbeddedDocuments("Item", updates);
}

Hooks.on("createItem", (item, options, userId) => {
  if ( userId !== game.user.id ) return;
  if ( item.parent?.documentName !== "Actor" ) return;
  const isPooled = item.getFlag(MODULE_ID, "pool");
  const isPool = ["stratagems", "war-banner"].includes(item.system.identifier);
  if ( isPooled || isPool ) {
    // Let the rest of a batch creation (e.g. a level-up) finish before linking.
    setTimeout(() => linkActor(item.parent), 250);
  }
});

Hooks.once("ready", () => {
  for ( const actor of game.actors ) {
    if ( actor.isOwner && actor.items.some(i => i.getFlag(MODULE_ID, "pool")) ) linkActor(actor);
  }
});

/* -------------------------------------------- */
/*  Follow-up actions                           */
/* -------------------------------------------- */

Hooks.on("dnd5e.postUseActivity", (activity, usageConfig, results) => {
  const item = activity.item;
  const actions = item?.getFlag(MODULE_ID, "actions")?.[activity.id];
  if ( !actions?.length || !item.actor?.isOwner ) return;
  for ( const action of actions ) runAction(item, activity, action);
});

/**
 * @param {Item} item
 * @param {Activity} activity
 * @param {object} action
 */
async function runAction(item, activity, action) {
  const actor = item.actor;
  switch ( action.type ) {
    case "regain": {
      const pool = actor.items.find(i => i.system.identifier === action.pool);
      if ( !pool ) return ui.notifications.warn(`${item.name}: no "${action.pool}" feature found on ${actor.name}.`);
      const data = activity.getRollData();
      const amount = Math.max(0, Math.floor(Roll.safeEval(Roll.replaceFormulaData(action.formula, data))));
      const spent = pool.system.uses.spent ?? 0;
      const regained = Math.min(spent, amount);
      await pool.update({ "system.uses.spent": spent - regained });
      ui.notifications.info(`${actor.name} regains ${regained} use${regained === 1 ? "" : "s"} of ${pool.name}.`);
      break;
    }
    case "setUses": {
      const data = activity.getRollData();
      const value = Math.max(0, Math.floor(Roll.safeEval(Roll.replaceFormulaData(action.formula, data))));
      const max = item.system.uses.max ?? 0;
      await item.update({ "system.uses.spent": Math.max(0, max - Math.min(value, max)) });
      break;
    }
    case "refill": {
      const target = item.system.activities.get(action.activity);
      if ( target ) await item.update({ [`system.activities.${target.id}.uses.spent`]: 0 });
      break;
    }
  }
}
