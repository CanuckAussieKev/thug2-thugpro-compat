// NOT ORIGINAL - TP-76: a shared level's kill zones as THUGPRO's port of it has them, in every mode (round TPSCRIPTS,
// the user's decision 2026-12-08: "kill zones follow THUGPRO in every mode, single-player included" - THUGPRO's levels
// were checked and played by hand; our own kill zones stopped players getting around THAW's areas). By reference: read
// from the user's THUGPRO install when converting, never stored in a repository.
//
// A kill zone is a node whose TriggerScript kills the skater: THUG2's SK3_KillSkater / SK3_KillSkater_Water (and their
// kin), or KillSkater itself, called by the trigger script or by a script it calls (a few calls deep: THUGPRO's
// BH_OB, EL_Deniedoutofbounds, ALF_SI_KillSkater_Shark, Z_MA_ProtectElevator...). For every trigger script of our
// level that THUGPRO's level defines too, the kill is THUGPRO's: its kind (normal, water, instant), the restart it
// names (nodename= / node=, a <param> taken from the caller) and Bail; none named - KillSkater's own choice, the first
// restart the trigger node links, nothing when it links none (the skater bails where it is). A trigger script THUGPRO's
// level defines without a kill (empty, or calling only scripts THUGPRO emptied) is no kill zone in ours either; one ours
// doesn't kill with that THUGPRO's does becomes one. Our own messages, colours, death sound and NoMessage stay. Ours is
// left as it is where it already does what THUGPRO's does - the same kind, restart and Bail (round TPRULES: the
// converters port the source game's kills whole, so this carries THUGPRO's own edits only).
//
// Kept ours (reported): a THUGPRO restart (any node: KillSkater takes a waypoint too) our level hasn't; a water kill with
// no restart - THUG2's water kill hides the skater and pauses its physics until a restart puts it back
// (SK3_Killskater_Finish), so with none it would stay hidden for good: THUGPRO's San Francisco oceans and London river
// edge (for the user's decision); and a THUGPRO script with no kill that does something else (Zoo's
// TRGP_LeavingArea02Script, THUGPRO_Televator) - never emptied: ours, the source game's, stays (round TPRULES).

import { nameValue } from "thug2-level-converter-core/level_port/nodes.ts";
import * as qb from "thug2-level-converter-core/level_port/qb.ts";
import { Name, Struct } from "thug2-level-converter-core/level_port/qb.ts";
import { CFUNC_NAMES } from "thug2-level-converter-core/level_port/thug2_cfuncs.ts";
import { readDefs, type ThugproScripts } from "./thugpro_goals.ts";
import { nodeArray } from "./thugpro_nodes.ts";

type How = "normal" | "water" | "pungee" | "instant";
interface Kill {
    how: How;
    restart: number | null; // a name checksum (nodename= / node=), null: KillSkater's own choice
    bail: boolean;
}
interface Args {
    flags: Set<number>;
    values: Map<number, number>; // key -> a name checksum
}

const ck = qb.checksum;
const KILLERS = new Map<number, How>([
    [ck("SK3_KillSkater"), "normal"],
    [ck("SK3_KillSkater_Pungee"), "pungee"],
    [ck("SK3_KillSkater_Water"), "water"],
    [ck("SK3_Killskater_Finish"), "normal"],
    [ck("KillSkater"), "instant"],
]);
// (commands with "kill" in the name that kill no skater - never followed)
const NOT_FOLLOWED = new Set(
    ["Kill", "KillSpawnedScript", "Obj_KillSpawnedScript", "KillSkaterCamAnim", "THUGPRO_SafeKill", "Die"].map(ck),
);
const K = {
    nodename: ck("nodename"),
    node: ck("node"),
    water: ck("water"),
    bail: ck("Bail"),
    trigger: ck("TriggerScript"),
    name: ck("Name"),
    cls: ck("Class"),
    restart: ck("Restart"),
};
// tokens: 0x01 line end, 0x16 name, 0x07 =, 0x2c <...>, 0x2d <param>, 0x23 / 0x24 script / endscript, 0x47 if,
// 0x48 else, 0x28 endif, 0x39 not, 0x03 / 0x04 { }
const SKIP_HEAD = new Set([0x47, 0x48, 0x28, 0x39, 0x0e, 0x20, 0x21, 0x22]);

