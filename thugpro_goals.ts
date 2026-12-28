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
// doesn't define it. The goals_script and everything it reaches: thugproCallees (TP-80's closure, the one rule for every
// THUGPRO script brought).
export function goalScripts(x: GoalInputs): GoalScripts | null {
    const goals = x.thugpro.goalsScript(x.key);
    if (goals === null) return null;
    const c = thugproCallees({ ...x, start: [qb.checksum(goals)] });
    if (c === null || !c.inLevel(qb.checksum(goals))) return null;
    const report = [`  TP-73 THUGPRO's goals (${goals}): ${c.scripts.size} scripts, ${c.globals.size} values`];
    if (c.globalScripts.length)
        report.push(`    THUGPRO's global scripts added: ${c.globalScripts.map(c.text).join(", ")}`);
    for (const l of c.leftOut) report.push(`    left out: ${l}`);
    for (const [v, by] of c.unknown)
        report.push(
            `    ${c.text(v)}: defined by neither game (a no-op there too) - ${[...by].map(c.text).join(", ")}`,
        );
    return { goalsScript: goals, scripts: c.scripts, globalsNs: c.globalsNs, names: c.names, nodes: c.nodes, report };
}

// NOT ORIGINAL - TP-80 (round TPCALLEES, 2026-12-28): the scripts a THUGPRO script we bring calls, by reference, as
// THUGPRO's game has them. A THUGPRO script brought into one of our files (TP-73's goals_script, the converters'
// thugpro_new scripts - TPN-THAW-4 / -5, TPN-THUG1-3 - and the scripts and values of THUGPRO's files brought whole,
// TPN-THUG1-4's <level>_thugpro.qb) runs in our game as in THUGPRO's (the same engine), so what it calls is what
// THUGPRO's game would find: every name it uses that neither THUG2 nor that file's scope defines is resolved in
// THUGPRO's files - its level's files first, then thugpro_qb.prx - and brought too, with what that one uses, until
// nothing is left: THUGPRO's scripts, and its global values THUG2 hasn't. Everything brought goes into the file of the
// script that called it, so it has exactly its caller's scope (a level's .qb: that level, the modes it is loaded in; a
// file brought whole: wherever that file loads). A name defined in the scope already is the scope's (our translation,
// THUG2's command, script or value): never replaced. As TP-73 always did:
//   - a script naming a node of THUGPRO's level our level hasn't is left out (the goal manager or a Create would make a
//     missing object; a statement on one runs on the skater), reported;
//   - a script calling a command THUGPRO's DLL adds (`engineOnly`) is left out, reported;
//   - a name called that THUGPRO, THUG2 and the scope all lack is reported (THUG2's interpreter: "script not found", the
//     statement false - THUGPRO's game the same: TP-73's class, the undefined-names gate's allow file).
// Read from the user's THUGPRO install when converting: nothing of THUGPRO's stored in a repository.
export interface CalleeInputs {
    thugpro: ThugproScripts;
    key: string | null; // THUGPRO's level key (its load script without Load_), or null: thugpro_qb.prx only
    thug2: scriptPort.Thug2; // THUG2's commands, scripts and globals
    // what the scope of the file the scripts go into defines (nodes null: not checked - goalNodes)
    ours: { scripts: ReadonlySet<number>; nodes: ReadonlySet<number> | null; globals?: ReadonlySet<number> };
    start?: readonly number[]; // names to take from THUGPRO's files (TP-73: the goals_script)
    brought?: ReadonlyMap<number, Uint8Array>; // THUGPRO's scripts already in the file (what they use is followed)
    values?: readonly QbValue[]; // THUGPRO's global values already in the file (the names in them are followed)
    engineOnly?: ReadonlySet<number>; // commands THUGPRO's DLL adds (a script calling one is left out)
    // (round TPCALLEES 2) what the source game's own files define a name as: a script THUGPRO's scripts call or a global
    // they use that THUGPRO defines nowhere is the source's (`fromSource` - the converter brings its own translation)
    sourceDefines?: (name: number) => "script" | "global" | null;
}

