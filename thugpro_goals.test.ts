// NOT ORIGINAL - tests of thugpro_goals.ts thugproCallees (TP-80): the THUGPRO scripts and values a brought THUGPRO
// script calls, closed over, as THUGPRO has them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { checksum } from "thug2-level-converter-core/level_port/qb.ts";
import type * as scriptPort from "thug2-level-converter-core/level_port/script_port.ts";
import { type CalleeInputs, type ThugproScripts, thugproCallees } from "./thugpro_goals.ts";

// A compiled script: `script <name>` then one statement per call (a name and the end of the line), `endscript`.
function script(name: string, ...calls: string[]): Buffer {
    const word = (t: string) => {
        const b = Buffer.alloc(4);
        b.writeUInt32LE(checksum(t));
        return b;
    };
    const parts = [Buffer.from([0x23, 0x16]), word(name), Buffer.from([0x01])];
    for (const c of calls) parts.push(Buffer.from([0x16]), word(c), Buffer.from([0x01]));
    parts.push(Buffer.from([0x24]));
    return Buffer.concat(parts);
}

function inputs(theirs: Buffer[], values: [string, number][], over: Partial<CalleeInputs> = {}): CalleeInputs {
    const names = new Map<number, string>();
    const scripts = new Map<number, { code: Buffer; file: string }>();
    for (const code of theirs) scripts.set(code.readUInt32LE(2), { code, file: "qb\\game\\x.qb" });
    const globals = new Map(values.map(([k, v]) => [checksum(k), { value: v, file: "qb\\game\\x.qb" }]));
    const thugpro = { global: { scripts, globals, names }, levelNames: new Map() } as unknown as ThugproScripts;
    const thug2 = {
        cfuncs: new Set([checksum("Wait")]),
        members: new Set<number>(),
        scripts: new Set([checksum("Thug2Own")]),
        globals: new Map(),
        bodies: new Map(),
        globalBodies: new Map(),
        startUpDefines(this: { scripts: Set<number>; start: Set<number> }, v: number) {
            return this.scripts.has(v) || this.start.has(v);
        },
        // (what the overlay's start-up files define)
        start: new Set([checksum("OverlayValue")]),
    } as unknown as scriptPort.Thug2;
    return { thugpro, key: null, thug2, ours: { scripts: new Set(), nodes: null }, ...over };
}

test("a brought script's THUGPRO callees come with it, closed over; THUG2's, the overlay's start-up files' and the scope's stay", () => {
    const brought = new Map([
        [checksum("Brought"), script("Brought", "TpA", "Thug2Own", "Ours", "Wait", "TpValue", "OverlayValue")],
    ]);
    const c = thugproCallees(
        inputs(
            [script("TpA", "TpB"), script("TpB", "Wait"), script("Ours")],
            [
                ["TpValue", 3],
                ["OverlayValue", 4],
            ],
            {
                brought,
                ours: { scripts: new Set([checksum("Ours")]), nodes: null },
            },
        ),
    )!;
    assert.deepEqual([...c.scripts.keys()].sort(), [checksum("TpA"), checksum("TpB")].sort());
    assert.deepEqual([...c.globals.keys()], [checksum("TpValue")]);
    assert.equal(c.unknown.size, 0);
});

test("a call THUGPRO defines nowhere is reported, not brought", () => {
    const brought = new Map([[checksum("Brought"), script("Brought", "DllCommand")]]);
    const c = thugproCallees(inputs([], [], { brought }))!;
    assert.equal(c.scripts.size, 0);
    assert.deepEqual([...c.unknown.keys()], [checksum("DllCommand")]);
});

test("a call THUGPRO defines nowhere that the source game defines is the source's (round TPCALLEES 2)", () => {
    const brought = new Map([[checksum("Brought"), script("Brought", "SourceOwn")]]);
    const sourceDefines = (v: number): "script" | "global" | null =>
        v === checksum("SourceOwn") ? "script" : v === checksum("SourceValue") ? "global" : null;
    // (whether the scope has it yet or not: the converter brings the source's translation)
    for (const ours of [new Set<number>(), new Set([checksum("SourceOwn")])]) {
        const c = thugproCallees(inputs([], [], { brought, sourceDefines, ours: { scripts: ours, nodes: null } }))!;
        assert.equal(c.scripts.size, 0);
        assert.equal(c.unknown.size, 0);
        assert.deepEqual([...c.fromSource.keys()], [checksum("SourceOwn")]);
    }
    // (a global of the source's the scripts use)
    const usesValue = new Map([[checksum("Brought"), script("Brought", "SourceValue")]]);
    const g = thugproCallees(inputs([], [], { brought: usesValue, sourceDefines }))!;
    assert.deepEqual([...g.fromSource.keys()], [checksum("SourceValue")]);
    // (THUGPRO's own of the name wins: TP-80 as before)
    const c = thugproCallees(inputs([script("SourceOwn")], [], { brought, sourceDefines }))!;
    assert.deepEqual([...c.scripts.keys()], [checksum("SourceOwn")]);
    assert.equal(c.fromSource.size, 0);
});

test("a callee calling a command of THUGPRO's DLL is left out", () => {
    const brought = new Map([[checksum("Brought"), script("Brought", "TpA")]]);
    const c = thugproCallees(
        inputs([script("TpA", "DllCommand")], [], { brought, engineOnly: new Set([checksum("DllCommand")]) }),
    )!;
    assert.equal(c.scripts.size, 0);
    assert.equal(c.leftOut.length, 1);
});
