// NOT ORIGINAL - TP-R14's data (thugpro/online_levels.json) as the level table reads it.

import assert from "node:assert/strict";
import { test } from "node:test";
import { checksum } from "thug2-level-converter-core/level_port/qb.ts";
import { load } from "../profile.ts";
import { REGISTER_ID, SECTION, TOOL, thugproLevelLoads } from "./online_levels.ts";

test("THUGPRO's online levels: load-script checksums, THUG2's own and the shared ports among them", () => {
    const loads = thugproLevelLoads("thugpro");
    assert.ok(loads.size > 0);
    // THUG2's own (load_TR), a THPS3 port (Load_foun), THPS4's skate shop under THUGPRO's name (TP-20), a THAW port
    for (const name of ["load_TR", "Load_foun", "Load_practice", "Load_z_ma", "Load_NJ"]) {
        assert.ok(loads.has(checksum(name)), name);
    }
    // ours only: the skate shop, THPS2's ports under their own names
    for (const name of ["Load_SkateShopLevel", "Load_thps2_hangar"]) assert.ok(!loads.has(checksum(name)), name);
    assert.equal((load("thugpro").file(TOOL)[SECTION] as { _register?: string })._register, REGISTER_ID);
});

test("--compat none: no THUGPRO levels", () => {
    assert.equal(thugproLevelLoads("none").size, 0);
});
