// One press at a time for a menu action that answers later; an action that answers at once just finishes.
export function waitingPress(run: () => unknown, on: { busy: (busy: boolean) => void; done: () => void }) {
  let running = false;
  return () => {
    if (running) return;
    let answer: unknown;
    try {
      answer = run();
    } catch {
      return on.done();
    }
    if (!(answer instanceof Promise)) return on.done();
    running = true;
    on.busy(true);
    const settle = () => {
      running = false;
      on.busy(false);
      on.done();
    };
    answer.then(settle, settle);
  };
}
