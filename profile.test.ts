// NOT ORIGINAL - the THUGPRO profile on core's mechanism: "none" has no data, "thugpro" reads this repository's
// thugpro/<tool>.json, and every entry list of the register is well formed.

import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { test } from "node:test";
import * as compat from "./profile.ts";

const TOOLS = ["thaw_levels", "thps3_levels", "thps4_levels", "thug1_levels", "thug2_levels"];

test("load: the profiles the converters offer", () => {
    assert.deepEqual([...compat.PROFILES], ["thugpro", "free-skate", "identity", "none"]);
    assert.throws(() => compat.load("thaw"), RangeError);
    const none = compat.load("none");
    for (const tool of TOOLS) assert.deepEqual(none.file(tool), {});
    assert.deepEqual(compat.thugproNew(none, "thaw_levels"), []);
    assert.equal(compat.load("thugpro").section("thaw_levels", "level_names").Z_CH, "skatepark");
});

test("the data folder: one file per converter, beside the register", () => {
    for (const tool of TOOLS) assert.ok(fs.existsSync(compat.profileFile(tool)), tool);
    assert.ok(fs.existsSync(path.join(compat.profileFolder(), "README.md")));
});

test("every entry list is well formed (id, op, target, why)", () => {
    const thugpro = compat.load("thugpro");
    for (const tool of TOOLS) {
        compat.portChanges(tool);
        compat.thugproNew(thugpro, tool);
    }
    assert.ok(compat.portChanges("thps4_levels").length > 0);
});

test("scopes: every section of the converters' files is in one, free-skate and identity have only theirs", () => {
    const thugpro = compat.load("thugpro");
    const freeSkate = compat.load("free-skate");
    const identity = compat.load("identity");
    const sections = (file: Record<string, unknown>): string[] => Object.keys(file).filter((k) => !k.startsWith("_"));
    for (const tool of TOOLS.filter((t) => t !== "thug2_levels")) {
        const file = thugpro.file(tool);
        const s = compat.scopesOf(file);
        const listed = [...s.identity, ...s.restarts, ...s.kill_zones, ...s.network];
        assert.equal(new Set(listed).size, listed.length, `${tool}: a section in two scopes`);
        assert.deepEqual(
            [...listed].sort(),
            sections(file)
                .filter((k) => !["scopes", "port_changes", "thugpro_new"].includes(k))
                .sort(),
            tool,
        );
        assert.deepEqual(sections(identity.file(tool)).sort(), [...s.identity].sort(), tool);
        assert.deepEqual(
            sections(freeSkate.file(tool)).sort(),
            [...s.identity, ...s.restarts, ...s.kill_zones, ...(s.thugpro_new.length ? ["thugpro_new"] : [])].sort(),
            tool,
        );
        const rows = new Set(compat.thugproNew(freeSkate, tool).map((e) => e.id));
        assert.deepEqual([...rows].sort(), [...s.thugpro_new].sort(), tool);
        assert.deepEqual(compat.thugproNew(identity, tool), []);
    }
    assert.ok(compat.restartsOnly(freeSkate));
    assert.ok(!compat.restartsOnly(thugpro) && !compat.restartsOnly(compat.load("none")));
});
