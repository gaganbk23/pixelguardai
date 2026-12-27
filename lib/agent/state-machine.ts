const next = {
  CREATED: ['PLANNING'], PLANNING: ['PLAN_READY'], PLAN_READY: ['GENERATING','INSPECTING','REPAIRING'],
  GENERATING: ['GENERATED'], GENERATED: ['INSPECTING'],
  INSPECTING: ['REPAIRING','WAITING_FOR_USER','COMPLETED','NEEDS_REVIEW'],
  REPAIRING: ['REINSPECTING'], REINSPECTING: ['REPAIRING','WAITING_FOR_USER','COMPLETED','NEEDS_REVIEW'],
  WAITING_FOR_USER: ['REPAIRING','COMPLETED'], NEEDS_REVIEW: ['REPAIRING','COMPLETED'],
  COMPLETED: [], FAILED: [], CANCELLED: [],
} as const;
export type State = keyof typeof next;
export function move(from: State, to: State): State {
  const open = next[from] as readonly State[];
  if (open.includes(to) || (open.length && (to === 'FAILED' || to === 'CANCELLED'))) return to;
  throw new Error(`Invalid transition ${from} -> ${to}`);
}
