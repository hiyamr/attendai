"""Measure single-image FAR/FRR of the YuNet + SFace pipeline on a labelled image folder.

Layout: <dir>/<person>/<image>. Use only images of people who consented to this test.
The first --enrol images of each person become that person's templates and the rest are
probes. Every probe is compared 1:1 with its own templates (genuine attempts) and with
every other person's templates (impostor attempts), using the best score across the
templates, as the service does per frame.

This measures per-frame scores only. The kiosk additionally needs 3 of 5 frames above the
threshold plus a margin, so live behaviour differs; report results with that caveat and
the dataset described. Nothing is written to disk unless --json is given (scores only).

Usage:
    uv run python scripts/eval_verification.py <dir> [--thresholds 0.30:0.60:0.02]
"""

import argparse
import json
import sys
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np

from attendai_vision.config import Settings
from attendai_vision.detection.yunet import YuNetDetector
from attendai_vision.model_files import verify_models
from attendai_vision.recognition.provider import Embedding
from attendai_vision.recognition.sface import SFaceProvider

IMAGE_SUFFIXES = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}


@dataclass
class Person:
    name: str
    templates: list[Embedding]
    probes: list[Embedding]


def parse_range(text: str) -> list[float]:
    start, stop, step = (float(x) for x in text.split(":"))
    count = round((stop - start) / step) + 1
    return [round(start + i * step, 4) for i in range(count)]


def embed_folder(
    root: Path, detector: YuNetDetector, provider: SFaceProvider, enrol: int
) -> tuple[list[Person], dict[str, int]]:
    skipped = {"unreadable": 0, "no_face": 0, "multiple_faces": 0}
    people: list[Person] = []
    for folder in sorted(p for p in root.iterdir() if p.is_dir()):
        vectors: list[Embedding] = []
        for path in sorted(folder.iterdir()):
            if path.suffix.lower() not in IMAGE_SUFFIXES:
                continue
            raw = cv2.imread(str(path))
            if raw is None:
                skipped["unreadable"] += 1
                continue
            image = np.asarray(raw, dtype=np.uint8)
            faces = [f for f in detector.detect(image) if f.score >= 0.8]
            if not faces:
                skipped["no_face"] += 1
                continue
            if len(faces) > 1:
                skipped["multiple_faces"] += 1
                continue
            vectors.append(provider.extract(image, faces[0]))
        if len(vectors) > enrol:
            people.append(Person(folder.name, vectors[:enrol], vectors[enrol:]))
    return people, skipped


def best_score(provider: SFaceProvider, probe: Embedding, templates: list[Embedding]) -> float:
    return max(provider.compare(probe, t) for t in templates)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("directory", type=Path)
    parser.add_argument("--enrol", type=int, default=2, help="images per person used as templates")
    parser.add_argument("--thresholds", default="0.30:0.60:0.02", help="start:stop:step")
    parser.add_argument("--models-dir", type=Path, default=None)
    parser.add_argument("--json", type=Path, default=None, help="write scores and rates here")
    args = parser.parse_args(argv)

    models_dir = args.models_dir or Settings().models_dir
    specs = verify_models(models_dir)
    detector = YuNetDetector(models_dir / specs["detector"].file)
    provider = SFaceProvider(models_dir / specs["recogniser"].file)

    people, skipped = embed_folder(args.directory, detector, provider, args.enrol)
    if len(people) < 2:
        print("Need at least two people with more than --enrol usable images each.")
        return 1

    genuine: list[float] = []
    impostor: list[float] = []
    for person in people:
        for probe in person.probes:
            genuine.append(best_score(provider, probe, person.templates))
            impostor.extend(
                best_score(provider, probe, other.templates)
                for other in people
                if other is not person
            )

    g = np.asarray(genuine)
    i = np.asarray(impostor)
    rows = []
    print(f"people={len(people)} genuine={g.size} impostor={i.size} skipped={skipped}")
    print(f"{'threshold':>9}  {'FAR':>8}  {'FRR':>8}")
    for threshold in parse_range(args.thresholds):
        far = float((i >= threshold).mean())
        frr = float((g < threshold).mean())
        rows.append({"threshold": threshold, "far": far, "frr": frr})
        print(f"{threshold:>9.3f}  {far:>8.4f}  {frr:>8.4f}")

    if args.json is not None:
        args.json.write_text(
            json.dumps(
                {
                    "people": len(people),
                    "skipped": skipped,
                    "genuineScores": genuine,
                    "impostorScores": impostor,
                    "rates": rows,
                },
                indent=2,
            ),
            encoding="utf-8",
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
