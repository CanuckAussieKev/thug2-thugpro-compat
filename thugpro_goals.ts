// NOT ORIGINAL - TP-73: a ported level's goal scripts as THUGPRO's port of it has them, by reference (round TPGOALS,
// 2026-12-08). THUGPRO wrote every shared level's goals by hand: its `<level>_Goals` keeps a few of the source game's
// goals (THUG1: SD's race, SJ's competition...), or THUG2-style score / letter goals (THPS4: Add_Generic_Th4_Goals, the
// COMBO / S-K-A-T-E letters), or THAW's classic-mode goals - no rule of the source game's files gives them (the
// evidence: round TPGOALS' record). The user's decision (2026-12-08): goal scripts THUGPRO keeps run in our game as
// they run in THUGPRO's (the same engine), so ours are THUGPRO's.
//
// What is taken, read from the user's THUGPRO install when converting (never stored in a repository):
//   - the level's goals_script as THUGPRO's Levels.qb names it, from THUGPRO's level files, replacing ours;
//   - every script it reaches (a name a taken script uses that THUGPRO's level files define as a script: the goals'
//     AddGoal_* scripts, their intro / start / success / deactivate scripts) that our level doesn't define - a script
//     ours defines stays ours (our translation, or THUGPRO's by the converter's own thugpro_new entries);
//   - THUGPRO's global scripts and values they reach that THUG2 doesn't have (thugpro_qb.prx: its goal_utilities.qb's
//     AddGoal_Race / _Competition / _MedCombo / _ProCombo, thugpro_server.qb's Add_Generic_Th4_Goals,
//     thugpro_utils.qb's get_*_text and THUGPRO_G_* scores), added to the level's file;
//   - not a script that names a node of THUGPRO's level our level hasn't (a goal object the goal manager would make
//     from a missing node): reported, left out. The goal nodes a converter keeps (`nodes`) include those THUG2's
//     scripts a taken script calls take from their generic params (THUG2's AddGoal_Skate without a version:
//     Goal_SkateLetters_genericParams' TRG_Goal_Letter_S..E - Kona's S-K-A-T-E goal; round THPS4INTRO: a converter left
//     them out as never created, and a Goal Attack crashed making them).
// Names neither THUG2, THUGPRO's scripts nor the level define are reported (THUG2's interpreter: "script not found",
// the statement false - in THUGPRO's game the same). Commands THUGPRO's own DLL adds: none of the shared levels' goal
// scripts calls one (round TPGOALS checked them against its CFunction list); a converter given one in `engineOnly`
// leaves the script out.

import * as fs from "node:fs";
import * as path from "node:path";
import { findArchive } from "thug2-level-converter-core/level_port/archive_files.ts";
import * as prx from "thug2-level-converter-core/level_port/prx.ts";
import * as qb from "thug2-level-converter-core/level_port/qb.ts";
import { Name, type QbValue, Struct } from "thug2-level-converter-core/level_port/qb.ts";
import type * as scriptPort from "thug2-level-converter-core/level_port/script_port.ts";
import { findCaseless } from "thug2-level-converter-core/lib/install.ts";
import { nodeArray } from "./thugpro_nodes.ts";

export const DEFAULT_THUGPRO = path.join(process.env.LOCALAPPDATA ?? "", "THUG Pro");
const GLOBAL_ARCHIVE = "thugpro_qb.prx";
const LEVELS_QB = "qb\\game\\levels.qb";

// A THUG2-format .qb's scripts as they are (0x23 name ... 0x24, and the line end after it): name -> bytes.
export function rawScripts(data: Uint8Array): Map<number, Buffer> {
    const buf = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    const toks = [...qb.tokens(buf, true)];
    const out = new Map<number, Buffer>();
    for (let i = 0; i < toks.length; i++) {
        const [start, t] = toks[i]!;
        if (t !== 0x23 || toks[i + 1]?.[1] !== 0x16) continue;
        const name = toks[i + 1]![2].readUInt32LE(0);
        let j = i + 2;
        while (j < toks.length && toks[j]![1] !== 0x24) j++;
        if (j >= toks.length) break;
        out.set(name, Buffer.concat([buf.subarray(start, toks[j]![0] + 1), Buffer.from([0x01])]));
        i = j;
    }
    return out;
}

