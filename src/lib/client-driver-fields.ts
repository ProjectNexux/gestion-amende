export const CLIENT_DRIVER_FIELDS = [
  { name: "prenom", label: "Prénom", required: true },
  { name: "nom", label: "Nom", required: true },
  { name: "dateNaissance", label: "Date de naissance", type: "date" },
  { name: "lieuNaissance", label: "Lieu de naissance" },
  { name: "adresse", label: "Adresse" },
  { name: "codePostal", label: "Code postal" },
  { name: "ville", label: "Ville" },
  { name: "pays", label: "Pays" },
  { name: "numPermis", label: "Numéro du permis de conduire" },
  { name: "dateObtention", label: "Date d’obtention du permis", type: "date" },
  { name: "telephone", label: "Téléphone", type: "tel" },
  { name: "email", label: "Adresse e-mail", type: "email" },
] as const;
export type ClientDriverValues = Partial<Record<(typeof CLIENT_DRIVER_FIELDS)[number]["name"], string | null>>;
// Explicit selection keeps identity-document bytes off list pages and browser form props.
export const CLIENT_DRIVER_SELECT = {
  id: true, nom: true, prenom: true, dateNaissance: true, lieuNaissance: true,
  adresse: true, codePostal: true, ville: true, pays: true, numPermis: true,
  dateObtention: true, telephone: true, email: true,
} as const;