export interface Callees {
    scripts: Map<number, Buffer>; // name -> THUGPRO's compiled script, to append (`start` included)
    globals: Map<number, QbValue>; // THUGPRO's global values the scripts name that THUG2 hasn't
    globalsNs: string; // those as NeverScript
    globalScripts: number[]; // the scripts taken from thugpro_qb.prx (not the level's files)
    names: Map<number, string>; // checksum names for the scripts' bytes
    nodes: Set<number>; // THUGPRO's level nodes the taken scripts name
    leftOut: string[];
    unknown: Map<number, Set<number>>; // a name called that nobody defines -> the scripts calling it
    fromSource: Map<number, Set<number>>; // a name THUGPRO defines nowhere and the source game does -> its callers
    text: (v: number) => string;
    inLevel: (v: number) => boolean; // a script THUGPRO's level files define
}

// The names in a value (a structure's, an array's).
function valueNames(y: QbValue, out: number[] = []): number[] {
    if (y instanceof Name) out.push(y.value);
    else if (Array.isArray(y)) for (const z of y) valueNames(z, out);
    else if (y instanceof Struct) for (const [, z] of y.entries) valueNames(z, out);
    return out;
}

// The names the installed data overlay's start-up files define (`<game>\thug2-decomp-data\scripts\**\*.qb`, which the
// game loads at start beside qb_scripts.prx): their scripts and their globals. Empty when there's no overlay yet - the
// overlay-names gate of make_menu_level then reports a level file defining one of them.
const overlayNames = new Map<string, Set<number>>();
function overlayStartNames(game: string | undefined): ReadonlySet<number> {
    if (game === undefined) return new Set();
    const known = overlayNames.get(game);
    if (known !== undefined) return known;
    const out = new Set<number>();
    const data = findCaseless(game, "thug2-decomp-data");
    const scripts = data === null ? null : findCaseless(data, "scripts");
    const walk = (dir: string): void => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            const p = path.join(dir, e.name);
            if (e.isDirectory()) walk(p);
            else if (e.name.toLowerCase().endsWith(".qb")) {
                const bytes = fs.readFileSync(p);
                try {
                    for (const k of rawScripts(bytes).keys()) out.add(k);
                    for (const [k] of new qb.QbFile(bytes, e.name, true).globals) out.add(k.value);
                } catch {
                    // (a file the readers can't take)
                }
            }
        }
    };
    if (scripts !== null) walk(scripts);
    overlayNames.set(game, out);
    return out;
}