// The names (0x16 tokens) a script's code uses, and the ones it calls as a command (a statement's first name, after
// if / not / a member call's `:`).
const CALL_AFTER = new Set([0x01, 0x02, 0x47, 0x48, 0x39, 0x42, 0x0e]);
export function namesOf(code: Uint8Array): { all: Set<number>; calls: Set<number> } {
    const toks = [...qb.tokens(Buffer.concat([Buffer.from(code), Buffer.from([0])]), true)];
    const all = new Set<number>();
    const calls = new Set<number>();
    let depth = 0; // inside { } / [ ] (a value's names there aren't calls)
    for (let i = 2; i < toks.length; i++) {
        const [, t, p] = toks[i]!;
        if (t === 0x03 || t === 0x05) depth++;
        else if ((t === 0x04 || t === 0x06) && depth > 0) depth--;
        if (t !== 0x16) continue;
        const v = p.readUInt32LE(0);
        all.add(v);
        const before = toks[i - 1]![1];
        if (depth === 0 && CALL_AFTER.has(before) && toks[i + 1]?.[1] !== 0x42 && toks[i + 1]?.[1] !== 0x07)
            calls.add(v);
    }
    return { all, calls };
}

export interface Defs {
    scripts: Map<number, { code: Buffer; file: string }>;
    globals: Map<number, { value: QbValue; file: string }>;
    names: Map<number, string>;
}

export function readDefs(files: Iterable<[string, Buffer]>): Defs {
    const out: Defs = { scripts: new Map(), globals: new Map(), names: new Map() };
    for (const [file, data] of files) {
        try {
            for (const [k, code] of rawScripts(data)) if (!out.scripts.has(k)) out.scripts.set(k, { code, file });
        } catch {
            // (a file whose tokens can't be followed: none of its scripts)
        }
        try {
            const q = new qb.QbFile(data, file, true);
            for (const [k, v] of q.names) if (!out.names.has(k)) out.names.set(k, v);
            for (const [k, v] of q.globals) if (!out.globals.has(k.value)) out.globals.set(k.value, { value: v, file });
        } catch {
            // (THUGPRO's CAS files: the plain reader stops on them - no goal uses them)
        }
    }
    return out;
}

// THUGPRO's install read once: its global qb files and its level structures.
export class ThugproScripts {
    readonly root: string;
    readonly pre: string;
    readonly global: Defs;
    readonly levels = new Map<string, Struct>(); // load key ("jnk") -> level structure
    readonly levelNames = new Map<number, string>();

    constructor(root: string) {
        this.root = root;
        const pre = findCaseless(root, "data", "pre");
        if (pre === null) throw new Error(`no data\\pre in ${root}`);
        this.pre = pre;
        const archive = findArchive(pre, GLOBAL_ARCHIVE);
        if (archive === null) throw new Error(`no ${GLOBAL_ARCHIVE} in ${pre}`);
        const files = [...prx.entries(archive, (n) => n.toLowerCase().endsWith(".qb"))];
        this.global = readDefs(files);
        const levels = files.find(([n]) => n.toLowerCase() === LEVELS_QB);
        if (levels === undefined) throw new Error(`no ${LEVELS_QB} in ${archive}`);
        const q = new qb.QbFile(levels[1], LEVELS_QB, true);
        for (const [k, v] of q.names) this.levelNames.set(k, v);
        for (const [, v] of q.globals) {
            if (!(v instanceof Struct)) continue;
            const load = v.get("load_script");
            if (!(load instanceof Name)) continue;
            const text = (q.names.get(load.value) ?? "").replace(/^load_/i, "").toLowerCase();
            if (text) this.levels.set(text, v);
        }
    }

    // The level's own .qb files (its structure's qb / level_qb / more_level_qbs, in the archives it names).
    levelFiles(key: string): [string, Buffer][] | null {
        const def = this.levels.get(key.toLowerCase());
        if (def === undefined) return null;
        const str = (k: string): string => {
            const v = def.get(k);
            return typeof v === "string" ? v : "";
        };
        const qbs = [str("qb"), str("level_qb"), str("level_sfx_qb")].filter(Boolean);
        const more = def.get("more_level_qbs");
        if (Array.isArray(more))
            for (const m of more) if (typeof m === "string" && !/particle_data/i.test(m)) qbs.push(m);
        const dir = str("qb").split("\\")[1] ?? key;
        const archives = [str("thugpro_prx"), str("pre"), `${dir}_scripts.prx`, `thugpro_${dir}.prx`]
            .filter(Boolean)
            .map((a) => a.replace(/\.pre$/i, ".prx"));
        const out: [string, Buffer][] = [];
        for (const want of qbs) {
            const w = want.toLowerCase().replaceAll("/", "\\");
            let found: Buffer | null = null;
            for (const a of archives) {
                const f = findArchive(this.pre, a);
                if (f === null) continue;
                for (const [, d] of prx.entries(f, (x) => x.toLowerCase().replaceAll("/", "\\") === w)) {
                    found = d;
                    break;
                }
                if (found !== null) break;
            }
            if (found !== null) out.push([want, found]);
        }
        return out;
    }

