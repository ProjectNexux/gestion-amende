/** Translate database capacity failures without exposing internal queries or file paths. */
export function documentSaveError(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (/53100|no space left on device|disk[_ ]full|exceed_db_size_quota/i.test(message)) {
    return {
      error: "Le stockage de la base de données est plein. Le classement est bloqué tant que la capacité de l’hébergement n’a pas été augmentée ou que de l’espace n’a pas été libéré. Le scan d’origine est conservé.",
      code: "DATABASE_STORAGE_FULL",
      status: 507,
    };
  }
  return { error: fallback, code: "DOCUMENT_SAVE_FAILED", status: 500 };
}
