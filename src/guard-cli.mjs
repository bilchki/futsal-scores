/**
 * Gardien : compare les données publiées au ticket GitHub « Gardien » et le tient à jour.
 * Usage (dans le workflow, avec GH_TOKEN et GITHUB_REPOSITORY) : node src/guard-cli.mjs public/donnees.json
 * Sans GH_TOKEN : affiche seulement ce qu'il ferait. Ne fait jamais échouer le passage du robot.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { findAnomalies, plan } from './guard.mjs';

const TITLE = 'Gardien : données à vérifier';
const file = process.argv[2] ?? 'public/donnees.json';
const now = new Date().toISOString();
const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8' });

try {
  const found = findAnomalies(JSON.parse(readFileSync(file, 'utf8')), now);
  console.log(`Gardien : ${found.list.length} anomalie(s) à vérifier${found.todo.length ? `, ${found.todo.length} réglage(s) de saison à refaire` : ''}`);
  if (!process.env.GH_TOKEN) {
    console.log('Pas de GH_TOKEN : ticket non mis à jour.');
    process.exit(0);
  }
  const repo = process.env.GITHUB_REPOSITORY;
  const open = JSON.parse(gh('issue', 'list', '--repo', repo, '--state', 'open', '--search', `"${TITLE}" in:title`, '--json', 'number,title,body', '--limit', '5'))
    .find((i) => i.title === TITLE);
  const p = plan(found, open, now);
  const tmp = (name, text) => {
    const path = `${process.env.RUNNER_TEMP ?? '.'}/${name}`;
    writeFileSync(path, text);
    return path;
  };
  if (p.action === 'creer') {
    gh('issue', 'create', '--repo', repo, '--title', TITLE, '--body-file', tmp('gardien.md', p.body));
    console.log('Gardien : ticket créé');
  } else if (p.action === 'mettre-a-jour') {
    gh('issue', 'edit', String(open.number), '--repo', repo, '--body-file', tmp('gardien.md', p.body));
    if (p.comment) gh('issue', 'comment', String(open.number), '--repo', repo, '--body-file', tmp('gardien-c.md', p.comment));
    console.log(`Gardien : ticket #${open.number} mis à jour`);
  } else if (p.action === 'fermer') {
    gh('issue', 'close', String(open.number), '--repo', repo, '--comment', p.comment);
    console.log(`Gardien : ticket #${open.number} fermé`);
  } else console.log('Gardien : rien de nouveau');
} catch (e) {
  console.log(`Gardien : ${e.message}`);
}
