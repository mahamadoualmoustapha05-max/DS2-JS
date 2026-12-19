# Fiche du modele — risque d'absence

## Objectif et usage

Estimer le risque qu'un etudiant soit absent a sa prochaine seance, a partir de son historique synthetique. L'interface presente une **suggestion** a l'enseignant proprietaire de la seance avant son debut; le score ne lance aucune action et ne doit jamais servir a sanctionner. L'enseignant peut l'ignorer.

## Donnees et methode

Deux generateurs reproductibles produisent des historiques synthetiques (et non des donnees d'etudiants reels). A porte l'hypothese d'une relation entre absences futures, assiduite recente, absences consecutives et horaires. B change la population, les horaires, l'effet horaire et le bruit afin de tester le decalage de distribution. Les graines fixes, hypotheses, variables et commandes sont detaillees dans [dataset/README.md](./dataset/README.md).

Le decoupage A est melange puis groupe par `student_id` pour eviter de placer les seances d'un meme individu dans plusieurs partitions : 70 % apprentissage, 15 % validation, 15 % test. Les cinq graines `11, 23, 37, 53, 71` mesurent la variabilite des architectures sur validation. La selection est faite sur validation; le test A et le jeu B sont mesures ensuite une fois pour les comparaisons finales. Une regle manuelle sert de reference. Le script compare une regression logistique et un reseau a une couche cachee (5 neurones).

## Mesures et artefacts

`ml/model/metrics.json` contient la matrice de confusion, accuracy, precision, rappel, F1, specificite et Brier, pour la reference et chaque architecture sur A et B; la moyenne et l'ecart-type sur cinq graines; cinq erreurs analysees; et un controle de reproductibilite. Le modele choisi est exporte dans `ml/model/attendance_risk.json` et copie dans `frontend/public/models/attendance_risk.json`. Les poids JSON doivent rester inferieurs a 1 Mio.

Sur l'execution versionnee actuelle, le petit MLP pese 4 382 octets. Au seuil 0,5 sur A (648 exemples de test), il obtient F1 absence 0,731, precision 0,879 et rappel 0,625; la regle manuelle obtient respectivement 0,730, 0,824 et 0,656. Sur B, le MLP obtient F1 0,722 contre 0,749 pour la regle, montrant que le classement change avec les hypotheses. Sur validation, le F1 moyen du MLP sur les cinq graines est 0,757 (ecart-type 0,005); relancer la meme graine donne un ecart maximal de score de 0. Les matrices detaillees et erreurs figurent dans `metrics.json`.

Commandes depuis la racine :

```powershell
python -m ml.generate_datasets
python -m ml.train
```

L'entrainement et l'inference utilisent uniquement Python standard et JavaScript local; aucun service ou modele pre-entraine externe n'est appele. Le modele JSON est servi avec les fichiers statiques de l'application et execute dans le navigateur. Les variables envoyees a l'API de liste a surveiller sont calculees cote serveur; les scores sont calcules localement et ne sont ni stockes ni renvoyes au serveur.

## Seuil, facteurs et limites

Le seuil par defaut est 60 %, reglable par l'enseignant entre 10 % et 95 %. A chaque valeur, l'interface indique les absences detectees et fausses alertes mesurees sur la validation synthetique. Ce ne sont pas les futurs resultats de la classe. L'heure de debut est normalisee en UTC. L'importance des facteurs est un resume des poids d'entree et de sortie, et non une explication causale.

Le modele n'a pas ete valide sur de vraies promotions. Les sorties refletent d'abord les hypotheses et le hasard des generateurs; le jeu B ne couvre qu'un seul decalage concu a l'avance. Les scores ne sont pas calibres sur une population reelle, ne prouvent pas la presence/absence individuelle et peuvent produire de fausses alertes ou manquer une absence. Aucun usage disciplinaire, medical, financier ou de notation n'est recommande. Une validation reelle exigerait un protocole pedagogique et de protection des donnees approuve, des donnees representatives et une evaluation independante.

Si le fichier du modele est absent ou invalide, la liste est desactivee et l'interface l'indique; le suivi des seances, les pointages et les rapports continuent de fonctionner.

## Acces et vie privee

La route de liste verifie cote PocketBase le role enseignant, la propriete de la seance et son horaire futur. Un etudiant ne peut obtenir ni la liste ni un score. Aucun score n'est conserve; le journal d'audit n'est pas utilise pour stocker des predictions.