    goalsScript(key: string): string | null {
        const v = this.levels.get(key.toLowerCase())?.get("goals_script");
        return v instanceof Name ? (this.levelNames.get(v.value) ?? null) : null;
    }
}

export interface GoalInputs {
    thugpro: ThugproScripts;
    key: string; // THUGPRO's level key (its load script without Load_: "jnk", "practice", "z_sr")
    thug2: scriptPort.Thug2; // THUG2's commands, scripts and globals
    // what our converted level defines / has (nodes null: not checked - goalNodes)
    ours: { scripts: ReadonlySet<number>; nodes: ReadonlySet<number> | null };
    engineOnly?: ReadonlySet<number>; // commands THUGPRO's DLL adds (a script calling one is left out)
}

export interface GoalScripts {
    goalsScript: string; // THUGPRO's goals_script, as spelled in its Levels.qb
    scripts: Map<number, Buffer>; // name -> THUGPRO's compiled script (the goals_script replaces ours)
    globalsNs: string; // THUGPRO's global values the scripts name that THUG2 hasn't, as NeverScript
    names: Map<number, string>; // checksum names for the scripts' bytes
    nodes: Set<number>; // THUGPRO's level nodes the taken scripts name
    report: string[];
}

// TP-73: the level's goal scripts as THUGPRO's (see the header). null: THUGPRO has no goals_script for the level, or
// doesn't define it.
export function goalScripts(x: GoalInputs): GoalScripts | null {
    const goals = x.thugpro.goalsScript(x.key);
    const files = x.thugpro.levelFiles(x.key);
    if (goals === null || files === null) return null;
    const level = readDefs(files);
    const names = new Map([...x.thugpro.global.names, ...x.thugpro.levelNames, ...level.names]);
    const text = (v: number): string => names.get(v) ?? `#${v.toString(16).padStart(8, "0")}`;
    const root = qb.checksum(goals);
    if (!level.scripts.has(root)) return null;
    // THUGPRO's level nodes (a name of one our level hasn't: the script left out)
    const theirNodes = new Set<number>();
    for (const [f, d] of files) {
        if (!/\\[^\\]+\.qb$/i.test(f) || /_scripts\.qb$|_sfx\.qb$|_thugpro\.qb$/i.test(f)) continue;
        try {
            const [array] = nodeArray(d, f);
            for (const n of array)
                if (n instanceof Struct && n.get("Name") instanceof Name) theirNodes.add((n.get("Name") as Name).value);
        } catch {
            // (not a node array file)
        }
    }
    const thug2Has = (v: number): boolean =>
        x.thug2.cfuncs.has(v) || x.thug2.members.has(v) || x.thug2.scripts.has(v) || x.thug2.globals.has(v);
    const scripts = new Map<number, Buffer>();
    const globals = new Map<number, QbValue>();
    const nodes = new Set<number>();
    const unknown = new Map<number, Set<number>>(); // command -> the scripts calling it
    const leftOut: string[] = [];
    const queue = [root];
    const seen = new Set<number>();
    while (queue.length) {
        const s = queue.shift()!;
        if (seen.has(s)) continue;
        seen.add(s);
        const own = level.scripts.get(s);
        const global = own === undefined ? x.thugpro.global.scripts.get(s) : undefined;
        const code = own?.code ?? global?.code;
        if (code === undefined) continue;
        const { all, calls } = namesOf(code);
        // (the nodes it makes: those it names and THUG2's defaults it takes - those only kept, a missing one doesn't
        // leave the script out: Hall of Fame's THUGPRO level adds TRG_G_PS_Pro, THPS4's hasn't it)
        const named = new Set([...all, ...thug2Defaults(x.thug2, all)]);
        const ourNodes = x.ours.nodes;
        const missing = ourNodes === null ? [] : [...all].filter((v) => theirNodes.has(v) && !ourNodes.has(v));
        if (missing.length) {
            leftOut.push(`${text(s)}: names ${missing.map(text).join(", ")}, not in our level`);
            continue;
        }
        const dll = [...calls].filter((v) => x.engineOnly?.has(v));
        if (dll.length) {
            leftOut.push(`${text(s)}: calls ${dll.map(text).join(", ")} (THUGPRO's DLL)`);
            continue;
        }
        scripts.set(s, code);
        for (const v of named) if (theirNodes.has(v)) nodes.add(v);
        for (const v of all) {
            if (v === s || seen.has(v)) continue;
            if (level.scripts.has(v)) {
                if (!x.ours.scripts.has(v)) queue.push(v);
            } else if (thug2Has(v) || x.ours.scripts.has(v)) {
                // (THUG2's own, or our level's)
            } else if (x.thugpro.global.scripts.has(v)) {
                queue.push(v);
            } else if (x.thugpro.global.globals.has(v) && !level.globals.has(v)) {
                globals.set(v, x.thugpro.global.globals.get(v)!.value);
            } else if (calls.has(v) && !level.globals.has(v)) {
                const by = unknown.get(v) ?? new Set();
                by.add(s);
                unknown.set(v, by);
            }
        }
    }
    // (a value naming another THUGPRO global: that one too - THUGPRO_G_AmScore = THUGPRO_G_HighScore)
    for (let changed = true; changed; ) {
        changed = false;
        for (const v of [...globals.values()]) {
            const refs: number[] = [];
            const walk = (y: QbValue): void => {
                if (y instanceof Name) refs.push(y.value);
                else if (Array.isArray(y)) for (const z of y) walk(z);
                else if (y instanceof Struct) for (const [, z] of y.entries) walk(z);
            };
            walk(v);
            for (const r of refs) {
                if (globals.has(r) || thug2Has(r) || !x.thugpro.global.globals.has(r)) continue;
                globals.set(r, x.thugpro.global.globals.get(r)!.value);
                changed = true;
            }
        }
    }
    const globalsNs = [...globals]
        .sort((a, b) => a[0] - b[0])
        .map(([k, v]) => `${text(k)} = ${qb.toNs(v, names)}\n`)
        .join("");
    const report = [`  TP-73 THUGPRO's goals (${goals}): ${scripts.size} scripts, ${globals.size} values`];
    const helpers = [...scripts.keys()].filter((s) => !level.scripts.has(s));
    if (helpers.length) report.push(`    THUGPRO's global scripts added: ${helpers.map(text).join(", ")}`);
    for (const l of leftOut) report.push(`    left out: ${l}`);
    for (const [v, by] of unknown)
        report.push(`    ${text(v)}: defined by neither game (a no-op there too) - ${[...by].map(text).join(", ")}`);
    return { goalsScript: goals, scripts, globalsNs, names, nodes, report };
}

