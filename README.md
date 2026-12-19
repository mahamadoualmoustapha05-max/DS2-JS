# PresenceQR

Application locale de gestion des présences par QR code pour le réseau de l'école ENSA Safi.

## Stack

- Vue.js 3 + Vite
- PocketBase
- Python 3.10+ (stdlib only) for reproducible model training; local JavaScript inference

## Structure

Voir `presence-qr/` pour l'arborescence du projet.

## Suivi des présences

- **Enseignant** : ouvrez « Suivi des présences » depuis une séance pour voir les pointages en direct, l'effectif, les retards et les absences. Les ajouts et retraits manuels sont enregistrés dans le journal d'audit.
- **Rapports** : le suivi d'une séance permet d'exporter la feuille de présence en PDF. La section « Bilan par module » affiche les taux de présence et permet d'exporter le bilan PDF.
- **Étudiant** : consultez l'historique des présences et envoyez une justification textuelle après la fin du délai de grâce. L'enseignant peut accepter ou refuser la demande avec un commentaire.
- **Administration** : le journal d'audit récent est consultable dans l'espace administrateur.

## Module IA local

Le modèle estime le risque d'absence à la prochaine séance à partir de données synthétiques uniquement. Il produit une suggestion « à surveiller » réservée à l'enseignant propriétaire de la séance; le score n'est ni stocké ni utilisé automatiquement. Si le fichier du modèle manque, la liste est désactivée avec un message, sans bloquer les autres fonctions.

Depuis la racine du dépôt, régénérez les deux jeux à graines fixes puis entraînez et comparez la règle de référence, la régression logistique et le petit réseau à une couche :

```powershell
python -m ml.generate_datasets
python -m ml.train
```

Le script écrit les métriques, matrices de confusion, cinq erreurs analysées, résultats de cinq graines et le modèle compact dans `ml/model/`. Il copie le modèle servi par le frontend dans `frontend/public/models/`. La fiche, les hypothèses, les limites et les résultats sont dans [ml/MODEL_CARD.md](./ml/MODEL_CARD.md).

La commande `cd .\frontend; npm test` exécute également les tests Python unitaires; Python 3 est donc requis pour lancer la suite complète.
