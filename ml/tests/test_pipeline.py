import unittest

from ml.synthetic_data import generate_generator_a, generate_generator_b
from ml.train import (
    FEATURES,
    LABEL,
    metrics_from_probabilities,
    predict_probability,
    split_by_student,
    train_logistic,
    train_mlp,
)


class SyntheticDataTests(unittest.TestCase):
    def test_generators_are_reproducible_and_use_distinct_hypotheses(self):
        first = generate_generator_a(student_count=8, sessions_per_student=6, seed=17)
        repeated = generate_generator_a(student_count=8, sessions_per_student=6, seed=17)
        shifted = generate_generator_b(student_count=8, sessions_per_student=6, seed=17)

        self.assertEqual(first, repeated)
        self.assertNotEqual(first, shifted)
        self.assertTrue(all(0 <= row[FEATURES[0]] <= 1 for row in first))
        self.assertTrue(all(row[LABEL] in (0, 1) for row in first))

    def test_split_keeps_each_synthetic_student_in_one_partition(self):
        data = generate_generator_a(student_count=30, sessions_per_student=5, seed=29)
        train, validation, test = split_by_student(data, seed=31)
        student_sets = [
            {row["student_id"] for row in split}
            for split in (train, validation, test)
        ]

        self.assertFalse(student_sets[0] & student_sets[1])
        self.assertFalse(student_sets[0] & student_sets[2])
        self.assertFalse(student_sets[1] & student_sets[2])
        self.assertEqual(sum(map(len, (train, validation, test))), len(data))

    def test_architectures_train_deterministically_and_metrics_include_confusion(self):
        rows = generate_generator_a(student_count=10, sessions_per_student=6, seed=37)
        for trainer in (train_logistic, train_mlp):
            first = trainer(rows, seed=41, epochs=3)
            repeated = trainer(rows, seed=41, epochs=3)
            probabilities = [predict_probability(first, row) for row in rows]
            repeated_probabilities = [predict_probability(repeated, row) for row in rows]
            self.assertEqual(probabilities, repeated_probabilities)
            self.assertTrue(all(0 <= value <= 1 for value in probabilities))

        metrics = metrics_from_probabilities(rows, [0.8] * len(rows), threshold=0.6)
        self.assertEqual(len(metrics["confusion_matrix"]["rows_actual_columns_predicted"]), 2)
        self.assertIn("recall_absence", metrics)
        self.assertIn("brier_score", metrics)


if __name__ == "__main__":
    unittest.main()