// A script's statements: [the called name, the tokens after it, the GotParam conditions it runs under] (a statement's
// first name after if / not / else). A condition: `if GotParam X` / `if NOT GotParam X` (want: whether X must be
// given; else flips it); any other if: param null (both branches may run).
interface Cond {
    param: number | null;
    want: boolean;
    goal?: boolean; // (if GoalManager_...: its true branch runs only while a goal is on - free skate's isn't)
}
const GOT_PARAM = ck("GotParam");
const SKATER = ck("skater");
const GOAL_NAMES = new Map(
    [
        "GoalManager_GoalIsActive",
        "GoalManager_HasActiveGoals",
        "GoalManager_GetActiveGoalId",
        "GoalManager_CanStartGoal",
    ].map((t) => [ck(t), t]),
);
function statements(code: Buffer): [number, qb.Token[], Cond[]][] {
    const toks = [...qb.tokens(Buffer.concat([code, Buffer.from([0])]), true)];
    const out: [number, qb.Token[], Cond[]][] = [];
    const conds: Cond[] = [];
    let line: qb.Token[] = [];
    const flush = (): void => {
        const first = line[0]?.[1];
        if (first === 0x48 && conds.length) {
            const top = conds[conds.length - 1]!;
            conds[conds.length - 1] = { param: top.param, want: !top.want };
        } else if (first === 0x28) conds.pop();
        let i = 0;
        while (i < line.length && SKIP_HEAD.has(line[i]![1])) i++;
        // (`skater:command ...`: the skater's command - THUGPRO's SJ_VertKillBox, HH's SE_DrumKill)
        if (line[i]?.[1] === 0x16 && line[i]![2].readUInt32LE(0) === SKATER && line[i + 1]?.[1] === 0x42) i += 2;
        const head = line[i];
        if (head && head[1] === 0x16 && line[i + 1]?.[1] !== 0x07 && line[i + 1]?.[1] !== 0x42)
            out.push([head[2].readUInt32LE(0), line.slice(i + 1), [...conds]]);
        if (first === 0x47) {
            const not = line[1]?.[1] === 0x39;
            const name = line[not ? 2 : 1];
            const param = line[not ? 3 : 2];
            const isGot =
                name?.[1] === 0x16 &&
                name[2].readUInt32LE(0) === GOT_PARAM &&
                param?.[1] === 0x16 &&
                line.length === (not ? 4 : 3);
            const goal = name?.[1] === 0x16 && /^goalmanager_/i.test(GOAL_NAMES.get(name[2].readUInt32LE(0)) ?? "");
            conds.push(isGot ? { param: param![2].readUInt32LE(0), want: !not } : { param: null, want: !not, goal });
        }
        line = [];
    };
    let depth = 0; // (inside { } / [ ]: a statement's structure goes on over its line ends)
    for (const t of toks.slice(2)) {
        if (t[1] === 0x03 || t[1] === 0x05) depth++;
        else if ((t[1] === 0x04 || t[1] === 0x06) && depth > 0) depth--;
        if (t[1] === 0x24 || t[1] === 0x00 || (depth === 0 && (t[1] === 0x01 || t[1] === 0x02))) flush();
        else if (t[1] !== 0x01 && t[1] !== 0x02) line.push(t);
    }
    flush();
    return out;
}

function argsOf(rest: qb.Token[], caller: Args): Args {
    const out: Args = { flags: new Set(), values: new Map() };
    for (let i = 0; i < rest.length; i++) {
        const [, t, p] = rest[i]!;
        if (t === 0x2c) {
            for (const f of caller.flags) out.flags.add(f);
            for (const [k, v] of caller.values) if (!out.values.has(k)) out.values.set(k, v);
        } else if (t === 0x16) {
            const key = p.readUInt32LE(0);
            if (rest[i + 1]?.[1] === 0x07) {
                const v = rest[i + 2];
                if (v?.[1] === 0x16) out.values.set(key, v[2].readUInt32LE(0));
                else if (v?.[1] === 0x2d && rest[i + 3]?.[1] === 0x16) {
                    const from = caller.values.get(rest[i + 3]![2].readUInt32LE(0));
                    if (from !== undefined) out.values.set(key, from);
                    i += 1;
                }
                i += 2;
            } else out.flags.add(key);
        }
    }
    return out;
}

const NO_ARGS: Args = { flags: new Set(), values: new Map() };
const CFUNCS: ReadonlySet<number> = new Set(CFUNC_NAMES.map(ck));

