// V15 originals: the film as made for Company OS. Plain data (no Remotion
// imports) so the Node template spec and the film share one source.

/** Length of every shot in frames, in order: the film's timeline is fixed (30 fps). */
export const V15_SHOT_FRAMES = {
  open: 40, company: 60, knows: 54, person: 70, scattered: 74, across: 96, turn: 72, reveal: 84, picture: 88,
  owned: 78, recorded: 78, yours: 84, theres: 26, better: 32, run: 62, end: 110,
};
export type V15ShotId = keyof typeof V15_SHOT_FRAMES;

/** Copy shown on screen. Every key can be replaced per render (see slots.ts). */
export const V15_DEFAULT_SLOTS = {
  brand: "Company OS",
  tagline: "Your company, thinking clearly.",
  /** One serif phrase per shot, handed from horizon to horizon; read in this order they form the script. */
  phrases: {
    company: "Your company",
    knows: "knows more",
    person: "than any one person.",
    scattered: "But it's scattered",
    across: "across tools, threads, and heads.",
    turn: "What if it all came together?",
    picture: "gives your AI the whole picture.",
    owned: "Every request, owned.",
    recorded: "Every step, recorded.",
    yours: "Every decision, yours.",
    theres: "There's",
    better: "a better way",
    run: "to run a company.",
  },
  /** The card that settles onto the rim in "owned". */
  request: { label: "REQUEST · FINANCE", title: "Pay Northwind invoice 2291", ownerInitials: "LK", owner: "Owner · Lena K.", due: "Due Oct 30" },
  /** Four ticks a clay dot lights along the rim in "recorded". */
  ticks: [{ time: "09:12", label: "received" }, { time: "09:13", label: "matched to PO" }, { time: "11:40", label: "evidence attached" }, { time: "14:14", label: "approved" }],
  approve: { button: "Approve", done: "Approved" },
};
export type V15Slots = typeof V15_DEFAULT_SLOTS;
