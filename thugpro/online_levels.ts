// NOT ORIGINAL - the levels THUGPRO's release plays online (register TP-R14): its level select's entries that are on
// (`enabled`) and whose load script its Levels.qb defines, read from the user's THUGPRO install (data\pre: qb\thugpro\
// thugpro_levelselect.qb's level_select_menu_level_info, qb\game\Levels.qb). A level is known online only by its load
// script's checksum, so that is what is kept - with THUGPRO's own level select text, for people reading the file.
// Nothing of THUGPRO's is kept but those checksums and names.
//
// The data overlay's level table (thug2-content-pipeline menu_level/net_levels.ts) marks every level whose load script
// is in this list "THUGPRO has it": online, such a level is played with anyone running THUG2's or THUGPRO's levels;
// any other level of ours only when every player in the session has the same one (the game's level gate).
//
//   node thugpro/online_levels.ts [<THUGPRO folder>]             the list as THUGPRO's install has it, against the file
//   node thugpro/online_levels.ts --extract [<THUGPRO folder>]   writes thugpro/online_levels.json (this clone only)
//
// (default folder: %LOCALAPPDATA%\THUG Pro)

import * as fs from "node:fs";
import * as path from "node:path";
import { archivesIn } from "thug2-level-converter-core/level_port/archive_files.ts";
import * as prx from "thug2-level-converter-core/level_port/prx.ts";
import * as qb from "thug2-level-converter-core/level_port/qb.ts";
import { Name, Struct } from "thug2-level-converter-core/level_port/qb.ts";
import { helpFromHeader, isMain, print } from "thug2-level-converter-core/lib/cli.ts";
import { findCaseless } from "thug2-level-converter-core/lib/install.ts";
import { jsonText } from "thug2-level-converter-core/lib/json.ts";
import { load, type ProfileName, profileFile, profileFileToWrite } from "../profile.ts";

export const TOOL = "online_levels";
export const SECTION = "thugpro_levels";
export const REGISTER_ID = "TP-R14";

// One of THUGPRO's online levels: its load script's checksum (as THUG2 computes it) and its level select text.
export interface OnlineLevel {
    load: number;
    text: string;
}

const norm = (name: string): string => name.toLowerCase().replaceAll("/", "\\").replace(/^\\+/, "");

// A file of THUGPRO's data\pre archives (the first archive in name order having it), or null.
function archived(pre: string, name: string): Buffer | null {
    const want = norm(name);
    const archives = archivesIn(pre, ".prx").sort();
    for (const archive of archives) {
        for (const [, data] of prx.entries(path.join(pre, archive), (n) => norm(n) === want)) return data;
    }
    return null;
}

function globalNamed(file: qb.QbFile, name: string): qb.QbValue | undefined {
    const key = qb.checksum(name);
    return file.globals.find(([n]) => n.value === key)?.[1];
}

// The load scripts THUGPRO's Levels.qb gives a level structure.
export function definedLoads(levels: Buffer): Set<number> {
    const file = new qb.QbFile(levels, "Levels.qb", true);
    const loads = new Set<number>();
    for (const [, value] of file.globals) {
        if (!(value instanceof Struct)) continue;
        const script = value.get("load_script");
        if (script instanceof Name) loads.add(script.value >>> 0);
    }
    return loads;
}

// THUGPRO's level select entries that are on and have a level structure, in its order (each load once).
export function onlineLevels(levelSelect: Buffer, levels: Buffer): OnlineLevel[] {
    const file = new qb.QbFile(levelSelect, "thugpro_levelselect.qb", true);
    const list = globalNamed(file, "level_select_menu_level_info");
    if (!Array.isArray(list)) throw new Error("thugpro_levelselect.qb: no level_select_menu_level_info array");
    const defined = definedLoads(levels);
    const out: OnlineLevel[] = [];
    const seen = new Set<number>();
    for (const entry of list) {
        if (!(entry instanceof Struct)) continue;
        const level = entry.get("level");
        const enabled = entry.get("enabled");
        const text = entry.get("text");
        if (!(level instanceof Name) || enabled === 0) continue;
        const load = level.value >>> 0;
        // (the created park is THUG2's own: every player has it - its map travels with it)
        if (!defined.has(load) || seen.has(load)) continue;
        seen.add(load);
        out.push({ load, text: typeof text === "string" ? text.trim() : "" });
    }
    return out;
}

export function readInstall(folder: string): OnlineLevel[] {
    const pre = findCaseless(folder, "data", "pre");
    if (pre === null) throw new Error(`${folder} doesn't look like a THUGPRO install: no data\\pre`);
    const select = archived(pre, "qb\\thugpro\\thugpro_levelselect.qb");
    const levels = archived(pre, "qb\\game\\Levels.qb");
    if (select === null) throw new Error(`${pre}: no qb\\thugpro\\thugpro_levelselect.qb`);
    if (levels === null) throw new Error(`${pre}: no qb\\game\\Levels.qb`);
    return onlineLevels(select, levels);
}

const hex = (value: number): string => `0x${(value >>> 0).toString(16).toUpperCase().padStart(8, "0")}`;

// The register's data for a list.
export function sectionData(levels: readonly OnlineLevel[]): unknown {
    return {
        _comment:
            "THUGPRO's online levels (README.md here: TP-R14). Written by `node thugpro/online_levels.ts --extract`, never by hand. Online a level is known only by its load script's checksum (THUG2's change level 0x46 / start info 0x33): the data overlay's level table marks a level of ours whose load script is here as one THUGPRO has (played online with THUG2 and THUGPRO players); any other level of ours is played online only when every player in the session has the same one.",
        [SECTION]: {
            _register: REGISTER_ID,
            _source:
                "THUGPRO's installed data\\pre: qb\\thugpro\\thugpro_levelselect.qb's level_select_menu_level_info (entries with enabled set) whose load script qb\\game\\Levels.qb gives a level structure",
            levels: levels.map((l) => ({ load: hex(l.load), text: l.text })),
        },
    };
}

// The load-script checksums of a profile's THUGPRO online levels (none with --compat none).
export function thugproLevelLoads(profile: ProfileName = "thugpro"): Set<number> {
    const section = load(profile).section(TOOL, SECTION) as { levels?: { load?: string }[] };
    const out = new Set<number>();
    for (const level of section.levels ?? []) {
        if (typeof level.load === "string" && /^0x[0-9a-f]{8}$/i.test(level.load)) {
            out.add(Number.parseInt(level.load, 16) >>> 0);
        }
    }
    return out;
}

function main(argv: readonly string[]): number {
    const extract = argv.includes("--extract");
    const folder = argv.find((a) => !a.startsWith("--")) ?? path.join(process.env.LOCALAPPDATA ?? "", "THUG Pro");
    const levels = readInstall(folder);
    print(`${folder}: ${levels.length} online levels`);
    for (const l of levels) print(`  ${hex(l.load)}  ${l.text}`);
    if (extract) {
        const file = profileFileToWrite(TOOL);
        fs.writeFileSync(file, `${jsonText(sectionData(levels), 2)}\n`);
        print(`written: ${file}`);
        return 0;
    }
    const known = thugproLevelLoads();
    const install = new Set(levels.map((l) => l.load));
    const same = known.size === install.size && [...known].every((l) => install.has(l));
    print(`${profileFile(TOOL)}: ${same ? "up to date" : "out of date - run with --extract"}`);
    return same ? 0 : 2;
}

if (isMain(import.meta.url)) {
    helpFromHeader(import.meta.url);
    process.exitCode = main(process.argv.slice(2));
}
