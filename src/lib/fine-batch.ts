type SendResult = { success: true; skipped?: boolean; notificationWarning?: string } | { success: false; error: string };
export type FineBatchOutcome = { id: string; status: string; message?: string };
/** One request per fine: bounded work, no automatic retries after an ambiguous response. */
export async function runFineBatch(ids: string[], alreadyCompleted: Set<string>, send: (id: string) => Promise<SendResult>, progress: (index: number, total: number, outcomes: FineBatchOutcome[]) => void) {
  const pending = [...new Set(ids)].filter(id => !alreadyCompleted.has(id));
  const completed: string[] = [], problems: string[] = [], warnings: string[] = [], outcomes: FineBatchOutcome[] = [];
  for (let index = 0; index < pending.length; index++) {
    progress(index + 1, pending.length, [...outcomes]);
    const id = pending[index];
    try {
      const result = await send(id);
      if (result.success) {
        completed.push(id);
        outcomes.push({ id, status: result.skipped ? "Déjà transmise — ignorée" : "Transmise", message: result.notificationWarning });
        if (result.notificationWarning) warnings.push(result.notificationWarning);
      } else { problems.push(result.error); outcomes.push({ id, status: "À reprendre", message: result.error }); }
    } catch {
      const message = "Résultat incertain : vérifiez son état avant de réessayer.";
      problems.push(message); outcomes.push({ id, status: "À vérifier", message });
    }
    progress(index + 1, pending.length, [...outcomes]);
  }
  return { completed, problems, warnings, outcomes };
}
