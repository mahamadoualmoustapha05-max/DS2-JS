# Tests et couverture de securite

## Lancer toute la suite

Depuis la racine du projet, dans PowerShell :

```powershell
cd .\frontend
npm test
```

La commande utilise le runner natif `node:test` et le SDK PocketBase deja installe. Elle lance les tests unitaires et demarre des instances PocketBase temporaires pour les controles d'acces et les limites de debit. Les bases temporaires sont supprimees a la fin; `backend\pb_data` et `backend\pb_dataata` ne sont pas utilisees.

Les tests d'integration requierent `backend\pocketbase.exe` et les migrations/hooks du projet.

## Tests unitaires

| Test | Regle verifiee |
|---|---|
| U-01 | Jeton QR correct avant expiration |
| U-02 | Jeton encore valide a l'instant exact d'expiration |
| U-03 | Jeton QR incorrect refuse |
| U-04 | Expiration passee ou date invalide refusee |
| U-05 | Arrivee a la limite de retard consideree a l'heure |
| U-06 | Arrivee apres la limite consideree en retard |
| U-07 | Taux d'assiduite arrondi; effectif nul donne 0 |
| U-08 | Taux recent base sur les cinq dernieres seances au maximum |
| U-09 | Absences consecutives comptees depuis la seance la plus recente |
| U-10 | Creneau de la seance la plus recente retourne avec sa justification |
| U-11 | Descripteurs definis pour un historique vide |

Les calculs QR, retard, taux et descripteurs sont partages par le hook PocketBase et ces tests.

## Matrice P1-S13

Une regle de liste PocketBase peut filtrer les enregistrements et retourner une liste vide au lieu d'une erreur. Les tests distinguent donc « aucun enregistrement visible » d'un refus de lecture d'une fiche.

| Donnee | Lister | Lire | Creer | Modifier | Supprimer |
|---|---|---|---|---|---|
| `users` | Administrateur: tous; utilisateur: soi uniquement (integration: users list/read) | Administrateur ou proprietaire; autre compte refuse (users list/read) | Import serveur par administrateur; creation REST directe refusee, import interdit a l'enseignant (user creation) | Proprietaire ou administrateur; role, groupe et actif restent proteges; autre compte refuse (self-update) | Administrateur autorise, etudiant refuse (self-update) |
| `groupes` | Tout compte authentifie; visiteur sans resultat visible (groupes list/read) | Tout compte authentifie; visiteur refuse (groupes list/read) | Administrateur autorise, enseignant refuse (groupes CRUD) | Administrateur autorise, etudiant refuse (groupes CRUD) | Administrateur autorise, enseignant refuse (groupes CRUD) |
| `modules` | Tout compte authentifie; visiteur sans resultat visible (modules list/read) | Tout compte authentifie; visiteur refuse (modules list/read) | Administrateur autorise, enseignant refuse (modules CRUD) | Administrateur autorise, etudiant refuse (modules CRUD) | Administrateur autorise, enseignant refuse (modules CRUD) |
| `seances` | Administrateur, enseignant proprietaire ou membre du groupe; autre groupe filtre (sessions list/read) | Meme perimetre; autre groupe refuse (sessions list/read) | Creation directe verrouillee; route serveur autorisee a l'enseignant rattache au module, autre enseignant refuse (sessions direct create / creation route) | Modification directe verrouillee; ouverture/renouvellement/fermeture par route serveur, proprietaire seulement (session routes) | Administrateur autorise; enseignant refuse (sessions direct write) |
| `presences` | Administrateur, enseignant proprietaire ou etudiant concerne; autres etudiants filtres (presence reads) | Meme perimetre; autre etudiant refuse (presence reads) | Creation directe verrouillee; pointage ou ajout manuel autorise par route serveur; groupe/enseignant non autorise refuse (presence writes) | Pas de modification directe ni d'edition en place exposee; toute correction passe par retrait manuel audite puis nouvelle creation (presence writes) | Suppression directe verrouillee; retrait manuel autorise au proprietaire de la seance, autre enseignant refuse (presence writes) |
| `justifications` | Administrateur, etudiant proprietaire ou enseignant de la seance; autres etudiants filtres (justification reads) | Meme perimetre; autre etudiant refuse (justification reads) | Creation directe verrouillee; soumission par route serveur pour l'etudiant du groupe, autre groupe refuse (justification workflow) | Modification directe verrouillee; decision par route serveur pour l'enseignant proprietaire, autre enseignant refuse (justification workflow) | Aucun effacement utilisateur/admin expose: historique conserve pour audit; suppression directe refusee (justification workflow) |
| `audit_logs` | Administrateur seulement; liste vide pour enseignant (audit access) | Administrateur seulement; enseignant refuse (audit access) | Ecriture interne aux transactions serveur seulement; creation REST refusee meme a l'administrateur (audit writes) | Refusee a tout role: journal append-only (audit writes) | Refusee a tout role: journal append-only (audit writes) |

Les operations sans cas positif utilisateur dans la matrice sont volontairement verrouillees: mise a jour en place d'une presence, suppression d'une justification, et toutes les mutations directes du journal d'audit. Leurs chemins fonctionnels permis sont testes via les routes serveur lorsqu'ils existent; le journal est cree dans la meme transaction que les modifications auditees.

## Limitation de debit P1-S16

La configuration est appliquee au demarrage de PocketBase par `onBootstrap` dans `backend\pb_hooks\presenceqr.pb.js`. Elle conserve les autres regles preexistantes et remplace la regle generique d'authentification.

| Perimetre | Limite | Justification |
|---|---:|---|
| Authentifications visiteur (`*:auth`) | 10 requetes / 300 s | Limite les essais automatises tout en laissant une marge pour les erreurs de saisie. Elle couvre les endpoints d'authentification PocketBase. |
| Pointage authentifie (QR ou code court) | 20 requetes / 60 s | Limite les essais de devinette du code court; la verification du groupe, de la seance ouverte et du jeton QR reste obligatoire. |

Les tests d'integration verifient une reponse HTTP 429 a la 11e tentative d'authentification et a la 21e tentative de pointage. Les autres limites PocketBase par defaut (creation, batch et plafond general API) restent actives. En deploiement derriere un proxy, configurer uniquement les en-tetes de proxy de confiance dans les parametres PocketBase afin que la limite soit appliquee a l'adresse IP client reelle sans accepter d'en-tetes forgeables.
