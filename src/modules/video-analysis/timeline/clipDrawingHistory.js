// Each gesture is one reversible change. A different frame, source or
// externally updated playlist must never receive an old snapshot.
export function drawingHistory(getDrawings, changeDrawings, current, position) {
  const past = [], future = [];
  const matches = entry => entry && current(entry) && entry.expected === JSON.stringify(getDrawings());
  const snapshot = (drawings, at) => ({
    ...at, drawings, expected:JSON.stringify(getDrawings())
  });
  function commit(next) {
    const before=getDrawings();
    const at=position();
    if (!matches(past.at(-1))) past.length=0;
    changeDrawings(next);
    const entry=snapshot(before,at);
    if (entry.expected===JSON.stringify(before)) return;
    future.length=0;
    past.push(entry);
    if (past.length>40) past.shift();
  }
  function restore(from,to) {
    const entry=from.at(-1);
    if (!matches(entry)) return;
    const before=getDrawings();
    changeDrawings(entry.drawings);
    from.pop();
    to.push(snapshot(before,{atMs:entry.atMs,sourceId:entry.sourceId}));
  }
  return {
    commit,
    canUndo:()=>matches(past.at(-1)) || getDrawings().some(current),
    canRedo:()=>!!matches(future.at(-1)),
    undo(){
      if (matches(past.at(-1))) return restore(past,future);
      // Previously saved frames have no local undo history.
      const before=getDrawings(), i=before.findLastIndex(current);
      if (i<0) return;
      if (!matches(future.at(-1))) future.length=0;
      past.length=0;
      changeDrawings(before.filter((_,index)=>index!==i));
      future.push(snapshot(before,position()));
    },
    redo:()=>restore(future,past),
  };
}