// The names THUG2's scripts that `names` call take from the globals they name (one step: a script's generic params
// struct - AddGoal_Skate's Goal_SkateLetters_genericParams, its default letter nodes).
function thug2Defaults(thug2: scriptPort.Thug2, names: ReadonlySet<number>): Set<number> {
    const out = new Set<number>();
    for (const v of names) {
        for (const g of thug2.bodies.get(v) ?? []) for (const n of thug2.globalBodies.get(g) ?? []) out.add(n);
    }
    return out;
}

// The nodes of THUGPRO's level its goal scripts name (before our level is made: the goal pick-ups a converter keeps
// for them).
export function goalNodes(thugpro: ThugproScripts, key: string, thug2: scriptPort.Thug2): Set<number> {
    return goalScripts({ thugpro, key, thug2, ours: { scripts: new Set(), nodes: null } })?.nodes ?? new Set();
}

// The compiled .qb with the scripts given: one of the same name cut out where it was, every one appended
// (appendScripts: script_port's, with the names of the checksums they use).
export function replaceScripts(
    compiled: Buffer,
    scripts: ReadonlyMap<number, Buffer>,
    appendScripts: (qbData: Buffer, scripts: ReadonlyMap<number, Uint8Array>) => Buffer,
): Buffer {
    const toks = [...qb.tokens(compiled, true)];
    const parts: Buffer[] = [];
    let from = 0;
    for (let i = 0; i < toks.length; i++) {
        const [start, t] = toks[i]!;
        if (t !== 0x23 || toks[i + 1]?.[1] !== 0x16) continue;
        const name = toks[i + 1]![2].readUInt32LE(0);
        let j = i + 2;
        while (j < toks.length && toks[j]![1] !== 0x24) j++;
        if (j >= toks.length) break;
        if (scripts.has(name)) {
            parts.push(compiled.subarray(from, start));
            from = toks[j]![0] + 1;
            if (compiled[from] === 0x01) from += 1;
        }
        i = j;
    }
    parts.push(compiled.subarray(from));
    return appendScripts(Buffer.concat(parts), scripts);
}

// The register's switch (a converter's <tool>.json `goal_scripts`: {enabled, engine_only: [command names]}); the
// "none" profile has none: off.
export interface GoalSettings {
    enabled: boolean;
    engineOnly: Set<number>;
}
export function goalSettings(file: Readonly<Record<string, unknown>>): GoalSettings {
    const s = file.goal_scripts as { enabled?: boolean; engine_only?: string[] } | undefined;
    return { enabled: s?.enabled === true, engineOnly: new Set((s?.engine_only ?? []).map(qb.checksum)) };
}

// The install, or null when it isn't there (the converters then keep their own goals).
export function openThugpro(root: string): ThugproScripts | null {
    if (!fs.existsSync(root)) return null;
    try {
        return new ThugproScripts(root);
    } catch {
        return null;
    }
}
