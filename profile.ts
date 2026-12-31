// NOT ORIGINAL - the THUGPRO compatibility profile: the data that makes our generated files agree with THUGPRO's for
// online play (thugpro/README.md: the register, every TP-n entry; thugpro/<tool>.json: its data, one file per
// converter), on thug2-level-converter-core's profile mechanism (compat/compat.ts: Profile, none, entryList). The
// converters' --compat choices are this module's PROFILES (round NETSCOPE - the user: THUGPRO's edits in network games
// only; the exception: kill zones and restarts follow THUGPRO in free skate too):
//   thugpro      everything: what a network game plays (the default - a converter then makes the other two too:
//                core level_port/mode_layers.ts);
//   free-skate   what acts outside network games: the sections a file's `scopes` list as identity, restarts and
//                kill_zones (its restart sections' edits to Restart nodes only: restartsOnly), of THUGPRO's own content
//                the rows it lists;
//   identity     only what a level has one of whatever the mode - its name, its frame, its files' form: the source
//                game's level under the ids the other two use;
//   none         no compatibility data: the source game's level.
//
//   const profile = compat.load("thugpro");        // compat: this module, imported by name
//                                                  // (thug2-thugpro-compat/profile.ts) in another repository
//   profile.section("thaw_levels", "level_names")  ->  {Z_CH: "skatepark", ...}

import * as path from "node:path";
import { fileURLToPath } from "node:url";
import * as core from "thug2-level-converter-core/compat/compat.ts";
import { quotedText } from "thug2-level-converter-core/lib/text.ts";

export { type Entry, OPS, type Op, Profile } from "thug2-level-converter-core/compat/compat.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPOSITORY = "thug2-thugpro-compat";
export const PROFILES = ["thugpro", "free-skate", "identity", "none"] as const;
export type ProfileName = (typeof PROFILES)[number];

// The folder of the profile's files (thugpro/: the register - README.md - and its data).
export const profileFolder = (): string => path.join(HERE, "thugpro");

export function load(name: string): core.Profile {
    if (!(PROFILES as readonly string[]).includes(name)) {
        throw new RangeError(`no compatibility profile ${quotedText(name)} (${PROFILES.join(", ")})`);
    }
    if (name === "none") return core.none();
    return name === "thugpro" ? new core.Profile(name, profileFolder()) : new ScopedProfile(name, profileFolder());
}

// Which of a data file's sections act where (its `scopes`): every section is in one of the lists.
export interface Scopes {
    identity: string[]; // one per level, whatever the mode
    restarts: string[]; // free skate too: spawns, and other nodes' edits where the node is a Restart
    kill_zones: string[]; // free skate too
    thugpro_new: string[]; // the register rows of thugpro_new's entries that are restarts or kill zones
    network: string[]; // network games only
}

export function scopesOf(file: Readonly<Record<string, unknown>>): Scopes {
    const s = (file.scopes ?? {}) as Partial<Scopes>;
    return {
        identity: s.identity ?? [],
        restarts: s.restarts ?? [],
        kill_zones: s.kill_zones ?? [],
        thugpro_new: s.thugpro_new ?? [],
        network: s.network ?? [],
    };
}

// "free-skate" and "identity": the register's files with only the sections of their scope.
class ScopedProfile extends core.Profile {
    private readonly scoped = new Map<string, Record<string, unknown>>();

    override file(tool: string): Record<string, unknown> {
        const had = this.scoped.get(tool);
        if (had !== undefined) return had;
        const all = super.file(tool);
        const scopes = scopesOf(all);
        const freeSkate = this.name === "free-skate";
        const keep = new Set([...scopes.identity, ...(freeSkate ? [...scopes.restarts, ...scopes.kill_zones] : [])]);
        const out = Object.fromEntries(Object.entries(all).filter(([k]) => k.startsWith("_") || keep.has(k)));
        const own = all.thugpro_new as { entries?: core.Entry[] } | undefined;
        if (freeSkate && scopes.thugpro_new.length && own?.entries !== undefined)
            out.thugpro_new = { ...own, entries: own.entries.filter((e) => scopes.thugpro_new.includes(e.id)) };
        this.scoped.set(tool, out);
        return out;
    }
}

// Whether a profile's node edits are for Restart nodes only (free skate's: a register section of moved, flagged, removed
// or added nodes holds every kind of node).
export const restartsOnly = (profile: core.Profile): boolean => profile.name === "free-skate";

// The two sections of a differences file (thugpro/<tool>.json) written as entry lists (core.entryList: {id, op,
// target, why, ...}):
//   thugpro_new   THUGPRO's own content (not in any source game) - a THUGPRO profile section like the TP-n ones
//                 (`--compat none` leaves it out);
//   port_changes  this project's own changes to a source game's levels (neither the source game's nor THUGPRO's):
//                 not THUGPRO data, so applied whatever the profile (`--compat none` too); a converter's
//                 `--no-port-changes` leaves them out (the source game's data as it is).

// A tool's port_changes (from the THUGPRO profile's folder - the game's differences file - whatever profile is in use).
export function portChanges(tool: string): core.Entry[] {
    return core.entryList(load("thugpro").file(tool).port_changes, `thugpro\\${tool}.json port_changes`);
}

// A profile's thugpro_new entries for a tool (none with --compat none).
export function thugproNew(profile: core.Profile, tool: string): core.Entry[] {
    return core.entryList(profile.file(tool).thugpro_new, `${profile.name}\\${tool}.json thugpro_new`);
}

// thugpro\<tool>.json, the file a tool reads (and its THUGPRO comparison's --extract-thugpro rewrites).
export const profileFile = (tool: string): string => path.join(profileFolder(), `${tool}.json`);

// profileFile for a tool that rewrites it: this repository's own clone only (an installed copy in a project's
// node_modules exits with a message: core.fileToWrite - README, "Changing it").
export const profileFileToWrite = (tool: string): string => core.fileToWrite(profileFile(tool), REPOSITORY);
