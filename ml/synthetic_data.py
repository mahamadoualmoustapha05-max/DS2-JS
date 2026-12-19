"""Deterministic synthetic student histories for attendance-risk experiments."""

from __future__ import annotations

import csv
import random
from pathlib import Path
from typing import Iterable

FEATURES = (
    "recent_attendance_rate",
    "consecutive_absences",
    "session_start_hour",
)
LABEL = "absent_next_session"
GENERATOR_A_SEED = 20261219
GENERATOR_B_SEED = 20261220


def _sigmoid(value: float) -> float:
    if value >= 0:
        return 1.0 / (1.0 + pow(2.718281828459045, -value))
    exp_value = pow(2.718281828459045, value)
    return exp_value / (1.0 + exp_value)


def _generate(
    *,
    student_count: int,
    sessions_per_student: int,
    seed: int,
    generator: str,
) -> list[dict[str, float | int | str]]:
    rng = random.Random(seed)
    rows: list[dict[str, float | int | str]] = []
    schedule_a = (8, 9, 10, 11, 13, 14, 15, 16)
    schedule_b = (7, 8, 10, 12, 14, 17, 18)

    for student_number in range(student_count):
        student_id = f"{generator.lower()}_student_{student_number:04d}"
        baseline = rng.betavariate(3.0, 2.5)
        history: list[int] = []
        streak = 0

        for session_number in range(sessions_per_student):
            recent = history[-5:]
            recent_rate = sum(recent) / len(recent) if recent else baseline
            start_hour = rng.choice(schedule_a if generator == "A" else schedule_b)

            if generator == "A":
                # Hypothesis A: recent attendance and absence streak dominate;
                # inconvenient early/late slots add a smaller risk.
                schedule_effect = max(0.0, 10 - start_hour) * 0.11
                schedule_effect += max(0.0, start_hour - 16) * 0.07
                log_odds = (
                    -0.95
                    + 2.0 * (0.55 - recent_rate)
                    + 0.62 * min(streak, 5)
                    + schedule_effect
                )
                noise = rng.gauss(0.0, 0.35)
                probability = _sigmoid(log_odds + noise)
            else:
                # Hypothesis B deliberately shifts the population and reverses
                # the schedule effect to measure distribution-shift sensitivity.
                schedule_effect = 0.42 if start_hour <= 8 else 0.0
                schedule_effect += -0.35 if start_hour >= 17 else 0.0
                log_odds = (
                    -0.55
                    + 1.25 * (0.50 - recent_rate)
                    + 0.78 * min(streak, 5)
                    + schedule_effect
                )
                noise = rng.gauss(0.0, 0.75)
                probability = _sigmoid(log_odds + noise)

            absent = int(rng.random() < probability)
            rows.append({
                "generator": generator,
                "student_id": student_id,
                "session_number": session_number + 1,
                FEATURES[0]: round(recent_rate, 6),
                FEATURES[1]: round(min(streak, 5) / 5.0, 6),
                FEATURES[2]: round(start_hour / 23.0, 6),
                "session_start_hour_label": start_hour,
                LABEL: absent,
            })

            history.append(1 - absent)
            streak = streak + 1 if absent else 0

    rng.shuffle(rows)
    return rows


def generate_generator_a(
    student_count: int = 360,
    sessions_per_student: int = 12,
    seed: int = GENERATOR_A_SEED,
) -> list[dict[str, float | int | str]]:
    """Generate the primary dataset under the attendance-persistence hypothesis."""
    return _generate(
        student_count=student_count,
        sessions_per_student=sessions_per_student,
        seed=seed,
        generator="A",
    )


def generate_generator_b(
    student_count: int = 240,
    sessions_per_student: int = 12,
    seed: int = GENERATOR_B_SEED,
) -> list[dict[str, float | int | str]]:
    """Generate a shifted population with weaker attendance and different hours."""
    return _generate(
        student_count=student_count,
        sessions_per_student=sessions_per_student,
        seed=seed,
        generator="B",
    )


def write_csv(rows: Iterable[dict[str, object]], destination: Path) -> None:
    destination.parent.mkdir(parents=True, exist_ok=True)
    rows = list(rows)
    if not rows:
        raise ValueError("Refusing to write an empty synthetic dataset.")
    with destination.open("w", newline="", encoding="utf-8") as output:
        writer = csv.DictWriter(output, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
