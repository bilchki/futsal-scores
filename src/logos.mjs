/**
 * Logos des clubs nationaux : publiés SEULEMENT pour les clubs qui l'ont accepté par écrit
 * (liste data/logos.json, clé = matricule RBFA ; fichiers site/logos/<matricule>.png, sans toucher à leur intégrité (couleurs, fond) : seulement recadrés ou réduits (PNG, 512 px max) ;
 * affichés sans rond autour). Retrait sur demande du club : supprimer la ligne et le fichier.
 * L'adresse publiée est relative au fichier de données (logos/20169.png?v=…), avec une empreinte
 * du fichier pour que l'app recharge un logo modifié.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';

const LIST = new URL('../data/logos.json', import.meta.url);
const DIR = new URL('../site/logos/', import.meta.url);

/** { matricule: 'logos/<matricule>.png?v=<empreinte>' } pour chaque club autorisé dont le fichier existe. */
export function readLogos(list = LIST, dir = DIR) {
  const out = {};
  const json = JSON.parse(fs.readFileSync(list, 'utf8'));
  for (const mat of Object.keys(json)) {
    if (!/^\d+$/.test(mat)) continue;
    const file = new URL(`${mat}.png`, dir);
    if (!fs.existsSync(file)) {
      console.log(`logos : fichier manquant pour le matricule ${mat}`);
      continue;
    }
    const v = crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex').slice(0, 8);
    out[mat.replace(/^0+/, '')] = `logos/${mat}.png?v=${v}`;
  }
  return out;
}

/** Ajoute teams[id].logo aux équipes dont le club est autorisé (nat.mats : équipe → matricule). Renvoie le nombre d'équipes. */
export function applyLogos(nat, logos) {
  let n = 0;
  for (const [id, mat] of nat.mats ?? []) {
    const logo = logos[String(mat).replace(/^0+/, '')];
    if (!logo || !nat.teams[id]) continue;
    nat.teams[id].logo = logo;
    n++;
  }
  return n;
}
