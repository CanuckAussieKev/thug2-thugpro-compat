// NOT ORIGINAL - TP-38's rule for two-sided faces (round RAILFACES): a removed face whose reverse twin stays is not
// removed; whole removals, duplicates, trigger faces and one-sided faces are.

import assert from "node:assert/strict";
import { test } from "node:test";
import type * as thug2Col from "thug2-level-converter-core/level_port/thug2_col.ts";
import { applyColEdits, backFacesKept } from "./hand_edits.ts";

const verts = [
    [0, 0, 0],
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
];

function object(faces: thug2Col.Face[]): thug2Col.ColObject {
    const o: thug2Col.ColObject = {
        checksum: 0x1234,
        flags: 0,
        smallFaces: 1,
        fixedVerts: 0,
        bbox: [0, 0, 0, 1, 1, 1, 1, 1],
        verts: verts.map((v) => [...v]),
        intensities: Buffer.alloc(verts.length, 128),
        faces,
        reach: Buffer.alloc(0),
        bsp: { kind: "leaf", faces: [], low: 3 },
    };
    return o;
}

test("backFacesKept: one side of a pair, not a duplicate, a trigger or a one-sided face", () => {
    // 0 and 1 a two-sided pair; 2 a copy of 0; 3 a one-sided face; 4 a trigger face and its reverse (5)
    const o = object([
        [0x1100, 0, 0, 1, 2],
        [0x1100, 0, 0, 2, 1],
        [0x1100, 0, 1, 2, 0],
        [0x1100, 0, 0, 1, 3],
        [0x0040, 0, 0, 2, 3],
        [0x0040, 0, 0, 3, 2],
    ]);
    assert.deepEqual([...backFacesKept(o, new Set([1]))], [1]); // 0 stays: the back goes - kept
    assert.deepEqual([...backFacesKept(o, new Set([2]))], []); // a copy of 0 (0 stays): a duplicate
    assert.deepEqual([...backFacesKept(o, new Set([0, 1, 2]))], []); // both of the pair (and its copy): whole
    assert.deepEqual([...backFacesKept(o, new Set([3]))], []); // no twin
    assert.deepEqual([...backFacesKept(o, new Set([4]))], []); // a trigger face (a kill zone): THUGPRO's
});

test("applyColEdits keeps the backs and counts them", () => {
    const o = object([
        [0x1100, 0, 0, 1, 2],
        [0x1100, 0, 0, 2, 1],
        [0x1100, 0, 0, 1, 3],
    ]);
    const [col, lines] = applyColEdits(
        { objects: [o] },
        { collision_removed: { "#00001234": { faces: 3, remove: [1, 2] } } },
        "X",
    );
    assert.equal(col.objects[0]!.faces.length, 2);
    assert.match(lines.join("\n"), /1 faces kept: the backs of two-sided faces/);
});
