const fs = require('node:fs');
const path = require('node:path');
function verifyReleaseConfig(config) {
  const definitions = config.crons ?? [];
  if (!definitions.some(job => job.path === '/api/scan-email/poll' && job.schedule === '*/5 * * * *')) throw Error('La relève automatique des scans toutes les 5 minutes est absente de vercel.json. Publication bloquée.');
  if (!definitions.some(job => job.path === '/api/cron/pub-cleanup')) throw Error('La tâche de maintenance existante est absente de vercel.json. Publication bloquée.');
  if (!definitions.some(job => job.path === '/api/cron/document-digest' && job.schedule === '*/10 * * * *')) throw Error('Tâche de récapitulatif quotidien absente ou modifiée.');
  for (const route of ['poll', 'process']) {
    if ((config.functions?.[`src/app/api/scan-email/${route}/route.ts`]?.maxDuration ?? 0) < 300) throw Error(`La durée de traitement des scans (${route}) doit rester à 300 secondes.`);
  }
}
module.exports = { verifyReleaseConfig };
if (require.main === module) {
  try { verifyReleaseConfig(JSON.parse(fs.readFileSync(path.resolve(process.argv[2] ?? 'vercel.json'), 'utf8'))); console.log('Configuration des traitements automatiques vérifiée.'); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
