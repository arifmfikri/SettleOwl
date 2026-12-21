let tail: Promise<void> = Promise.resolve();
export function serial<T>(task: () => Promise<T>): Promise<T> {
  const result = tail.then(task);
  tail = result.then(() => undefined, () => undefined);
  return result;
}
