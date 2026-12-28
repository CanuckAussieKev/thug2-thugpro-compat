// NOT ORIGINAL - THUGPRO's version of a source game's script in network games only (the user, 2026-12-13: outside
// network games THUGPRO is no source - free skate and careers play the source game's own version). The source's
// script is kept as <SOURCE>_<name>, THUGPRO's as THUGPRO_<name>, and <name> becomes a dispatcher that runs the one of
// the game mode: `script <name> { if InNetGame { THUGPRO_<name> <...> } else { <SOURCE>_<name> <...> } }`. Used by
// the THUG1 converter (TPN-THUG1-3, round SCRIPTDIFF) and the THAW converter (TPN-THAW-4 / -5, round TPCALLEES 2).

import * as qb from "thug2-level-converter-core/level_port/qb.ts";

// `ours` / `theirs`: compiled scripts (`23 16 <name> ... 24 01`); `ours` null: the source has none (or its own isn't
// ported) - nothing runs outside network games. `source`: the prefix of the source's copy (THUG1, THAW).
export function netSplit(
    name: number,
    ours: Buffer | null,
    theirs: Buffer,
    names: Map<number, string>,
    source: string,
): Map<number, Buffer> {
    const text = qb.nameText(name, names);
    const out = new Map<number, Buffer>();
    let sourceName: number | null = null;
    if (ours !== null) {
        sourceName = checksumNamed(names, `${source}_${text}`);
        out.set(sourceName, renamedScript(ours, sourceName));
    }
    const thugproName = checksumNamed(names, `THUGPRO_${text}`);
    out.set(thugproName, renamedScript(theirs, thugproName));
    out.set(name, netDispatcher(name, thugproName, sourceName));
    return out;
}

function checksumNamed(names: Map<number, string>, text: string): number {
    const v = qb.checksum(text);
    if (!names.has(v)) names.set(v, text);
    return v;
}

// A compiled script (`23 16 <name> ... 24 01`) under another name.
export function renamedScript(code: Buffer, name: number): Buffer {
    const out = Buffer.from(code);
    out.writeUInt32LE(name >>> 0, 2);
    return out;
}

// `script <name> { if InNetGame { <net> <...> } else { <other> <...> } }` compiled - the bytes NeverScript gives it;
// `other` null: no else (`if InNetGame { <net> <...> }`).
export function netDispatcher(name: number, net: number, other: number | null): Buffer {
    const u32 = (v: number): Buffer => {
        const b = Buffer.alloc(4);
        b.writeUInt32LE(v >>> 0);
        return b;
    };
    // (if's offset: from its two bytes to the else body - or past the endif without one; else's: past the endif)
    const head = [
        Buffer.from([0x23, 0x16]),
        u32(name),
        Buffer.from([0x01, 0x47, other === null ? 0x10 : 0x12, 0x00, 0x16]),
    ];
    const netCall = [u32(qb.checksum("InNetGame")), Buffer.from([0x01, 0x16]), u32(net), Buffer.from([0x2c, 0x01])];
    const otherCall =
        other === null ? [] : [Buffer.from([0x48, 0x0b, 0x00, 0x01, 0x16]), u32(other), Buffer.from([0x2c, 0x01])];
    return Buffer.concat([...head, ...netCall, ...otherCall, Buffer.from([0x28, 0x01, 0x24, 0x01])]);
}