// TP-80 (above). null: `key` names a level THUGPRO hasn't.
export function thugproCallees(x: CalleeInputs): Callees | null {
    const files = x.key === null ? [] : x.thugpro.levelFiles(x.key);
    if (files === null) return null;
    const level = readDefs(files);
    const names = new Map([...x.thugpro.global.names, ...x.thugpro.levelNames, ...level.names]);
    const text = (v: number): string => names.get(v) ?? `#${v.toString(16).padStart(8, "0")}`;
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
    // (THUG2's own, or what a start-up file defines - a level's file defining one of those replaces it and its unload
    // takes it away: make_menu_level's overlay-names gate. Round TPCALLEES: the installed data overlay's scripts\ files
    // count - New York's goal_comp_enter_area / _leave_area (its goal_competition.qb), the SERVER_LEVEL_CHANGE_<n>_ON
    // host flags (its cheats.qb, TP-R17's own numbers): THUGPRO's copies of those names were brought into the level files)
    const overlay = overlayStartNames(x.thug2.root);
    const thug2Has = (v: number): boolean =>
        x.thug2.cfuncs.has(v) || x.thug2.members.has(v) || x.thug2.startUpDefines(v) || overlay.has(v);
    const oursHas = (v: number): boolean => x.ours.scripts.has(v) || (x.ours.globals?.has(v) ?? false);
    const scripts = new Map<number, Buffer>();
    const globals = new Map<number, QbValue>();
    const nodes = new Set<number>();
    const unknown = new Map<number, Set<number>>(); // command -> the scripts calling it
    const fromSource = new Map<number, Set<number>>();
    const noted = (into: Map<number, Set<number>>, v: number, by: number): void => {
        const list = into.get(v) ?? new Set();
        list.add(by);
        into.set(v, list);
    };
    const leftOut: string[] = [];
    const queue = [...(x.start ?? [])];
    const seen = new Set<number>(x.brought?.keys() ?? []);
    // (a name a script or value of THUGPRO's uses: THUGPRO's script or value it is, when the scope hasn't it)
    const follow = (v: number, by: number | null, calls: ReadonlySet<number>): void => {
        if (seen.has(v) || (by !== null && v === by)) return;
        // (round TPCALLEES 2: called - or used, for a global -, THUGPRO's scripts define it nowhere and the source game's do:
        // the source's own, whether the scope has it yet or not - Santa Cruz's SZ_Natas_Meters_Message and MetersBusted,
        // THAW's z_sz_scripts.qb)
        const sourceKind = by === null ? null : (x.sourceDefines?.(v) ?? null);
        if (
            by !== null &&
            (sourceKind === "global" || (sourceKind === "script" && calls.has(v))) &&
            !level.scripts.has(v) &&
            !level.globals.has(v) &&
            !x.thugpro.global.scripts.has(v) &&
            !x.thugpro.global.globals.has(v) &&
            !thug2Has(v)
        ) {
            noted(fromSource, v, by);
            return;
        }
        if (level.scripts.has(v)) {
            if (!oursHas(v)) queue.push(v);
        } else if (thug2Has(v) || oursHas(v)) {
            // (THUG2's own, or the scope's)
        } else if (x.thugpro.global.scripts.has(v)) {
            queue.push(v);
        } else if (x.thugpro.global.globals.has(v) && !level.globals.has(v)) {
            globals.set(v, x.thugpro.global.globals.get(v)!.value);
        } else if (by !== null && calls.has(v) && !level.globals.has(v)) {
            noted(unknown, v, by);
        }
    };
    for (const [s, code] of x.brought ?? []) {
        const { all, calls } = namesOf(code);
        for (const v of all) follow(v, s, calls);
    }
    for (const value of x.values ?? []) for (const v of valueNames(value)) follow(v, null, new Set());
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
        for (const v of all) follow(v, s, calls);
    }
    // (a value naming another THUGPRO global: that one too - THUGPRO_G_AmScore = THUGPRO_G_HighScore)
    for (let changed = true; changed; ) {
        changed = false;
        for (const v of [...globals.values()]) {
            for (const r of valueNames(v)) {
                if (globals.has(r) || thug2Has(r) || x.ours.globals?.has(r) || !x.thugpro.global.globals.has(r))
                    continue;
                globals.set(r, x.thugpro.global.globals.get(r)!.value);
                changed = true;
            }
        }
    }
    const globalsNs = [...globals]
        .sort((a, b) => a[0] - b[0])
        .map(([k, v]) => `${text(k)} = ${qb.toNs(v, names)}\n`)
        .join("");
    const globalScripts = [...scripts.keys()].filter((s) => !level.scripts.has(s));
    const inLevel = (v: number): boolean => level.scripts.has(v);
    return { scripts, globals, globalsNs, globalScripts, names, nodes, leftOut, unknown, fromSource, text, inLevel };
}

// The report lines of a TP-80 closure (`what`: the scripts it was made for).
export function calleesReport(what: string, c: Callees): string[] {
    if (!c.scripts.size && !c.globals.size && !c.leftOut.length && !c.unknown.size && !c.fromSource.size) return [];
    const out = [
        `  TP-80 the scripts ${what} call, as THUGPRO's: ${c.scripts.size} scripts, ${c.globals.size} values` +
            (c.scripts.size || c.globals.size
                ? ` (${[...c.scripts.keys(), ...c.globals.keys()].map(c.text).join(", ")})`
                : ""),
    ];
    for (const l of c.leftOut) out.push(`    left out: ${l}`);
    for (const [v, by] of c.fromSource)
        out.push(
            `    ${c.text(v)}: THUGPRO defines it nowhere - the source game's own - ${[...by].map(c.text).join(", ")}`,
        );
    for (const [v, by] of c.unknown)
        out.push(`    ${c.text(v)}: defined by neither game (a no-op there too) - ${[...by].map(c.text).join(", ")}`);
    return out;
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
