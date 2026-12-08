// NOT ORIGINAL - tests of thugpro_kills.ts (TP-76): our kills made THUGPRO's.
import assert from "node:assert/strict";
import { test } from "node:test";
import { checksum, Name, Struct } from "thug2-level-converter-core/level_port/qb.ts";
import { applyKills, type Carried, carriedText, leaveOut, scriptBlocks, type ThugproKills } from "./thugpro_kills.ts";

const n = (t: string) => new Name(checksum(t));
function restart(name: string): Struct {
    return new Struct([
        [n("Name"), n(name)],
        [n("Class"), n("Restart")],
    ]);
}
function zone(name: string, script: string): Struct {
    return new Struct([
        [n("Name"), n(name)],
        [n("Class"), n("LevelGeometry")],
        [n("TriggerScript"), n(script)],
    ]);
}
function theirs(
    kills: [string, { how: "normal" | "water" | "pungee" | "instant"; restart: string | null; bail: boolean } | null][],
    linked: [string, string | null][] = [],
    work: [string, string][] = [],
): ThugproKills {
    const names = new Map<number, string>();
    for (const t of ["R_A", "R_B", "AScript", "BScript", "CScript", "DScript"]) names.set(checksum(t), t);
    return {
        kills: new Map(
            kills.map(([s, k]) => [
                checksum(s),
                k === null
                    ? null
                    : { how: k.how, restart: k.restart === null ? null : checksum(k.restart), bail: k.bail },
            ]),
        ),
        linked: new Map(linked.map(([s, r]) => [checksum(s), r === null ? null : checksum(r)])),
        restarts: new Set(),
        work: new Map(work.map(([s, c]) => [checksum(s), checksum(c)])),
        names,
    } as unknown as ThugproKills;
}

test("TP-76: THUGPRO's kill kind, restart and Bail; our messages kept", () => {
    const names = new Map<number, string>([
        [checksum("R_A"), "R_A"],
        [checksum("R_B"), "R_B"],
    ]);
    const nodes = [
        restart("R_A"),
        restart("R_B"),
        zone("A", "AScript"),
        zone("B", "BScript"),
        zone("C", "CScript"),
        zone("D", "DScript"),
    ];
    const ours = new Map([
        [checksum("AScript"), 'SK3_KillSkater nodename=R_A message1="Watch Out!" r=255'],
        [checksum("BScript"), "SK3_KillSkater nodename=R_A"],
        [checksum("CScript"), "SK3_KillSkater nodename=R_B"],
    ]);
    const tp = theirs(
        [
            ["AScript", { how: "water", restart: "R_B", bail: false }],
            ["BScript", null], // (THUGPRO's script kills nobody)
            ["CScript", { how: "normal", restart: null, bail: true }], // (KillSkater's own choice: its link)
            ["DScript", { how: "normal", restart: null, bail: false }], // (no link: the skater bails in place)
        ],
        [["CScript", "R_A"]],
    );
    const { kills } = applyKills(tp, ours, nodes, names);
    assert.equal(kills.get(checksum("AScript")), 'SK3_KillSkater_Water nodename=R_B message1="Watch Out!" r=255');
    assert.equal(kills.get(checksum("BScript")), "");
    assert.equal(kills.get(checksum("CScript")), "SK3_KillSkater nodename=R_A Bail");
    assert.equal(kills.get(checksum("DScript")), "SK3_KillSkater");
});

test("TP-76 keeps ours: a restart our level hasn't, a water kill with no restart", () => {
    const names = new Map<number, string>([[checksum("R_A"), "R_A"]]);
    const nodes = [restart("R_A"), zone("A", "AScript"), zone("B", "BScript")];
    const ours = new Map([
        [checksum("AScript"), "SK3_KillSkater nodename=R_A"],
        [checksum("BScript"), "SK3_KillSkater_Water nodename=R_A"],
    ]);
    const tp = theirs([
        ["AScript", { how: "normal", restart: "R_B", bail: false }],
        ["BScript", { how: "water", restart: null, bail: false }],
    ]);
    const r = applyKills(tp, ours, nodes, names);
    assert.deepEqual([...r.kills], [...ours]);
    assert.equal(r.report.length, 3);
});

