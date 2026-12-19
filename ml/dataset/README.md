# Donnees synthetiques d'assiduite

Les fichiers `generator_a.csv` et `generator_b.csv` sont des donnees entierement synthetiques, generees par `ml/synthetic_data.py` et regenerables via :

```powershell
python -m ml.generate_datasets
```

Le generateur A utilise la graine `20261219` et represente l'hypothese principale : un taux de presence recent bas et une serie d'absences augmentent le risque, tandis que les horaires matinaux/tardifs ont un effet secondaire. Le generateur B utilise la graine `20261220`, une population aux habitudes moins regulieres, des horaires differents, un effet horaire modifie et davantage de bruit. Cette seconde distribution sert a mesurer la sensibilite du modele au decalage d'hypotheses, pas a simuler une population reelle.

Chaque ligne represente la seance suivante d'un etudiant synthetique. Les colonnes de variables sont :

- `recent_attendance_rate` : fraction presente aux cinq seances precedentes au plus;
- `consecutive_absences` : serie d'absences precedentes, divisee par cinq et plafonnee a 1;
- `session_start_hour` : heure UTC de debut divisee par 23;
- `absent_next_session` : etiquette binaire tiree selon la probabilite definie par le generateur.

`generator`, `student_id`, `session_number` et `session_start_hour_label` documentent l'origine et permettent le decoupage par etudiant; ils ne sont pas des entrees du modele. Les lignes sont melangees par le generateur avant leur ecriture.

Le script affiche les nombres de lignes. La distribution exacte des classes, les partitions, metriques et erreurs sont consignees dans `ml/model/metrics.json` par le script d'entrainement.

Avec les graines par defaut, A contient 4 320 exemples (2 578 presences, 1 742 absences; 40,3 % d'absences) et B contient 2 880 exemples (1 274 presences, 1 606 absences; 55,8 % d'absences). Ces proportions sont le resultat des hypotheses de generation, non des taux reels de l'ecole.