export class ThugproKills {
    readonly kills = new Map<number, Kill | null>(); // THUGPRO's trigger script -> its kill (null: none)
    readonly restarts = new Set<number>(); // THUGPRO's restart node names
    // (trigger script -> the restart its nodes link first - KillSkater's own choice; null when none or they differ)
    readonly linked = new Map<number, number | null>();
    readonly nodeTriggers = new Map<number, number | null>(); // (THUGPRO's node -> its TriggerScript, null none)
    // (a trigger script with no kill that does something else: its first call - round TPRULES)
    readonly work = new Map<number, number>();
    readonly names: Map<number, string>;
    private readonly find: (s: number) => Buffer | undefined;

    constructor(tp: ThugproScripts, key: string) {
        const files = tp.levelFiles(key) ?? [];
        const level = readDefs(files);
        this.names = new Map([...tp.global.names, ...tp.levelNames, ...level.names]);
        this.find = (s) => level.scripts.get(s)?.code ?? tp.global.scripts.get(s)?.code;
        const triggers = new Set<number>();
        for (const [f, d] of files) {
            if (!/\\[^\\]+\.qb$/i.test(f) || /_scripts\.qb$|_sfx\.qb$|_thugpro\.qb$/i.test(f)) continue;
            try {
                const [array] = nodeArray(d, f);
                const restartAt = (i: number): number | null => {
                    const m = array[i];
                    if (!(m instanceof Struct)) return null;
                    const name = m.get("Name");
                    const cls = m.get("Class");
                    return name instanceof Name && cls instanceof Name && cls.value === K.restart ? name.value : null;
                };
                for (let i = 0; i < array.length; i++) {
                    const n = array[i];
                    if (!(n instanceof Struct)) continue;
                    const r = restartAt(i);
                    if (r !== null) this.restarts.add(r);
                    const t = n.get("TriggerScript");
                    const nodeName = n.get("Name");
                    if (nodeName instanceof Name)
                        this.nodeTriggers.set(nodeName.value, t instanceof Name ? t.value : null);
                    if (!(t instanceof Name)) continue;
                    triggers.add(t.value);
                    let pick: number | null = null;
                    const links = n.get("Links");
                    if (Array.isArray(links))
                        for (const l of links) {
                            pick = restartAt(Number(l));
                            if (pick !== null) break;
                        }
                    const had = this.linked.get(t.value);
                    this.linked.set(t.value, had !== undefined && had !== pick ? null : pick);
                }
            } catch {
                // (not a node array file)
            }
        }
        for (const s of triggers) {
            if (!level.scripts.has(s)) continue;
            const kill = this.killOf(s, NO_ARGS, 0);
            this.kills.set(s, kill);
            const work = kill === null ? this.workOf(s, 0) : null;
            if (work !== null) this.work.set(s, work);
        }
    }

    // (the first command a script runs that does something: one of THUG2's own commands, or a script of THUGPRO's that
    // runs one. Not an empty script - THUGPRO's SZ_WaterEdgeKill, SV_RoofKill are emptied on purpose - nor a script
    // THUGPRO doesn't define: THUG2 runs nothing for it (New Jersey's BratRespawn, Kona's KofK_Exit_Area, Zoo's
    // Zoo_KillSkater_Lions are called by THUGPRO's trigger scripts, defined nowhere in its files). null: none)
    private workOf(script: number, depth: number): number | null {
        const code = this.find(script);
        if (code === undefined || depth > 4) return null;
        for (const [called] of statements(code)) {
            if (called === script) continue;
            if (this.find(called) === undefined ? CFUNCS.has(called) : this.workOf(called, depth + 1) !== null)
                return called;
        }
        return null;
    }

    private killOf(script: number, args: Args, depth: number): Kill | null {
        const code = this.find(script);
        if (code === undefined || depth > 4) return null;
        for (const [called, rest, conds] of statements(code)) {
            const runs = conds.every((c) =>
                c.param === null
                    ? !(c.goal && c.want)
                    : (args.flags.has(c.param) || args.values.has(c.param)) === c.want,
            );
            if (!runs) continue;
            const a = argsOf(rest, args);
            const how = KILLERS.get(called);
            if (how !== undefined) {
                const water = how === "normal" && a.flags.has(K.water);
                return {
                    how: water ? "water" : how,
                    restart: a.values.get(K.nodename) ?? a.values.get(K.node) ?? null,
                    bail: a.flags.has(K.bail),
                };
            }
            if (NOT_FOLLOWED.has(called) || called === script || this.find(called) === undefined) continue;
            const k = this.killOf(called, a, depth + 1);
            if (k !== null) return k;
        }
        return null;
    }
}

