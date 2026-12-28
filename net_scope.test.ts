// NOT ORIGINAL - tests of net_scope.ts: THUGPRO's version of a source script in network games only.
import assert from "node:assert/strict";
import { test } from "node:test";
import { checksum } from "thug2-level-converter-core/level_port/qb.ts";
import { netDispatcher, netSplit } from "./net_scope.ts";

const hex = (b: Buffer): string => b.toString("hex");

test("netDispatcher: the bytes NeverScript compiles the dispatcher to, with and without an else", () => {
    // (ns: `script A { if InNetGame { B <...> } else { C <...> } }` and `script E { if InNetGame { B <...> } }`)
    assert.equal(
        hex(netDispatcher(checksum("A"), checksum("B"), checksum("C"))),
        "2316bc414817014712001" + "6e96fdaa1011606104" + "18e2c01480b00011690204" + "6f92c0128012401",
    );
    assert.equal(
        hex(netDispatcher(checksum("E"), checksum("B"), null)),
        "2316a58525100147100016e96fdaa1011606104" + "18e2c0128012401",
    );
});

test("netSplit: the source's copy, THUGPRO's copy and the dispatcher; no source copy: no else", () => {
    const script = (n: string): Buffer => {
        const b = Buffer.from([0x23, 0x16, 0, 0, 0, 0, 0x01, 0x24, 0x01]);
        b.writeUInt32LE(checksum(n) >>> 0, 2);
        return b;
    };
    const names = new Map([[checksum("Door"), "Door"]]);
    const both = netSplit(checksum("Door"), script("Door"), script("Door"), names, "THAW");
    assert.deepEqual(
        [...both.keys()].sort(),
        [checksum("THUGPRO_Door"), checksum("THAW_Door"), checksum("Door")].sort(),
    );
    assert.ok(both.get(checksum("THAW_Door"))!.equals(script("THAW_Door")));
    assert.ok(
        both
            .get(checksum("Door"))!
            .equals(netDispatcher(checksum("Door"), checksum("THUGPRO_Door"), checksum("THAW_Door"))),
    );
    const theirsOnly = netSplit(checksum("Door"), null, script("Door"), names, "THAW");
    assert.equal(theirsOnly.size, 2);
    assert.ok(
        theirsOnly.get(checksum("Door"))!.equals(netDispatcher(checksum("Door"), checksum("THUGPRO_Door"), null)),
    );
});
