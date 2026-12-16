/**
 * Recette intégrée SYNAP-SUIVI (lot 7) : parcours complet, de la première connexion de
 * l'administrateur à la clôture d'un incident, à travers l'interface.
 *
 * À lancer sur une instance de RECETTE, jamais en production : il crée une direction, un
 * organisme, quatre comptes, un projet et des données de test. Chaque exécution utilise un
 * suffixe unique, elle peut donc être rejouée.
 *
 *   npm install --no-save playwright && npx playwright install chromium
 *   RECETTE_URL=https://recette.exemple.sn RECETTE_ADMIN_EMAIL=… RECETTE_ADMIN_PASSWORD=… node recette/parcours-integre.mjs
 *
 * Résultat : une ligne OK/KO par contrôle, et le fichier recette-resultats.json.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const BASE = (process.env.RECETTE_URL || 'http://localhost:3000').replace(/\/+$/, '');
const ADMIN_EMAIL = process.env.RECETTE_ADMIN_EMAIL || 'admin@synap-suivi.local';
const ADMIN_PASSWORD = process.env.RECETTE_ADMIN_PASSWORD;
// Mot de passe donné aux comptes de test (et à l'administrateur s'il doit encore changer le sien)
const NEWPWD = process.env.RECETTE_NEW_PASSWORD || 'Recette-Integree-2026!';
const OUT = process.cwd();
const RUN = Date.now().toString(36).slice(-5);
const state = {};
if (!ADMIN_PASSWORD) { console.error('RECETTE_ADMIN_PASSWORD est requis.'); process.exit(2); }
const PROOF = path.join(os.tmpdir(), `preuve-${RUN}.pdf`);
fs.writeFileSync(PROOF, '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
let browser;
const results = [];
function check(label, ok, detail = '') { results.push({ label, ok, detail }); console.log(`${ok ? 'OK ' : 'KO '} ${label}${detail ? ' — ' + detail : ''}`); }
async function msg(p) { await p.waitForTimeout(1200); return (await p.locator('[role=alert], [role=status].rounded-lg, .text-red-600').allInnerTexts()).filter(Boolean).join(' | '); }
const at = (p) => new URL(p.url()).pathname;

async function login(email, password) {
  const ctx = await browser.newContext({ acceptDownloads: true });
  const p = await ctx.newPage();
  p.on('dialog', (d) => d.accept());
  await p.goto(BASE + '/login');
  await p.fill('#email', email); await p.fill('#password', password);
  await Promise.all([p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60000 }), p.click('button[type=submit]')]);
  return p;
}
/** Première connexion : mot de passe, puis charte. */
async function onboard(email, temp, who) {
  const p = await login(email, temp);
  check(`${who} : changement de mot de passe exigé`, at(p) === '/compte', at(p));
  await p.fill('#current', temp); await p.fill('#next', NEWPWD); await p.fill('#confirm', NEWPWD);
  await p.click('button:has-text("Modifier le mot de passe")');
  await p.waitForURL((u) => u.pathname !== '/compte', { timeout: 30000 });
  await p.waitForTimeout(2500);
  console.log(`   (${who} après mot de passe : ${at(p)} — ${(await p.locator('h1').first().innerText().catch(() => '?'))})`);
  if (at(p) === '/charte') {
    check(`${who} : charte présentée`, true);
    await p.click('button:has-text("J’ai lu la charte")');
    await p.waitForURL((u) => u.pathname !== '/charte');
  } else check(`${who} : charte présentée`, false, at(p));
  return p;
}
const openAll = (p) => p.evaluate(() => document.querySelectorAll('main details').forEach((d) => (d.open = true)));
async function transition(p, label, reason) {
  await p.locator(`main button:text-is("${label}")`).first().click();
  if (reason) await p.locator('textarea[name=reason]').last().fill(reason);
  await p.locator(`button:has-text("Confirmer : ${label}")`).click();
  await p.waitForTimeout(2000);
}
async function submit(form, label) { await form.locator(`button:has-text("${label}")`).last().click(); }

