// NOT ORIGINAL (round BATCH10) - edit_effects.ts: THUGPRO's node edits judged by what they change.

import assert from "node:assert/strict";
import { test } from "node:test";
import { checksum, Name, Struct } from "thug2-level-converter-core/level_port/qb.ts";
import { flagEditApplies, type NodeFacts, nodeOnlyFacts, physicalNode } from "./edit_effects.ts";
import { applyNodeEdits } from "./hand_edits.ts";

const names = new Map<number, string>();
const nm = (text: string): Name => {
    names.set(checksum(text), text);
    return new Name(checksum(text));
};
const node = (name: string, cls: string, extra: [string, string][] = [], flags: string[] = []): Struct =>
    new Struct([
        [nm("Name"), nm(name)],
        [nm("Class"), nm(cls)],
        ...extra.map(([k, v]): [Name, Name] => [nm(k), nm(v)]),
        ...flags.map((f): [null, Name] => [null, nm(f)]),
    ]);
const facts: NodeFacts = {
    collides: (n) => n === checksum("Wall"),
    nonPhysicalScript: (s) => s === checksum("hide_particles"),
};

test("physicalNode: rails, restarts, peds, collision and doing scripts are physical; particles, lights, hiding scripts not", () => {
    assert.ok(physicalNode(node("Rail", "RailNode"), names, facts));
    assert.ok(physicalNode(node("Spot", "Restart"), names, facts));
    assert.ok(physicalNode(node("Guy", "Pedestrian"), names, facts));
    assert.ok(physicalNode(node("Wall", "LevelGeometry"), names, facts));
    assert.ok(physicalNode(node("Press", "GameObject", [["TriggerScript", "press_moves"]]), names, facts));
    assert.ok(!physicalNode(node("Steam", "ParticleObject"), names, facts));
    assert.ok(!physicalNode(node("Sign", "LevelGeometry"), names, facts)); // (drawn only: no collision faces)
    assert.ok(!physicalNode(node("ParticlesOff", "GameObject", [["TriggerScript", "hide_particles"]]), names, facts));
    assert.ok(flagEditApplies("AbsentInNetGames", node("Steam", "ParticleObject"), names, facts));
    assert.ok(!flagEditApplies("CreatedAtStart", node("Steam", "ParticleObject"), names, facts));
});

test("applyNodeEdits: non-physical edits left out, the original kept; physical ones applied", () => {
    const array = [
        node("Light01", "LevelLight", [], ["CreatedAtStart"]),
        node("Door", "LevelObject", [], ["CreatedAtStart"]),
        node("Rail01", "RailNode"),
        node("Glow", "LevelGeometry", [["CollisionMode", "none"]], ["CreatedAtStart"]),
    ];
    const report = applyNodeEdits(
        array,
        names,
        {
            created_at_start: { off: ["Light01", "Door", "Glow"] },
            node_values: { Rail01: { TerrainType: "terrain_grindwire", "+TrickObject": true } },
        },
        "T",
        nodeOnlyFacts(array, names),
    );
    const flags = (i: number): string[] =>
        (array[i] as Struct).entries.flatMap(([k, v]) =>
            k === null && v instanceof Name ? [names.get(v.value)!] : [],
        );
    assert.deepEqual(flags(0), ["CreatedAtStart"]); // (a light: the original)
    assert.deepEqual(flags(1), []); // (a door: collision - THUGPRO's)
    assert.deepEqual(flags(3), ["CreatedAtStart"]); // (no collision: the original)
    assert.deepEqual(flags(2), ["TrickObject"]); // (net-only flag applied, the terrain left out)
    assert.equal((array[2] as Struct).get("TerrainType"), undefined);
    assert.ok(report.some((l) => l.includes("non-physical edits left out") && l.includes("2 created at start")));
});

test("applyNodeEdits: free skate gets the edits to restarts only (round NETSCOPE)", () => {
    const array = [
        node("Door", "LevelObject", [], ["CreatedAtStart"]),
        node("Start", "Restart", [], ["CreatedAtStart"]),
    ];
    const report = applyNodeEdits(
        array,
        names,
        {
            restartsOnly: true,
            created_at_start: { off: ["Door", "Start"] },
            node_values: { Door: { "+NoReplay": true }, Start: { Type: "UserDefined" } },
        },
        "T",
        nodeOnlyFacts(array, names),
    );
    const [door, start] = array as Struct[];
    assert.ok(door!.hasFlag("CreatedAtStart") && !door!.hasFlag("NoReplay"));
    assert.ok(!start!.hasFlag("CreatedAtStart"));
    assert.equal((start!.get("Type") as Name).value, checksum("UserDefined"));
    assert.ok(report.length > 0);
});
