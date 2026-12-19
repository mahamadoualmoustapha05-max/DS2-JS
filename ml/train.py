"""Train, compare, evaluate, and export the local attendance-risk model."""

from __future__ import annotations

import argparse
import csv
import json
import math
import random
import statistics
from pathlib import Path
from typing import Any, Callable

from ml.synthetic_data import FEATURES, LABEL

ROOT = Path(__file__).resolve().parents[1]
DATASET_DIR = ROOT / "ml" / "dataset"
MODEL_DIR = ROOT / "ml" / "model"
GENERATOR_A = DATASET_DIR / "generator_a.csv"
GENERATOR_B = DATASET_DIR / "generator_b.csv"
SEEDS = (11, 23, 37, 53, 71)
FINAL_SEED = 20261221
THRESHOLDS = tuple(round(value / 100, 2) for value in range(10, 96, 5))
ARCHITECTURES = ("logistic_regression", "tiny_mlp")
HIDDEN_UNITS = 5


def sigmoid(value: float) -> float:
    if value >= 0:
        return 1 / (1 + math.exp(-value))
    exp_value = math.exp(value)
    return exp_value / (1 + exp_value)


def load_dataset(path: Path) -> list[dict[str, Any]]:
    if not path.is_file():
        raise FileNotFoundError(f"Dataset absent: {path}. Run `python -m ml.generate_datasets` first.")
    with path.open(newline="", encoding="utf-8") as source:
        rows = list(csv.DictReader(source))
    if not rows:
        raise ValueError(f"Dataset vide: {path}")
    for row in rows:
        for feature in FEATURES:
            row[feature] = float(row[feature])
        row[LABEL] = int(row[LABEL])
    return rows


