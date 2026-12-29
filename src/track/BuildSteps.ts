/** Boot and immediate race starts drain the same steps the lobby runs over multiple frames. */
export function finishBuild<T>(steps: Generator<void, T>): T {
  let result = steps.next();
  while (!result.done) result = steps.next();
  return result.value;
}
