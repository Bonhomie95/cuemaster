/** Shared rack ledger. Local matches additionally enforce contact and rail fouls. */
import { pocketCushions, type Event } from "../physics/engine";
export type Group = "solids" | "stripes";
export const groupOf = (id: number): Group | null =>
  id >= 1 && id <= 7 ? "solids" : id >= 9 && id <= 15 ? "stripes" : null;
/**
 * House rules that tighten up the venue ladder. A table plays one of these, fixed by the server
 * for the match (classic whenever either phone is too old to know the others).
 */
export const RULES = [
  { name: "Classic", short: "" },
  { name: "Call the 8", short: "The 8 goes in the pocket you call" },
  { name: "Call every pocket", short: "Only the called pocket counts" },
  { name: "Last pocket", short: "The 8 goes where your last ball went" },
  { name: "Bank the 8", short: "The 8 comes off a cushion" },
];
/** The highest tier this build plays; sent to the server so it never seats a rule it cannot. */
export const RULES_KNOWN = RULES.length - 1;
export class Progress {
  turn = 0;
  groups: [Group | null, Group | null] = [null, null];
  returned: number[] = [];
  shotPots: number[] = [];
  scratch = false;
  finished = false;
  strict = false;
  foul = "";
  firstContact: number | null = null;
  railAfterContact = false;
  rails: number[] = [];
  breakChoice: "eight" | "illegal" | "foul" | null = null;
  breakShooter = 0;
  groupClearBeforeShot = false;
  openEightAllowedBeforeShot = false;
  /** The table's tier in RULES; 0 plays every rule exactly as before tiers existed. */
  rules = 0;
  /** The pocket named for the shot being played, or null. */
  called: number | null = null;
  /** Where each potted ball dropped, by ball number. */
  pocketOf: Record<number, number> = {};
  /** Cushions the 8 touched on this shot (engine numbering). */
  eightRails: number[] = [];
  /** Balls this shot dropped outside the called pocket: they stay down but keep nothing. */
  uncalled: number[] = [];
  /** Whether the shooter is on the 8 and must name its pocket before playing it. */
  eightCall() {
    return this.rules >= 1 && !this.targetWarning(8);
  }
  /** The pocket the shooter's last group ball went in: the 8's only pocket at Last pocket. */
  lastPocket(player = this.turn) {
    const g = this.groups[player];
    for (let i = this.returned.length - 1; i >= 0; i--) {
      const id = this.returned[i];
      if (g && groupOf(id) === g && this.pocketOf[id] !== undefined)
        return this.pocketOf[id];
    }
    return null;
  }
  targetWarning(
    id: number,
    isBreak = false,
    rackIds = Array.from({ length: 15 }, (_, i) => i + 1),
  ): string | null {
    if (isBreak) return null;
    const own = this.groups[this.turn];
    const cleared = (g: Group) =>
      rackIds
        .filter((n) => groupOf(n) === g)
        .every((n) => this.returned.includes(n));
    if (!own)
      return id === 8 && !cleared("solids") && !cleared("stripes")
        ? "8 ball is not available yet"
        : null;
    if (cleared(own)) return id === 8 ? null : "Play the 8 ball now";
    return groupOf(id) === own
      ? null
      : id === 8
        ? "Clear your balls before the 8"
        : "Opponent’s ball · wrong first contact";
  }
  begin(called: number | null = null) {
    this.called = called;
    this.eightRails = [];
    this.uncalled = [];
    this.openEightAllowedBeforeShot =
      !this.groups[this.turn] && !this.targetWarning(8);
    this.shotPots = [];
    this.scratch = false;
    this.foul = "";
    this.firstContact = null;
    this.railAfterContact = false;
    this.rails = [];
    const g = this.groups[this.turn];
    this.groupClearBeforeShot =
      !!g &&
      Array.from({ length: 15 }, (_, i) => i + 1)
        .filter((id) => groupOf(id) === g)
        .every((id) => this.returned.includes(id));
  }
  contact(e: Event) {
    if (
      e.type === "ball" &&
      this.firstContact === null &&
      (e.a === 0 || e.b === 0)
    )
      this.firstContact = e.a === 0 ? e.b! : e.a;
    if (e.type === "rail") {
      if (this.firstContact !== null) this.railAfterContact = true;
      if (e.a !== 0 && !this.rails.includes(e.a)) this.rails.push(e.a);
      // Jaws report -1: rattling in is not a bank.
      if (e.a === 8 && (e.at ?? -1) >= 0 && !this.eightRails.includes(e.at!))
        this.eightRails.push(e.at!);
    }
  }
  pocket(id: number, at?: number) {
    if (at !== undefined) this.pocketOf[id] = at;
    if (id === 0) {
      this.scratch = true;
      return;
    }
    if (!this.returned.includes(id)) {
      this.returned.push(id);
      this.shotPots.push(id);
    }
  }
  finish(isBreak: boolean) {
    this.foul = this.scratch ? "Cue-ball scratch" : "";
    if (this.strict && this.firstContact === null)
      this.foul = "No object-ball contact";
    if (isBreak) {
      this.breakShooter = this.turn;
      if (this.shotPots.includes(8)) {
        this.breakChoice = "eight";
        if (this.foul) this.turn = 1 - this.turn;
        return;
      }
      if (this.strict && !this.shotPots.length && this.rails.length < 4) {
        // Named, so the table can say why the opponent has ball in hand.
        this.foul ||= "Illegal break";
        this.breakChoice = "illegal";
        this.turn = 1 - this.turn;
        return;
      }
      if (this.strict && this.foul) {
        this.breakChoice = "foul";
        this.turn = 1 - this.turn;
        return;
      }
      if (this.scratch || !this.shotPots.length) this.turn = 1 - this.turn;
      return;
    }
    if (this.strict && this.firstContact !== null) {
      const own = this.groups[this.turn];
      const correct = own
        ? this.groupClearBeforeShot
          ? this.firstContact === 8
          : groupOf(this.firstContact) === own
        : this.firstContact !== 8 || this.openEightAllowedBeforeShot;
      if (!correct) this.foul = "Wrong ball contacted first";
      if (!this.shotPots.length && !this.railAfterContact)
        this.foul = "No rail after contact";
    }
    // The eight cannot be won by also clearing the last group ball on this stroke.
    if (this.shotPots.includes(8)) {
      // Past Classic the 8 must drop where it was called: at Last pocket that is where the
      // shooter's last ball went, and at Bank the 8 it must come off a cushion that is not
      // one of the pocket's own.
      if (this.rules > 0 && this.groupClearBeforeShot && !this.foul) {
        const at = this.pocketOf[8],
          last = this.rules === 3 ? this.lastPocket() : null;
        if (at !== this.called || (last !== null && at !== last))
          this.foul = "8 ball in the wrong pocket";
        else if (
          this.rules === 4 &&
          !this.eightRails.some((c) => !pocketCushions(at).includes(c))
        )
          this.foul = "8 ball not banked";
      }
      this.finished = true;
      return;
    }
    // Calling every pocket: only a ball in the called pocket keeps the table or claims a group.
    const scoring =
      this.rules >= 2
        ? this.shotPots.filter((id) => this.pocketOf[id] === this.called)
        : this.shotPots;
    this.uncalled = this.shotPots.filter((id) => !scoring.includes(id));
    if (!this.foul && !this.groups[this.turn]) {
      const group = scoring.map(groupOf).find(Boolean);
      if (group) {
        this.groups[this.turn] = group;
        this.groups[1 - this.turn] = group === "solids" ? "stripes" : "solids";
      }
    }
    const own = this.groups[this.turn];
    if (
      this.foul ||
      !scoring.some((id) => (own ? groupOf(id) === own : groupOf(id) !== null))
    )
      this.turn = 1 - this.turn;
    // Worth a word only when it cost the table.
    else this.uncalled = [];
  }
  copy() {
    const p = new Progress();
    Object.assign(p, this);
    p.groups = [...this.groups];
    p.returned = [...this.returned];
    p.shotPots = [...this.shotPots];
    p.rails = [...this.rails];
    p.pocketOf = { ...this.pocketOf };
    p.eightRails = [...this.eightRails];
    p.uncalled = [...this.uncalled];
    return p;
  }
}