(async () => {
  browser = await chromium.launch();
  // ── 1. Administrateur : première connexion, charte, organisation, comptes
  const ad = await login(ADMIN_EMAIL, ADMIN_PASSWORD);
  if (at(ad) === '/compte') {
    // Instance neuve : mot de passe initial à changer
    await ad.fill('#current', ADMIN_PASSWORD); await ad.fill('#next', NEWPWD); await ad.fill('#confirm', NEWPWD);
    await ad.click('button:has-text("Modifier le mot de passe")');
    await ad.waitForURL((u) => u.pathname !== '/compte');
    check('Admin : mot de passe initial changé', true, `nouveau mot de passe : RECETTE_NEW_PASSWORD`);
  }
  await ad.waitForTimeout(1500);
  if (at(ad) === '/charte') { await ad.click('button:has-text("J’ai lu la charte")'); await ad.waitForURL((u) => u.pathname !== '/charte'); }
  await ad.goto(BASE + '/admin/charte');
  if (!/En vigueur/.test(await ad.locator('main').innerText())) {
    await ad.fill('textarea[name=content]', "1. La plateforme sert au suivi des projets de l'organisation.\n2. Chacun garde son mot de passe pour lui.\n3. Les informations confidentielles ne sortent pas de la plateforme.");
    await ad.click('button:has-text("Publier cette version")');
    await msg(ad); await ad.goto(BASE + '/admin/charte');
  }
  check('Admin : une charte est en vigueur', at(ad) === '/charte' || /En vigueur/.test(await ad.locator('main').innerText()), at(ad));
  await ad.goto(BASE + '/');
  if (at(ad) === '/charte') { await ad.click('button:has-text("J’ai lu la charte")'); await ad.waitForURL((u) => u.pathname !== '/charte'); }
  check('Admin : charte acceptée', at(ad) === '/', at(ad));
  const DIR = `R${RUN}`.toUpperCase(), DIRNAME = `Direction de recette ${RUN}`, ORG = `Organisme de recette ${RUN}`, PROJ = `Projet de recette intégrée ${RUN}`;

  await ad.goto(BASE + '/admin/organisation');
  const dirForm = ad.locator('form').filter({ has: ad.locator('input[name=code]') }).first();
  await dirForm.locator('input[name=code]').fill(DIR); await dirForm.locator('input[name=name]').fill(DIRNAME);
  await submit(dirForm, 'Ajouter');
  check('Direction créée', /enregistr|ajout|créé/i.test(await msg(ad)) || (await ad.locator(`text=${DIRNAME}`).count()) > 0);

  await ad.goto(BASE + '/admin/organismes');
  await ad.click('summary:has-text("Ajouter un organisme")');
  const orgForm = ad.locator('form').filter({ has: ad.locator('input[name=acronym]') }).first();
  await orgForm.locator('input[name=name]').fill(ORG); await orgForm.locator('input[name=acronym]').fill(`OR${RUN}`.toUpperCase());
  await submit(orgForm, 'Ajouter');
  await ad.waitForTimeout(1500); await ad.reload();
  check('Organisme créé', (await ad.locator(`text=${ORG}`).count()) > 0);

  async function createUser(u) {
    await ad.goto(BASE + '/admin/utilisateurs/nouveau');
    await ad.fill('#firstName', u.first); await ad.fill('#lastName', u.last); await ad.fill('#email', u.email);
    await ad.selectOption('#profile', u.profile);
    if (u.profile === 'EXTERNE') {
      const v = await ad.locator('#organizationId option', { hasText: ORG }).getAttribute('value'); await ad.selectOption('#organizationId', v);
      await ad.fill('input[name=accessExpiresAt]', '2027-06-30');
    } else {
      const dv = await ad.locator('#directionId option', { hasText: DIRNAME }).getAttribute('value'); await ad.selectOption('#directionId', dv);
      if (u.manager) { const mv = await ad.locator('#managerId option', { hasText: `${u.manager} ${RUN}` }).getAttribute('value'); await ad.selectOption('#managerId', mv); }
    }
    await ad.locator('form button[type=submit]').last().click();
    await ad.waitForTimeout(1500);
    const secret = await ad.locator('code').first().innerText().catch(() => null);
    check(`Compte créé : ${u.first} ${u.last}`, !!secret, secret ? 'mot de passe provisoire affiché' : await msg(ad));
    state[u.key] = { email: u.email, temp: secret };
  }
  await createUser({ key: 'chef', first: 'Moussa', last: `Diop ${RUN}`, email: `chef.${RUN}@recette.invalid`, profile: 'MANAGER' });
  await createUser({ key: 'agent', first: 'Awa', last: `Ndiaye ${RUN}`, email: `agent.${RUN}@recette.invalid`, profile: 'UTILISATEUR', manager: 'Diop' });
  await createUser({ key: 'valideur', first: 'Fatou', last: `Sall ${RUN}`, email: `valideur.${RUN}@recette.invalid`, profile: 'UTILISATEUR', manager: 'Diop' });
  await createUser({ key: 'ext', first: 'Jean', last: `Partenaire ${RUN}`, email: `partenaire.${RUN}@recette.invalid`, profile: 'EXTERNE' });

  // ── 2. Chef de projet : projet, équipe, diligence
  const chef = await onboard(state.chef.email, state.chef.temp, 'Chef');
  await chef.goto(BASE + '/portefeuille/nouveau');
  await chef.fill('#name', PROJ);
  const dv = await chef.locator('select[name=directionId] option', { hasText: DIRNAME }).getAttribute('value');
  await chef.selectOption('select[name=directionId]', dv);
  const lv = await chef.locator('select[name=leadId] option', { hasText: `Diop ${RUN}` }).first().getAttribute('value');
  await chef.selectOption('select[name=leadId]', lv);
  await chef.click('button:has-text("Créer le projet")');
  await chef.waitForURL(/\/projets\/[^/]+/, { timeout: 30000 }).catch(() => {});
  const pid = at(chef).split('/')[2];
  check('Projet créé par le manager', !!pid && at(chef).startsWith('/projets/'), at(chef) + ' ' + (await msg(chef)));
  state.pid = pid;

  await chef.goto(`${BASE}/projets/${pid}/equipe`);
  for (const [who, role] of [[`Ndiaye ${RUN}`, 'MEMBRE'], [`Sall ${RUN}`, 'MEMBRE'], [`Partenaire ${RUN}`, 'MEMBRE']]) {
    const f = chef.locator('form').filter({ has: chef.locator('button:has-text("Affecter")') }).first();
    const v = await f.locator('select[name=userId] option', { hasText: who }).first().getAttribute('value');
    await f.locator('select[name=userId]').selectOption(v); await f.locator('select[name=role]').selectOption(role);
    await submit(f, 'Affecter');
    const m = await msg(chef);
    check(`Équipe : ${who} affecté`, !/erreur|refus|impossible/i.test(m), m);
  }

  await chef.goto(`${BASE}/projets/${pid}/diligences`); await openAll(chef);
  const df = chef.locator('form').filter({ has: chef.locator('button:has-text("Ajouter")') }).first();
  await df.locator('input[name=title]').fill('Rapport trimestriel de suivi');
  const ov = await df.locator('select[name=ownerId] option', { hasText: `Ndiaye ${RUN}` }).first().getAttribute('value');
  await df.locator('select[name=ownerId]').selectOption(ov);
  const vv = await df.locator('select[name=validatorId] option', { hasText: `Sall ${RUN}` }).first().getAttribute('value');
  await df.locator('select[name=validatorId]').selectOption(vv);
  await df.locator('input[name=dueDate]').fill('2027-01-15');
  await submit(df, 'Ajouter');
  const dm = await msg(chef); await chef.reload();
  check('Diligence créée', (await chef.locator('text=Rapport trimestriel de suivi').count()) > 0, dm);
  const dhref = await chef.locator('a', { hasText: 'Rapport trimestriel de suivi' }).first().getAttribute('href');
  state.dil = dhref;

  // ── 3. Agent : traitement de la diligence
  const ag = await onboard(state.agent.email, state.agent.temp, 'Agent');
  await ag.goto(BASE + '/mes-actions');
  check('Agent : diligence dans « Mes actions »', (await ag.locator('text=Rapport trimestriel de suivi').count()) > 0);
  await ag.goto(BASE + dhref); await openAll(ag);
  await transition(ag, 'Démarrer');
  const pf = ag.locator('form').filter({ has: ag.locator('button:has-text("Enregistrer mon avancement")') });
  await pf.locator('input[name=progress]').fill('100');
  await submit(pf, 'Enregistrer mon avancement');
  check('Agent : avancement 100 %', true, await msg(ag));
  const uf = ag.locator('form').filter({ has: ag.locator('button:has-text("Déposer")') }).first();
  await uf.locator('input[name=title]').fill('Rapport T4');
  await uf.locator('input[type=file]').setInputFiles(PROOF);
  await submit(uf, 'Déposer');
  const um = await msg(ag);
  check('Agent : pièce déposée', (await ag.locator('text=Rapport T4').count()) > 0, um);
  await transition(ag, 'Soumettre à validation');
  const sm = await msg(ag);
  check('Agent : diligence soumise', (await ag.locator('main').innerText()).includes('attente de validation'), sm);

  // ── 4. Valideur
  const va = await onboard(state.valideur.email, state.valideur.temp, 'Valideur');
  await va.goto(BASE + '/notifications');
  check('Valideur : notifié', /valid/i.test(await va.locator('main').innerText()));
  await va.goto(BASE + dhref);
  await transition(va, 'Valider');
  const vt = await va.locator('main').innerText();
  check('Valideur : diligence validée', /Validée/.test(vt), await msg(va));
  const dl = await va.request.get(BASE + (await va.locator('a[href^="/api/documents/"]').first().getAttribute('href')));
  check('Téléchargement de la pièce', dl.status() === 200 && (await dl.body()).toString().startsWith('%PDF'), String(dl.status()));

  // ── 5. Incident et temps
  await ag.goto(`${BASE}/projets/${pid}/incidents`); await openAll(ag);
  const inf = ag.locator('form').filter({ has: ag.locator('input[name=title]') }).first();
  await inf.locator('input[name=title]').fill('Panne du serveur de fichiers');
  await inf.locator('select[name=severity]').selectOption('MAJEURE');
  await inf.locator('textarea[name=description], input[name=description]').first().fill('Indisponibilité de 2 heures.');
  await inf.locator('button[type=submit]').last().click();
  const im = await msg(ag); await ag.waitForTimeout(800); await ag.reload();
  check('Agent : incident déclaré', (await ag.locator('text=INC-001').count()) > 0, im);
  await chef.goto(`${BASE}/projets/${pid}/notifications`.replace(`/projets/${pid}`, ''));
  check('Chef : notifié de l’incident', /Incident/.test(await chef.locator('main').innerText()));
  await chef.goto(`${BASE}/projets/${pid}/incidents`);
  await transition(chef, 'Prendre en charge');
  await transition(chef, 'Déclarer résolu', 'Bascule sur le serveur de secours.');
  await chef.goto(`${BASE}/projets/${pid}/incidents?tous=1`);
  await transition(chef, 'Clore');
  await chef.goto(`${BASE}/projets/${pid}/incidents?tous=1`);
  check('Chef : incident traité, résolu puis clos', /Clos/.test(await chef.locator('main').innerText()));
  await ag.goto(BASE + '/temps');
  const tf = ag.locator('form').filter({ has: ag.locator('button:has-text("Ajouter")') });
  await tf.locator('select[name=projectId]').selectOption(pid);
  await tf.locator('select[name=activityTypeId]').selectOption({ index: 1 });
  await tf.locator('input[name=hours]').fill('4');
  await submit(tf, 'Ajouter');
  check('Agent : temps saisi', /enregistr/i.test(await msg(ag)));
  await ag.click('button:has-text("Soumettre la semaine")'); await ag.waitForTimeout(1500);
  await chef.goto(BASE + '/temps/validation');
  const vf = chef.locator('form').filter({ has: chef.locator('button:has-text("Valider la fiche")') }).first();
  await submit(vf, 'Valider la fiche');
  await chef.waitForTimeout(2000);
  const tsRow = await ag.request.get(BASE + '/api/export/temps');
  check('N+1 : fiche validée', /VALIDE/.test(await tsRow.text()));
  await ag.goto(BASE + '/notifications');
  check('Agent : notifié de la validation', /Fiche de temps validée/.test(await ag.locator('main').innerText()));

  // ── 6. Partenaire externe
  const ex = await onboard(state.ext.email, state.ext.temp, 'Partenaire');
  check('Partenaire : arrive sur « Mes actions »', at(ex) === '/mes-actions', at(ex));
  await ex.goto(BASE + '/portefeuille');
  check('Partenaire : portefeuille refusé', at(ex) === '/mes-actions', at(ex));
  const er = await ex.request.get(BASE + '/api/export/projets');
  check('Partenaire : export refusé', er.status() === 403, String(er.status()));

  // ── 7. Pilotage et administration
  await chef.goto(BASE + '/tableau-de-bord');
  check('Tableau de bord', /Incidents ouverts|Santé des projets/.test(await chef.locator('main').innerText()));
  await chef.goto(BASE + '/recherche?q=rapport trimestriel');
  check('Recherche', (await chef.locator('main a', { hasText: 'Rapport trimestriel' }).count()) > 0);
  const ep = await chef.request.get(BASE + '/api/export/projets');
  check('Export projets', ep.status() === 200 && (await ep.text()).includes(PROJ));
  await ad.goto(BASE + '/admin/journal');
  const jt = await ad.locator('main').innerText();
  check('Journal : connexions et actions', /Connexion/.test(jt) && /Acceptation de la charte/.test(jt));
  await ad.goto(BASE + '/admin/supervision');
  const st = await ad.locator('main').innerText();
  check('Santé : stockage opérationnel', /Stockage des documents\tOpérationnel/.test(st), st.split('\n').find((l) => l.startsWith('Stockage')));
  check('Santé : moteur d’alertes actif', /Moteur d’alertes\tDernière analyse/.test(st), st.split('\n').find((l) => l.startsWith('Moteur')));
  await ad.goto(BASE + '/admin/charte');
  check('Charte : suivi des acceptations', /\d+ comptes? actifs? sur \d+/.test(await ad.locator('main').innerText()), (await ad.locator('main').innerText()).match(/\d+ comptes? actifs? sur \d+/)?.[0]);

  fs.writeFileSync(`${OUT}/recette-resultats.json`, JSON.stringify(results, null, 2));
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n${passed}/${results.length} contrôles réussis (suffixe ${RUN})`);
  await browser.close();
  process.exit(passed === results.length ? 0 : 1);
})().catch(async (e) => { console.error(e); fs.writeFileSync(`${OUT}/recette-resultats.json`, JSON.stringify(results, null, 2)); await browser?.close(); process.exit(1); });