export interface KillChange {
    script: string;
    before: string; // our command ("" none)
    after: string;
}

// Our kills (trigger script -> the THUG2 command line its script becomes; "" an empty script: no kill) with THUGPRO's
// kill zones: see the header. `nodes`: our converted node array; `names` gets THUGPRO's spellings of what it names.
export function applyKills(
    tpk: ThugproKills,
    kills: ReadonlyMap<number, string>,
    nodes: readonly Struct[],
    names: Map<number, string>,
    laterRestarts: Iterable<number> = [], // (restarts the converter adds after its kills are settled: THPS3's TP-12)
): { kills: Map<number, string>; changes: KillChange[]; report: string[] } {
    const out = new Map(kills);
    const changes: KillChange[] = [];
    const report: string[] = [];
    const ourRestarts = new Set<number>(laterRestarts);
    const ourTriggers = new Set<number>();
    for (const n of nodes) {
        const name = n.get("Name");
        // (any node: KillSkater node= puts the skater at a waypoint too - THUGPRO's Santa Cruz / Sherwood kills name some)
        if (name instanceof Name) ourRestarts.add(name.value);
        const t = n.get("TriggerScript");
        if (t instanceof Name) ourTriggers.add(t.value);
    }
    // (script -> the restart our trigger nodes link first - KillSkater's own choice in ours; null none or they differ)
    const ourLinked = new Map<number, number | null>();
    for (const n of nodes) {
        const t = n.get("TriggerScript");
        if (!(t instanceof Name)) continue;
        let pick: number | null = null;
        const links = n.get("Links");
        if (Array.isArray(links))
            for (const l of links) {
                const m = nodes[Number(l)];
                const name = m?.get("Name");
                const cls = m?.get("Class");
                if (name instanceof Name && cls instanceof Name && cls.value === K.restart) {
                    pick = name.value;
                    break;
                }
            }
        const had = ourLinked.get(t.value);
        ourLinked.set(t.value, had !== undefined && had !== pick ? null : pick);
    }
    // (what our command does: its kind - pungee counted as normal, the same kill but for its sound and messages -,
    // where it puts the skater, Bail)
    const ourKill = (script: number, command: string): { how: How; restart: number | null; bail: boolean } => {
        const head = command.split(" ")[0]!.toLowerCase();
        const how: How =
            head === "killskater"
                ? "instant"
                : head.endsWith("_water") || /\swater\b/i.test(command)
                  ? "water"
                  : "normal";
        const named = /\s(?:nodename|node)=(#?\w+)/.exec(command);
        const restart = named ? nameValue(named[1]!) : (ourLinked.get(script) ?? null);
        return { how, restart, bail: /\sBail\b/i.test(command) };
    };
    const text = (v: number): string => names.get(v) ?? tpk.names.get(v) ?? `#${v.toString(16).padStart(8, "0")}`;
    for (const [script, kill] of [...tpk.kills].sort((a, b) => a[0] - b[0])) {
        if (!ourTriggers.has(script)) continue;
        const before = kills.get(script);
        if (kill === null) {
            if (before === undefined || before === "") continue;
            // (THUGPRO's script does something else, not nothing: not emptied - ours, the source game's kill, stays
            // and is reported; THAW Hollywood's Z_HO_TRGP_ElCapitanTower01Script teleports - round TPRULES)
            const work = tpk.work.get(script);
            if (work !== undefined) {
                report.push(
                    `    kept ours: ${text(script)} - THUGPRO's has no kill but calls ${text(work)}; ours is the source game's`,
                );
                continue;
            }
            out.set(script, "");
            changes.push({ script: text(script), before, after: "" });
            continue;
        }
        // (none named: KillSkater's own choice - the restart THUGPRO's trigger node links; written out unless our trigger
        // nodes link it too - our converter may not keep the source game's links)
        const restart = kill.restart ?? tpk.linked.get(script) ?? null;
        // (our kill doing what THUGPRO's does - the same kind, restart and Bail: ours as it is, its own sound and
        // messages with it; round TPRULES)
        if (before) {
            const o = ourKill(script, before);
            const how = (h: How): How => (h === "pungee" ? "normal" : h);
            if (how(o.how) === how(kill.how) && o.restart === restart && o.bail === kill.bail) continue;
        }
        if (restart !== null && !ourRestarts.has(restart)) {
            report.push(`    kept ours: ${text(script)} - THUGPRO's restart ${text(restart)} isn't in our level`);
            continue;
        }
        if (restart === null && kill.how === "water") {
            report.push(
                `    kept ours: ${text(script)} - THUGPRO's water kill names no restart (the skater would stay hidden)`,
            );
            continue;
        }
        // (our messages, colours, death sound and NoMessage kept - THUG1 New York's kills pass NoMessage, THUGPRO's too)
        const ownArgs = [
            ...(before ?? "").matchAll(
                /(?<=\s)(?:NoMessage\b|(?:message[1-4]|r|g|b|DeathSound)=(?:"[^"]*"|'[^']*'|\S+))/gi,
            ),
        ].map((m) => m[0]);
        const words: string[] = [
            kill.how === "water"
                ? "SK3_KillSkater_Water"
                : kill.how === "instant"
                  ? "KillSkater"
                  : kill.how === "pungee"
                    ? "SK3_KillSkater_Pungee"
                    : "SK3_KillSkater",
        ];
        // (THUGPRO's linked choice that our trigger nodes link too: left to KillSkater, as THUGPRO has it)
        if (restart !== null && !(kill.restart === null && ourLinked.get(script) === restart)) {
            if (!names.has(restart)) names.set(restart, text(restart));
            words.push(`${kill.how === "instant" ? "node" : "nodename"}=${qb.nameText(restart, names)}`);
        }
        // (Bail: THUG2's SK3_Killskater_Finish takes it from any of its kills - London's water kills pass it)
        if (kill.bail && kill.how !== "instant") words.push("Bail");
        if (kill.how !== "instant") words.push(...ownArgs);
        const after = words.join(" ");
        if (after === before) continue;
        out.set(script, after);
        changes.push({ script: text(script), before: before ?? "", after });
    }
    // (a kill zone of ours whose nodes THUGPRO's level has with no trigger script: none there)
    const byScript = new Map<number, number[]>();
    for (const n of nodes) {
        const t = n.get("TriggerScript");
        const name = n.get("Name");
        if (t instanceof Name && name instanceof Name)
            byScript.set(t.value, [...(byScript.get(t.value) ?? []), name.value]);
    }
    for (const [script, command] of kills) {
        if (!command || tpk.kills.has(script) || out.get(script) !== command) continue;
        const ns = byScript.get(script) ?? [];
        if (ns.length && ns.every((v) => tpk.nodeTriggers.has(v) && tpk.nodeTriggers.get(v) === null)) {
            out.set(script, "");
            changes.push({ script: text(script), before: command, after: "" });
        }
    }
    if (changes.length)
        report.unshift(
            `  TP-76 THUGPRO's kill zones: ${changes.length} trigger scripts changed`,
            ...changes.map((c) => `    ${c.script}: ${c.before || "(no kill)"} -> ${c.after || "(no kill)"}`),
        );
    else if (report.length) report.unshift("  TP-76 THUGPRO's kill zones: none changed");
    return { kills: out, changes, report };
}

// The register's switch (a converter's <tool>.json `kill_zones`: {enabled}); the "none" profile has none: off.
export function killSettings(file: Readonly<Record<string, unknown>>): { enabled: boolean } {
    const s = file.kill_zones as { enabled?: boolean } | undefined;
    return { enabled: s?.enabled === true };
}

// THUGPRO's install for TP-76, set by a converter when the register's switch is on (null: our kills as they are).
let INSTALL: ThugproScripts | null = null;
export function useInstall(tp: ThugproScripts | null): void {
    INSTALL = tp;
}

// The level's kills with THUGPRO's kill zones (applyKills) when the install is set; the report lines added to `report`.
export function killZones(
    key: string,
    kills: ReadonlyMap<number, string>,
    nodes: readonly Struct[],
    names: Map<number, string>,
    report: string[],
    laterRestarts: Iterable<number> = [],
): Map<number, string> {
    if (INSTALL === null || !INSTALL.levels.has(key.toLowerCase())) return new Map(kills);
    const r = applyKills(new ThugproKills(INSTALL, key), kills, nodes, names, laterRestarts);
    report.push(...r.report);
    return r.kills;
}