test("TP-76 leaves ours where it does what THUGPRO's does; NoMessage, DeathSound and a water kill's Bail kept (round TPRULES)", () => {
    const names = new Map<number, string>([
        [checksum("R_A"), "R_A"],
        [checksum("R_B"), "R_B"],
    ]);
    const linkedZone = new Struct([
        [n("Name"), n("C")],
        [n("Class"), n("LevelGeometry")],
        [n("Links"), [0]],
        [n("TriggerScript"), n("CScript")],
    ]);
    const nodes = [restart("R_A"), restart("R_B"), zone("A", "AScript"), zone("B", "BScript"), linkedZone];
    const ours = new Map([
        // (the same kill, its own sound and messages: left as it is)
        [checksum("AScript"), 'SK3_KillSkater_Pungee nodename=R_A Bail DeathSound=FallPungee_11 message1="Ow"'],
        // (another restart: THUGPRO's, ours NoMessage kept)
        [checksum("BScript"), "SK3_KillSkater nodename=R_A NoMessage"],
        // (KillSkater's own choice on both sides: our node links R_A)
        [checksum("CScript"), "SK3_KillSkater"],
    ]);
    const tp = theirs(
        [
            ["AScript", { how: "pungee", restart: "R_A", bail: true }],
            ["BScript", { how: "water", restart: "R_B", bail: true }],
            ["CScript", { how: "normal", restart: null, bail: false }],
        ],
        [["CScript", "R_A"]],
    );
    const { kills, changes } = applyKills(tp, ours, nodes, names);
    assert.equal(kills.get(checksum("AScript")), ours.get(checksum("AScript")));
    assert.equal(kills.get(checksum("BScript")), "SK3_KillSkater_Water nodename=R_B Bail NoMessage");
    assert.equal(kills.get(checksum("CScript")), "SK3_KillSkater");
    assert.deepEqual(
        changes.map((c) => c.script),
        ["BScript"],
    );
});

test("TP-76: a THUGPRO script with no kill that does something else becomes it - never emptied, never kept as our kill (round TPRULES)", () => {
    const names = new Map<number, string>([[checksum("R_A"), "R_A"]]);
    const nodes = [restart("R_A"), zone("A", "AScript"), zone("B", "BScript"), zone("C", "CScript")];
    const ours = new Map([
        [checksum("AScript"), "SK3_KillSkater nodename=R_A"],
        [checksum("BScript"), "SK3_KillSkater nodename=R_A"],
        [checksum("CScript"), "SK3_KillSkater nodename=R_A"],
    ]);
    const tp = theirs(
        [
            ["AScript", null],
            ["BScript", null],
            ["CScript", null],
        ],
        [],
        [
            ["AScript", "SpawnSound"],
            ["CScript", "Teleport_Generic"],
        ],
    );
    const carried = new Map<string, Carried | string>([
        ["AScript", { body: "SpawnSound Chirp", helpers: new Map(), helperNames: new Map(), left: ["Gone_Fail"] }],
        ["CScript", "no luck"],
    ]);
    (tp as unknown as { carry: (s: number) => Carried | string }).carry = (s) =>
        carried.get(s === checksum("AScript") ? "AScript" : "CScript")!;
    const { kills, changes, report } = applyKills(tp, ours, nodes, names);
    assert.equal(kills.get(checksum("AScript")), "SpawnSound Chirp");
    assert.equal(kills.get(checksum("BScript")), "");
    // (can't be carried over: ours kept, reported as an error)
    assert.equal(kills.get(checksum("CScript")), "SK3_KillSkater nodename=R_A");
    assert.ok(report.some((l) => /error: TP-76 CScript.*can't be carried over: no luck/.test(l)));
    assert.ok(report.some((l) => /AScript: left out, .* Gone_Fail/.test(l)));
    assert.deepEqual(changes.map((c) => c.script).sort(), ["AScript", "BScript"]);
});

test("TP-76 carry: NeverScript's text cut into scripts, left-out statements removed, helpers written after the body", () => {
    const text = [
        "script A {",
        "    if ! OnGround {",
        "        Helper node=R text=<text> ",
        "    } else {",
        "        Gone_Fail ",
        "    } ",
        "} ",
        "script Helper {",
        "    sk3_teleporttonode nodename=<node> ",
        "} ",
        "__register_checksums__ OnGround",
        "",
    ].join("\n");
    const blocks = scriptBlocks(text);
    assert.deepEqual([...blocks.keys()], ["A", "Helper"]);
    const body = leaveOut(blocks.get("A")!, ["Gone_Fail"]);
    assert.equal(typeof body, "string");
    assert.ok(!(body as string).includes("Gone_Fail"));
    assert.deepEqual(leaveOut("x = Gone_Fail", ["Gone_Fail"]), {
        error: "Gone_Fail (left out) is used other than as a statement",
    });
    const out = carriedText({
        body: body as string,
        helpers: new Map([[1, blocks.get("Helper")!]]),
        helperNames: new Map([[1, "Helper"]]),
        left: ["Gone_Fail"],
    });
    assert.match(out, /^if ! OnGround \{\n {8}Helper node=R text=<text>/);
    assert.match(out, /\n\}\nscript Helper \{\n {4}sk3_teleporttonode nodename=<node>$/);
});
