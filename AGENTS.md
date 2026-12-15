# Publication et réception des scans

- Préparer chaque publication à partir d’une copie complète de la version actuellement en production, puis appliquer uniquement les changements de la tâche. Le dossier de travail contient des modifications non publiées.
- Ne jamais remplacer `vercel.json` par une configuration contenant seulement `buildCommand` : cela supprime les tâches automatiques de réception des scans.
- Conserver les deux tâches `crons` et les durées des fonctions dans `vercel.json`. Compiler avec `npm run build`, qui exécute `scripts/verify-release-config.cjs`. Ne pas exécuter de synchronisation du schéma lors d’une simple publication.
- Après publication, vérifier via l’hébergement que les définitions des tâches automatiques sont effectivement actives, notamment `/api/scan-email/poll` toutes les cinq minutes. Une compilation réussie ne suffit pas.
- Les reprises d’import et de classement conservent les fichiers originaux, respectent l’organisation propriétaire et ne transmettent aucun courrier aux clients.