def split_by_student(
    rows: list[dict[str, Any]],
    seed: int,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
    shuffled = list(rows)
    random.Random(seed).shuffle(shuffled)
    by_student: dict[str, list[dict[str, Any]]] = {}
    for row in shuffled:
        by_student.setdefault(str(row["student_id"]), []).append(row)
    student_ids = list(by_student)
    random.Random(seed).shuffle(student_ids)

    train_end = round(len(student_ids) * 0.70)
    validation_end = round(len(student_ids) * 0.85)
    splits = []
    for ids in (
        student_ids[:train_end],
        student_ids[train_end:validation_end],
        student_ids[validation_end:],
    ):
        split_rows = [row for student_id in ids for row in by_student[student_id]]
        random.Random(seed).shuffle(split_rows)
        splits.append(split_rows)
    return splits[0], splits[1], splits[2]


def _features(row: dict[str, Any]) -> list[float]:
    return [float(row[name]) for name in FEATURES]


def _target(row: dict[str, Any]) -> int:
    return int(row[LABEL])


def train_logistic(
    rows: list[dict[str, Any]],
    seed: int,
    epochs: int = 70,
) -> dict[str, Any]:
    rng = random.Random(seed)
    weights = [rng.uniform(-0.05, 0.05) for _ in FEATURES]
    bias = 0.0
    rate = 0.18
    l2 = 0.002
    order = list(range(len(rows)))
    for _ in range(epochs):
        rng.shuffle(order)
        for index in order:
            row = rows[index]
            vector = _features(row)
            probability = sigmoid(sum(w * x for w, x in zip(weights, vector)) + bias)
            error = probability - _target(row)
            for feature_index, value in enumerate(vector):
                weights[feature_index] -= rate * (error * value + l2 * weights[feature_index])
            bias -= rate * error
    return {"architecture": "logistic_regression", "weights": weights, "bias": bias}


def train_mlp(
    rows: list[dict[str, Any]],
    seed: int,
    epochs: int = 55,
) -> dict[str, Any]:
    rng = random.Random(seed)
    input_weights = [
        [rng.uniform(-0.25, 0.25) for _ in FEATURES]
        for _ in range(HIDDEN_UNITS)
    ]
    hidden_biases = [0.0 for _ in range(HIDDEN_UNITS)]
    output_weights = [rng.uniform(-0.25, 0.25) for _ in range(HIDDEN_UNITS)]
    output_bias = 0.0
    rate = 0.045
    order = list(range(len(rows)))

    for _ in range(epochs):
        rng.shuffle(order)
        for index in order:
            vector = _features(rows[index])
            target = _target(rows[index])
            hidden = [
                math.tanh(sum(weight * value for weight, value in zip(weights, vector)) + bias)
                for weights, bias in zip(input_weights, hidden_biases)
            ]
            prediction = sigmoid(sum(weight * value for weight, value in zip(output_weights, hidden)) + output_bias)
            output_delta = prediction - target
            hidden_deltas = [
                output_delta * output_weights[unit] * (1 - hidden[unit] ** 2)
                for unit in range(HIDDEN_UNITS)
            ]

            for unit in range(HIDDEN_UNITS):
                output_weights[unit] -= rate * output_delta * hidden[unit]
            output_bias -= rate * output_delta
            for unit in range(HIDDEN_UNITS):
                for feature_index, value in enumerate(vector):
                    input_weights[unit][feature_index] -= rate * hidden_deltas[unit] * value
                hidden_biases[unit] -= rate * hidden_deltas[unit]

    return {
        "architecture": "tiny_mlp",
        "input_weights": input_weights,
        "hidden_biases": hidden_biases,
        "output_weights": output_weights,
        "output_bias": output_bias,
    }


TRAINERS: dict[str, Callable[..., dict[str, Any]]] = {
    "logistic_regression": train_logistic,
    "tiny_mlp": train_mlp,
}


def predict_probability(model: dict[str, Any], row: dict[str, Any]) -> float:
    vector = _features(row)
    if model["architecture"] == "logistic_regression":
        return sigmoid(sum(weight * value for weight, value in zip(model["weights"], vector)) + model["bias"])
    hidden = [
        math.tanh(sum(weight * value for weight, value in zip(weights, vector)) + bias)
        for weights, bias in zip(model["input_weights"], model["hidden_biases"])
    ]
    return sigmoid(sum(weight * value for weight, value in zip(model["output_weights"], hidden)) + model["output_bias"])


def baseline_probability(row: dict[str, Any]) -> float:
    rate = float(row[FEATURES[0]])
    streak = float(row[FEATURES[1]])
    hour = float(row[FEATURES[2]]) * 23
    absent = streak >= 0.4 or rate < 0.35 or (hour <= 8 and rate < 0.7)
    return 0.75 if absent else 0.25


def metrics_from_probabilities(
    rows: list[dict[str, Any]],
    probabilities: list[float],
    threshold: float = 0.5,
) -> dict[str, Any]:
    tn = fp = fn = tp = 0
    brier_total = 0.0
    for row, probability in zip(rows, probabilities):
        actual = _target(row)
        predicted = int(probability >= threshold)
        brier_total += (probability - actual) ** 2
        if actual and predicted:
            tp += 1
        elif actual:
            fn += 1
        elif predicted:
            fp += 1
        else:
            tn += 1
    precision = tp / (tp + fp) if tp + fp else 0.0
    recall = tp / (tp + fn) if tp + fn else 0.0
    specificity = tn / (tn + fp) if tn + fp else 0.0
    f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
    total = tn + fp + fn + tp
    return {
        "threshold": threshold,
        "examples": total,
        "confusion_matrix": {
            "labels": ["presence", "absence"],
            "rows_actual_columns_predicted": [[tn, fp], [fn, tp]],
        },
        "accuracy": (tn + tp) / total if total else 0.0,
        "precision_absence": precision,
        "recall_absence": recall,
        "f1_absence": f1,
        "specificity_presence": specificity,
        "brier_score": brier_total / total if total else 0.0,
        "true_positives": tp,
        "false_positives": fp,
        "false_negatives": fn,
        "true_negatives": tn,
    }


def validation_summary(
    trainer: Callable[..., dict[str, Any]],
    train_rows: list[dict[str, Any]],
    validation_rows: list[dict[str, Any]],
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    per_seed = []
    for seed in SEEDS:
        model = trainer(train_rows, seed)
        probabilities = [predict_probability(model, row) for row in validation_rows]
        per_seed.append(metrics_from_probabilities(validation_rows, probabilities))

    metrics = ("accuracy", "precision_absence", "recall_absence", "f1_absence", "brier_score")
    aggregate = {
        metric: {
            "mean": statistics.mean(result[metric] for result in per_seed),
            "stddev": statistics.pstdev(result[metric] for result in per_seed),
        }
        for metric in metrics
    }
    return {"seeds": list(SEEDS), "per_seed": per_seed, "mean_stddev": aggregate}, per_seed


def _threshold_counts(
    rows: list[dict[str, Any]],
    probabilities: list[float],
) -> list[dict[str, Any]]:
    output = []
    for threshold in THRESHOLDS:
        result = metrics_from_probabilities(rows, probabilities, threshold)
        output.append({
            "threshold": threshold,
            "absences_detected": result["true_positives"],
            "false_alerts": result["false_positives"],
            "actual_absences": result["true_positives"] + result["false_negatives"],
        })
    return output


def _feature_importance(model: dict[str, Any]) -> list[dict[str, Any]]:
    if model["architecture"] == "logistic_regression":
        weights = [abs(weight) for weight in model["weights"]]
    else:
        weights = [
            sum(
                abs(unit[index] * model["output_weights"][unit_index])
                for unit_index, unit in enumerate(model["input_weights"])
            ) / HIDDEN_UNITS
            for index in range(len(FEATURES))
        ]
    total = sum(weights) or 1.0
    return [
        {"feature": feature, "importance": weight / total}
        for feature, weight in sorted(
            zip(FEATURES, weights),
            key=lambda item: item[1],
            reverse=True,
        )
    ]


def _serializable_model(model: dict[str, Any]) -> dict[str, Any]:
    if model["architecture"] == "logistic_regression":
        return {
            "architecture": model["architecture"],
            "weights": model["weights"],
            "bias": model["bias"],
        }
    return {
        "architecture": model["architecture"],
        "input_weights": model["input_weights"],
        "hidden_biases": model["hidden_biases"],
        "output_weights": model["output_weights"],
        "output_bias": model["output_bias"],
    }


def _error_analysis(
    rows: list[dict[str, Any]],
    probabilities: list[float],
    limit: int = 5,
) -> list[dict[str, Any]]:
    errors = []
    for row, probability in zip(rows, probabilities):
        actual = _target(row)
        predicted = int(probability >= 0.5)
        if actual == predicted:
            continue
        errors.append({
            "student_id": row["student_id"],
            "session_number": int(row["session_number"]),
            "error_type": "false_negative" if actual else "false_positive",
            "actual_absence": actual,
            "predicted_absence": predicted,
            "score": round(probability, 6),
            "features": {name: row[name] for name in FEATURES},
            "analysis": (
                f"Absence manquee malgre {row[FEATURES[0]]:.0%} de presence recente, "
                f"{round(row[FEATURES[1]] * 5)} absence(s) consecutive(s) et un debut a "
                f"{round(row[FEATURES[2]] * 23)} h; le bruit du generateur a inverse le signal."
                if actual
                else f"Fausse alerte avec {row[FEATURES[0]]:.0%} de presence recente, "
                f"{round(row[FEATURES[1]] * 5)} absence(s) consecutive(s) et un debut a "
                f"{round(row[FEATURES[2]] * 23)} h; l'etudiant synthetique a finalement ete present."
            ),
        })
    errors.sort(key=lambda item: abs(item["score"] - 0.5))
    if len(errors) < limit:
        raise RuntimeError(
            f"Only {len(errors)} model errors found; need {limit} distinct examples for the required analysis."
        )
    return errors[:limit]


def _evaluate(
    rows: list[dict[str, Any]],
    models: dict[str, dict[str, Any]],
) -> tuple[dict[str, Any], dict[str, list[float]]]:
    probabilities = {
        name: [predict_probability(model, row) for row in rows]
        for name, model in models.items()
    }
    probabilities["written_rule_baseline"] = [baseline_probability(row) for row in rows]
    return (
        {name: metrics_from_probabilities(rows, values) for name, values in probabilities.items()},
        probabilities,
    )


def _class_distribution(rows: list[dict[str, Any]]) -> dict[str, Any]:
    absent = sum(_target(row) for row in rows)
    total = len(rows)
    return {
        "examples": total,
        "present": total - absent,
        "absent": absent,
        "absence_rate": absent / total if total else 0.0,
    }


def train_and_export(
    dataset_a: Path = GENERATOR_A,
    dataset_b: Path = GENERATOR_B,
    model_path: Path = MODEL_DIR / "attendance_risk.json",
    metrics_path: Path = MODEL_DIR / "metrics.json",
    web_model_path: Path = ROOT / "frontend" / "public" / "models" / "attendance_risk.json",
) -> dict[str, Any]:
    rows_a = load_dataset(dataset_a)
    rows_b = load_dataset(dataset_b)
    train_rows, validation_rows, test_rows = split_by_student(rows_a, seed=20261222)

    validation_results = {}
    validation_models = {}
    for architecture, trainer in TRAINERS.items():
        summary, _ = validation_summary(trainer, train_rows, validation_rows)
        validation_results[architecture] = summary
        validation_models[architecture] = trainer(train_rows, SEEDS[0])

    selected_architecture = max(
        ARCHITECTURES,
        key=lambda name: validation_results[name]["mean_stddev"]["f1_absence"]["mean"],
    )
    training_rows = train_rows + validation_rows
    final_models = {
        architecture: TRAINERS[architecture](training_rows, FINAL_SEED)
        for architecture in ARCHITECTURES
    }
    selected_model = final_models[selected_architecture]
    selected_validation_model = validation_models[selected_architecture]
    validation_probabilities = [
        predict_probability(selected_validation_model, row)
        for row in validation_rows
    ]
    test_metrics, test_probabilities = _evaluate(test_rows, final_models)
    shifted_metrics, _ = _evaluate(rows_b, final_models)
    selected_test_probabilities = test_probabilities[selected_architecture]

    repeat_a = TRAINERS[selected_architecture](train_rows, SEEDS[0])
    repeat_b = TRAINERS[selected_architecture](train_rows, SEEDS[0])
    repeatability_difference = max(
        abs(predict_probability(repeat_a, row) - predict_probability(repeat_b, row))
        for row in validation_rows
    )

    model_document = {
        "format_version": 1,
        "purpose": "Suggestion locale du risque d'absence a la prochaine seance.",
        "architecture": selected_architecture,
        "training_seed": FINAL_SEED,
        "input_features": list(FEATURES),
        "normalization": {
            FEATURES[0]: "fraction 0..1 sur les cinq dernieres seances",
            FEATURES[1]: "absences consecutives / 5, plafonnees a 1",
            FEATURES[2]: "heure UTC de debut / 23",
        },
        "model": _serializable_model(selected_model),
        "feature_importance": _feature_importance(selected_model),
        "validation_thresholds": _threshold_counts(validation_rows, validation_probabilities),
        "default_threshold": 0.6,
        "caution": "Score appris uniquement sur des donnees synthetiques; aucune performance sur de vrais etudiants n'est etablie.",
    }
    metrics_document = {
        "dataset_a": dataset_a.name,
        "dataset_b": dataset_b.name,
        "generator_seeds": {"generator_a": 20261219, "generator_b": 20261220},
        "dataset_class_distribution": {
            "generator_a": _class_distribution(rows_a),
            "generator_b": _class_distribution(rows_b),
        },
        "split": {
            "generator_a_examples": len(rows_a),
            "train_examples": len(train_rows),
            "validation_examples": len(validation_rows),
            "test_examples": len(test_rows),
            "student_group_split": True,
            "test_used_for_model_selection": False,
        },
        "seed_variability_on_validation": validation_results,
        "selected_architecture": selected_architecture,
        "final_test_generator_a": test_metrics,
        "distribution_shift_generator_b": shifted_metrics,
        "repeatability": {
            "seed": SEEDS[0],
            "max_validation_probability_difference": repeatability_difference,
        },
        "five_test_errors": _error_analysis(test_rows, selected_test_probabilities),
        "interpretation": (
            "Les resultats mesurent surtout la capacite a retrouver les hypotheses des generateurs. "
            "Le generateur B change la population, les horaires et le bruit; aucun chiffre ne predit "
            "la performance sur une vraie promotion."
        ),
    }

    model_path.parent.mkdir(parents=True, exist_ok=True)
    metrics_path.parent.mkdir(parents=True, exist_ok=True)
    web_model_path.parent.mkdir(parents=True, exist_ok=True)
    model_path.write_text(json.dumps(model_document, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    metrics_path.write_text(json.dumps(metrics_document, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    web_model_path.write_text(model_path.read_text(encoding="utf-8"), encoding="utf-8")
    model_size = model_path.stat().st_size
    if model_size >= 1024 * 1024:
        raise RuntimeError(f"Exported model is too large: {model_size} bytes (limit is less than 1 MiB).")
    print(f"Selected architecture: {selected_architecture}")
    print(f"Model: {model_path} ({model_size} bytes)")
    print(f"Metrics: {metrics_path}")
    print(f"Test generator A: {json.dumps(test_metrics[selected_architecture], ensure_ascii=False)}")
    print(f"Generator B: {json.dumps(shifted_metrics[selected_architecture], ensure_ascii=False)}")
    print(f"Five seeds: {json.dumps(validation_results[selected_architecture]['mean_stddev'], ensure_ascii=False)}")
    print(f"Repeatability max probability difference: {repeatability_difference:.12f}")
    return metrics_document


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset-a", type=Path, default=GENERATOR_A)
    parser.add_argument("--dataset-b", type=Path, default=GENERATOR_B)
    parser.add_argument("--model", type=Path, default=MODEL_DIR / "attendance_risk.json")
    parser.add_argument("--metrics", type=Path, default=MODEL_DIR / "metrics.json")
    parser.add_argument(
        "--web-model",
        type=Path,
        default=ROOT / "frontend" / "public" / "models" / "attendance_risk.json",
    )
    args = parser.parse_args()
    train_and_export(
        dataset_a=args.dataset_a,
        dataset_b=args.dataset_b,
        model_path=args.model,
        metrics_path=args.metrics,
        web_model_path=args.web_model,
    )


if __name__ == "__main__":
    main()
