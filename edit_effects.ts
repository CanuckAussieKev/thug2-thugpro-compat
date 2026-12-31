// NOT ORIGINAL (round BATCH10) - THUGPRO's node edits by what they change. The project's rule (the user, 2026-12-08 /
// 12-13): THUGPRO's edits are for network games; one that changes nothing physical - nothing a skater rides, collides
// with, is placed at or meets - keeps the source game's original in every mode. Physical edits stay as the register
// says (kill zones and restarts: THUGPRO's everywhere). Every converter applying the register's node edits judges each
// edit here, by what it changes:
//   - a terrain (TerrainType: a rail's or face's grind sound and sparks) is never physical;
//   - a flag that acts only in a network game (NET_ONLY_FLAGS: AbsentInNetGames, NetEnabled, Permanent, TrickObject -
//     Graffiti's) never shows outside one: applied as the register says;
//   - CreatedAtStart, a move, a rename, a removal or an added node is physical when the node is (physicalNode): a rail,
//     restart, ped, vehicle, bouncy object, climbing node or path point (SOLID_CLASSES); geometry or a model with
//     collision faces (the converter's `collides`); or a node whose TriggerScript - run when it is made - does more than
//     show, hide or sound things (core's script_effects.nonPhysicalScripts).
// (round NETSCOPE) This judges a network game's level. Outside network games none of THUGPRO's node edits are applied but
// those to restarts (profile.ts "free-skate", restartNode).
// Before this rule THPS3's Skater Island drew its six cannon flashes all the time: TP-14 took CreatedAtStart off
// SI_ParticlesOff (THUGPRO has its own particles), whose script hides THPS3's particle systems at the start.

import type { QbValue } from "thug2-level-converter-core/level_port/qb.ts";
import { checksum, Name, Struct } from "thug2-level-converter-core/level_port/qb.ts";

// Flags that act only in a network game (TrickObject: Graffiti's tagged objects - a network / split-screen game).
export const NET_ONLY_FLAGS: ReadonlySet<string> = new Set([
    "absentinnetgames",
    "netenabled",
    "permanent",
    "trickobject",
]);

// Classes a skater rides, is placed at or meets, whatever else the node has.
export const SOLID_CLASSES: ReadonlySet<string> = new Set([
    "railnode",
    "restart",
    "pedestrian",
    "vehicle",
    "bouncyobject",
    "climbingnode",
    "waypoint",
]);

// Classes that are never physical: particle systems and lights.
export const VISUAL_CLASSES: ReadonlySet<string> = new Set(["particleobject", "levellight", "light"]);

// What the converter knows of a node: whether its geometry or model has collision faces, and whether a script changes
// only what is seen and heard. Both by checksum.
export interface NodeFacts {
    collides(node: number): boolean;
    nonPhysicalScript(script: number): boolean;
}

// The facts from the node alone (a converter that knows no more): geometry collides unless its CollisionMode is none;
// every TriggerScript is physical.
export function nodeOnlyFacts(array: readonly QbValue[], names: ReadonlyMap<number, string>): NodeFacts {
    const noCollision = new Set<number>();
    for (const n of array) {
        if (!(n instanceof Struct)) continue;
        const name = n.get("Name");
        const mode = n.get("CollisionMode");
        if (name instanceof Name && mode instanceof Name && names.get(mode.value)?.toLowerCase() === "none")
            noCollision.add(name.value);
    }
    return { collides: (node) => !noCollision.has(node), nonPhysicalScript: () => false };
}

const classOf = (node: Struct, names: ReadonlyMap<number, string>): string => {
    const value = node.get("Class");
    return (value instanceof Name ? (names.get(value.value) ?? "") : "").toLowerCase();
};

// Whether a node is a restart - the only nodes THUGPRO's edits reach outside network games (profile.ts restartsOnly).
const RESTART = checksum("Restart");
export function restartNode(node: Struct): boolean {
    const cls = node.get("Class");
    return cls instanceof Name && cls.value === RESTART;
}

// Whether an edit to `node` (CreatedAtStart, its place, its name, taking it out or adding it) changes anything physical.
export function physicalNode(node: Struct, names: ReadonlyMap<number, string>, facts: NodeFacts): boolean {
    const cls = classOf(node, names);
    if (SOLID_CLASSES.has(cls)) return true;
    const script = node.get("TriggerScript");
    if (script instanceof Name && !facts.nonPhysicalScript(script.value)) return true;
    if (VISUAL_CLASSES.has(cls)) return false;
    const name = node.get("Name");
    return name instanceof Name && facts.collides(name.value);
}

// Whether a flag edit (`flag`, any case) on `node` is applied: net-only flags always, CreatedAtStart (and any other) when
// the node is physical.
export function flagEditApplies(
    flag: string,
    node: Struct,
    names: ReadonlyMap<number, string>,
    facts: NodeFacts,
): boolean {
    return NET_ONLY_FLAGS.has(flag.toLowerCase()) || physicalNode(node, names, facts);
}

// The register's edits a converter left out by this rule, counted by kind, as a report line.
export class LeftOut {
    readonly counts = new Map<string, number>();
    add(kind: string, n = 1): void {
        if (n) this.counts.set(kind, (this.counts.get(kind) ?? 0) + n);
    }
    get total(): number {
        let n = 0;
        for (const v of this.counts.values()) n += v;
        return n;
    }
    line(): string {
        return this.total
            ? `THUGPRO's non-physical edits left out (the original kept): ${[...this.counts].map(([k, v]) => `${v} ${k}`).join(", ")}`
            : "";
    }
}
