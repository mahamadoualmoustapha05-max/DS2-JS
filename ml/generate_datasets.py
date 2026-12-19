"""Regenerate the two versioned synthetic datasets using fixed default seeds."""

from __future__ import annotations

import argparse
from pathlib import Path

from ml.synthetic_data import (
    GENERATOR_A_SEED,
    GENERATOR_B_SEED,
    generate_generator_a,
    generate_generator_b,
    write_csv,
)

ROOT = Path(__file__).resolve().parents[1]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, default=ROOT / "ml" / "dataset")
    parser.add_argument("--seed-a", type=int, default=GENERATOR_A_SEED)
    parser.add_argument("--seed-b", type=int, default=GENERATOR_B_SEED)
    args = parser.parse_args()

    datasets = (
        ("generator_a.csv", generate_generator_a(seed=args.seed_a)),
        ("generator_b.csv", generate_generator_b(seed=args.seed_b)),
    )
    for (filename, rows), seed in zip(datasets, (args.seed_a, args.seed_b)):
        target = args.output_dir / filename
        write_csv(rows, target)
        print(f"{target}: {len(rows)} lignes, seed={seed}")


if __name__ == "__main__":
    main()
