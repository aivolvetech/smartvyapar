/** Snapshot the keys before invalidation; callbacks may remove entries. */
export function invalidateMatchingSessions<T>(sessions: ReadonlyMap<number,T>, matches: (entry:T)=>boolean, invalidate:(senderId:number)=>void): void {
  const targets = [...sessions].filter(([,entry])=>matches(entry)).map(([id])=>id);
  for (const id of targets) invalidate(id);
}
